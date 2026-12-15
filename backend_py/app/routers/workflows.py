"""
Workflows CRUD + graph save + activate/pause/trigger.
"""
import uuid
from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, selectinload

from ..database import get_db
from ..deps import get_current_user
from ..schemas import (
    WorkflowCreate, WorkflowUpdate, WorkflowOut, WorkflowWithDetails,
    SaveGraphRequest, NodeOut, EdgeOut,
)
from .. import models
from ..redis_client import enqueue_run

router = APIRouter(prefix="/workflows", tags=["workflows"])


def _check_owner(wf_id: str, user: models.User, db: Session) -> models.Workflow:
    wf = db.query(models.Workflow).filter(
        models.Workflow.id == wf_id,
        models.Workflow.user_id == user.id,
    ).first()
    if not wf:
        raise HTTPException(404, detail="Workflow introuvable")
    return wf


@router.get("/", response_model=List[WorkflowOut])
def list_workflows(
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    return db.query(models.Workflow).filter(
        models.Workflow.user_id == current_user.id
    ).order_by(models.Workflow.updated_at.desc()).all()


@router.post("/", response_model=WorkflowOut, status_code=201)
def create_workflow(
    body: WorkflowCreate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    wf = models.Workflow(user_id=current_user.id, **body.model_dump())
    db.add(wf)
    db.commit()
    db.refresh(wf)
    return wf


@router.get("/{wf_id}", response_model=WorkflowWithDetails)
def get_workflow(
    wf_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    wf = db.query(models.Workflow).options(
        selectinload(models.Workflow.nodes),
        selectinload(models.Workflow.edges),
    ).filter(
        models.Workflow.id == wf_id,
        models.Workflow.user_id == current_user.id,
    ).first()
    if not wf:
        raise HTTPException(404, detail="Workflow introuvable")
    return wf


@router.patch("/{wf_id}", response_model=WorkflowOut)
def update_workflow(
    wf_id: str,
    body: WorkflowUpdate,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    wf = _check_owner(wf_id, current_user, db)
    for k, v in body.model_dump(exclude_none=True).items():
        setattr(wf, k, v)
    db.commit()
    db.refresh(wf)
    return wf


@router.delete("/{wf_id}", status_code=204)
def delete_workflow(
    wf_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    wf = _check_owner(wf_id, current_user, db)
    db.delete(wf)
    db.commit()


@router.post("/{wf_id}/activate", response_model=WorkflowOut)
def activate(
    wf_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    wf = _check_owner(wf_id, current_user, db)
    wf.status = models.WorkflowStatus.active
    db.commit()
    db.refresh(wf)
    return wf


@router.post("/{wf_id}/pause", response_model=WorkflowOut)
def pause(
    wf_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    wf = _check_owner(wf_id, current_user, db)
    wf.status = models.WorkflowStatus.paused
    db.commit()
    db.refresh(wf)
    return wf


@router.post("/{wf_id}/trigger")
def manual_trigger(
    wf_id: str,
    body: Optional[dict] = None,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    wf = db.query(models.Workflow).options(
        selectinload(models.Workflow.nodes)
    ).filter(
        models.Workflow.id == wf_id,
        models.Workflow.user_id == current_user.id,
    ).first()
    if not wf:
        raise HTTPException(404, detail="Workflow introuvable")
    if wf.status != models.WorkflowStatus.active:
        raise HTTPException(400, detail="Le workflow doit être actif pour être déclenché")

    trigger_node = next((n for n in wf.nodes if n.is_trigger), None)
    if not trigger_node:
        raise HTTPException(400, detail="Aucun nœud déclencheur dans ce workflow")

    payload = body or {"manual": True, "text": "Lancement manuel"}
    run = models.Run(
        workflow_id=wf_id,
        trigger_node_id=trigger_node.id,
        status=models.RunStatus.queued,
        trigger_payload=payload,
    )
    db.add(run)
    db.commit()
    db.refresh(run)

    from datetime import datetime
    wf.last_run_at = datetime.utcnow()
    db.commit()

    try:
        enqueue_run(run.id)
    except Exception:
        pass  # Worker will pick it up by polling

    return {"run_id": run.id, "message": "Exécution démarrée"}


@router.post("/import", response_model=WorkflowOut, status_code=201)
def import_workflow(
    body: dict,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Import a workflow from a JSON export."""
    name = body.get("name", "Workflow importé")
    description = body.get("description")
    nodes_data = body.get("nodes", [])
    edges_data = body.get("edges", [])

    wf = models.Workflow(
        user_id=current_user.id,
        name=f"{name} (copie)",
        description=description,
    )
    db.add(wf)
    db.flush()

    id_map: dict = {}
    for n in nodes_data:
        new_id = str(uuid.uuid4())
        id_map[n.get("id", new_id)] = new_id
        node = models.WorkflowNode(
            id=new_id,
            workflow_id=wf.id,
            name=n.get("name", "Nœud"),
            node_type=n.get("node_type", "manual"),
            config=n.get("config", {}),
            is_trigger=n.get("is_trigger", False),
            enabled=n.get("enabled", True),
            position_x=n.get("position_x", 100.0),
            position_y=n.get("position_y", 100.0),
            poll_interval_seconds=n.get("poll_interval_seconds", 60),
        )
        db.add(node)
    db.flush()

    for e in edges_data:
        src = id_map.get(e.get("source_node_id", ""), e.get("source_node_id", ""))
        tgt = id_map.get(e.get("target_node_id", ""), e.get("target_node_id", ""))
        if src and tgt:
            db.add(models.WorkflowEdge(
                workflow_id=wf.id,
                source_node_id=src,
                target_node_id=tgt,
                condition=e.get("condition"),
                sort_order=e.get("sort_order", 0),
            ))

    db.commit()
    db.refresh(wf)
    return wf


@router.post("/{wf_id}/duplicate", response_model=WorkflowOut, status_code=201)
def duplicate_workflow(
    wf_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Duplicate a workflow with all its nodes and edges."""
    wf = db.query(models.Workflow).options(
        selectinload(models.Workflow.nodes),
        selectinload(models.Workflow.edges),
    ).filter(
        models.Workflow.id == wf_id,
        models.Workflow.user_id == current_user.id,
    ).first()
    if not wf:
        raise HTTPException(404, detail="Workflow introuvable")

    new_wf = models.Workflow(
        user_id=current_user.id,
        name=f"{wf.name} (copie)",
        description=wf.description,
        status=models.WorkflowStatus.draft,
    )
    db.add(new_wf)
    db.flush()

    id_map: dict = {}
    for n in wf.nodes:
        new_id = str(uuid.uuid4())
        id_map[n.id] = new_id
        db.add(models.WorkflowNode(
            id=new_id,
            workflow_id=new_wf.id,
            name=n.name,
            node_type=n.node_type,
            config=n.config,
            is_trigger=n.is_trigger,
            enabled=n.enabled,
            position_x=n.position_x,
            position_y=n.position_y,
            poll_interval_seconds=n.poll_interval_seconds,
        ))
    db.flush()

    for e in wf.edges:
        src = id_map.get(e.source_node_id)
        tgt = id_map.get(e.target_node_id)
        if src and tgt:
            db.add(models.WorkflowEdge(
                workflow_id=new_wf.id,
                source_node_id=src,
                target_node_id=tgt,
                condition=e.condition,
                sort_order=e.sort_order,
            ))

    db.commit()
    db.refresh(new_wf)
    return new_wf


@router.get("/{wf_id}/export")
def export_workflow(
    wf_id: str,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Export a workflow as JSON."""
    from fastapi.responses import JSONResponse
    wf = db.query(models.Workflow).options(
        selectinload(models.Workflow.nodes),
        selectinload(models.Workflow.edges),
    ).filter(
        models.Workflow.id == wf_id,
        models.Workflow.user_id == current_user.id,
    ).first()
    if not wf:
        raise HTTPException(404, detail="Workflow introuvable")

    data = {
        "name": wf.name,
        "description": wf.description,
        "nodes": [
            {
                "id": n.id, "name": n.name, "node_type": n.node_type,
                "config": n.config, "is_trigger": n.is_trigger,
                "enabled": n.enabled, "position_x": n.position_x,
                "position_y": n.position_y, "poll_interval_seconds": n.poll_interval_seconds,
            }
            for n in wf.nodes
        ],
        "edges": [
            {
                "source_node_id": e.source_node_id, "target_node_id": e.target_node_id,
                "condition": e.condition, "sort_order": e.sort_order,
            }
            for e in wf.edges
        ],
    }
    return JSONResponse(content=data, headers={
        "Content-Disposition": f'attachment; filename="{wf.name}.workflow.json"'
    })


@router.put("/{wf_id}/graph", response_model=WorkflowWithDetails)
def save_graph(
    wf_id: str,
    body: SaveGraphRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(get_current_user),
):
    """Atomic graph save — replace all nodes and edges."""
    wf = _check_owner(wf_id, current_user, db)

    # Delete existing
    db.query(models.WorkflowEdge).filter(models.WorkflowEdge.workflow_id == wf_id).delete()
    db.query(models.WorkflowNode).filter(models.WorkflowNode.workflow_id == wf_id).delete()
    db.flush()

    # Create nodes, keep ID mapping for edges
    id_map: dict[str, str] = {}
    for n in body.nodes:
        real_id = str(uuid.uuid4())
        if n.id:
            id_map[n.id] = real_id
        else:
            id_map[f"new_{body.nodes.index(n)}"] = real_id

        node = models.WorkflowNode(
            id=real_id,
            workflow_id=wf_id,
            name=n.name,
            node_type=n.node_type,
            config=n.config,
            credential_id=n.credential_id,
            is_trigger=n.is_trigger,
            enabled=n.enabled,
            position_x=n.position_x,
            position_y=n.position_y,
            poll_interval_seconds=n.poll_interval_seconds,
        )
        db.add(node)

    db.flush()

    # Create edges with resolved IDs
    for e in body.edges:
        src = id_map.get(e.source_node_id, e.source_node_id)
        tgt = id_map.get(e.target_node_id, e.target_node_id)
        edge = models.WorkflowEdge(
            workflow_id=wf_id,
            source_node_id=src,
            target_node_id=tgt,
            condition=e.condition,
            sort_order=e.sort_order,
        )
        db.add(edge)

    db.commit()

    # Reload with relations
    db.expire(wf)
    return db.query(models.Workflow).options(
        selectinload(models.Workflow.nodes),
        selectinload(models.Workflow.edges),
    ).filter(models.Workflow.id == wf_id).first()
