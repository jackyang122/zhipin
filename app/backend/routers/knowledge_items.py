import json
from datetime import date, datetime
from typing import Optional

from core.database import get_db
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict
from services.knowledge_items import KnowledgeItemsService
from sqlalchemy.ext.asyncio import AsyncSession


router = APIRouter(prefix="/api/v1/entities/knowledge_items", tags=["knowledge_items"])


class KnowledgeItemsData(BaseModel):
    title: str
    category: str
    summary: Optional[str] = None
    content: Optional[str] = None
    tags: Optional[str] = None
    source: Optional[str] = None
    status: Optional[str] = None
    hit_count: Optional[int] = None
    expert_scope: Optional[str] = None


class KnowledgeItemsUpdateData(BaseModel):
    title: Optional[str] = None
    category: Optional[str] = None
    summary: Optional[str] = None
    content: Optional[str] = None
    tags: Optional[str] = None
    source: Optional[str] = None
    status: Optional[str] = None
    hit_count: Optional[int] = None
    expert_scope: Optional[str] = None


class KnowledgeItemsResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    title: str
    category: str
    summary: Optional[str] = None
    content: Optional[str] = None
    tags: Optional[str] = None
    source: Optional[str] = None
    status: Optional[str] = None
    hit_count: Optional[int] = None
    expert_scope: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class KnowledgeItemsListResponse(BaseModel):
    items: list[KnowledgeItemsResponse]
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


@router.get("", response_model=KnowledgeItemsListResponse)
async def query_items(
    query: str | None = Query(None),
    sort: str | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=2000),
    fields: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await KnowledgeItemsService(db).get_list(
            skip=skip, limit=limit, query=parse_query(query), sort=sort, user_id=None
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/all", response_model=KnowledgeItemsListResponse)
async def query_all_items(
    query: str | None = Query(None),
    sort: str | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=2000),
    fields: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await KnowledgeItemsService(db).get_list(
            skip=skip, limit=limit, query=parse_query(query), sort=sort
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/{item_id}", response_model=KnowledgeItemsResponse)
async def get_item(
    item_id: int,
    db: AsyncSession = Depends(get_db),
):
    item = await KnowledgeItemsService(db).get_by_id(item_id, None)
    if item is None:
        raise HTTPException(status_code=404, detail="KnowledgeItems not found")
    return item


@router.post("", response_model=KnowledgeItemsResponse, status_code=201)
async def create_item(
    data: KnowledgeItemsData,
    db: AsyncSession = Depends(get_db),
):
    return await KnowledgeItemsService(db).create(data.model_dump(exclude_unset=True), None)


@router.put("/{item_id}", response_model=KnowledgeItemsResponse)
async def update_item(
    item_id: int,
    data: KnowledgeItemsUpdateData,
    db: AsyncSession = Depends(get_db),
):
    item = await KnowledgeItemsService(db).update(
        item_id, data.model_dump(exclude_unset=True), None
    )
    if item is None:
        raise HTTPException(status_code=404, detail="KnowledgeItems not found")
    return item


@router.delete("/{item_id}")
async def delete_item(
    item_id: int,
    db: AsyncSession = Depends(get_db),
):
    deleted = await KnowledgeItemsService(db).delete(item_id, None)
    if not deleted:
        raise HTTPException(status_code=404, detail="KnowledgeItems not found")
    return {"id": item_id, "deleted": True}
