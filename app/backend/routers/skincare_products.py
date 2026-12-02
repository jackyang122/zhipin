import json
from datetime import date, datetime
from typing import Optional

from core.database import get_db
from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict
from services.skincare_products import SkincareProductsService
from sqlalchemy.ext.asyncio import AsyncSession


router = APIRouter(prefix="/api/v1/entities/skincare_products", tags=["skincare_products"])


class SkincareProductsData(BaseModel):
    sku: str
    name: str
    category: str
    spec: Optional[str] = None
    price: float
    ingredients: Optional[str] = None
    efficacy: Optional[str] = None
    skin_types: Optional[str] = None
    selling_points: Optional[str] = None
    image_url: Optional[str] = None
    margin_rate: Optional[float] = None
    stock: Optional[int] = None
    is_featured: Optional[bool] = None
    status: Optional[str] = None


class SkincareProductsUpdateData(BaseModel):
    sku: Optional[str] = None
    name: Optional[str] = None
    category: Optional[str] = None
    spec: Optional[str] = None
    price: Optional[float] = None
    ingredients: Optional[str] = None
    efficacy: Optional[str] = None
    skin_types: Optional[str] = None
    selling_points: Optional[str] = None
    image_url: Optional[str] = None
    margin_rate: Optional[float] = None
    stock: Optional[int] = None
    is_featured: Optional[bool] = None
    status: Optional[str] = None


class SkincareProductsResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    sku: str
    name: str
    category: str
    spec: Optional[str] = None
    price: float
    ingredients: Optional[str] = None
    efficacy: Optional[str] = None
    skin_types: Optional[str] = None
    selling_points: Optional[str] = None
    image_url: Optional[str] = None
    margin_rate: Optional[float] = None
    stock: Optional[int] = None
    is_featured: Optional[bool] = None
    status: Optional[str] = None
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class SkincareProductsListResponse(BaseModel):
    items: list[SkincareProductsResponse]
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


@router.get("", response_model=SkincareProductsListResponse)
async def query_items(
    query: str | None = Query(None),
    sort: str | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=2000),
    fields: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await SkincareProductsService(db).get_list(
            skip=skip, limit=limit, query=parse_query(query), sort=sort, user_id=None
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/all", response_model=SkincareProductsListResponse)
async def query_all_items(
    query: str | None = Query(None),
    sort: str | None = Query(None),
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=2000),
    fields: str | None = Query(None),
    db: AsyncSession = Depends(get_db),
):
    try:
        return await SkincareProductsService(db).get_list(
            skip=skip, limit=limit, query=parse_query(query), sort=sort
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/{item_id}", response_model=SkincareProductsResponse)
async def get_item(
    item_id: int,
    db: AsyncSession = Depends(get_db),
):
    item = await SkincareProductsService(db).get_by_id(item_id, None)
    if item is None:
        raise HTTPException(status_code=404, detail="SkincareProducts not found")
    return item


@router.post("", response_model=SkincareProductsResponse, status_code=201)
async def create_item(
    data: SkincareProductsData,
    db: AsyncSession = Depends(get_db),
):
    return await SkincareProductsService(db).create(data.model_dump(exclude_unset=True), None)


@router.put("/{item_id}", response_model=SkincareProductsResponse)
async def update_item(
    item_id: int,
    data: SkincareProductsUpdateData,
    db: AsyncSession = Depends(get_db),
):
    item = await SkincareProductsService(db).update(
        item_id, data.model_dump(exclude_unset=True), None
    )
    if item is None:
        raise HTTPException(status_code=404, detail="SkincareProducts not found")
    return item


@router.delete("/{item_id}")
async def delete_item(
    item_id: int,
    db: AsyncSession = Depends(get_db),
):
    deleted = await SkincareProductsService(db).delete(item_id, None)
    if not deleted:
        raise HTTPException(status_code=404, detail="SkincareProducts not found")
    return {"id": item_id, "deleted": True}
