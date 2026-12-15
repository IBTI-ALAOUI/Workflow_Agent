"""
Node execution logic — each node type handled here.
Called by both the worker (async execution) and the test endpoint.
"""
import json
import re
from typing import Any, Dict, Optional
from sqlalchemy.orm import Session
from . import models
from .config import get_settings

settings = get_settings()


def resolve_template(template: str, ctx: Dict[str, Any]) -> str:
    """Replace {{field}} and {{nested.field}} with values from ctx."""
    def _get(obj, path: str):
        parts = path.split(".")
        cur = obj
        for p in parts:
            if isinstance(cur, dict):
                cur = cur.get(p)
            else:
                return None
        return cur

    def replacer(m):
        val = _get(ctx, m.group(1).strip())
        if val is None:
            return ""
        if isinstance(val, (dict, list)):
            return json.dumps(val, ensure_ascii=False)
        return str(val)

    return re.sub(r"\{\{([^}]+)\}\}", replacer, template)


def resolve_obj(obj: Any, ctx: Dict[str, Any]) -> Any:
    if isinstance(obj, str):
        return resolve_template(obj, ctx)
    if isinstance(obj, dict):
        return {k: resolve_obj(v, ctx) for k, v in obj.items()}
    if isinstance(obj, list):
        return [resolve_obj(i, ctx) for i in obj]
    return obj


# ── Node executors ────────────────────────────────────────────────────────────

async def execute_node(
    node: models.WorkflowNode,
    input_data: Dict[str, Any],
    cred_data: Optional[Dict[str, Any]],
    db: Session,
) -> Dict[str, Any]:
    cfg = node.config or {}
    nt = node.node_type

    if nt == "manual" or nt == "webhook" or nt == "schedule":
        return input_data

    if nt == "set_data":
        return _exec_set_data(cfg, input_data)

    if nt == "condition":
        return _exec_condition(cfg, input_data)

    if nt == "transform":
        return _exec_transform(cfg, input_data)

    if nt == "http_request":
        return await _exec_http(cfg, input_data)

    if nt == "send_email":
        return await _exec_send_email(cfg, input_data, cred_data)

    if nt == "send_telegram":
        return await _exec_send_telegram(cfg, input_data, cred_data)

    if nt == "sheets_append":
        return await _exec_sheets(cfg, input_data, node.credential_id, db)

    if nt == "ml_prediction":
        return await _exec_ml(cfg, input_data)

    if nt in ("gmail", "email_imap", "telegram"):
        return input_data   # triggers handled by scheduler

    raise ValueError(f"Type de nœud inconnu : {nt}")


# ── set_data ──────────────────────────────────────────────────────────────────

def _exec_set_data(cfg: dict, input_data: dict) -> dict:
    """Merge static key/value pairs into the current data."""
    result = dict(input_data)
    for key, val in cfg.get("data", {}).items():
        result[key] = resolve_obj(val, input_data)
    return result


# ── condition ─────────────────────────────────────────────────────────────────

def _exec_condition(cfg: dict, input_data: dict) -> dict:
    expression = cfg.get("expression", "")
    resolved = resolve_template(expression, input_data)

    def _parse_val(s: str):
        s = s.strip()
        if s in ("null", "None", "undefined"):
            return None
        if s == "true":
            return True
        if s == "false":
            return False
        try:
            return int(s)
        except ValueError:
            pass
        try:
            return float(s)
        except ValueError:
            pass
        if (s.startswith('"') and s.endswith('"')) or (s.startswith("'") and s.endswith("'")):
            return s[1:-1]
        return s

    result = False
    for op in ("contains", "startsWith", "endsWith", "===", "!==", ">=", "<=", ">", "<"):
        if op == "contains" and " contains " in resolved:
            left, right = resolved.split(" contains ", 1)
            result = _parse_val(right) in str(_parse_val(left))
            break
        if op == "startsWith" and " startsWith " in resolved:
            left, right = resolved.split(" startsWith ", 1)
            result = str(_parse_val(left)).startswith(str(_parse_val(right)))
            break
        if op == "endsWith" and " endsWith " in resolved:
            left, right = resolved.split(" endsWith ", 1)
            result = str(_parse_val(left)).endswith(str(_parse_val(right)))
            break
        if op in resolved and op not in ("contains", "startsWith", "endsWith"):
            idx = resolved.index(op)
            left = _parse_val(resolved[:idx])
            right = _parse_val(resolved[idx + len(op):])
            if op == "===":
                result = left == right
            elif op == "!==":
                result = left != right
            elif op == ">=":
                result = left >= right
            elif op == "<=":
                result = left <= right
            elif op == ">":
                result = left > right
            elif op == "<":
                result = left < right
            break
    else:
        result = bool(_parse_val(resolved))

    return {
        **input_data,
        "condition_result": result,
        "branch": "true" if result else "false",
        "label": cfg.get("true_label", "Vrai") if result else cfg.get("false_label", "Faux"),
    }


# ── transform ─────────────────────────────────────────────────────────────────

def _exec_transform(cfg: dict, input_data: dict) -> dict:
    result = dict(input_data)
    for op in cfg.get("operations", []):
        kind = op.get("op")
        field = op.get("field")

        def _get_nested(d, path):
            parts = path.split(".")
            cur = d
            for p in parts:
                cur = cur.get(p) if isinstance(cur, dict) else None
            return cur

        def _set_nested(d, path, val):
            parts = path.split(".")
            cur = d
            for p in parts[:-1]:
                cur = cur.setdefault(p, {})
            cur[parts[-1]] = val

        def _del_nested(d, path):
            parts = path.split(".")
            cur = d
            for p in parts[:-1]:
                cur = cur.get(p) if isinstance(cur, dict) else {}
            if isinstance(cur, dict):
                cur.pop(parts[-1], None)

        if kind == "pick" and op.get("fields"):
            result = {f: result.get(f) for f in op["fields"] if f in result}
        elif kind == "set" and field:
            _set_nested(result, field, op.get("value"))
        elif kind == "rename" and op.get("from") and op.get("to"):
            val = result.pop(op["from"], None)
            result[op["to"]] = val
        elif kind == "delete" and field:
            result.pop(field, None)
        elif kind == "extract" and field:
            val = _get_nested(result, field)
            if isinstance(val, dict):
                result = val
        elif kind == "uppercase" and field:
            val = result.get(field)
            if isinstance(val, str):
                result[field] = val.upper()
        elif kind == "lowercase" and field:
            val = result.get(field)
            if isinstance(val, str):
                result[field] = val.lower()
        elif kind == "trim" and field:
            val = result.get(field)
            if isinstance(val, str):
                result[field] = val.strip()
    return result


# ── http_request ──────────────────────────────────────────────────────────────

async def _exec_http(cfg: dict, input_data: dict) -> dict:
    import httpx
    method = cfg.get("method", "GET").upper()
    url = resolve_template(cfg.get("url", ""), input_data)
    headers = {k: resolve_template(v, input_data) for k, v in cfg.get("headers", {}).items()}
    headers.setdefault("Content-Type", "application/json")

    body = None
    if cfg.get("body_template") and method != "GET":
        body = resolve_template(cfg["body_template"], input_data)

    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.request(method, url, headers=headers, content=body)
        try:
            resp_body = r.json()
        except Exception:
            resp_body = r.text
        if not r.is_success:
            raise ValueError(f"HTTP {r.status_code}: {resp_body}")
        return {"status": r.status_code, "body": resp_body, "headers": dict(r.headers)}


# ── send_email ────────────────────────────────────────────────────────────────

async def _exec_send_email(cfg: dict, input_data: dict, cred: dict) -> dict:
    if not cred:
        raise ValueError("Credential SMTP manquant")
    import smtplib
    import asyncio
    from email.mime.text import MIMEText
    from email.mime.multipart import MIMEMultipart

    to = resolve_template(cfg.get("to", ""), input_data)
    subject = resolve_template(cfg.get("subject_template", ""), input_data)
    body = resolve_template(cfg.get("body_template", ""), input_data)

    def _send():
        msg = MIMEMultipart()
        msg["From"] = cred.get("from") or cred.get("user", "")
        msg["To"] = to
        msg["Subject"] = subject
        msg.attach(MIMEText(body, "html" if cfg.get("html") else "plain"))

        with smtplib.SMTP(cred["host"], int(cred.get("port", 587))) as server:
            server.starttls()
            server.login(cred["user"], cred["password"])
            server.sendmail(msg["From"], to, msg.as_string())

    await asyncio.get_event_loop().run_in_executor(None, _send)
    return {"sent": True, "to": to, "subject": subject}


# ── send_telegram ─────────────────────────────────────────────────────────────

async def _exec_send_telegram(cfg: dict, input_data: dict, cred: dict) -> dict:
    import httpx
    if not cred or not cred.get("token"):
        raise ValueError("Token Telegram manquant")
    text = resolve_template(cfg.get("message_template", ""), input_data)
    chat_id = resolve_template(cfg.get("chat_id", ""), input_data)
    async with httpx.AsyncClient() as client:
        r = await client.post(
            f"https://api.telegram.org/bot{cred['token']}/sendMessage",
            json={"chat_id": chat_id, "text": text, "parse_mode": "HTML"},
        )
        data = r.json()
        if not data.get("ok"):
            raise ValueError(f"Telegram: {data.get('description', 'Erreur inconnue')}")
    return {"sent": True, "chat_id": chat_id, "text": text}


# ── sheets_append ─────────────────────────────────────────────────────────────

async def _exec_sheets(cfg: dict, input_data: dict, credential_id: Optional[str], db: Session) -> dict:
    import httpx
    import time as _time
    from .security import encrypt, decrypt

    if not credential_id:
        raise ValueError("Credential Google OAuth manquant pour Sheets")

    cred = db.query(models.Credential).filter(models.Credential.id == credential_id).first()
    if not cred:
        raise ValueError("Credential introuvable")

    token_data = json.loads(decrypt(cred.encrypted_data))

    # Refresh if needed
    if int(_time.time() * 1000) >= token_data.get("expiry_date", 0) - 120_000:
        if not token_data.get("refresh_token"):
            raise ValueError("Token Google expiré — reconnectez le compte")
        async with httpx.AsyncClient() as client:
            r = await client.post("https://oauth2.googleapis.com/token", data={
                "grant_type": "refresh_token",
                "refresh_token": token_data["refresh_token"],
                "client_id": settings.google_client_id,
                "client_secret": settings.google_client_secret,
            })
            if not r.is_success:
                raise ValueError(f"Refresh token échoué: {r.status_code}")
            ref = r.json()
            token_data["access_token"] = ref["access_token"]
            token_data["expiry_date"] = int(_time.time() * 1000) + ref.get("expires_in", 3600) * 1000
            cred.encrypted_data = encrypt(json.dumps(token_data))
            db.commit()

    access_token = token_data["access_token"]
    columns = cfg.get("columns", [])
    sheet_name = cfg.get("sheet_name", "Sheet1")
    spreadsheet_id = cfg.get("spreadsheet_id", "")

    def _get_nested(d, path):
        parts = path.split(".")
        cur = d
        for p in parts:
            cur = cur.get(p) if isinstance(cur, dict) else None
        return cur

    row = []
    for col in columns:
        val = _get_nested(input_data, col.strip())
        if val is None:
            row.append("")
        elif isinstance(val, (dict, list)):
            row.append(json.dumps(val, ensure_ascii=False))
        else:
            row.append(str(val))

    url = (
        f"https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}"
        f"/values/{sheet_name}!A1:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS"
    )

    async with httpx.AsyncClient() as client:
        r = await client.post(
            url,
            headers={"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"},
            json={"values": [row]},
        )
        if not r.is_success:
            body = r.text.replace("ya29.", "[REDACTED]")[:280]
            if r.status_code == 403:
                raise ValueError(f"Sheets accès refusé — vérifiez que le classeur {spreadsheet_id} est partagé avec le compte Google. ({body})")
            raise ValueError(f"Google Sheets {r.status_code}: {body}")
        result = r.json()

    return {
        "spreadsheet_id": spreadsheet_id,
        "sheet_name": sheet_name,
        "row": row,
        "updated_range": result.get("updates", {}).get("updatedRange", ""),
    }


# ── ml_prediction ─────────────────────────────────────────────────────────────

async def _exec_ml(cfg: dict, input_data: dict) -> dict:
    import httpx
    ml_url = cfg.get("ml_url") or settings.ml_service_url
    features = cfg.get("features") or input_data.get("features")

    if not features:
        # Try to extract 30 numeric values from input
        features = [v for v in input_data.values() if isinstance(v, (int, float))][:30]

    if not features or len(features) != 30:
        raise ValueError(
            f"ml_prediction: 30 caractéristiques numériques requises, reçu {len(features) if features else 0}. "
            "Configurez le champ 'features' dans le nœud ou passez-les dans les données."
        )

    async with httpx.AsyncClient(timeout=30) as client:
        r = await client.post(f"{ml_url}/predict", json={"features": features})
        if not r.is_success:
            raise ValueError(f"ML service {r.status_code}: {r.text[:200]}")
        result = r.json()

    return {
        "prediction": result.get("prediction"),
        "probability": result.get("probability"),
        "label": result.get("label"),
        "features_used": len(features),
    }
