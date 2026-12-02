import json
from datetime import date, datetime
from typing import Optional

from core.database import get_db
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict
from services.chat_sessions import ChatSessionsService
from sqlalchemy.ext.asyncio import AsyncSession


router = APIRouter(prefix="/api/v1/entities/chat_sessions", tags=["chat_sessions"])


class ChatSessionsData(BaseModel):
    title: str
    expert_id: Optional[int] = None
    expert_name: Optional[str] = None
    expert_category: Optional[str] = None
    intent: Optional[str] = None
    status: Optional[str] = None
    converted: Optional[bool] = None
    message_count: Optional[int] = None
    last_message_at: Optional[str] = None
    preview: Optional[str] = None


class ChatSessionsUpdateData(BaseModel):
    title: Optional[str] = None
    expert_id: Optional[int] = None
    expert_name: Optional[str] = None
    expert_category: Optional[str] = None
    intent: Optional[str] = None
    status: Optional[str] = None
    converted: Optional[bool] = None
    message_count: Optional[int] = None
    last_message_at: Optional[str] = None
    preview: Optional[str] = None


class ChatSessionsResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    expert_id: Optional[int] = None
    expert_name: Optional[str] = None
    expert_category: Optional[str] = None
    intent: Optional[str] = None
    status: Optional[str] = None
    converted: Optional[bool] = None
    message_count: Optional[int] = None
    last_message_at: Optional[str] = None
    preview: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class ChatSessionsListResponse(BaseModel):
    items: list[ChatSessionsResponse]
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


@router.get("", response_model=ChatSessionsListResponse)
async def query_items(
    query: str | None = Query(None),
    sort: str | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=2000),
    fields: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await ChatSessionsService(db).get_list(
            skip=skip, limit=limit, query=parse_query(query), sort=sort, user_id=None
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/all", response_model=ChatSessionsListResponse)
async def query_all_items(
    query: str | None = Query(None),
    sort: str | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=2000),
    fields: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await ChatSessionsService(db).get_list(
            skip=skip, limit=limit, query=parse_query(query), sort=sort
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/{item_id}", response_model=ChatSessionsResponse)
async def get_item(
    item_id: int,
    db: AsyncSession = Depends(get_db),
):
    item = await ChatSessionsService(db).get_by_id(item_id, None)
    if item is None:
        raise HTTPException(status_code=404, detail="ChatSessions not found")
    return item


@router.post("", response_model=ChatSessionsResponse, status_code=201)
async def create_item(
    data: ChatSessionsData,
    db: AsyncSession = Depends(get_db),
):
    return await ChatSessionsService(db).create(data.model_dump(exclude_unset=True), None)


@router.put("/{item_id}", response_model=ChatSessionsResponse)
async def update_item(
    item_id: int,
    data: ChatSessionsUpdateData,
    db: AsyncSession = Depends(get_db),
):
    item = await ChatSessionsService(db).update(
        item_id, data.model_dump(exclude_unset=True), None
    )
    if item is None:
        raise HTTPException(status_code=404, detail="ChatSessions not found")
    return item


@router.delete("/{item_id}")
async def delete_item(
    item_id: int,
    db: AsyncSession = Depends(get_db),
):
    deleted = await ChatSessionsService(db).delete(item_id, None)
    if not deleted:
        raise HTTPException(status_code=404, detail="ChatSessions not found")
    return {"id": item_id, "deleted": True}
