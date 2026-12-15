"""
Redis client + RQ queue for dispatching workflow execution tasks.
"""
import redis
from rq import Queue
from .config import get_settings

settings = get_settings()

_redis_conn: redis.Redis = None
_queue: Queue = None


def get_redis() -> redis.Redis:
    global _redis_conn
    if _redis_conn is None:
        _redis_conn = redis.from_url(settings.redis_url, decode_responses=False)
    return _redis_conn


def get_queue() -> Queue:
    global _queue
    if _queue is None:
        _queue = Queue("flowforge", connection=get_redis())
    return _queue


def enqueue_run(run_id: str) -> str:
    """Enqueue a workflow run to be executed by the worker."""
    q = get_queue()
    job = q.enqueue(
        "worker.execute_run",   # worker module function
        run_id,
        job_id=f"run:{run_id}",
        job_timeout=600,        # 10 min max
    )
    return job.id
