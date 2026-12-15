from datetime import datetime, timedelta
from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from ..database import get_db
from ..deps import get_current_user
from ..schemas import WorkflowStats, RunsPerDay, NodeStat
from .. import models

router = APIRouter(prefix="/workflows/{wf_id}/monitoring", tags=["monitoring"])


@router.get("/stats", response_model=WorkflowStats)
def stats(
    wf_id: str,
    period: str = Query("7d", regex="^(24h|7d|30d)$"),
    db: Session = Depends(get_db),
    current_user=Depends(get_current_user),
):
    wf = db.query(models.Workflow).filter(
        models.Workflow.id == wf_id, models.Workflow.user_id == current_user.id
    ).first()
    if not wf:
        raise HTTPException(404, detail="Workflow introuvable")

    days_map = {"24h": 1, "7d": 7, "30d": 30}
    days = days_map[period]
    since = datetime.utcnow() - timedelta(days=days)

    runs = db.query(models.Run).filter(
        models.Run.workflow_id == wf_id,
        models.Run.created_at >= since,
    ).all()

    total = len(runs)
    success = sum(1 for r in runs if r.status == "success")
    failed = sum(1 for r in runs if r.status in ("failed", "partial"))
    avg_ms = int(sum(r.duration_ms or 0 for r in runs) / total) if total else 0
    rate = int(success / total * 100) if total else 0

    # Runs per day
    rpd: dict = {}
    for i in range(days):
        d = (since + timedelta(days=i)).strftime("%Y-%m-%d")
        rpd[d] = {"success": 0, "failed": 0}
    for r in runs:
        k = r.created_at.strftime("%Y-%m-%d")
        if k in rpd:
            if r.status == "success":
                rpd[k]["success"] += 1
            elif r.status in ("failed", "partial"):
                rpd[k]["failed"] += 1

    runs_per_day = [RunsPerDay(date=k, **v) for k, v in sorted(rpd.items())]

    # Node stats
    run_ids = [r.id for r in runs]
    steps = db.query(models.RunStep).filter(models.RunStep.run_id.in_(run_ids)).all() if run_ids else []

    node_map: dict = {}
    for s in steps:
        if not s.node_id:
            continue
        entry = node_map.setdefault(s.node_id, {"name": "", "total": 0, "failed": 0, "ms": 0})
        entry["total"] += 1
        if s.status == "failed":
            entry["failed"] += 1
        entry["ms"] += s.duration_ms or 0

    # Resolve node names
    node_ids = list(node_map.keys())
    if node_ids:
        nodes = db.query(models.WorkflowNode).filter(models.WorkflowNode.id.in_(node_ids)).all()
        for n in nodes:
            if n.id in node_map:
                node_map[n.id]["name"] = n.name

    node_stats = [
        NodeStat(
            node_id=nid,
            node_name=v["name"] or nid[:8],
            total_calls=v["total"],
            failed_calls=v["failed"],
            avg_duration_ms=int(v["ms"] / v["total"]) if v["total"] else 0,
        )
        for nid, v in node_map.items()
    ]

    return WorkflowStats(
        period=period,
        total_runs=total,
        success_runs=success,
        failed_runs=failed,
        success_rate=rate,
        avg_duration_ms=avg_ms,
        runs_per_day=runs_per_day,
        node_stats=node_stats,
    )
