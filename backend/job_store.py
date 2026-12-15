"""
ClipOwn PDF Converter — Ephemeral Job Store & Rate Limiter
Stores temporary conversion jobs in isolated /tmp directories with automatic TTL cleanup.
"""

import os
import shutil
import tempfile
import time
import uuid
from typing import Any, Dict, List, Optional

JOB_TTL_SECONDS = int(os.environ.get("PDF_JOB_TTL_SECONDS", "1800"))
BASE_TEMP_DIR = os.environ.get("PDF_TEMP_DIR") or os.path.join(tempfile.gettempdir(), "clipown_pdf_jobs")

_jobs: Dict[str, Dict[str, Any]] = {}
_rate_buckets: Dict[str, List[float]] = {}


def ensure_job_dir(job_id: str) -> str:
    os.makedirs(BASE_TEMP_DIR, exist_ok=True)
    job_dir = os.path.join(BASE_TEMP_DIR, job_id)
    os.makedirs(job_dir, exist_ok=True)
    return job_dir


def cleanup_expired_jobs() -> None:
    now = time.time()
    expired = [jid for jid, info in _jobs.items() if now - info.get("created_at", now) > JOB_TTL_SECONDS]
    for jid in expired:
        delete_job(jid)


def create_job(conversion_type: str) -> Dict[str, Any]:
    cleanup_expired_jobs()
    job_id = uuid.uuid4().hex[:16]
    job_dir = ensure_job_dir(job_id)
    job = {
        "job_id": job_id,
        "conversion_type": conversion_type,
        "status": "queued",
        "progress": 5,
        "stage": "Files received",
        "job_dir": job_dir,
        "output_path": None,
        "output_filename": None,
        "output_size": 0,
        "media_type": "application/octet-stream",
        "stats": None,
        "error": None,
        "created_at": time.time(),
    }
    _jobs[job_id] = job
    return job


def update_job(job_id: str, **kwargs: Any) -> Optional[Dict[str, Any]]:
    job = _jobs.get(job_id)
    if not job:
        return None
    job.update(kwargs)
    return job


def get_job(job_id: str) -> Optional[Dict[str, Any]]:
    cleanup_expired_jobs()
    return _jobs.get(job_id)


def delete_job(job_id: str) -> bool:
    job = _jobs.pop(job_id, None)
    if job and job.get("job_dir") and os.path.isdir(job["job_dir"]):
        shutil.rmtree(job["job_dir"], ignore_errors=True)
    return job is not None


def check_rate_limit(client_ip: str, max_requests: int = 30, window_seconds: int = 60) -> bool:
    now = time.time()
    bucket = _rate_buckets.setdefault(client_ip or "unknown", [])
    bucket[:] = [ts for ts in bucket if now - ts < window_seconds]
    if len(bucket) >= max_requests:
        return False
    bucket.append(now)
    return True
