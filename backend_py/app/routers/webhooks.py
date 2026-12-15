"""
Public webhook endpoint — no auth required, secret-protected.
"""
import time
from fastapi import APIRouter, HTTPException, Request
from sqlalchemy.orm import Session
from ..database import SessionLocal
from .. import models
from ..redis_client import enqueue_run

router = APIRouter(prefix="/webhooks", tags=["webhooks"])


@router.post("/{node_id}")
async def receive_webhook(node_id: str, request: Request, secret: str = None):
    db: Session = SessionLocal()
    try:
        node = db.query(models.WorkflowNode).filter(
            models.WorkflowNode.id == node_id,
            models.WorkflowNode.node_type == "webhook",
            models.WorkflowNode.enabled == True,
        ).first()

        if not node:
            raise HTTPException(404, detail="Webhook introuvable")

        cfg = node.config or {}
        if cfg.get("secret") and cfg["secret"] != secret:
            raise HTTPException(401, detail="Secret invalide")

        wf = db.query(models.Workflow).filter(models.Workflow.id == node.workflow_id).first()
        if not wf or wf.status != models.WorkflowStatus.active:
            return {"accepted": False, "reason": "Workflow inactif"}

        payload = await request.json() if request.headers.get("content-type", "").startswith("application/json") else {}

        external_id = f"webhook_{node_id}_{int(time.time() * 1000)}"

        run = models.Run(
            workflow_id=wf.id,
            trigger_node_id=node.id,
            status=models.RunStatus.queued,
            trigger_payload=payload,
        )
        db.add(run)
        db.commit()
        db.refresh(run)

        try:
            enqueue_run(run.id)
        except Exception:
            pass

        return {"accepted": True, "run_id": run.id}
    finally:
        db.close()
