import json
from datetime import date, datetime
from typing import Optional

from core.database import get_db
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict
from services.task_runs import TaskRunsService
from sqlalchemy.ext.asyncio import AsyncSession


router = APIRouter(prefix="/api/v1/entities/task_runs", tags=["task_runs"])


class TaskRunsData(BaseModel):
    task_id: int
    task_name: Optional[str] = None
    trigger: str
    status: str
    run_key: Optional[str] = None
    session_id: Optional[int] = None
    deliverable_id: Optional[int] = None
    expert_name: Optional[str] = None
    summary: Optional[str] = None
    error: Optional[str] = None
    started_at: Optional[str] = None
    finished_at: Optional[str] = None
    duration_ms: Optional[int] = None


class TaskRunsUpdateData(BaseModel):
    task_id: Optional[int] = None
    task_name: Optional[str] = None
    trigger: Optional[str] = None
    status: Optional[str] = None
    run_key: Optional[str] = None
    session_id: Optional[int] = None
    deliverable_id: Optional[int] = None
    expert_name: Optional[str] = None
    summary: Optional[str] = None
    error: Optional[str] = None
    started_at: Optional[str] = None
    finished_at: Optional[str] = None
    duration_ms: Optional[int] = None


class TaskRunsResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    task_id: int
    task_name: Optional[str] = None
    trigger: str
    status: str
    run_key: Optional[str] = None
    session_id: Optional[int] = None
    deliverable_id: Optional[int] = None
    expert_name: Optional[str] = None
    summary: Optional[str] = None
    error: Optional[str] = None
    started_at: Optional[str] = None
    finished_at: Optional[str] = None
    duration_ms: Optional[int] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class TaskRunsListResponse(BaseModel):
    items: list[TaskRunsResponse]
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


@router.get("", response_model=TaskRunsListResponse)
async def query_items(
    query: str | None = Query(None),
    sort: str | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=2000),
    fields: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await TaskRunsService(db).get_list(
            skip=skip, limit=limit, query=parse_query(query), sort=sort, user_id=None
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/all", response_model=TaskRunsListResponse)
async def query_all_items(
    query: str | None = Query(None),
    sort: str | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=2000),
    fields: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await TaskRunsService(db).get_list(
            skip=skip, limit=limit, query=parse_query(query), sort=sort
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/{item_id}", response_model=TaskRunsResponse)
async def get_item(
    item_id: int,
    db: AsyncSession = Depends(get_db),
):
    item = await TaskRunsService(db).get_by_id(item_id, None)
    if item is None:
        raise HTTPException(status_code=404, detail="TaskRuns not found")
    return item


@router.post("", response_model=TaskRunsResponse, status_code=201)
async def create_item(
    data: TaskRunsData,
    db: AsyncSession = Depends(get_db),
):
    return await TaskRunsService(db).create(data.model_dump(exclude_unset=True), None)


@router.put("/{item_id}", response_model=TaskRunsResponse)
async def update_item(
    item_id: int,
    data: TaskRunsUpdateData,
    db: AsyncSession = Depends(get_db),
):
    item = await TaskRunsService(db).update(
        item_id, data.model_dump(exclude_unset=True), None
    )
    if item is None:
        raise HTTPException(status_code=404, detail="TaskRuns not found")
    return item


@router.delete("/{item_id}")
async def delete_item(
    item_id: int,
    db: AsyncSession = Depends(get_db),
):
    deleted = await TaskRunsService(db).delete(item_id, None)
    if not deleted:
        raise HTTPException(status_code=404, detail="TaskRuns not found")
    return {"id": item_id, "deleted": True}
