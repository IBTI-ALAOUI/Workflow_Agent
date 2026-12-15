"""
Server-Sent Events — real-time workflow execution updates.
"""
import asyncio
import json
from fastapi import APIRouter, Query, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session

from ..database import SessionLocal
from ..security import decode_token
from ..redis_client import get_redis
from .. import models

router = APIRouter(prefix="/sse", tags=["sse"])

# In-memory channel: workflow_id → set of asyncio.Queue
_channels: dict[str, set] = {}


def publish_event(workflow_id: str, event_type: str, data: dict):
    """Called by the worker (via internal API) to push SSE events."""
    if workflow_id not in _channels:
        return
    msg = f"event: {event_type}\ndata: {json.dumps(data)}\n\n"
    dead = set()
    for q in list(_channels.get(workflow_id, set())):
        try:
            q.put_nowait(msg)
        except asyncio.QueueFull:
            dead.add(q)
    for q in dead:
        _channels.get(workflow_id, set()).discard(q)


@router.get("/workflows/{workflow_id}/logs")
async def workflow_logs(
    workflow_id: str,
    token: str = Query(...),
):
    payload = decode_token(token)
    if not payload:
        raise HTTPException(401, detail="Token invalide")

    db: Session = SessionLocal()
    try:
        wf = db.query(models.Workflow).filter(
            models.Workflow.id == workflow_id,
            models.Workflow.user_id == payload["sub"],
        ).first()
        if not wf:
            raise HTTPException(404, detail="Workflow introuvable")
    finally:
        db.close()

    q: asyncio.Queue = asyncio.Queue(maxsize=100)
    _channels.setdefault(workflow_id, set()).add(q)

    async def generator():
        yield ":heartbeat\n\n"
        try:
            while True:
                try:
                    msg = await asyncio.wait_for(q.get(), timeout=25)
                    yield msg
                except asyncio.TimeoutError:
                    yield ":heartbeat\n\n"
        finally:
            _channels.get(workflow_id, set()).discard(q)

    return StreamingResponse(
        generator(),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
