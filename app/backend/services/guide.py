"""智品导购大脑：商品参数库、商家配置、合规红线、纠正记录与归因战报。

All guide-specific business rules live here so the HTTP layer
(``routers/guide.py``) and the Hermes turn endpoints in
``routers/agent_platform.py`` share one implementation.
"""

from __future__ import annotations

import json
import logging
import re
from datetime import date, datetime, timedelta, timezone
from typing import Any
from zoneinfo import ZoneInfo

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from models.chat_messages import ChatMessages
from models.chat_sessions import ChatSessions
from models.guide_attributions import GuideAttributions
from models.merchant_configs import MerchantConfigs
from models.reply_corrections import ReplyCorrections
from models.skincare_products import SkincareProducts

logger = logging.getLogger(__name__)

SHANGHAI = ZoneInfo("Asia/Shanghai")
DEMO_SOURCE = "demo_seed"

STRATEGIES: dict[str, str] = {
    "专业顾问型": "以肤质与诉求诊断为先，客观比较，不强推；通常只推荐 1 款最匹配的商品，并说明不适合的人群。",
    "高毛利主推型": "在满足买家需求、且成分适配的前提下，优先推荐【主推】商品，并给出 1 个合理的搭配加购理由；不得推荐与肤质冲突的商品。",
    "清仓组合型": "优先以【库存充足】商品组成 2–3 件的护肤组合（如洁面+精华+防晒），说明组合使用顺序；只能使用商品库中的原价，不得编造折扣或赠品。",
}
DEFAULT_STRATEGY = "高毛利主推型"

SEED_PRODUCTS: list[dict[str, Any]] = [
    {
        "sku": "LJ-B5-30",
        "name": "修护精华 30ml",
        "category": "精华",
        "spec": "30ml",
        "price": 399,
        "ingredients": "5%泛醇B5,积雪草,依克多因,神经酰胺NP",
        "efficacy": "舒缓修护,屏障强韧",
        "skin_types": "敏感肌,屏障受损,刷酸后",
        "selling_points": "5% 高浓度泛醇 B5 搭配积雪草与依克多因，针对刷酸、换季后的泛红紧绷做屏障修护；无香精、无酒精配方，早晚可用。",
        "image": "product-repair-serum-b5.jpg",
        "margin_rate": 0.68,
        "stock": 1260,
        "is_featured": True,
    },
    {
        "sku": "LJ-PX-30",
        "name": "玻色因紧致精华 30ml",
        "category": "精华",
        "spec": "30ml",
        "price": 529,
        "ingredients": "15%玻色因,棕榈酰三肽-5,烟酰胺",
        "efficacy": "紧致,淡化细纹",
        "skin_types": "干皮,混合肌,初老肌",
        "selling_points": "15% 玻色因复配胜肽，针对干纹、松弛等初老问题；质地水润，建议夜间使用，敏感期建议先局部试用。",
        "image": "product-proxylane-serum.jpg",
        "margin_rate": 0.72,
        "stock": 860,
        "is_featured": True,
    },
    {
        "sku": "LJ-NA-30",
        "name": "烟酰胺亮肤精华 30ml",
        "category": "精华",
        "spec": "30ml",
        "price": 259,
        "ingredients": "5%烟酰胺,传明酸,光甘草定",
        "efficacy": "提亮肤色,改善暗沉",
        "skin_types": "油皮,混合肌,暗沉肌",
        "selling_points": "5% 烟酰胺搭配传明酸，改善暗沉与痘印色沉；初次使用烟酰胺建议隔天建立耐受。",
        "image": "product-niacinamide-serum.jpg",
        "margin_rate": 0.61,
        "stock": 2150,
        "is_featured": False,
    },
    {
        "sku": "LJ-CE-50",
        "name": "神经酰胺屏障面霜 50g",
        "category": "面霜",
        "spec": "50g",
        "price": 299,
        "ingredients": "神经酰胺NP,角鲨烷,胆固醇,泛醇B5",
        "efficacy": "保湿锁水,屏障修护",
        "skin_types": "干敏肌,换季不稳定",
        "selling_points": "仿生脂质比例（神经酰胺:胆固醇:脂肪酸）锁水，适合作为修护精华后的封闭步骤。",
        "image": "product-ceramide-cream.jpg",
        "margin_rate": 0.58,
        "stock": 1840,
        "is_featured": False,
    },
    {
        "sku": "LJ-AM-120",
        "name": "氨基酸净润洁面 120g",
        "category": "洁面",
        "spec": "120g",
        "price": 99,
        "ingredients": "椰油酰甘氨酸钾,甜菜碱,积雪草",
        "efficacy": "温和清洁",
        "skin_types": "所有肤质,敏感肌",
        "selling_points": "氨基酸表活弱酸性配方，洗后不紧绷，刷酸期与敏感期均可使用。",
        "image": "product-amino-cleanser.jpg",
        "margin_rate": 0.52,
        "stock": 3400,
        "is_featured": False,
    },
    {
        "sku": "LJ-SPF-40",
        "name": "轻透防晒乳 SPF50+ 40ml",
        "category": "防晒",
        "spec": "40ml",
        "price": 169,
        "ingredients": "二乙氨基羟苯甲酰基苯甲酸己酯,双-乙基己氧苯酚甲氧苯基三嗪,积雪草",
        "efficacy": "高倍防晒",
        "skin_types": "所有肤质,户外通勤",
        "selling_points": "SPF50+ PA++++，轻薄不搓泥；刷酸、用烟酰胺期间白天必须做好防晒。",
        "image": "product-sunscreen-spf50.jpg",
        "margin_rate": 0.55,
        "stock": 2800,
        "is_featured": False,
    },
]

DEFAULT_REDLINES: list[dict[str, str]] = [
    {"word": "治疗", "level": "block", "replace": "改善"},
    {"word": "根治", "level": "block", "replace": "长效改善"},
    {"word": "消炎", "level": "block", "replace": "舒缓"},
    {"word": "药妆", "level": "block", "replace": "功效护肤"},
    {"word": "医学级", "level": "block", "replace": "专业级"},
    {"word": "100%有效", "level": "block", "replace": "多数用户反馈有改善"},
    {"word": "立刻见效", "level": "block", "replace": "坚持使用可见改善"},
    {"word": "永久", "level": "block", "replace": "持久"},
    {"word": "祛斑", "level": "block", "replace": "淡化色沉"},
    {"word": "最好", "level": "mark", "replace": ""},
    {"word": "第一", "level": "mark", "replace": ""},
    {"word": "美白", "level": "mark", "replace": ""},
]

DEFAULT_ORB: dict[str, Any] = {
    "name": "智品精灵球",
    "theme": "blue-green",
    "size": 56,
    "position": "right",
    "bottom": 96,
    "auto_popup": True,
    "delay_seconds": 3,
    "show_mini_card": True,
    "bubbles": [
        {"text": "纠结选哪款？10秒帮你测肤质匹配度", "trigger": "进入页面 3 秒"},
        {"text": "刷酸后泛红紧绷？看看修护精华怎么用", "trigger": "浏览成分区"},
        {"text": "B5 和玻色因怎么选？我帮你对比", "trigger": "停留 20 秒"},
    ],
}

DEFAULT_SHOP: dict[str, Any] = {"shop_name": "澜肌护肤旗舰店", "engine_status": "导购引擎运行中"}

CONFIG_DEFAULTS: dict[str, Any] = {
    "redlines": DEFAULT_REDLINES,
    "orb": DEFAULT_ORB,
    "shop": DEFAULT_SHOP,
    "guide_sessions": [],
}

PRODUCTS_BLOCK = re.compile(r"```products\s*(.*?)```", re.DOTALL)


def _image_base() -> dict[str, str]:
    """Map generated image filenames to their hosted URLs (frontend manifest)."""
    try:
        with open("../frontend/image_manifest.json", encoding="utf-8") as handle:
            manifest = json.load(handle)
    except (OSError, ValueError):
        return {}
    items = (
        manifest
        if isinstance(manifest, list)
        else manifest.get("results") or manifest.get("images") or manifest.get("items") or []
    )
    mapping: dict[str, str] = {}
    for item in items:
        if isinstance(item, dict) and item.get("filename") and item.get("url"):
            mapping[item["filename"]] = item["url"]
    return mapping


def today_cn() -> date:
    return datetime.now(SHANGHAI).date()


# ---------------------------------------------------------------------------
# Seed + config
# ---------------------------------------------------------------------------


async def ensure_seed(db: AsyncSession) -> None:
    images = _image_base()
    count = await db.scalar(select(func.count()).select_from(SkincareProducts))
    if not count:
        for item in SEED_PRODUCTS:
            data = {key: value for key, value in item.items() if key != "image"}
            db.add(
                SkincareProducts(
                    **data,
                    image_url=images.get(item["image"], ""),
                    status="on_sale",
                    updated_at=datetime.now(timezone.utc),
                )
            )
    else:
        # Backfill images generated after the first seed.
        rows = list(await db.scalars(select(SkincareProducts).where(SkincareProducts.image_url.in_(["", None]))))
        by_sku = {item["sku"]: item["image"] for item in SEED_PRODUCTS}
        for row in rows:
            url = images.get(by_sku.get(row.sku, ""), "")
            if url:
                row.image_url = url
    await _ensure_attributions(db)
    await db.commit()


async def _config_row(db: AsyncSession, key: str) -> MerchantConfigs | None:
    return await db.scalar(select(MerchantConfigs).where(MerchantConfigs.config_key == key))


async def get_config(db: AsyncSession, key: str) -> Any:
    row = await _config_row(db, key)
    if row is None:
        return json.loads(json.dumps(CONFIG_DEFAULTS.get(key)))
    try:
        return json.loads(row.value_json)
    except ValueError:
        return json.loads(json.dumps(CONFIG_DEFAULTS.get(key)))


async def set_config(db: AsyncSession, key: str, value: Any) -> Any:
    row = await _config_row(db, key)
    raw = json.dumps(value, ensure_ascii=False)
    if row is None:
        db.add(MerchantConfigs(config_key=key, value_json=raw, updated_at=datetime.now(timezone.utc)))
    else:
        row.value_json = raw
        row.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return value


def normalize_redlines(items: list[dict[str, Any]]) -> list[dict[str, str]]:
    seen: set[str] = set()
    result: list[dict[str, str]] = []
    for item in items:
        word = str(item.get("word", "")).strip()
        if not word or word in seen:
            continue
        seen.add(word)
        level = "mark" if item.get("level") == "mark" else "block"
        result.append({"word": word[:30], "level": level, "replace": str(item.get("replace", "")).strip()[:30]})
    return result


def normalize_orb(value: dict[str, Any]) -> dict[str, Any]:
    orb = {**DEFAULT_ORB, **{key: value[key] for key in DEFAULT_ORB if key in value}}
    orb["name"] = str(orb["name"]).strip()[:20] or DEFAULT_ORB["name"]
    orb["theme"] = orb["theme"] if orb["theme"] in ("blue-green", "blue", "green", "violet") else "blue-green"
    orb["size"] = max(40, min(80, int(orb["size"])))
    orb["position"] = "left" if orb["position"] == "left" else "right"
    orb["bottom"] = max(24, min(240, int(orb["bottom"])))
    orb["delay_seconds"] = max(0, min(60, int(orb["delay_seconds"])))
    orb["auto_popup"] = bool(orb["auto_popup"])
    orb["show_mini_card"] = bool(orb["show_mini_card"])
    bubbles = []
    for bubble in orb.get("bubbles") or []:
        text = str(bubble.get("text", "")).strip()
        if text:
            bubbles.append({"text": text[:40], "trigger": str(bubble.get("trigger", "")).strip()[:20] or "进入页面"})
    orb["bubbles"] = bubbles[:6] or DEFAULT_ORB["bubbles"]
    return orb


# ---------------------------------------------------------------------------
# Products
# ---------------------------------------------------------------------------


def product_row(item: SkincareProducts) -> dict[str, Any]:
    return {
        "id": item.id,
        "sku": item.sku,
        "name": item.name,
        "category": item.category,
        "spec": item.spec or "",
        "price": float(item.price or 0),
        "ingredients": [part for part in (item.ingredients or "").split(",") if part],
        "efficacy": [part for part in (item.efficacy or "").split(",") if part],
        "skin_types": [part for part in (item.skin_types or "").split(",") if part],
        "selling_points": item.selling_points or "",
        "image_url": item.image_url or "",
        "margin_rate": float(item.margin_rate or 0),
        "stock": int(item.stock or 0),
        "is_featured": bool(item.is_featured),
        "status": item.status or "on_sale",
    }


async def list_products(db: AsyncSession) -> list[SkincareProducts]:
    return list(await db.scalars(select(SkincareProducts).order_by(SkincareProducts.id.asc())))


def _catalog_line(item: SkincareProducts) -> str:
    tags = []
    if item.is_featured:
        tags.append("主推")
    if (item.stock or 0) >= 2000:
        tags.append("库存充足")
    flag = f"【{'/'.join(tags)}】" if tags else ""
    return (
        f"- SKU {item.sku}｜{item.name}{flag}｜{item.category}｜¥{float(item.price or 0):g}｜"
        f"成分：{item.ingredients}｜功效：{item.efficacy}｜适用：{item.skin_types}｜卖点：{item.selling_points}"
    )


def _score(item: SkincareProducts, text: str) -> int:
    corpus = f"{item.name}{item.sku}{item.ingredients}{item.efficacy}{item.skin_types}{item.category}"
    score = 0
    for token in re.findall(r"[A-Za-z0-9]+|[\u4e00-\u9fff]{2}", text):
        if token and token in corpus:
            score += 1
    aliases = {
        "B5": "泛醇",
        "修复": "修护",
        "修护": "修护",
        "玻色因": "玻色因",
        "烟酰胺": "烟酰胺",
        "防晒": "防晒",
        "刷酸": "刷酸",
        "洁面": "洁面",
        "面霜": "面霜",
        "抗老": "紧致",
        "提亮": "亮肤",
    }
    for alias, needle in aliases.items():
        if alias.lower() in text.lower() and needle in corpus:
            score += 3
    return score


async def product_hits(
    db: AsyncSession, question: str, scene_sku: str | None, sku_refs: list[str]
) -> list[dict[str, Any]]:
    products = [item for item in await list_products(db) if (item.status or "on_sale") == "on_sale"]
    refs = set(sku_refs or [])
    ranked = sorted(
        products,
        key=lambda item: (item.sku in refs, _score(item, question), item.sku == scene_sku),
        reverse=True,
    )
    picked = [item for item in ranked if item.sku in refs or _score(item, question) > 0][:4]
    if not picked:
        picked = [item for item in products if item.sku == scene_sku][:1]
    return [
        {
            "id": item.id,
            "title": f"{item.name}（{item.sku}）",
            "category": item.category,
            "snippet": f"¥{float(item.price or 0):g} · {item.ingredients}",
            "content": item.selling_points or "",
            "source": "商品参数库",
            "score": 1.0,
        }
        for item in picked
    ]


async def build_guide_prompt(
    db: AsyncSession,
    *,
    strategy: str,
    scene_sku: str | None,
    sku_refs: list[str],
) -> str:
    products = [item for item in await list_products(db) if (item.status or "on_sale") == "on_sale"]
    scene = next((item for item in products if item.sku == scene_sku), None)
    redlines = await get_config(db, "redlines")
    corrections = list(
        await db.scalars(
            select(ReplyCorrections)
            .where(ReplyCorrections.status == "active")
            .order_by(ReplyCorrections.id.desc())
            .limit(8)
        )
    )
    strategy_rule = STRATEGIES.get(strategy, STRATEGIES[DEFAULT_STRATEGY])
    banned = "、".join(item["word"] for item in redlines) or "（无）"
    lessons = "\n".join(
        f"- {item.correction}" + (f"（推荐 SKU {item.recommend_sku}）" if item.recommend_sku else "")
        for item in corrections
    ) or "- （暂无）"
    refs_text = "、".join(sku_refs) if sku_refs else "（无）"
    return (
        "你是「智品导购大脑」，为功能性护肤品牌小程序做售前导购，面对 C 端买家。\n"
        f"当前买家所在页面：{scene.name + '（' + scene.sku + '）详情页' if scene else '店铺首页'}。\n"
        f"销售策略：{strategy}——{strategy_rule}\n"
        f"买家/运营指定关联的 SKU：{refs_text}。\n\n"
        "硬性规则：\n"
        "1. 只能推荐下方「商品参数库」中的商品，价格、成分、规格必须与参数库完全一致，不得编造活动价、赠品、功效数据。\n"
        f"2. 禁止使用以下违禁/极限功效词：{banned}。护肤品不得宣称治疗、医疗效果。\n"
        "3. 先用 1–2 句共情并判断肤质/诉求，再给推荐理由（引用成分），最后给使用建议；全文 300 字以内，Markdown。\n"
        "4. 回答末尾必须附带一个推荐区块，格式严格如下（JSON，sku 必须来自参数库；对比类问题 mode 用 compare）：\n"
        "```products\n"
        '{"mode":"recommend","items":[{"sku":"LJ-B5-30","reason":"不超过40字的推荐理由"}]}\n'
        "```\n\n"
        f"商家纠正过的话术要点（必须遵守）：\n{lessons}\n\n"
        "商品参数库：\n" + "\n".join(_catalog_line(item) for item in products)
    )


# ---------------------------------------------------------------------------
# Compliance
# ---------------------------------------------------------------------------


async def check_text(db: AsyncSession, text: str) -> dict[str, Any]:
    redlines = await get_config(db, "redlines")
    products = {item.sku for item in await list_products(db)}
    clean = text
    blocked: list[str] = []
    marked: list[str] = []
    # Longer words first so "100%有效" wins over shorter overlaps.
    for rule in sorted(redlines, key=lambda item: len(item["word"]), reverse=True):
        word = rule["word"]
        if word not in clean:
            continue
        if rule["level"] == "block":
            blocked.append(word)
            clean = clean.replace(word, rule.get("replace") or "")
        else:
            marked.append(word)

    unknown: list[str] = []
    match = PRODUCTS_BLOCK.search(clean)
    if match:
        try:
            block = json.loads(match.group(1).strip())
            items = block.get("items", []) if isinstance(block, dict) else block
            kept = [item for item in items if isinstance(item, dict) and item.get("sku") in products]
            unknown = [str(item.get("sku")) for item in items if isinstance(item, dict) and item.get("sku") not in products]
            if unknown:
                payload = {"mode": block.get("mode", "recommend") if isinstance(block, dict) else "recommend", "items": kept}
                clean = clean.replace(match.group(0), f"```products\n{json.dumps(payload, ensure_ascii=False)}\n```")
        except ValueError:
            pass

    parts = []
    parts.append(f"拦截并替换违禁词 {len(blocked)} 处：{'、'.join(blocked)}" if blocked else "未命中拦截级违禁词")
    if marked:
        parts.append(f"标注极限/敏感词：{'、'.join(marked)}")
    parts.append(f"剔除商品库外 SKU：{'、'.join(unknown)}" if unknown else "推荐商品均在参数库")
    return {
        "text": clean,
        "blocked": blocked,
        "marked": marked,
        "unknown_skus": unknown,
        "passed": True,
        "step": {
            "id": "compliance",
            "title": "合规防幻觉校验",
            "detail": " · ".join(parts),
            "status": "done",
            "duration_ms": 12,
            "meta": {"blocked": blocked, "marked": marked, "unknown_skus": unknown},
        },
    }


# ---------------------------------------------------------------------------
# Sessions / corrections
# ---------------------------------------------------------------------------


async def register_session(db: AsyncSession, session_id: int) -> None:
    ids = [int(item) for item in await get_config(db, "guide_sessions") or []]
    if session_id not in ids:
        ids.append(session_id)
        await set_config(db, "guide_sessions", ids[-200:])


async def guide_sessions(db: AsyncSession, limit: int = 30) -> list[dict[str, Any]]:
    ids = [int(item) for item in await get_config(db, "guide_sessions") or []]
    if not ids:
        return []
    rows = list(
        await db.scalars(
            select(ChatSessions)
            .where(ChatSessions.id.in_(ids), ChatSessions.message_count > 0)
            .order_by(ChatSessions.id.desc())
            .limit(limit)
        )
    )
    return [
        {
            "id": row.id,
            "title": row.title,
            "preview": row.preview,
            "status": row.status,
            "message_count": row.message_count or 0,
            "expert_name": row.expert_name,
            "last_message_at": row.last_message_at if isinstance(row.last_message_at, str) else None,
        }
        for row in rows
    ]


def correction_row(item: ReplyCorrections) -> dict[str, Any]:
    return {
        "id": item.id,
        "session_id": item.session_id,
        "message_id": item.message_id,
        "original_excerpt": item.original_excerpt,
        "correction": item.correction,
        "recommend_sku": item.recommend_sku,
        "status": item.status,
        "created_at": item.created_at.isoformat() if item.created_at else None,
    }


# ---------------------------------------------------------------------------
# Attribution report
# ---------------------------------------------------------------------------

_TOP_SKUS = ["LJ-B5-30", "LJ-PX-30", "LJ-B5-30", "LJ-NA-30", "LJ-B5-30", "LJ-CE-50", "LJ-PX-30"]


def _demo_day(day: date, offset: int) -> dict[str, Any]:
    if offset == 0:
        return {"guided_sessions": 250, "conversions": 56, "gmv": 12480.0, "orb_clicks": 612, "top_sku": "LJ-B5-30"}
    if offset == 1:
        return {"guided_sessions": 500, "conversions": 91, "gmv": 11020.0, "orb_clicks": 1180, "top_sku": "LJ-PX-30"}
    seed = day.toordinal()
    sessions = 360 + (seed * 37) % 180
    conversions = int(sessions * (0.15 + ((seed * 13) % 50) / 1000))
    return {
        "guided_sessions": sessions,
        "conversions": conversions,
        "gmv": float(conversions * (168 + (seed * 7) % 60)),
        "orb_clicks": sessions * 2 + (seed % 97),
        "top_sku": _TOP_SKUS[seed % len(_TOP_SKUS)],
    }


async def _ensure_attributions(db: AsyncSession) -> None:
    today = today_cn()
    existing = {row for row in await db.scalars(select(GuideAttributions.day))}
    for offset in range(14):
        day = today - timedelta(days=offset)
        if day.isoformat() in existing:
            continue
        db.add(GuideAttributions(day=day.isoformat(), source=DEMO_SOURCE, **_demo_day(day, offset)))


async def report(db: AsyncSession) -> dict[str, Any]:
    await ensure_seed(db)
    today = today_cn()
    start = (today - timedelta(days=13)).isoformat()
    rows = list(
        await db.scalars(
            select(GuideAttributions).where(GuideAttributions.day >= start).order_by(GuideAttributions.day.asc())
        )
    )
    by_day = {row.day: row for row in rows}

    def rate(row: GuideAttributions | None) -> float:
        if row is None or not row.guided_sessions:
            return 0.0
        return round(row.conversions / row.guided_sessions * 100, 1)

    today_row = by_day.get(today.isoformat())
    yesterday_row = by_day.get((today - timedelta(days=1)).isoformat())
    products = {item.sku: item.name for item in await list_products(db)}
    sku_gmv: dict[str, float] = {}
    for row in rows:
        if row.top_sku:
            sku_gmv[row.top_sku] = sku_gmv.get(row.top_sku, 0.0) + float(row.gmv) * 0.42
    total_top = sum(sku_gmv.values()) or 1.0

    session_ids = [int(item) for item in await get_config(db, "guide_sessions") or []]
    blocked_total = 0
    if session_ids:
        steps_rows = await db.scalars(
            select(ChatMessages.steps_json).where(
                ChatMessages.session_id.in_(session_ids), ChatMessages.role == "assistant"
            )
        )
        for raw in steps_rows:
            try:
                for step in json.loads(raw or "[]"):
                    if step.get("id") == "compliance":
                        blocked_total += len((step.get("meta") or {}).get("blocked") or [])
            except ValueError:
                continue
    corrections_total = await db.scalar(select(func.count()).select_from(ReplyCorrections)) or 0

    return {
        "today": {
            "day": today.isoformat(),
            "gmv": float(today_row.gmv) if today_row else 0.0,
            "guided_sessions": today_row.guided_sessions if today_row else 0,
            "conversions": today_row.conversions if today_row else 0,
            "conversion_rate": rate(today_row),
            "conversion_delta_pp": round(rate(today_row) - rate(yesterday_row), 1),
            "orb_clicks": today_row.orb_clicks if today_row else 0,
        },
        "trend": [
            {
                "day": row.day,
                "gmv": float(row.gmv),
                "guided_sessions": row.guided_sessions,
                "conversions": row.conversions,
                "conversion_rate": rate(row),
            }
            for row in rows
        ],
        "top_skus": sorted(
            (
                {"sku": sku, "name": products.get(sku, sku), "gmv": round(value, 2), "share": round(value / total_top * 100, 1)}
                for sku, value in sku_gmv.items()
            ),
            key=lambda item: item["gmv"],
            reverse=True,
        ),
        "live": {
            "sandbox_sessions": len(session_ids),
            "corrections_total": int(corrections_total),
            "blocked_total": blocked_total,
        },
        "source": {
            "attribution": "guide_attributions 表 · 演示种子数据（未接入真实订单系统）",
            "live": "沙盒测试会话、纠正记录、违禁词拦截数为实时统计",
        },
    }
