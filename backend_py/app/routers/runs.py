from typing import List, Optional
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session, selectinload

from ..database import get_db
from ..deps import get_current_user
from ..schemas import RunOut, RunWithSteps
from .. import models
from ..redis_client import enqueue_run

router = APIRouter(prefix="/workflows/{wf_id}/runs", tags=["runs"])


def _check_wf(wf_id: str, user: models.User, db: Session):
    wf = db.query(models.Workflow).filter(
        models.Workflow.id == wf_id, models.Workflow.user_id == user.id
    ).first()
    if not wf:
        raise HTTPException(404, detail="Workflow introuvable")
    return wf


@router.get("/", response_model=List[RunOut])
def list_runs(
    wf_id: str,
    status: Optional[str] = None,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, le=100),
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    _check_wf(wf_id, current_user, db)
    q = db.query(models.Run).filter(models.Run.workflow_id == wf_id)
    if status:
        q = q.filter(models.Run.status == status)
    return q.order_by(models.Run.created_at.desc()).offset((page - 1) * page_size).limit(page_size).all()


@router.get("/{run_id}", response_model=RunWithSteps)
def get_run(wf_id: str, run_id: str, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    _check_wf(wf_id, current_user, db)
    run = db.query(models.Run).options(
        selectinload(models.Run.steps)
    ).filter(models.Run.id == run_id, models.Run.workflow_id == wf_id).first()
    if not run:
        raise HTTPException(404, detail="Exécution introuvable")
    return run


@router.post("/{run_id}/retry", response_model=RunOut, status_code=201)
def retry_run(wf_id: str, run_id: str, db: Session = Depends(get_db), current_user=Depends(get_current_user)):
    _check_wf(wf_id, current_user, db)
    original = db.query(models.Run).filter(models.Run.id == run_id, models.Run.workflow_id == wf_id).first()
    if not original:
        raise HTTPException(404, detail="Exécution introuvable")
    if original.status not in ("failed", "partial"):
        raise HTTPException(400, detail="Seules les exécutions échouées peuvent être relancées")

    new_run = models.Run(
        workflow_id=wf_id,
        trigger_node_id=original.trigger_node_id,
        status=models.RunStatus.queued,
        trigger_payload=original.trigger_payload,
    )
    db.add(new_run)
    db.commit()
    db.refresh(new_run)

    try:
        enqueue_run(new_run.id)
    except Exception:
        pass

    return new_run
