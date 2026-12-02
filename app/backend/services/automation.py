"""Scheduled agent tasks (自动化).

A task stores an instruction and a schedule. The schedule is registered as a
gateway trigger job that calls back ``/api/v1/trigger/callback``; each run
executes one real agent turn (route -> retrieve -> generate -> archive) and is
recorded in ``task_runs``.

The callback token is generated here, sent only inside the gateway job payload,
and stored on the record as a SHA-256 digest, so the generic entity endpoints
never expose a usable token.
"""

from __future__ import annotations

import asyncio
import hashlib
import logging
import re
import secrets
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.database import db_manager
from models.scheduled_tasks import ScheduledTasks
from models.task_runs import TaskRuns
from services import agent_platform as platform
from services.gateway import GatewayError, call_gateway

logger = logging.getLogger(__name__)

CALLBACK_ROUTE = "/api/v1/trigger/callback"
DEFAULT_TIMEZONE = "Asia/Shanghai"
SCHEDULE_TYPES = ("daily", "weekly", "hourly")
WEEKDAY_NAMES = {"1": "一", "2": "二", "3": "三", "4": "四", "5": "五", "6": "六", "0": "日"}
STALE_RUN_AFTER = timedelta(minutes=15)

_background_runs: set[asyncio.Task] = set()


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def hash_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# ---------------------------------------------------------------------------
# Schedule helpers
# ---------------------------------------------------------------------------


def _parse_time(value: str | None) -> tuple[int, int]:
    match = re.fullmatch(r"(\d{1,2}):(\d{2})", (value or "").strip())
    if not match:
        raise ValueError("请填写执行时间，格式为 HH:MM")
    hour, minute = int(match.group(1)), int(match.group(2))
    if hour > 23 or minute > 59:
        raise ValueError("执行时间超出范围")
    return hour, minute


def normalize_weekdays(value: str | list[str] | None) -> list[str]:
    raw = value.split(",") if isinstance(value, str) else (value or [])
    days = {str(item).strip() for item in raw if str(item).strip() in WEEKDAY_NAMES}
    return sorted(days, key=lambda day: (int(day) + 6) % 7)


def build_cron(schedule_type: str, schedule_time: str | None, weekdays: list[str], interval_hours: int | None) -> str:
    if schedule_type == "hourly":
        hours = int(interval_hours or 1)
        if hours < 1 or hours > 23:
            raise ValueError("间隔小时数需在 1–23 之间")
        return "0 * * * *" if hours == 1 else f"0 */{hours} * * *"
    hour, minute = _parse_time(schedule_time)
    if schedule_type == "daily":
        return f"{minute} {hour} * * *"
    if schedule_type == "weekly":
        if not weekdays:
            raise ValueError("按周执行至少选择一天")
        return f"{minute} {hour} * * {','.join(weekdays)}"
    raise ValueError("不支持的执行周期")


def schedule_label(task: ScheduledTasks) -> str:
    if task.schedule_type == "hourly":
        hours = task.interval_hours or 1
        return "每 1 小时" if hours == 1 else f"每 {hours} 小时"
    if task.schedule_type == "weekly":
        days = normalize_weekdays(task.weekdays)
        return f"每周{'、'.join(WEEKDAY_NAMES[day] for day in days)} {task.schedule_time}"
    return f"每天 {task.schedule_time}"


def _schedule_payload(task: ScheduledTasks) -> dict[str, Any]:
    return {"type": "cron", "value": task.cron, "timezone": task.timezone or DEFAULT_TIMEZONE}


# ---------------------------------------------------------------------------
# Serialization
# ---------------------------------------------------------------------------


def _job_state(task: ScheduledTasks, jobs: dict[str, dict] | None) -> dict[str, Any]:
    if not task.job_id:
        return {"state": "unscheduled", "next_run_at": None}
    if jobs is None:
        return {"state": "unknown", "next_run_at": None}
    job = jobs.get(task.job_id)
    if job is None:
        return {"state": "removed", "next_run_at": None}
    return {"state": job.get("status") or "unknown", "next_run_at": job.get("next_run_at")}


def task_row(task: ScheduledTasks, jobs: dict[str, dict] | None) -> dict[str, Any]:
    return {
        "id": task.id,
        "name": task.name,
        "instruction": task.instruction,
        "expert_id": task.expert_id,
        "auto_route": task.auto_route if task.auto_route is not None else True,
        "schedule_type": task.schedule_type,
        "schedule_time": task.schedule_time,
        "weekdays": normalize_weekdays(task.weekdays),
        "interval_hours": task.interval_hours,
        "cron": task.cron,
        "timezone": task.timezone or DEFAULT_TIMEZONE,
        "schedule_label": schedule_label(task),
        "enabled": bool(task.enabled),
        "schedule_error": task.schedule_error,
        "last_run_at": task.last_run_at,
        "last_run_status": task.last_run_status,
        "job": _job_state(task, jobs),
        "created_at": platform.to_iso(task.created_at),
    }


def run_row(run: TaskRuns) -> dict[str, Any]:
    status = run.status
    if status == "running" and run.started_at:
        try:
            if datetime.now(timezone.utc) - datetime.fromisoformat(run.started_at) > STALE_RUN_AFTER:
                status = "timeout"
        except ValueError:
            pass
    return {
        "id": run.id,
        "task_id": run.task_id,
        "task_name": run.task_name,
        "trigger": run.trigger,
        "status": status,
        "session_id": run.session_id,
        "deliverable_id": run.deliverable_id,
        "expert_name": run.expert_name,
        "summary": run.summary,
        "error": run.error,
        "started_at": run.started_at,
        "finished_at": run.finished_at,
        "duration_ms": run.duration_ms,
    }


# ---------------------------------------------------------------------------
# Gateway job lifecycle
# ---------------------------------------------------------------------------


async def live_jobs() -> dict[str, dict] | None:
    """job_id -> job for all of this app's jobs, or None when the gateway is unavailable."""
    jobs: dict[str, dict] = {}
    page = 1
    try:
        while True:
            result = await call_gateway("trigger.list_jobs", {"page": page, "page_size": 200})
            jobs.update({str(job["job_id"]): job for job in result.get("data_list", [])})
            if not result.get("has_more"):
                return jobs
            page += 1
    except GatewayError as error:
        logger.warning("listing trigger jobs failed: %s", error)
        return None


def _gateway_message(error: GatewayError) -> str:
    if not error.code:
        return "调度服务暂不可用，配置已保存，可稍后重新启用"
    return f"调度注册失败（{error.code}），请稍后重试"


async def _create_job(task: ScheduledTasks, token: str) -> str:
    name = f"zhipin-task-{task.uid}"
    spec = {
        "schedule": _schedule_payload(task),
        "action": {"type": "function", "name": "run_task", "route": CALLBACK_ROUTE},
        "payload": {"task_id": task.uid, "token": token},
    }
    try:
        job = await call_gateway("trigger.create_job", {"name": name, **spec})
        return str(job["job_id"])
    except GatewayError as error:
        if "409" not in str(error) and "exist" not in str(error).lower():
            raise
        result = await call_gateway("trigger.list_jobs", {"name": name, "page": 1, "page_size": 50})
        match = next((job for job in result.get("data_list", []) if job.get("name") == name), None)
        if match is None:
            raise
        await call_gateway("trigger.update_job", {"job_id": match["job_id"], **spec})
        return str(match["job_id"])


async def sync_job(db: AsyncSession, task_id: int) -> ScheduledTasks:
    """Bring the gateway job in line with the saved record. Gateway failures are stored, never raised."""
    task = await db.get(ScheduledTasks, task_id)
    await db.commit()  # no transaction stays open across gateway calls
    job_id, token_hash, error = task.job_id, task.callback_token, None
    try:
        if job_id:
            try:
                await call_gateway("trigger.update_job", {"job_id": job_id, "schedule": _schedule_payload(task)})
                await call_gateway("trigger.enable_job" if task.enabled else "trigger.disable_job", {"job_id": job_id})
            except GatewayError as gateway_error:
                if "not found" not in str(gateway_error).lower():
                    raise
                job_id = None  # removed outside the app; this explicit save re-registers it
        if not job_id and task.enabled:
            token = secrets.token_urlsafe(24)
            job_id = await _create_job(task, token)
            token_hash = hash_token(token)
    except GatewayError as gateway_error:
        logger.warning("trigger sync failed for task %s: %s", task_id, gateway_error)
        error = _gateway_message(gateway_error)

    task = await db.get(ScheduledTasks, task_id)
    task.job_id = job_id
    task.callback_token = token_hash if job_id else None
    task.schedule_error = error
    await db.commit()
    await db.refresh(task)
    return task


async def remove_job(job_id: str | None) -> None:
    if not job_id:
        return
    try:
        await call_gateway("trigger.delete_job", {"job_id": job_id})
    except GatewayError as error:
        if "not found" not in str(error).lower():
            logger.warning("deleting trigger job %s failed: %s", job_id, error)


# ---------------------------------------------------------------------------
# CRUD
# ---------------------------------------------------------------------------


def apply_fields(task: ScheduledTasks, data: dict[str, Any]) -> None:
    name = (data.get("name") or "").strip()
    instruction = (data.get("instruction") or "").strip()
    if not name:
        raise ValueError("请填写任务名称")
    if not instruction:
        raise ValueError("请填写执行指令")
    schedule_type = data.get("schedule_type") or "daily"
    if schedule_type not in SCHEDULE_TYPES:
        raise ValueError("不支持的执行周期")
    weekdays = normalize_weekdays(data.get("weekdays"))
    interval = data.get("interval_hours")
    cron = build_cron(schedule_type, data.get("schedule_time"), weekdays, interval)

    task.name = name[:80]
    task.instruction = instruction
    task.expert_id = data.get("expert_id")
    task.auto_route = bool(data.get("auto_route", True)) or not data.get("expert_id")
    task.schedule_type = schedule_type
    task.schedule_time = None if schedule_type == "hourly" else data.get("schedule_time")
    task.weekdays = ",".join(weekdays) if schedule_type == "weekly" else None
    task.interval_hours = int(interval or 1) if schedule_type == "hourly" else None
    task.cron = cron
    task.timezone = DEFAULT_TIMEZONE
    task.enabled = bool(data.get("enabled", True))


async def create_task(db: AsyncSession, data: dict[str, Any]) -> ScheduledTasks:
    task = ScheduledTasks(uid=str(uuid.uuid4()), name="", instruction="", schedule_type="daily")
    apply_fields(task, data)
    db.add(task)
    await db.commit()
    await db.refresh(task)
    return await sync_job(db, task.id)


async def update_task(db: AsyncSession, task: ScheduledTasks, data: dict[str, Any]) -> ScheduledTasks:
    apply_fields(task, data)
    await db.commit()
    return await sync_job(db, task.id)


async def set_enabled(db: AsyncSession, task: ScheduledTasks, enabled: bool) -> ScheduledTasks:
    task.enabled = enabled
    await db.commit()
    return await sync_job(db, task.id)


async def delete_task(db: AsyncSession, task: ScheduledTasks) -> None:
    job_id = task.job_id
    await db.delete(task)
    await db.commit()
    await remove_job(job_id)


async def task_by_uid(db: AsyncSession, uid: Any) -> ScheduledTasks | None:
    if not isinstance(uid, str) or not uid:
        return None
    return await db.scalar(select(ScheduledTasks).where(ScheduledTasks.uid == uid))


async def run_exists(db: AsyncSession, run_key: str) -> bool:
    return await db.scalar(select(TaskRuns.id).where(TaskRuns.run_key == run_key).limit(1)) is not None


# ---------------------------------------------------------------------------
# Execution
# ---------------------------------------------------------------------------


async def start_run(db: AsyncSession, task: ScheduledTasks, trigger: str, run_key: str | None = None) -> TaskRuns:
    """Record the run, then execute the agent turn in the background so callers answer immediately."""
    run = TaskRuns(
        task_id=task.id,
        task_name=task.name,
        trigger=trigger,
        status="running",
        run_key=run_key,
        started_at=now_iso(),
    )
    db.add(run)
    task.last_run_at = run.started_at
    task.last_run_status = "running"
    await db.commit()
    await db.refresh(run)

    job = asyncio.create_task(_execute_run(run.id, task.id))
    _background_runs.add(job)
    job.add_done_callback(_background_runs.discard)
    return run


async def _execute_run(run_id: int, task_id: int) -> None:
    started = time.perf_counter()
    async with db_manager.session() as db:
        task = await db.get(ScheduledTasks, task_id)
        run = await db.get(TaskRuns, run_id)
        if task is None or run is None:
            return
        instruction, expert_id, auto_route = task.instruction, task.expert_id, task.auto_route
        outcome: dict[str, Any]
        try:
            turn = await platform.handle_turn(
                db,
                session_id=None,
                message=instruction,
                expert_id=expert_id,
                auto_route=True if auto_route is None else bool(auto_route),
            )
            message = turn["message"]
            result = message.get("result") or {}
            outcome = {
                "status": "success",
                "session_id": turn["session"]["id"],
                "deliverable_id": result.get("deliverable_id"),
                "expert_name": turn["routing"]["expert_name"],
                "summary": (message.get("content") or "")[:400],
                "error": None,
            }
        except Exception as exc:  # noqa: BLE001 - every failure must land in the run record
            logger.exception("scheduled task %s run %s failed", task_id, run_id)
            await db.rollback()
            outcome = {"status": "failed", "error": str(exc)[:500] or exc.__class__.__name__}

        run = await db.get(TaskRuns, run_id)
        task = await db.get(ScheduledTasks, task_id)
        for key, value in outcome.items():
            setattr(run, key, value)
        run.finished_at = now_iso()
        run.duration_ms = int((time.perf_counter() - started) * 1000)
        if task is not None:
            task.last_run_status = run.status
        await db.commit()
