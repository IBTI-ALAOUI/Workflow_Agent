"""
Google OAuth2 routes — authorize, callback, sheets list, test.
"""
import json
import time
from urllib.parse import urlencode
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..security import encrypt, decrypt, decode_token
from ..config import get_settings
from .. import models

router = APIRouter(prefix="/oauth", tags=["oauth"])
settings = get_settings()

GOOGLE_SCOPES = " ".join([
    "https://www.googleapis.com/auth/gmail.readonly",
    "https://www.googleapis.com/auth/spreadsheets",
    "https://www.googleapis.com/auth/userinfo.email",
])


def _safe_error(service: str, status: int, body: str) -> str:
    safe = body.replace("ya29.", "[REDACTED]")[:280]
    if status == 401:
        return f"{service}: autorisation expirée — reconnectez le compte Google"
    if status == 403:
        return f"{service}: accès refusé (API non activée ou quota dépassé)"
    if status == 429:
        return f"{service}: quota dépassé"
    return f"{service} API {status}: {safe}"


@router.get("/google/authorize")
def google_authorize(
    name: str = Query("Google OAuth"),
    token: str = Query(None),
    db: Session = Depends(get_db),
):
    if not settings.google_client_id or not settings.google_client_secret:
        raise HTTPException(400, detail="GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET non configurés")

    # Decode user from JWT (passed as query param for redirect flow)
    if not token:
        raise HTTPException(401, detail="Token requis")
    payload = decode_token(token)
    if not payload:
        raise HTTPException(401, detail="Token invalide")

    import base64
    state = base64.urlsafe_b64encode(f"{payload['sub']}:{name}".encode()).decode()

    params = urlencode({
        "client_id": settings.google_client_id,
        "redirect_uri": settings.google_redirect_uri,
        "response_type": "code",
        "scope": GOOGLE_SCOPES,
        "access_type": "offline",
        "prompt": "consent",
        "state": state,
    })
    return RedirectResponse(f"https://accounts.google.com/o/oauth2/v2/auth?{params}")


@router.get("/google/callback")
async def google_callback(
    code: str = Query(None),
    state: str = Query(None),
    error: str = Query(None),
    db: Session = Depends(get_db),
):
    import base64
    import httpx

    frontend = settings.frontend_url

    if error:
        return RedirectResponse(f"{frontend}/credentials?oauth_error={error}")
    if not code or not state:
        return RedirectResponse(f"{frontend}/credentials?oauth_error=missing_params")

    try:
        decoded = base64.urlsafe_b64decode(state.encode()).decode()
        user_id, cred_name = decoded.split(":", 1)
    except Exception:
        return RedirectResponse(f"{frontend}/credentials?oauth_error=invalid_state")

    user = db.query(models.User).filter(models.User.id == user_id).first()
    if not user:
        return RedirectResponse(f"{frontend}/credentials?oauth_error=unknown_user")

    async with httpx.AsyncClient() as client:
        token_res = await client.post("https://oauth2.googleapis.com/token", data={
            "code": code,
            "client_id": settings.google_client_id,
            "client_secret": settings.google_client_secret,
            "redirect_uri": settings.google_redirect_uri,
            "grant_type": "authorization_code",
        })
        if not token_res.is_success:
            return RedirectResponse(f"{frontend}/credentials?oauth_error=token_exchange_failed")

        tokens = token_res.json()

        userinfo_res = await client.get(
            "https://www.googleapis.com/oauth2/v2/userinfo",
            headers={"Authorization": f"Bearer {tokens['access_token']}"},
        )
        userinfo = userinfo_res.json() if userinfo_res.is_success else {}

    google_email = userinfo.get("email")
    final_name = f"Google — {google_email}" if google_email else cred_name

    # Upsert credential
    existing = db.query(models.Credential).filter(
        models.Credential.user_id == user_id,
        models.Credential.cred_type == "google_oauth",
        models.Credential.name == final_name,
    ).first()

    prev_refresh = None
    if existing:
        try:
            prev = json.loads(decrypt(existing.encrypted_data))
            prev_refresh = prev.get("refresh_token")
        except Exception:
            pass

    token_data = {
        "access_token": tokens["access_token"],
        "refresh_token": tokens.get("refresh_token") or prev_refresh,
        "expiry_date": int(time.time() * 1000) + tokens.get("expires_in", 3600) * 1000,
        "scope": tokens.get("scope", ""),
        "google_email": google_email,
    }

    encrypted = encrypt(json.dumps(token_data))

    if existing:
        existing.encrypted_data = encrypted
    else:
        db.add(models.Credential(
            user_id=user_id, name=final_name,
            cred_type="google_oauth", encrypted_data=encrypted,
        ))
    db.commit()

    return RedirectResponse(f"{frontend}/credentials?oauth_success=1")


@router.get("/google/sheets")
async def list_sheets(
    credential_id: str = Query(...),
    spreadsheet_id: str = Query(...),
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    import httpx
    cred = db.query(models.Credential).filter(
        models.Credential.id == credential_id,
        models.Credential.user_id == current_user.id,
    ).first()
    if not cred:
        raise HTTPException(404, detail="Credential introuvable")

    token_data = json.loads(decrypt(cred.encrypted_data))
    access_token = await _ensure_fresh_token(token_data, cred, db)

    async with httpx.AsyncClient() as client:
        r = await client.get(
            f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}?fields=sheets.properties,properties.title",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if not r.is_success:
            raise HTTPException(400, detail=_safe_error("Google Sheets", r.status_code, r.text))
        data = r.json()

    return {
        "title": data.get("properties", {}).get("title"),
        "sheets": [
            {"id": s["properties"]["sheetId"], "title": s["properties"]["title"]}
            for s in data.get("sheets", [])
        ],
    }


@router.post("/google/test")
async def test_google(
    body: dict,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    import httpx
    cred_id = body.get("credential_id")
    spreadsheet_id = body.get("spreadsheet_id")

    if not cred_id:
        raise HTTPException(400, detail="credential_id requis")

    cred = db.query(models.Credential).filter(
        models.Credential.id == cred_id,
        models.Credential.user_id == current_user.id,
    ).first()
    if not cred:
        raise HTTPException(404, detail="Credential introuvable")

    token_data = json.loads(decrypt(cred.encrypted_data))
    access_token = await _ensure_fresh_token(token_data, cred, db)

    async with httpx.AsyncClient() as client:
        r = await client.get(
            "https://gmail.googleapis.com/gmail/v1/users/me/profile",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if not r.is_success:
            return {"success": False, "message": _safe_error("Gmail", r.status_code, r.text)}
        profile = r.json()

        sheets_result = None
        if spreadsheet_id:
            sr = await client.get(
                f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}?fields=properties.title",
                headers={"Authorization": f"Bearer {access_token}"},
            )
            if sr.is_success:
                sheets_result = {"ok": True, "title": sr.json().get("properties", {}).get("title")}
            else:
                sheets_result = {"ok": False, "error": _safe_error("Sheets", sr.status_code, sr.text)}

    return {
        "success": True,
        "message": f"Gmail OK ({profile.get('emailAddress', 'compte connecté')})",
        "gmail": {"ok": True, "email": profile.get("emailAddress")},
        "sheets": sheets_result,
    }


async def _ensure_fresh_token(token_data: dict, cred: models.Credential, db: Session) -> str:
    import httpx
    if int(time.time() * 1000) < token_data.get("expiry_date", 0) - 120_000:
        return token_data["access_token"]

    if not token_data.get("refresh_token"):
        raise HTTPException(400, detail="Token expiré — reconnectez le compte Google")

    async with httpx.AsyncClient() as client:
        r = await client.post("https://oauth2.googleapis.com/token", data={
            "grant_type": "refresh_token",
            "refresh_token": token_data["refresh_token"],
            "client_id": settings.google_client_id,
            "client_secret": settings.google_client_secret,
        })
        if not r.is_success:
            raise HTTPException(400, detail=_safe_error("OAuth refresh", r.status_code, r.text))
        refreshed = r.json()

    token_data["access_token"] = refreshed["access_token"]
    token_data["expiry_date"] = int(time.time() * 1000) + refreshed.get("expires_in", 3600) * 1000
    cred.encrypted_data = encrypt(json.dumps(token_data))
    db.commit()
    return token_data["access_token"]
