from typing import List
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..schemas import EdgeCreate, EdgeOut
from .. import models

router = APIRouter(prefix="/workflows/{wf_id}/edges", tags=["edges"])


def _check_wf(wf_id: str, user: models.User, db: Session) -> models.Workflow:
    wf = db.query(models.Workflow).filter(
        models.Workflow.id == wf_id, models.Workflow.user_id == user.id
    ).first()
    if not wf:
        raise HTTPException(404, detail="Workflow introuvable")
    return wf


def _would_create_cycle(edges: list, new_src: str, new_tgt: str) -> bool:
    """DFS cycle detection."""
    graph: dict = {}
    for e in edges:
        graph.setdefault(e.source_node_id, []).append(e.target_node_id)
    graph.setdefault(new_src, []).append(new_tgt)

    visited = set()
    stack = [new_tgt]
    while stack:
        node = stack.pop()
        if node == new_src:
            return True
        if node in visited:
            continue
        visited.add(node)
        stack.extend(graph.get(node, []))
    return False


@router.get("/", response_model=List[EdgeOut])
def list_edges(wf_id: str, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    _check_wf(wf_id, current_user, db)
    return db.query(models.WorkflowEdge).filter(models.WorkflowEdge.workflow_id == wf_id).all()


@router.post("/", response_model=EdgeOut, status_code=201)
def create_edge(wf_id: str, body: EdgeCreate, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    _check_wf(wf_id, current_user, db)
    existing = db.query(models.WorkflowEdge).filter(models.WorkflowEdge.workflow_id == wf_id).all()
    if _would_create_cycle(existing, body.source_node_id, body.target_node_id):
        raise HTTPException(400, detail="Ce lien créerait un cycle dans le graphe")
    edge = models.WorkflowEdge(workflow_id=wf_id, **body.model_dump())
    db.add(edge)
    db.commit()
    db.refresh(edge)
    return edge


@router.delete("/{edge_id}", status_code=204)
def delete_edge(wf_id: str, edge_id: str, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    _check_wf(wf_id, current_user, db)
    edge = db.query(models.WorkflowEdge).filter(
        models.WorkflowEdge.id == edge_id, models.WorkflowEdge.workflow_id == wf_id
    ).first()
    if not edge:
        raise HTTPException(404, detail="Lien introuvable")
    db.delete(edge)
    db.commit()
