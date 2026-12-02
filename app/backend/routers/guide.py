"""智品导购大脑 HTTP 接口：商品参数库、商家配置、合规校验、纠正记录、战报。"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from core.database import get_db
from models.reply_corrections import ReplyCorrections
from models.skincare_products import SkincareProducts
from services import guide

router = APIRouter(prefix="/api/v1/guide", tags=["guide"])


class ProductPayload(BaseModel):
    sku: str = Field(min_length=1, max_length=40)
    name: str = Field(min_length=1, max_length=80)
    category: str = Field(min_length=1, max_length=20)
    spec: str = Field(default="", max_length=40)
    price: float = Field(ge=0, le=100000)
    ingredients: list[str] = Field(default_factory=list)
    efficacy: list[str] = Field(default_factory=list)
    skin_types: list[str] = Field(default_factory=list)
    selling_points: str = Field(default="", max_length=600)
    image_url: str = Field(default="", max_length=500)
    margin_rate: float = Field(default=0, ge=0, le=1)
    stock: int = Field(default=0, ge=0)
    is_featured: bool = False
    status: Literal["on_sale", "off_sale"] = "on_sale"


class RedlineItem(BaseModel):
    word: str = Field(min_length=1, max_length=30)
    level: Literal["block", "mark"] = "block"
    replace: str = Field(default="", max_length=30)


class RedlinesPayload(BaseModel):
    items: list[RedlineItem] = Field(max_length=200)


class OrbPayload(BaseModel):
    value: dict[str, Any]


class CheckPayload(BaseModel):
    text: str = Field(min_length=1, max_length=8000)


class CorrectionPayload(BaseModel):
    session_id: Optional[int] = None
    message_id: Optional[int] = None
    original_excerpt: str = Field(default="", max_length=600)
    correction: str = Field(min_length=2, max_length=600)
    recommend_sku: Optional[str] = Field(default=None, max_length=40)


def _clean_list(values: list[str]) -> str:
    return ",".join(item.strip().replace(",", "，") for item in values if item and item.strip())


def _apply(product: SkincareProducts, data: ProductPayload) -> None:
    product.sku = data.sku.strip()
    product.name = data.name.strip()
    product.category = data.category.strip()
    product.spec = data.spec.strip()
    product.price = data.price
    product.ingredients = _clean_list(data.ingredients)
    product.efficacy = _clean_list(data.efficacy)
    product.skin_types = _clean_list(data.skin_types)
    product.selling_points = data.selling_points.strip()
    product.image_url = data.image_url.strip()
    product.margin_rate = data.margin_rate
    product.stock = data.stock
    product.is_featured = data.is_featured
    product.status = data.status
    product.updated_at = datetime.now(timezone.utc)


@router.get("/bootstrap")
async def bootstrap(db: AsyncSession = Depends(get_db)):
    await guide.ensure_seed(db)
    products = await guide.list_products(db)
    summary = await guide.report(db)
    return {
        "products": [guide.product_row(item) for item in products],
        "redlines": await guide.get_config(db, "redlines"),
        "orb": guide.normalize_orb(await guide.get_config(db, "orb")),
        "shop": await guide.get_config(db, "shop"),
        "strategies": [{"name": name, "rule": rule} for name, rule in guide.STRATEGIES.items()],
        "today": summary["today"],
    }


@router.get("/products")
async def list_products(db: AsyncSession = Depends(get_db)):
    await guide.ensure_seed(db)
    return {"items": [guide.product_row(item) for item in await guide.list_products(db)]}


@router.post("/products")
async def create_product(data: ProductPayload, db: AsyncSession = Depends(get_db)):
    if await db.scalar(select(SkincareProducts).where(SkincareProducts.sku == data.sku.strip())):
        raise HTTPException(status_code=400, detail="SKU 已存在")
    product = SkincareProducts(sku=data.sku, name=data.name, category=data.category, price=data.price)
    _apply(product, data)
    db.add(product)
    await db.commit()
    await db.refresh(product)
    return guide.product_row(product)


@router.put("/products/{product_id}")
async def update_product(product_id: int, data: ProductPayload, db: AsyncSession = Depends(get_db)):
    product = await db.get(SkincareProducts, product_id)
    if product is None:
        raise HTTPException(status_code=404, detail="商品不存在")
    duplicate = await db.scalar(
        select(SkincareProducts).where(SkincareProducts.sku == data.sku.strip(), SkincareProducts.id != product_id)
    )
    if duplicate:
        raise HTTPException(status_code=400, detail="SKU 已存在")
    _apply(product, data)
    await db.commit()
    await db.refresh(product)
    return guide.product_row(product)


@router.delete("/products/{product_id}")
async def delete_product(product_id: int, db: AsyncSession = Depends(get_db)):
    product = await db.get(SkincareProducts, product_id)
    if product is None:
        raise HTTPException(status_code=404, detail="商品不存在")
    await db.delete(product)
    await db.commit()
    return {"ok": True}


@router.put("/redlines")
async def save_redlines(data: RedlinesPayload, db: AsyncSession = Depends(get_db)):
    items = guide.normalize_redlines([item.model_dump() for item in data.items])
    return {"items": await guide.set_config(db, "redlines", items)}


@router.put("/orb")
async def save_orb(data: OrbPayload, db: AsyncSession = Depends(get_db)):
    return {"value": await guide.set_config(db, "orb", guide.normalize_orb(data.value))}


@router.post("/compliance/check")
async def compliance_check(data: CheckPayload, db: AsyncSession = Depends(get_db)):
    result = await guide.check_text(db, data.text)
    return {key: result[key] for key in ("text", "blocked", "marked", "unknown_skus", "passed")}


@router.get("/corrections")
async def list_corrections(db: AsyncSession = Depends(get_db)):
    rows = await db.scalars(select(ReplyCorrections).order_by(ReplyCorrections.id.desc()).limit(50))
    return {"items": [guide.correction_row(item) for item in rows]}


@router.post("/corrections")
async def create_correction(data: CorrectionPayload, db: AsyncSession = Depends(get_db)):
    row = ReplyCorrections(
        session_id=data.session_id,
        message_id=data.message_id,
        original_excerpt=data.original_excerpt.strip()[:600],
        correction=data.correction.strip(),
        recommend_sku=(data.recommend_sku or "").strip() or None,
        status="active",
    )
    db.add(row)
    await db.commit()
    await db.refresh(row)
    return guide.correction_row(row)


@router.delete("/corrections/{correction_id}")
async def delete_correction(correction_id: int, db: AsyncSession = Depends(get_db)):
    row = await db.get(ReplyCorrections, correction_id)
    if row is None:
        raise HTTPException(status_code=404, detail="记录不存在")
    await db.delete(row)
    await db.commit()
    return {"ok": True}


@router.get("/sessions")
async def sessions(db: AsyncSession = Depends(get_db)):
    return {"items": await guide.guide_sessions(db)}


@router.get("/report")
async def report(db: AsyncSession = Depends(get_db)):
    return await guide.report(db)
