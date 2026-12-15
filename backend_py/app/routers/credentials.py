import json
from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..schemas import CredentialCreate, CredentialOut, GoogleStatusOut
from ..security import encrypt, decrypt
from .. import models

router = APIRouter(prefix="/credentials", tags=["credentials"])


@router.get("/", response_model=List[CredentialOut])
def list_credentials(db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    return db.query(models.Credential).filter(
        models.Credential.user_id == current_user.id
    ).order_by(models.Credential.name).all()


@router.post("/", response_model=CredentialOut, status_code=201)
def create_credential(body: CredentialCreate, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    cred = models.Credential(
        user_id=current_user.id,
        name=body.name,
        cred_type=body.cred_type,
        encrypted_data=encrypt(json.dumps(body.data)),
    )
    db.add(cred)
    db.commit()
    db.refresh(cred)
    return cred


@router.patch("/{cred_id}", response_model=CredentialOut)
def update_credential(cred_id: str, body: CredentialCreate, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    cred = db.query(models.Credential).filter(
        models.Credential.id == cred_id, models.Credential.user_id == current_user.id
    ).first()
    if not cred:
        raise HTTPException(404, detail="Credential introuvable")
    if body.name:
        cred.name = body.name
    if body.cred_type:
        cred.cred_type = body.cred_type
    if body.data:
        cred.encrypted_data = encrypt(json.dumps(body.data))
    db.commit()
    db.refresh(cred)
    return cred


@router.delete("/{cred_id}", status_code=204)
def delete_credential(cred_id: str, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    cred = db.query(models.Credential).filter(
        models.Credential.id == cred_id, models.Credential.user_id == current_user.id
    ).first()
    if not cred:
        raise HTTPException(404, detail="Credential introuvable")
    db.delete(cred)
    db.commit()


@router.get("/{cred_id}/google-status", response_model=GoogleStatusOut)
def google_status(cred_id: str, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    cred = db.query(models.Credential).filter(
        models.Credential.id == cred_id,
        models.Credential.user_id == current_user.id,
        models.Credential.cred_type == "google_oauth",
    ).first()
    if not cred:
        raise HTTPException(404, detail="Credential Google introuvable")
    try:
        data = json.loads(decrypt(cred.encrypted_data))
        import time
        from datetime import datetime
        expiry = data.get("expiry_date", 0)
        is_expired = time.time() * 1000 >= expiry - 120_000
        return GoogleStatusOut(
            id=cred.id,
            name=cred.name,
            google_email=data.get("google_email"),
            has_refresh_token=bool(data.get("refresh_token")),
            expires_at=datetime.fromtimestamp(expiry / 1000).isoformat(),
            is_expired=is_expired,
            updated_at=cred.updated_at,
        )
    except Exception:
        raise HTTPException(400, detail="Impossible de lire ce credential")
