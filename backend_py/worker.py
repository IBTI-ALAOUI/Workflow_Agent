"""
FlowForge Worker — picks up runs from Redis queue and executes them.

Start with:
    rq worker flowforge --url $REDIS_URL

Or via Docker Compose (see docker-compose.yml).
"""
import asyncio
import json
import time
import logging
from collections import deque
from datetime import datetime
from typing import Dict, Any, List, Optional

import httpx

# Bootstrap app context
from app.database import SessionLocal
from app import models
from app.security import decrypt
from app.config import get_settings
from app.worker_nodes import execute_node

logger = logging.getLogger("flowforge.worker")
logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")

settings = get_settings()


# ── SSE broadcast helper ──────────────────────────────────────────────────────

def _broadcast(workflow_id: str, event_type: str, data: dict):
    try:
        import requests
        # Use settings.api_url if available, fallback to localhost
        api_base = getattr(settings, 'api_url', None) or "http://localhost:8000"
        requests.post(
            f"{api_base}/api/v1/internal/sse/broadcast",
            json={"workflow_id": workflow_id, "event_type": event_type, "data": data},
            headers={"X-Internal-Key": settings.internal_key},
            timeout=2,
        )
    except Exception:
        pass


def _write_log(db, workflow_id: str, run_id: Optional[str], level: str, message: str, context: dict = None):
    try:
        log = models.Log(
            workflow_id=workflow_id,
            run_id=run_id,
            level=level,
            message=message,
            context=context or {},
        )
        db.add(log)
        db.commit()
        # Broadcast to SSE clients
        _broadcast(workflow_id, "log", {
            "id": log.id,
            "workflow_id": workflow_id,
            "run_id": run_id,
            "level": level,
            "message": message,
            "context": context or {},
            "created_at": datetime.utcnow().isoformat(),
        })
    except Exception as e:
        logger.error(f"Failed to write log: {e}")


# ── Graph helpers ─────────────────────────────────────────────────────────────

def _topological_sort(trigger_node_id: str, edges: List[models.WorkflowEdge]) -> List[str]:
    """BFS from trigger node, returns ordered list of node IDs."""
    result = []
    visited = set()
    queue = deque()

    # Start from nodes connected to trigger
    for e in edges:
        if e.source_node_id == trigger_node_id:
            queue.append(e.target_node_id)

    while queue:
        nid = queue.popleft()
        if nid in visited:
            continue
        visited.add(nid)
        result.append(nid)
        for e in sorted(edges, key=lambda x: x.sort_order):
            if e.source_node_id == nid:
                queue.append(e.target_node_id)

    return result


# ── Main execution ────────────────────────────────────────────────────────────

def execute_run(run_id: str):
    """Entry point called by RQ worker."""
    asyncio.run(_execute_run_async(run_id))


async def _execute_run_async(run_id: str):
    db = SessionLocal()
    try:
        run = db.query(models.Run).filter(models.Run.id == run_id).first()
        if not run:
            logger.error(f"Run {run_id} introuvable")
            return

        wf = db.query(models.Workflow).filter(models.Workflow.id == run.workflow_id).first()
        if not wf:
            logger.error(f"Workflow introuvable pour run {run_id}")
            return

        # Mark running
        run.status = models.RunStatus.running
        run.started_at = datetime.utcnow()
        db.commit()
        _broadcast(wf.id, "run_update", {"id": run_id, "status": "running"})
        _write_log(db, wf.id, run_id, "info", f"Début d'exécution du workflow «{wf.name}»")

        # Load nodes and edges
        nodes: List[models.WorkflowNode] = db.query(models.WorkflowNode).filter(
            models.WorkflowNode.workflow_id == wf.id
        ).all()
        edges: List[models.WorkflowEdge] = db.query(models.WorkflowEdge).filter(
            models.WorkflowEdge.workflow_id == wf.id
        ).all()

        nodes_map = {n.id: n for n in nodes}

        # Find trigger node
        trigger_node_id = run.trigger_node_id
        if not trigger_node_id:
            trigger_node = next((n for n in nodes if n.is_trigger), None)
            if not trigger_node:
                await _finish_run(db, run, wf.id, "failed", "Aucun nœud déclencheur trouvé")
                return
            trigger_node_id = trigger_node.id

        # Topological order
        order = _topological_sort(trigger_node_id, edges)

        if not order:
            await _finish_run(db, run, wf.id, "success")
            _write_log(db, wf.id, run_id, "info", "Aucun nœud d'action — exécution terminée")
            return

        MAX_STEPS = 50
        if len(order) > MAX_STEPS:
            await _finish_run(db, run, wf.id, "failed", f"Trop de nœuds ({len(order)} > {MAX_STEPS})")
            return

        # Execute nodes sequentially
        current_input: Dict[str, Any] = run.trigger_payload or {}
        step_outputs: Dict[str, Dict[str, Any]] = {}
        skipped: set = set()
        has_failure = False

        for node_id in order:
            if node_id in skipped:
                _write_log(db, wf.id, run_id, "info", f"Nœud ignoré (branche skippée)", {"node_id": node_id})
                _create_step(db, run_id, node_id, "skipped")
                continue

            node = nodes_map.get(node_id)
            if not node or not node.enabled:
                skipped.add(node_id)
                continue

            # Determine input: use output of predecessor if available
            incoming = [e for e in edges if e.target_node_id == node_id]
            if incoming:
                available = [e for e in incoming if e.source_node_id in step_outputs]
                if not available:
                    skipped.add(node_id)
                    continue
                if len(available) == 1:
                    current_input = step_outputs[available[0].source_node_id]
                else:
                    merged = {}
                    for e in available:
                        merged.update(step_outputs[e.source_node_id])
                    current_input = merged

            # Load credential
            cred_data = None
            if node.credential_id:
                cred = db.query(models.Credential).filter(
                    models.Credential.id == node.credential_id
                ).first()
                if cred:
                    try:
                        cred_data = json.loads(decrypt(cred.encrypted_data))
                    except Exception as e:
                        logger.warning(f"Failed to decrypt credential: {e}")

            # Create step
            step = _create_step(db, run_id, node_id, "running", input_data=current_input)
            _broadcast(wf.id, "step_update", {"id": step.id, "run_id": run_id, "node_id": node_id, "status": "running"})
            _write_log(db, wf.id, run_id, "info", f"Nœud «{node.name}» démarré", {"node_id": node_id, "type": node.node_type})

            # Execute with retry
            max_attempts = 3
            output = None
            step_error = None
            succeeded = False

            for attempt in range(1, max_attempts + 1):
                try:
                    output = await execute_node(node, current_input, cred_data, db)
                    succeeded = True
                    break
                except Exception as exc:
                    step_error = str(exc)
                    if attempt < max_attempts:
                        _write_log(db, wf.id, run_id, "warn",
                                   f"Tentative {attempt}/{max_attempts} échouée pour «{node.name}»: {step_error}",
                                   {"node_id": node_id})
                        await asyncio.sleep(attempt * 2)

            finished_at = datetime.utcnow()
            duration_ms = int((finished_at - (step.started_at or finished_at)).total_seconds() * 1000)

            if succeeded and output is not None:
                step.status = models.StepStatus.success
                step.output_data = output
                step.finished_at = finished_at
                step.duration_ms = duration_ms
                step.attempt = max_attempts
                db.commit()
                step_outputs[node_id] = output
                _broadcast(wf.id, "step_update", {"id": step.id, "run_id": run_id, "node_id": node_id, "status": "success"})
                _write_log(db, wf.id, run_id, "info", f"Nœud «{node.name}» terminé avec succès", {"duration_ms": duration_ms})

                # Handle condition branching
                if node.node_type == "condition" and output.get("branch"):
                    branch = output["branch"]
                    for e in edges:
                        if e.source_node_id == node_id and e.condition and e.condition != branch:
                            _mark_descendants_skipped(e.target_node_id, edges, skipped)

                current_input = output
            else:
                step.status = models.StepStatus.failed
                step.error_message = step_error
                step.finished_at = finished_at
                step.duration_ms = duration_ms
                step.attempt = max_attempts
                db.commit()
                has_failure = True
                _broadcast(wf.id, "step_update", {"id": step.id, "run_id": run_id, "node_id": node_id, "status": "failed"})
                _write_log(db, wf.id, run_id, "error", f"Nœud «{node.name}» échoué: {step_error}", {"node_id": node_id})
                _mark_descendants_skipped(node_id, edges, skipped)

        # Final status
        final_status = "failed" if has_failure else "success"
        if has_failure and len(skipped) > 0 and len(step_outputs) > 0:
            final_status = "partial"

        await _finish_run(db, run, wf.id, final_status)
        _write_log(db, wf.id, run_id, "info" if final_status == "success" else "error",
                   f"Exécution terminée : {final_status}")

    except Exception as e:
        logger.exception(f"Fatal error executing run {run_id}: {e}")
        try:
            run.status = models.RunStatus.failed
            run.error_message = str(e)
            run.finished_at = datetime.utcnow()
            db.commit()
        except Exception:
            pass
    finally:
        db.close()


def _create_step(db, run_id: str, node_id: str, status: str, input_data: dict = None) -> models.RunStep:
    step = models.RunStep(
        run_id=run_id,
        node_id=node_id,
        status=status,
        input_data=input_data,
        started_at=datetime.utcnow() if status == "running" else None,
        finished_at=datetime.utcnow() if status in ("skipped", "success", "failed") else None,
        duration_ms=0 if status == "skipped" else None,
    )
    db.add(step)
    db.commit()
    db.refresh(step)
    return step


def _mark_descendants_skipped(node_id: str, edges: List[models.WorkflowEdge], skipped: set):
    queue = deque([node_id])
    while queue:
        current = queue.popleft()
        for e in edges:
            if e.source_node_id == current and e.target_node_id not in skipped:
                skipped.add(e.target_node_id)
                queue.append(e.target_node_id)


async def _finish_run(db, run: models.Run, workflow_id: str, status: str, error: str = None):
    finished = datetime.utcnow()
    duration_ms = int((finished - (run.started_at or finished)).total_seconds() * 1000)
    run.status = status
    run.finished_at = finished
    run.duration_ms = duration_ms
    run.error_message = error
    db.commit()
    _broadcast(workflow_id, "run_update", {
        "id": run.id,
        "status": status,
        "finished_at": finished.isoformat(),
        "duration_ms": duration_ms,
    })


# ── Entry point for direct execution (dev/debug) ─────────────────────────────

if __name__ == "__main__":
    import sys
    if len(sys.argv) > 1:
        asyncio.run(_execute_run_async(sys.argv[1]))
    else:
        # Start RQ worker
        from redis import Redis
        from rq import Worker, Queue, Connection

        redis_conn = Redis.from_url(settings.redis_url)
        with Connection(redis_conn):
            w = Worker(["flowforge"])
            w.work()
