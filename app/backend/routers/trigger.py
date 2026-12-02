"""Gateway trigger callback: runs the scheduled task named in the job payload."""

from __future__ import annotations

import hmac

from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.ext.asyncio import AsyncSession

from core.database import get_db
from services import automation

router = APIRouter(prefix="/api/v1/trigger", tags=["trigger"])


@router.post("/callback")
async def trigger_callback(request: Request, db: AsyncSession = Depends(get_db)):
    body = await request.json()
    payload = body.get("payload") or {}
    task = await automation.task_by_uid(db, payload.get("task_id"))
    expected = task.callback_token if task else None
    token = payload.get("token")
    if not expected or not isinstance(token, str) or not token:
        raise HTTPException(status_code=401, detail="invalid callback")
    if not hmac.compare_digest(automation.hash_token(token).encode(), expected.encode()):
        raise HTTPException(status_code=401, detail="invalid callback")
    if not task.enabled:
        return {"ok": True, "skipped": "disabled"}

    run_key = f"{body.get('job_id')}-{body.get('scheduled_at')}"
    if await automation.run_exists(db, run_key):
        return {"ok": True, "skipped": "duplicate"}
    run = await automation.start_run(db, task, "schedule", run_key)
    return {"ok": True, "run_id": run.id}
