"""自动化（定时任务）管理接口。"""

from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from core.database import get_db
from models.scheduled_tasks import ScheduledTasks
from models.task_runs import TaskRuns
from services import automation

router = APIRouter(prefix="/api/v1/automation", tags=["automation"])


class TaskPayload(BaseModel):
    name: str
    instruction: str
    expert_id: Optional[int] = None
    auto_route: bool = True
    schedule_type: str = "daily"
    schedule_time: Optional[str] = "09:00"
    weekdays: list[str] = Field(default_factory=list)
    interval_hours: Optional[int] = None
    enabled: bool = True


class TogglePayload(BaseModel):
    enabled: bool


async def _get_task(db: AsyncSession, task_id: int) -> ScheduledTasks:
    task = await db.get(ScheduledTasks, task_id)
    if task is None:
        raise HTTPException(status_code=404, detail="定时任务不存在")
    return task


@router.get("/tasks")
async def list_tasks(db: AsyncSession = Depends(get_db)):
    tasks = list(await db.scalars(select(ScheduledTasks).order_by(ScheduledTasks.id.desc())))
    await db.commit()
    jobs = await automation.live_jobs() if any(task.job_id for task in tasks) else {}
    return {
        "items": [automation.task_row(task, jobs) for task in tasks],
        "scheduler_available": jobs is not None,
    }


@router.post("/tasks")
async def create_task(body: TaskPayload, db: AsyncSession = Depends(get_db)):
    try:
        task = await automation.create_task(db, body.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return automation.task_row(task, await automation.live_jobs())


@router.put("/tasks/{task_id}")
async def update_task(task_id: int, body: TaskPayload, db: AsyncSession = Depends(get_db)):
    task = await _get_task(db, task_id)
    try:
        task = await automation.update_task(db, task, body.model_dump())
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return automation.task_row(task, await automation.live_jobs())


@router.post("/tasks/{task_id}/toggle")
async def toggle_task(task_id: int, body: TogglePayload, db: AsyncSession = Depends(get_db)):
    task = await automation.set_enabled(db, await _get_task(db, task_id), body.enabled)
    return automation.task_row(task, await automation.live_jobs())


@router.delete("/tasks/{task_id}")
async def delete_task(task_id: int, db: AsyncSession = Depends(get_db)):
    await automation.delete_task(db, await _get_task(db, task_id))
    return {"ok": True}


@router.post("/tasks/{task_id}/run")
async def run_task_now(task_id: int, db: AsyncSession = Depends(get_db)):
    task = await _get_task(db, task_id)
    run = await automation.start_run(db, task, "manual")
    return automation.run_row(run)


@router.get("/runs")
async def list_runs(task_id: Optional[int] = None, limit: int = 50, db: AsyncSession = Depends(get_db)):
    query = select(TaskRuns).order_by(TaskRuns.id.desc()).limit(max(1, min(limit, 200)))
    count_query = select(func.count()).select_from(TaskRuns)
    if task_id is not None:
        query = query.where(TaskRuns.task_id == task_id)
        count_query = count_query.where(TaskRuns.task_id == task_id)
    runs = list(await db.scalars(query))
    total = int(await db.scalar(count_query) or 0)
    return {"items": [automation.run_row(run) for run in runs], "total": total}
