"""
Node CRUD + test endpoint.
"""
from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..schemas import NodeCreate, NodeUpdate, NodeOut
from .. import models

router = APIRouter(prefix="/workflows/{wf_id}/nodes", tags=["nodes"])


def _check_wf(wf_id: str, user: models.User, db: Session) -> models.Workflow:
    wf = db.query(models.Workflow).filter(
        models.Workflow.id == wf_id,
        models.Workflow.user_id == user.id,
    ).first()
    if not wf:
        raise HTTPException(404, detail="Workflow introuvable")
    return wf


@router.get("/", response_model=List[NodeOut])
def list_nodes(wf_id: str, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    _check_wf(wf_id, current_user, db)
    return db.query(models.WorkflowNode).filter(models.WorkflowNode.workflow_id == wf_id).all()


@router.post("/", response_model=NodeOut, status_code=201)
def create_node(wf_id: str, body: NodeCreate, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    _check_wf(wf_id, current_user, db)
    node = models.WorkflowNode(workflow_id=wf_id, **body.model_dump())
    db.add(node)
    db.commit()
    db.refresh(node)
    return node


@router.patch("/{node_id}", response_model=NodeOut)
def update_node(wf_id: str, node_id: str, body: NodeUpdate, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    _check_wf(wf_id, current_user, db)
    node = db.query(models.WorkflowNode).filter(
        models.WorkflowNode.id == node_id,
        models.WorkflowNode.workflow_id == wf_id,
    ).first()
    if not node:
        raise HTTPException(404, detail="Nœud introuvable")
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(node, k, v)
    db.commit()
    db.refresh(node)
    return node


@router.delete("/{node_id}", status_code=204)
def delete_node(wf_id: str, node_id: str, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    _check_wf(wf_id, current_user, db)
    node = db.query(models.WorkflowNode).filter(
        models.WorkflowNode.id == node_id,
        models.WorkflowNode.workflow_id == wf_id,
    ).first()
    if not node:
        raise HTTPException(404, detail="Nœud introuvable")
    db.delete(node)
    db.commit()


@router.post("/{node_id}/test")
async def test_node(
    wf_id: str,
    node_id: str,
    body: dict = None,
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    """Quick test run of a single node."""
    _check_wf(wf_id, current_user, db)
    node = db.query(models.WorkflowNode).filter(
        models.WorkflowNode.id == node_id,
        models.WorkflowNode.workflow_id == wf_id,
    ).first()
    if not node:
        raise HTTPException(404, detail="Nœud introuvable")

    test_input = (body or {}).get("input", {"text": "Test FlowForge"})

    try:
        from ..worker_nodes import execute_node
        cred_data = None
        if node.credential_id:
            cred = db.query(models.Credential).filter(models.Credential.id == node.credential_id).first()
            if cred:
                from ..security import decrypt
                import json
                cred_data = json.loads(decrypt(cred.encrypted_data))
        result = await execute_node(node, test_input, cred_data, db)
        return {"success": True, "output": result, "message": "Test réussi"}
    except Exception as e:
        return {"success": False, "output": None, "message": str(e)}
