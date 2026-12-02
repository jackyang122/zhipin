import json
from datetime import date, datetime
from typing import Optional

from core.database import get_db
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict
from services.scheduled_tasks import ScheduledTasksService
from sqlalchemy.ext.asyncio import AsyncSession


router = APIRouter(prefix="/api/v1/entities/scheduled_tasks", tags=["scheduled_tasks"])


class ScheduledTasksData(BaseModel):
    uid: str
    name: str
    instruction: str
    expert_id: Optional[int] = None
    auto_route: Optional[bool] = None
    schedule_type: str
    schedule_time: Optional[str] = None
    weekdays: Optional[str] = None
    interval_hours: Optional[int] = None
    cron: Optional[str] = None
    timezone: Optional[str] = None
    enabled: Optional[bool] = None
    job_id: Optional[str] = None
    callback_token: Optional[str] = None
    schedule_error: Optional[str] = None
    last_run_at: Optional[str] = None
    last_run_status: Optional[str] = None


class ScheduledTasksUpdateData(BaseModel):
    uid: Optional[str] = None
    name: Optional[str] = None
    instruction: Optional[str] = None
    expert_id: Optional[int] = None
    auto_route: Optional[bool] = None
    schedule_type: Optional[str] = None
    schedule_time: Optional[str] = None
    weekdays: Optional[str] = None
    interval_hours: Optional[int] = None
    cron: Optional[str] = None
    timezone: Optional[str] = None
    enabled: Optional[bool] = None
    job_id: Optional[str] = None
    callback_token: Optional[str] = None
    schedule_error: Optional[str] = None
    last_run_at: Optional[str] = None
    last_run_status: Optional[str] = None


class ScheduledTasksResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    uid: str
    name: str
    instruction: str
    expert_id: Optional[int] = None
    auto_route: Optional[bool] = None
    schedule_type: str
    schedule_time: Optional[str] = None
    weekdays: Optional[str] = None
    interval_hours: Optional[int] = None
    cron: Optional[str] = None
    timezone: Optional[str] = None
    enabled: Optional[bool] = None
    job_id: Optional[str] = None
    callback_token: Optional[str] = None
    schedule_error: Optional[str] = None
    last_run_at: Optional[str] = None
    last_run_status: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class ScheduledTasksListResponse(BaseModel):
    items: list[ScheduledTasksResponse]
    total: int
    skip: int
    limit: int


def parse_query(value: str | None) -> dict | None:
    if not value:
        return None
    try:
        parsed = json.loads(value)
    except json.JSONDecodeError as exc:
        raise HTTPException(status_code=400, detail="Invalid query JSON") from exc
    if not isinstance(parsed, dict):
        raise HTTPException(status_code=400, detail="Query must be a JSON object")
    return parsed


@router.get("", response_model=ScheduledTasksListResponse)
async def query_items(
    query: str | None = Query(None),
    sort: str | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=2000),
    fields: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await ScheduledTasksService(db).get_list(
            skip=skip, limit=limit, query=parse_query(query), sort=sort, user_id=None
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/all", response_model=ScheduledTasksListResponse)
async def query_all_items(
    query: str | None = Query(None),
    sort: str | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=2000),
    fields: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await ScheduledTasksService(db).get_list(
            skip=skip, limit=limit, query=parse_query(query), sort=sort
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/{item_id}", response_model=ScheduledTasksResponse)
async def get_item(
    item_id: int,
    db: AsyncSession = Depends(get_db),
):
    item = await ScheduledTasksService(db).get_by_id(item_id, None)
    if item is None:
        raise HTTPException(status_code=404, detail="ScheduledTasks not found")
    return item


@router.post("", response_model=ScheduledTasksResponse, status_code=201)
async def create_item(
    data: ScheduledTasksData,
    db: AsyncSession = Depends(get_db),
):
    return await ScheduledTasksService(db).create(data.model_dump(exclude_unset=True), None)


@router.put("/{item_id}", response_model=ScheduledTasksResponse)
async def update_item(
    item_id: int,
    data: ScheduledTasksUpdateData,
    db: AsyncSession = Depends(get_db),
):
    item = await ScheduledTasksService(db).update(
        item_id, data.model_dump(exclude_unset=True), None
    )
    if item is None:
        raise HTTPException(status_code=404, detail="ScheduledTasks not found")
    return item


@router.delete("/{item_id}")
async def delete_item(
    item_id: int,
    db: AsyncSession = Depends(get_db),
):
    deleted = await ScheduledTasksService(db).delete(item_id, None)
    if not deleted:
        raise HTTPException(status_code=404, detail="ScheduledTasks not found")
    return {"id": item_id, "deleted": True}
