"""
Internal routes — called by the worker to broadcast SSE events.
Protected by X-Internal-Key header.
"""
from fastapi import APIRouter, Header, HTTPException, Depends
from .sse import publish_event
from ..config import get_settings

router = APIRouter(prefix="/internal", tags=["internal"])
settings = get_settings()


def _check_key(x_internal_key: str = Header(None)):
    if x_internal_key != settings.internal_key:
        raise HTTPException(403, detail="Clé interne invalide")


@router.post("/sse/broadcast")
def broadcast(body: dict, _: None = Depends(_check_key)):
    workflow_id = body.get("workflow_id")
    event_type = body.get("event_type", "log")
    data = body.get("data", {})
    if not workflow_id:
        raise HTTPException(400, detail="workflow_id requis")
    publish_event(workflow_id, event_type, data)
    return {"ok": True}
