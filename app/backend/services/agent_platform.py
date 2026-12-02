"""Agent platform service: session orchestration, intent routing, knowledge
retrieval, AI answer generation and the single source of truth for business
metrics.

The HTTP layer in ``routers/agent_platform.py`` only translates these results
into response models, so metric definitions live here exactly once and are
reused by the dashboard, the resource module and per-conversation rollups.
"""

from __future__ import annotations

import json
import logging
import os
import re
import time
from datetime import date, datetime, timedelta, timezone
from typing import Any, AsyncGenerator, Iterable

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from models.business_metric_snapshots import BusinessMetricSnapshots
from models.chat_messages import ChatMessages
from models.chat_sessions import ChatSessions
from models.deliverables import Deliverables
from models.experts import Experts
from models.knowledge_items import KnowledgeItems
from schemas.aihub import ChatMessage
from services import guide as guide_service

logger = logging.getLogger(__name__)

HERMES_DEFAULT_MODEL = "hermes-agent"
MODEL_NAME = HERMES_DEFAULT_MODEL
HERMES_NOT_CONFIGURED_MSG = "平台未配置 Hermes 服务，请在后端 .env 中设置 HERMES_BASE_URL 和 HERMES_API_KEY"


class HermesConfigError(ValueError):
    """Raised when HERMES_BASE_URL or HERMES_API_KEY is missing."""


def _resolve_env_agent() -> tuple[str, str, str]:
    """Resolve Hermes endpoint from runtime env, or raise HermesConfigError."""
    hermes_base = (os.environ.get("HERMES_BASE_URL") or "").strip().rstrip("/")
    hermes_key = (os.environ.get("HERMES_API_KEY") or "").strip()
    if not hermes_base or not hermes_key:
        raise HermesConfigError(HERMES_NOT_CONFIGURED_MSG)
    api_base = hermes_base if hermes_base.endswith("/v1") else f"{hermes_base}/v1"
    model = (os.environ.get("HERMES_MODEL") or "").strip() or HERMES_DEFAULT_MODEL
    return api_base, hermes_key, model


def active_model_name() -> str:
    """Return the configured Hermes model name (without raising if unconfigured)."""
    return (os.environ.get("HERMES_MODEL") or "").strip() or HERMES_DEFAULT_MODEL

# ---------------------------------------------------------------------------
# Metric definitions (single source of truth)
# ---------------------------------------------------------------------------

METRIC_DEFINITIONS: list[dict[str, str]] = [
    {
        "key": "conversations",
        "label": "对话量",
        "unit": "会话",
        "definition": "统计周期内新建的对话会话总数，同一会话的多轮往返只计 1 次。",
    },
    {
        "key": "conversion_rate",
        "label": "会话转化率",
        "unit": "%",
        "definition": "统计周期内产生了有效交付物（跟进单、工单、方案摘要等）的会话数 ÷ 同期对话量。",
    },
    {
        "key": "knowledge_hit_rate",
        "label": "知识命中率",
        "unit": "%",
        "definition": "统计周期内至少命中一条知识条目的答复数 ÷ 同期答复总数，衡量回答是否有知识依据。",
    },
    {
        "key": "deliverables",
        "label": "产出交付物",
        "unit": "份",
        "definition": "统计周期内由对话沉淀并归档到资源中心的交付物数量，与资源模块的产出结果同源统计。",
    },
]

INTENT_PRESALE = "售前咨询"
INTENT_AFTERSALE = "售后支持"
INTENT_UNKNOWN = "通用咨询"

PRESALE_KEYWORDS = (
    "价格", "报价", "多少钱", "选型", "型号", "参数", "规格", "方案", "交期", "定制",
    "折扣", "采购", "试用", "合作", "预算", "对比", "招投标", "供货",
)
AFTERSALE_KEYWORDS = (
    "售后", "退货", "退款", "换货", "维修", "保修", "故障", "报修", "坏了", "异常",
    "发票", "物流", "发货", "安装", "调试", "投诉", "备件", "使用", "说明书", "升级",
)

DELIVERABLE_TRIGGERS = (
    "报价", "方案", "选型", "清单", "工单", "报修", "跟进", "总结", "对比", "排障",
    "安装", "退换", "发票",
)

CJK_RUN = re.compile(r"[\u4e00-\u9fff]+")
LATIN_TOKEN = re.compile(r"[a-zA-Z0-9_]+")


# ---------------------------------------------------------------------------
# Text utilities and knowledge retrieval
# ---------------------------------------------------------------------------


def _normalize(text: str) -> str:
    return (text or "").lower().strip()


def _tokens(text: str) -> set[str]:
    """Character bigrams for CJK plus latin tokens, enough for demo retrieval."""
    normalized = _normalize(text)
    tokens: set[str] = set(LATIN_TOKEN.findall(normalized))
    for run in CJK_RUN.findall(normalized):
        if len(run) == 1:
            tokens.add(run)
            continue
        for index in range(len(run) - 1):
            tokens.add(run[index : index + 2])
    return tokens


def _snippet(text: str, limit: int = 118) -> str:
    compact = re.sub(r"\s+", " ", (text or "").strip())
    return compact if len(compact) <= limit else f"{compact[:limit]}…"


def _score_knowledge(item: KnowledgeItems, query: str) -> float:
    query_tokens = _tokens(query)
    if not query_tokens:
        return 0.0
    title_tokens = _tokens(item.title or "")
    body_tokens = _tokens(f"{item.summary or ''} {item.content or ''} {item.tags or ''}")
    title_hits = len(query_tokens & title_tokens)
    body_hits = len(query_tokens & body_tokens)
    if not title_hits and body_hits < 2:
        return 0.0
    return title_hits * 2.4 + body_hits * 0.55


async def retrieve_knowledge(
    db: AsyncSession,
    query: str,
    categories: Iterable[str] | None = None,
    limit: int = 4,
) -> list[dict[str, Any]]:
    """Retrieve knowledge entries relevant to a question.

    Mirrors a real agent knowledge-retrieval call: scoped by expert knowledge
    categories, restricted to enabled entries and ranked by relevance.
    """
    stmt = select(KnowledgeItems).where(KnowledgeItems.status == "enabled")
    categories = [category for category in (categories or []) if category]
    if categories:
        stmt = stmt.where(KnowledgeItems.category.in_(categories))
    items = list(await db.scalars(stmt))

    scored = [(item, _score_knowledge(item, query)) for item in items]
    matched = [pair for pair in scored if pair[1] > 0]
    if not matched and categories:
        # Fall back to the full enabled corpus so a scoped expert can still
        # answer, but keep the score lower to reflect a weaker match.
        items = list(await db.scalars(select(KnowledgeItems).where(KnowledgeItems.status == "enabled")))
        matched = [(item, _score_knowledge(item, query) * 0.8) for item in items]
        matched = [pair for pair in matched if pair[1] > 0]

    matched.sort(key=lambda pair: pair[1], reverse=True)
    results: list[dict[str, Any]] = []
    for item, score in matched[:limit]:
        results.append(
            {
                "id": item.id,
                "title": item.title,
                "category": item.category,
                "snippet": _snippet(item.content or item.summary or ""),
                "content": item.content or "",
                "source": item.source,
                "score": round(score, 2),
            }
        )
    return results


# ---------------------------------------------------------------------------
# Intent routing
# ---------------------------------------------------------------------------


def detect_intent(message: str) -> dict[str, Any]:
    text = _normalize(message)
    presale_hits = [word for word in PRESALE_KEYWORDS if word in text]
    aftersale_hits = [word for word in AFTERSALE_KEYWORDS if word in text]
    if len(aftersale_hits) > len(presale_hits):
        return {
            "intent": INTENT_AFTERSALE,
            "category": "售后客服",
            "confidence": min(0.96, 0.62 + 0.08 * len(aftersale_hits)),
            "reason": f"命中售后意图词：{'、'.join(aftersale_hits[:3])}",
        }
    if presale_hits:
        return {
            "intent": INTENT_PRESALE,
            "category": "售前客服",
            "confidence": min(0.96, 0.62 + 0.08 * len(presale_hits)),
            "reason": f"命中售前意图词：{'、'.join(presale_hits[:3])}",
        }
    return {
        "intent": INTENT_UNKNOWN,
        "category": "",
        "confidence": 0.45,
        "reason": "未命中明确业务意图词，沿用当前绑定专家",
    }


def _split_categories(raw: str | None) -> list[str]:
    if not raw:
        return []
    return [part.strip() for part in re.split(r"[,，、;；\n]", raw) if part.strip()]


# ---------------------------------------------------------------------------
# AI answer generation with structured validation
# ---------------------------------------------------------------------------


def _build_system_prompt(expert: Experts, guide_prompt: str | None = None) -> str:
    scope = "、".join(_split_categories(expert.knowledge_categories)) or "全部企业知识"
    tone = expert.tone_style or "专业严谨"
    escalation = expert.escalation_rule or "涉及合同、赔付与对外承诺时转人工处理。"
    base = (
        f"你是智品Agent平台上的企业级业务专家「{expert.name}」，定位：{expert.tagline or expert.category}。\n"
        f"话术风格：{tone}。\n"
        f"可使用的知识范围：{scope}。\n"
        f"升级规则：{escalation}\n\n"
    )
    if guide_prompt:
        base += (
            f"{guide_prompt}\n\n"
            "注意：当客户咨询护肤品推荐、成分、价格或使用搭配时，请优先依据上方「商品参数库」作答，"
            "并在 reply 字段的 Markdown 末尾附带 ```products ... ``` 推荐区块；"
            "若客户咨询非商品类的企业政策/售后问题，则依据「知识依据」作答。\n\n"
        )
    else:
        base += (
            "工作要求：\n"
            "1. 只依据「知识依据」中的内容作答，不得编造型号、价格、政策或时限。\n"
            "2. 关键结论后用 [知识:条目标题] 标注来源；知识不足时明确说明缺什么信息并追问。\n"
            "3. 先给结论，再给要点（Markdown 列表），最后给下一步动作。\n"
            "4. 当本轮问题需要可交付成果（报价要点、选型建议、方案摘要、售后工单、排障清单）时，"
            "生成 deliverable；纯问答则 deliverable 为 null。\n\n"
        )
    return base + (
        "只输出严格 JSON，不要最外层代码块围栏，结构如下：\n"
        '{"intent": "售前咨询|售后支持|通用咨询", "reply": "Markdown 文本（推荐商品时在末尾附带 ```products 区块）", '
        '"follow_up_questions": ["..."], '
        '"deliverable": null 或 {"title": "...", "kind": "售前跟进单|售后工单|选型建议|报价要点|解决方案摘要", '
        '"summary": "一句话摘要", "content": "Markdown 正文"}}'
    )


def _knowledge_block(hits: list[dict[str, Any]]) -> str:
    if not hits:
        return "知识依据：（本次未检索到匹配条目）"
    lines = ["知识依据："]
    for index, hit in enumerate(hits, start=1):
        lines.append(f"{index}. 《{hit['title']}》（分类：{hit['category']}）\n{hit['content'][:600]}")
    return "\n".join(lines)


def validate_turn_payload(raw: str) -> dict[str, Any]:
    """Validate the model payload. Used for both the first and repaired output."""
    text = (raw or "").strip()
    if text.startswith("```"):
        match = re.search(r"```(?:json)?\s*(.*?)```", text, re.DOTALL)
        if match:
            text = match.group(1).strip()
    if not text.startswith("{"):
        start, end = text.find("{"), text.rfind("}")
        if start >= 0 and end > start:
            text = text[start : end + 1]
    payload = json.loads(text)
    if not isinstance(payload, dict):
        raise ValueError("root must be an object")
    reply = payload.get("reply")
    if not isinstance(reply, str) or len(reply.strip()) < 8:
        raise ValueError("reply must be a non-empty string")
    follow_ups = payload.get("follow_up_questions") or []
    if not isinstance(follow_ups, list) or not all(isinstance(item, str) for item in follow_ups):
        raise ValueError("follow_up_questions must be a string array")
    deliverable = payload.get("deliverable")
    if deliverable is not None:
        if not isinstance(deliverable, dict):
            raise ValueError("deliverable must be null or an object")
        for field in ("title", "kind", "summary", "content"):
            if not isinstance(deliverable.get(field), str) or not deliverable[field].strip():
                raise ValueError(f"deliverable.{field} must be a non-empty string")
    payload["follow_up_questions"] = follow_ups[:3]
    return payload


async def _call_model(messages: list[ChatMessage], max_tokens: int = 4096) -> str:
    from openai import AsyncOpenAI

    api_base, api_key, model = _resolve_env_agent()
    client = AsyncOpenAI(api_key=api_key, base_url=api_base)
    response = await client.chat.completions.create(
        model=model,
        messages=[{"role": msg.role, "content": msg.content} for msg in messages],
        temperature=0.5,
        max_tokens=max_tokens,
        stream=False,
    )
    return response.choices[0].message.content or ""


async def _stream_model_text(messages: list[ChatMessage], max_tokens: int = 4096) -> AsyncGenerator[str, None]:
    from openai import AsyncOpenAI

    api_base, api_key, model = _resolve_env_agent()
    client = AsyncOpenAI(api_key=api_key, base_url=api_base)
    stream = await client.chat.completions.create(
        model=model,
        messages=[{"role": msg.role, "content": msg.content} for msg in messages],
        temperature=0.5,
        max_tokens=max_tokens,
        stream=True,
    )
    async for chunk in stream:
        if chunk.choices and chunk.choices[0].delta and chunk.choices[0].delta.content:
            yield chunk.choices[0].delta.content


_JSON_ESCAPES = {'"': '"', "\\": "\\", "/": "/", "b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t"}
_REPLY_KEY = re.compile(r'"reply"\s*:\s*"')


def extract_partial_reply(raw: str) -> str:
    """Decode the (possibly unfinished) ``reply`` string value from streamed JSON."""
    match = _REPLY_KEY.search(raw)
    if not match:
        return ""
    out: list[str] = []
    index, size = match.end(), len(raw)
    while index < size:
        char = raw[index]
        if char == '"':
            break
        if char != "\\":
            out.append(char)
            index += 1
            continue
        if index + 1 >= size:
            break
        code = raw[index + 1]
        if code == "u":
            hex_part = raw[index + 2 : index + 6]
            if len(hex_part) < 4:
                break
            try:
                out.append(chr(int(hex_part, 16)))
            except ValueError:
                pass
            index += 6
            continue
        out.append(_JSON_ESCAPES.get(code, code))
        index += 2
    return "".join(out)


def _turn_messages(
    expert: Experts,
    question: str,
    hits: list[dict[str, Any]],
    history: list[ChatMessages],
    guide_prompt: str | None = None,
) -> list[ChatMessage]:
    messages: list[ChatMessage] = [ChatMessage(role="system", content=_build_system_prompt(expert, guide_prompt))]
    for item in history[-8:]:
        if item.role not in ("user", "assistant") or not item.content:
            continue
        messages.append(ChatMessage(role=item.role, content=item.content[:1500]))
    messages.append(ChatMessage(role="user", content=f"{_knowledge_block(hits)}\n\n客户问题：{question}"))
    return messages


async def _repair_payload(first_error: Exception) -> dict[str, Any]:
    repair_messages = [
        ChatMessage(
            role="system",
            content="修复为严格 JSON，不要代码块围栏。结构："
            '{"intent":string,"reply":string,"follow_up_questions":string[],'
            '"deliverable":null 或 {"title":string,"kind":string,"summary":string,"content":string}}。'
            "reply 控制在 600 字内，deliverable.content 控制在 400 字内，确保 JSON 完整闭合。",
        ),
        ChatMessage(role="user", content=f"校验错误：{first_error}。请重新生成完整可解析的 JSON。"),
    ]
    return validate_turn_payload(await _call_model(repair_messages))


def _recover_from_raw(raw: str, question: str) -> dict[str, Any] | None:
    """Recover a usable reply + optional ```products block when outer JSON is malformed."""
    stripped = (raw or "").strip()
    if not stripped:
        return None
    reply = extract_partial_reply(stripped)
    if not reply and not stripped.startswith("{"):
        reply = stripped
    if not reply or len(reply.strip()) < 8:
        return None
    reply = reply.strip()
    if "```products" not in reply:
        prod_match = guide_service.PRODUCTS_BLOCK.search(stripped)
        if prod_match:
            reply = f"{reply}\n\n```products\n{prod_match.group(1).strip()}\n```"
    return {
        "intent": detect_intent(question)["intent"],
        "reply": reply,
        "follow_up_questions": [],
        "deliverable": None,
    }


async def stream_generate_turn(
    expert: Experts,
    question: str,
    hits: list[dict[str, Any]],
    history: list[ChatMessages],
    guide_prompt: str | None = None,
) -> AsyncGenerator[tuple[str, Any], None]:
    """Stream model tokens; yields ("delta", text) pieces then ("payload", dict)."""
    started = time.perf_counter()
    raw = ""
    emitted = ""
    try:
        async for piece in _stream_model_text(_turn_messages(expert, question, hits, history, guide_prompt)):
            raw += piece
            current = extract_partial_reply(raw)
            if len(current) > len(emitted) and current.startswith(emitted):
                yield "delta", current[len(emitted) :]
                emitted = current
        try:
            payload = validate_turn_payload(raw)
        except (ValueError, json.JSONDecodeError) as first_error:
            logger.warning("Streamed payload invalid (%s); raw len=%s", first_error, len(raw))
            recovered = _recover_from_raw(raw, question)
            if recovered is not None:
                payload = recovered
            else:
                payload = await _repair_payload(first_error)
        payload["fallback"] = False
    except HermesConfigError:
        raise
    except Exception as exc:  # noqa: BLE001 - model failures must degrade gracefully
        logger.warning("Streamed generation fell back to local rules: %s", type(exc).__name__)
        payload = _fallback_turn(expert, question, hits)
        payload["fallback"] = True
    payload["duration_ms"] = int((time.perf_counter() - started) * 1000)
    if not emitted:
        reply = payload["reply"]
        for index in range(0, len(reply), 16):
            yield "delta", reply[index : index + 16]
    yield "payload", payload


async def generate_turn(
    expert: Experts,
    question: str,
    hits: list[dict[str, Any]],
    history: list[ChatMessages],
    guide_prompt: str | None = None,
) -> dict[str, Any]:
    """Call the LLM and return a validated turn payload.

    Falls back to a knowledge-grounded local answer when the model is
    unavailable or keeps returning invalid payloads, so the demo always
    completes with a visible result instead of a silent reset.
    """
    messages = _turn_messages(expert, question, hits, history, guide_prompt)

    started = time.perf_counter()
    try:
        raw = await _call_model(messages)
        try:
            payload = validate_turn_payload(raw)
        except (ValueError, json.JSONDecodeError) as first_error:
            logger.warning(
                "Agent payload invalid (%s); raw len=%s head=%r tail=%r",
                first_error,
                len(raw),
                raw[:200],
                raw[-200:],
            )
            recovered = _recover_from_raw(raw, question)
            if recovered is not None:
                payload = recovered
            else:
                payload = await _repair_payload(first_error)
        payload["fallback"] = False
        payload["duration_ms"] = int((time.perf_counter() - started) * 1000)
        return payload
    except HermesConfigError:
        raise
    except Exception as exc:  # noqa: BLE001 - model failures must degrade gracefully
        logger.warning("Agent answer generation fell back to local rules: %s", type(exc).__name__)
        payload = _fallback_turn(expert, question, hits)
        payload["fallback"] = True
        payload["duration_ms"] = int((time.perf_counter() - started) * 1000)
        return payload


def _fallback_turn(expert: Experts, question: str, hits: list[dict[str, Any]]) -> dict[str, Any]:
    intent = detect_intent(question)["intent"]
    if hits:
        top = hits[0]
        reply = (
            f"**结论**：根据《{top['title']}》的内容，{_snippet(top['content'], 160)}\n\n"
            f"**要点**\n- 已命中 {len(hits)} 条内部知识，可直接用于答复客户。[知识:{top['title']}]\n"
            "- 若客户场景涉及特殊配置或合同条款，请转人工确认后回复。\n\n"
            "**下一步**：补充客户的使用场景与数量，我可以直接生成可发送的答复与交付物。"
        )
        deliverable = {
            "title": f"{expert.category}跟进记录 · {_snippet(question, 20)}",
            "kind": "售后工单" if intent == INTENT_AFTERSALE else "售前跟进单",
            "summary": f"由「{expert.name}」基于《{top['title']}》生成的服务跟进记录。",
            "content": f"## 客户问题\n{question}\n\n## 参考知识\n- 《{top['title']}》\n\n## 建议动作\n1. 按知识条目口径答复客户。\n2. 记录客户反馈并更新知识条目。",
        }
    else:
        reply = (
            "**结论**：当前知识库中没有与该问题直接匹配的条目，我不能给出未经证实的结论。\n\n"
            "**需要补充的信息**\n- 产品型号与采购/使用时间\n- 客户当前遇到的具体现象\n\n"
            "**下一步**：补齐以上信息后我会重新检索知识库并给出可发送的答复。"
        )
        deliverable = None
    return {
        "intent": intent,
        "reply": reply,
        "follow_up_questions": ["客户的具体使用场景是什么？", "是否有明确的交付时间要求？"],
        "deliverable": deliverable,
    }


def _should_create_deliverable(payload: dict[str, Any], question: str, hits: list[dict[str, Any]]) -> dict[str, Any] | None:
    deliverable = payload.get("deliverable")
    if isinstance(deliverable, dict):
        return deliverable
    text = _normalize(question)
    if hits and any(trigger in text for trigger in DELIVERABLE_TRIGGERS):
        intent = payload.get("intent", INTENT_UNKNOWN)
        top = hits[0]
        return {
            "title": f"{'售后工单' if intent == INTENT_AFTERSALE else '售前跟进单'} · {_snippet(question, 18)}",
            "kind": "售后工单" if intent == INTENT_AFTERSALE else "售前跟进单",
            "summary": f"基于《{top['title']}》整理的服务跟进记录。",
            "content": f"## 客户问题\n{question}\n\n## 参考知识\n- 《{top['title']}》\n\n## 下一步\n1. 按知识口径答复客户。\n2. 记录客户反馈。",
        }
    return None


# ---------------------------------------------------------------------------
# Sessions and turns
# ---------------------------------------------------------------------------


def to_iso(value: Any) -> str | None:
    """`last_message_at` is stored as an ISO string, `created_at` as datetime."""
    if value is None:
        return None
    if isinstance(value, str):
        return value
    return value.isoformat()


_iso = to_iso


def _session_row(session: ChatSessions) -> dict[str, Any]:
    return {
        "id": session.id,
        "title": session.title,
        "expert_id": session.expert_id,
        "expert_name": session.expert_name,
        "expert_category": session.expert_category,
        "intent": session.intent,
        "status": session.status,
        "converted": bool(session.converted),
        "message_count": session.message_count or 0,
        "preview": session.preview,
        "last_message_at": _iso(session.last_message_at),
        "created_at": _iso(session.created_at),
    }


def _message_row(message: ChatMessages) -> dict[str, Any]:
    def _load(raw: str | None) -> Any:
        if not raw:
            return None
        try:
            return json.loads(raw)
        except json.JSONDecodeError:
            return None

    return {
        "id": message.id,
        "session_id": message.session_id,
        "role": message.role,
        "content": message.content,
        "steps": _load(message.steps_json) or [],
        "result": _load(message.result_json),
        "refs": _load(message.refs_json) or [],
        "expert_name": message.expert_name,
        "routing_note": message.routing_note,
        "duration_ms": message.duration_ms,
        "created_at": message.created_at.isoformat() if message.created_at else None,
    }


async def list_experts(db: AsyncSession) -> list[Experts]:
    stmt = select(Experts).order_by(Experts.id.asc())
    return list(await db.scalars(stmt))


async def pick_expert(
    db: AsyncSession,
    expert_id: int | None,
    auto_route: bool,
    message: str,
) -> tuple[Experts | None, dict[str, Any]]:
    experts = await list_experts(db)
    if not experts:
        return None, detect_intent(message)

    routing = detect_intent(message)
    current = next((item for item in experts if item.id == expert_id), None)
    if auto_route and routing["category"]:
        matched = next(
            (item for item in experts if item.category == routing["category"] and item.status == "active"),
            None,
        )
        if matched:
            switch_note = None
            if current and current.id != matched.id:
                switch_note = f"按意图从 {current.name} 路由至 {matched.name}"
            routing["routed_expert_id"] = matched.id
            routing["switch_note"] = switch_note
            return matched, routing
    if current is None:
        current = next((item for item in experts if item.status == "active"), experts[0])
    routing["routed_expert_id"] = current.id
    routing["switch_note"] = None
    return current, routing


async def create_session(
    db: AsyncSession,
    *,
    expert_id: int | None,
    title: str | None,
) -> dict[str, Any]:
    expert, _ = await pick_expert(db, expert_id, auto_route=False, message="")
    now = datetime.now(timezone.utc)
    session = ChatSessions(
        title=(title or "新的对话")[:60],
        expert_id=expert.id if expert else None,
        expert_name=expert.name if expert else None,
        expert_category=expert.category if expert else None,
        intent=INTENT_UNKNOWN,
        status="ongoing",
        converted=False,
        message_count=0,
        preview=(expert.welcome_message or "")[:120] if expert else "",
        last_message_at=now.isoformat(),
    )
    db.add(session)
    await db.commit()
    await db.refresh(session)
    return {"session": _session_row(session)}


async def load_conversation(db: AsyncSession, session_id: int) -> dict[str, Any] | None:
    session = await db.get(ChatSessions, session_id)
    if session is None:
        return None
    stmt = select(ChatMessages).where(ChatMessages.session_id == session_id).order_by(ChatMessages.id.asc())
    messages = list(await db.scalars(stmt))
    return {"session": _session_row(session), "messages": [_message_row(item) for item in messages]}


async def handle_turn(
    db: AsyncSession,
    *,
    session_id: int | None,
    message: str,
    expert_id: int | None,
    auto_route: bool,
) -> dict[str, Any]:
    """Run one agent turn: route -> retrieve -> generate -> persist."""
    ctx = await prepare_turn(
        db, session_id=session_id, message=message, expert_id=expert_id, auto_route=auto_route
    )
    payload = await generate_turn(ctx["expert"], message, ctx["hits"], ctx["history"], ctx.get("guide_prompt"))
    return await finalize_turn(db, ctx, payload)


def external_system_prompt(expert: Experts, hits: list[dict[str, Any]]) -> str:
    """Plain-Markdown instructions for an external OpenAI-compatible agent (e.g. Hermes)."""
    scope = "、".join(_split_categories(expert.knowledge_categories)) or "全部企业知识"
    return (
        f"你是企业业务专家「{expert.name}」（{expert.tagline or expert.category}），"
        f"话术风格：{expert.tone_style or '专业严谨'}，知识范围：{scope}。\n"
        f"升级规则：{expert.escalation_rule or '涉及合同、赔付与对外承诺时转人工处理。'}\n"
        "优先依据下方「知识依据」作答，不得编造型号、价格、政策或时限；关键结论后用 [知识:条目标题] 标注来源。"
        "先给结论，再给要点（Markdown 列表），最后给下一步动作。直接输出 Markdown，不要输出 JSON。\n\n"
        f"{_knowledge_block(hits)}"
    )


async def load_turn_context(
    db: AsyncSession,
    *,
    session_id: int,
    user_message_id: int,
    expert_id: int | None,
    auto_route: bool,
) -> dict[str, Any]:
    """Rebuild the context of a turn whose user message was stored by ``prepare_turn``."""
    session = await db.get(ChatSessions, session_id)
    user_message = await db.get(ChatMessages, user_message_id)
    if session is None or user_message is None or user_message.session_id != session.id:
        raise ValueError("会话或用户消息不存在")
    expert, routing = await pick_expert(
        db, expert_id=expert_id or session.expert_id, auto_route=auto_route, message=user_message.content
    )
    if expert is None:
        raise ValueError("尚未配置任何专家，请先在专家应用中创建")
    hits = await retrieve_knowledge(db, user_message.content, _split_categories(expert.knowledge_categories), limit=4)
    return {
        "session": session,
        "expert": expert,
        "routing": routing,
        "history": [],
        "hits": hits,
        "retrieve_ms": 0,
        "user_message": user_message,
        "message": user_message.content,
    }


def turn_steps(ctx: dict[str, Any]) -> list[dict[str, Any]]:
    """Route / retrieve steps known before generation starts."""
    routing, hits = ctx["routing"], ctx["hits"]
    return [
        {
            "id": "route",
            "title": "意图识别与专家路由",
            "detail": f"{routing['intent']} · 置信度 {int(routing['confidence'] * 100)}% · {routing['reason']}",
            "status": "done",
            "duration_ms": 40,
        },
        {
            "id": "retrieve",
            "title": ctx.get("retrieve_title") or "知识检索",
            "detail": (
                f"命中 {len(hits)} 条知识：" + "、".join(hit["title"] for hit in hits[:3])
                if hits
                else "未命中知识条目，答复将标记为需人工确认"
            ),
            "status": "done",
            "duration_ms": ctx["retrieve_ms"],
        },
    ]


async def prepare_turn(
    db: AsyncSession,
    *,
    session_id: int | None,
    message: str,
    expert_id: int | None,
    auto_route: bool,
) -> dict[str, Any]:
    """Resolve session, route the expert, retrieve knowledge and persist the user message."""
    if session_id is not None:
        session = await db.get(ChatSessions, session_id)
    else:
        session = None
    if session is None:
        created = await create_session(db, expert_id=expert_id, title=None)
        session = await db.get(ChatSessions, created["session"]["id"])
    assert session is not None

    expert, routing = await pick_expert(
        db,
        expert_id=expert_id or session.expert_id,
        auto_route=auto_route,
        message=message,
    )
    if expert is None:
        raise ValueError("尚未配置任何专家，请先在专家应用中创建")

    history_stmt = (
        select(ChatMessages)
        .where(ChatMessages.session_id == session.id)
        .order_by(ChatMessages.id.desc())
        .limit(8)
    )
    history = list(reversed(list(await db.scalars(history_stmt))))

    retrieve_started = time.perf_counter()
    await guide_service.ensure_seed(db)
    prod_hits = await guide_service.product_hits(db, message, scene_sku=None, sku_refs=[])
    kb_hits = await retrieve_knowledge(db, message, _split_categories(expert.knowledge_categories), limit=4)
    hits = [*prod_hits, *kb_hits][:6]
    guide_prompt = await guide_service.build_guide_prompt(
        db,
        strategy=guide_service.DEFAULT_STRATEGY,
        scene_sku=None,
        sku_refs=[],
    )
    retrieve_ms = int((time.perf_counter() - retrieve_started) * 1000)

    user_message = ChatMessages(
        session_id=session.id,
        role="user",
        content=message,
        expert_name=expert.name,
    )
    db.add(user_message)
    if session.message_count in (0, None) and (session.title in (None, "", "新的对话")):
        session.title = _snippet(message, 24)
    if routing.get("switch_note"):
        session.expert_id = expert.id
        session.expert_name = expert.name
        session.expert_category = expert.category
    session.intent = routing["intent"]
    session.last_message_at = datetime.now(timezone.utc).isoformat()
    session.preview = _snippet(message, 120)
    await db.commit()
    await db.refresh(session)
    await db.refresh(user_message)
    return {
        "session": session,
        "expert": expert,
        "routing": routing,
        "history": history,
        "hits": hits,
        "retrieve_ms": retrieve_ms,
        "user_message": user_message,
        "message": message,
        "model_label": active_model_name(),
        "guide_prompt": guide_prompt,
    }


async def finalize_turn(db: AsyncSession, ctx: dict[str, Any], payload: dict[str, Any]) -> dict[str, Any]:
    """Persist the assistant answer, steps and optional deliverable of a turn."""
    session: ChatSessions = ctx["session"]
    expert: Experts = ctx["expert"]
    routing, hits, message = ctx["routing"], ctx["hits"], ctx["message"]
    user_message: ChatMessages = ctx["user_message"]
    compliance = await guide_service.check_text(db, payload["reply"])
    payload["reply"] = compliance["text"]
    deliverable = _should_create_deliverable(payload, message, hits)

    steps = [
        *turn_steps(ctx),
        {
            "id": "generate",
            "title": "模型生成答复",
            "detail": (
                f"{ctx.get('model_label') or MODEL_NAME} · "
                f"{payload.get('engine_note') or ('本地规则兜底' if payload['fallback'] else '模型直出')} · "
                f"{len(payload['reply'])} 字"
            ),
            "status": "done",
            "duration_ms": payload["duration_ms"],
        },
        compliance["step"],
    ]
    steps.extend(payload.get("extra_steps") or [])

    result_payload: dict[str, Any] | None = None
    if deliverable:
        record = Deliverables(
            title=deliverable["title"][:120],
            kind=deliverable["kind"][:40],
            summary=deliverable["summary"],
            content=deliverable["content"],
            expert_name=expert.name,
            session_id=session.id,
            conversation_ref=f"会话 #{session.id}",
            status="active",
            source="conversation",
        )
        db.add(record)
        await db.flush()
        result_payload = {
            "deliverable_id": record.id,
            "title": record.title,
            "kind": record.kind,
            "summary": record.summary,
            "content": record.content,
            "status": record.status,
        }
        session.converted = True
    steps.append(
        {
            "id": "deliver",
            "title": "产出归档",
            "detail": f"已生成《{deliverable['title']}》并写入资源中心" if deliverable else "本轮为纯问答，无需归档产出",
            "status": "done",
            "duration_ms": 30,
        }
    )

    assistant_message = ChatMessages(
        session_id=session.id,
        role="assistant",
        content=payload["reply"],
        steps_json=json.dumps(steps, ensure_ascii=False),
        result_json=json.dumps(result_payload, ensure_ascii=False) if result_payload else None,
        refs_json=json.dumps(
            [{"id": hit["id"], "title": hit["title"], "category": hit["category"], "snippet": hit["snippet"]} for hit in hits],
            ensure_ascii=False,
        ),
        expert_name=expert.name,
        routing_note=routing.get("switch_note"),
        duration_ms=payload["duration_ms"],
    )
    db.add(assistant_message)
    session.message_count = (session.message_count or 0) + 2
    session.status = "resolved" if deliverable else "ongoing"
    session.last_message_at = datetime.now(timezone.utc).isoformat()
    session.preview = _snippet(payload["reply"], 120)
    await db.commit()
    await db.refresh(assistant_message)
    await db.refresh(session)

    return {
        "session": _session_row(session),
        "user_message": _message_row(user_message),
        "message": _message_row(assistant_message),
        "routing": {
            "intent": routing["intent"],
            "confidence": routing["confidence"],
            "reason": routing["reason"],
            "expert_id": expert.id,
            "expert_name": expert.name,
            "expert_category": expert.category,
            "switch_note": routing.get("switch_note"),
        },
        "follow_up_questions": payload.get("follow_up_questions") or [],
        "refs": json.loads(assistant_message.refs_json or "[]"),
        "model": ctx.get("model_label") or MODEL_NAME,
        "fallback": bool(payload["fallback"]),
    }


# ---------------------------------------------------------------------------
# Business metrics
# ---------------------------------------------------------------------------


def _empty_bucket(day: date) -> dict[str, Any]:
    return {
        "date": day.isoformat(),
        "conversations": 0,
        "converted": 0,
        "answers": 0,
        "knowledge_hits": 0,
        "deliverables": 0,
        "presale_usage": 0,
        "aftersale_usage": 0,
        "conversion_rate": 0.0,
        "knowledge_hit_rate": 0.0,
    }


def _finalize_bucket(bucket: dict[str, Any]) -> dict[str, Any]:
    conversations = bucket["conversations"] or 0
    answers = bucket["answers"] or 0
    bucket["conversion_rate"] = round(bucket["converted"] * 100 / conversations, 1) if conversations else 0.0
    bucket["knowledge_hit_rate"] = round(bucket["knowledge_hits"] * 100 / answers, 1) if answers else 0.0
    return bucket


async def _live_day_bucket(db: AsyncSession, day: date) -> dict[str, Any]:
    start = datetime(day.year, day.month, day.day, tzinfo=timezone.utc)
    end = start + timedelta(days=1)
    bucket = _empty_bucket(day)

    sessions = list(
        await db.scalars(
            select(ChatSessions).where(ChatSessions.created_at >= start, ChatSessions.created_at < end)
        )
    )
    bucket["conversations"] = len(sessions)
    bucket["converted"] = sum(1 for item in sessions if item.converted)
    bucket["presale_usage"] = sum(1 for item in sessions if item.expert_category == "售前客服")
    bucket["aftersale_usage"] = sum(1 for item in sessions if item.expert_category == "售后客服")

    messages = list(
        await db.scalars(
            select(ChatMessages).where(
                ChatMessages.role == "assistant",
                ChatMessages.created_at >= start,
                ChatMessages.created_at < end,
            )
        )
    )
    bucket["answers"] = len(messages)
    bucket["knowledge_hits"] = sum(
        1 for item in messages if item.refs_json and item.refs_json not in ("[]", "null")
    )
    # Only conversation-generated deliverables count as live business output;
    # seeded archive rows must not inflate the real-time reading.
    bucket["deliverables"] = int(
        await db.scalar(
            select(func.count())
            .select_from(Deliverables)
            .where(
                Deliverables.created_at >= start,
                Deliverables.created_at < end,
                Deliverables.source == "conversation",
            )
        )
        or 0
    )
    return _finalize_bucket(bucket)


async def overview(db: AsyncSession, days: int = 14) -> dict[str, Any]:
    """Dashboard payload. Every number comes from the definitions above.

    Trend covers completed calendar days; the in-progress day is reported
    separately as ``today`` so a partial day never looks like a业务下滑.
    """
    days = max(7, min(days, 30))
    current_day = datetime.now(timezone.utc).date()
    end_day = current_day - timedelta(days=1)
    start_day = end_day - timedelta(days=days - 1)

    snapshots = list(
        await db.scalars(
            select(BusinessMetricSnapshots).where(BusinessMetricSnapshots.stat_date >= start_day.isoformat())
        )
    )
    snapshot_map = {item.stat_date: item for item in snapshots}

    series: list[dict[str, Any]] = []
    for offset in range(days):
        day = start_day + timedelta(days=offset)
        key = day.isoformat()
        snapshot = snapshot_map.get(key)
        if snapshot is None:
            series.append(_finalize_bucket(_empty_bucket(day)))
            continue
        bucket = {
            "date": key,
            "conversations": snapshot.conversations or 0,
            "converted": snapshot.converted or 0,
            "answers": snapshot.answers or 0,
            "knowledge_hits": snapshot.knowledge_hits or 0,
            "deliverables": snapshot.deliverables or 0,
            "presale_usage": snapshot.presale_usage or 0,
            "aftersale_usage": snapshot.aftersale_usage or 0,
        }
        series.append(_finalize_bucket(bucket))

    today_bucket = await _live_day_bucket(db, current_day)

    conversations = sum(item["conversations"] for item in series)
    converted = sum(item["converted"] for item in series)
    answers = sum(item["answers"] for item in series)
    knowledge_hits = sum(item["knowledge_hits"] for item in series)
    deliverables = sum(item["deliverables"] for item in series)

    half = max(1, days // 2)
    recent = sum(item["conversations"] for item in series[-half:])
    previous = sum(item["conversations"] for item in series[:half]) or 0
    growth = round((recent - previous) * 100 / previous, 1) if previous else 0.0

    expert_usage = [
        {"name": "售前客服", "value": sum(item["presale_usage"] for item in series)},
        {"name": "售后客服", "value": sum(item["aftersale_usage"] for item in series)},
    ]

    recent_sessions = list(
        await db.scalars(select(ChatSessions).order_by(ChatSessions.last_message_at.desc().nulls_last()).limit(6))
    )
    recent_deliverables = list(
        await db.scalars(select(Deliverables).order_by(Deliverables.created_at.desc().nulls_last()).limit(4))
    )
    top_knowledge = list(
        await db.scalars(
            select(KnowledgeItems)
            .where(KnowledgeItems.status == "enabled")
            .order_by(KnowledgeItems.hit_count.desc().nulls_last())
            .limit(5)
        )
    )
    expert_count = int(await db.scalar(select(func.count()).select_from(Experts)) or 0)
    knowledge_total = int(await db.scalar(select(func.count()).select_from(KnowledgeItems)) or 0)

    return {
        "period": {"days": days, "start": series[0]["date"], "end": series[-1]["date"]},
        "kpis": {
            "conversations": conversations,
            "conversion_rate": round(converted * 100 / conversations, 1) if conversations else 0.0,
            "knowledge_hit_rate": round(knowledge_hits * 100 / answers, 1) if answers else 0.0,
            "deliverables": deliverables,
            "conversation_growth": growth,
            "converted": converted,
            "answers": answers,
            "knowledge_hits": knowledge_hits,
        },
        "metric_definitions": METRIC_DEFINITIONS,
        "today": today_bucket,
        "trend": series,
        "expert_usage": expert_usage,
        "recent_sessions": [_session_row(item) for item in recent_sessions],
        "recent_deliverables": [
            {
                "id": item.id,
                "title": item.title,
                "kind": item.kind,
                "expert_name": item.expert_name,
                "status": item.status,
                "created_at": item.created_at.isoformat() if item.created_at else None,
            }
            for item in recent_deliverables
        ],
        "top_knowledge": [
            {
                "id": item.id,
                "title": item.title,
                "category": item.category,
                "hit_count": item.hit_count or 0,
            }
            for item in top_knowledge
        ],
        "totals": {"experts": expert_count, "knowledge": knowledge_total},
        "follow_ups": await _follow_ups(db),
    }


FOLLOW_UP_TICKET_KINDS = ("售后工单", "售前跟进单")


def _refs_empty(raw: str | None) -> bool:
    if not raw:
        return True
    try:
        return not json.loads(raw)
    except json.JSONDecodeError:
        return True


async def _follow_ups(db: AsyncSession, limit: int = 8) -> dict[str, Any]:
    """Real pending work: open sessions, open tickets and answers lacking knowledge support."""
    ongoing_count = int(
        await db.scalar(select(func.count()).select_from(ChatSessions).where(ChatSessions.status == "ongoing")) or 0
    )
    ongoing = list(
        await db.scalars(
            select(ChatSessions)
            .where(ChatSessions.status == "ongoing")
            .order_by(ChatSessions.last_message_at.desc().nulls_last())
            .limit(limit)
        )
    )
    ticket_filter = (Deliverables.status == "active") & (Deliverables.kind.in_(FOLLOW_UP_TICKET_KINDS))
    ticket_count = int(await db.scalar(select(func.count()).select_from(Deliverables).where(ticket_filter)) or 0)
    tickets = list(
        await db.scalars(
            select(Deliverables).where(ticket_filter).order_by(Deliverables.created_at.desc().nulls_last()).limit(limit)
        )
    )

    assistant_messages = list(
        await db.scalars(
            select(ChatMessages)
            .where(ChatMessages.role == "assistant")
            .order_by(ChatMessages.created_at.desc().nulls_last())
            .limit(80)
        )
    )
    manual_session_ids: list[int] = []
    manual_messages: dict[int, ChatMessages] = {}
    seen: set[int] = set()
    for message in assistant_messages:
        if message.session_id in seen:
            continue
        seen.add(message.session_id)
        if _refs_empty(message.refs_json):
            manual_session_ids.append(message.session_id)
            manual_messages[message.session_id] = message
    manual_sessions = {
        item.id: item
        for item in await db.scalars(select(ChatSessions).where(ChatSessions.id.in_(manual_session_ids or [-1])))
    }

    items: list[dict[str, Any]] = []
    for session_id in manual_session_ids[:limit]:
        session = manual_sessions.get(session_id)
        message = manual_messages[session_id]
        items.append(
            {
                "key": f"manual-{session_id}",
                "type": "manual_review",
                "type_label": "需人工确认",
                "title": session.title if session else f"会话 #{session_id}",
                "detail": "最近一次答复未命中知识条目，需人工核实后回复客户",
                "expert_name": (session.expert_name if session else None) or message.expert_name,
                "time": _iso(message.created_at),
                "session_id": session_id,
                "href": f"/console?session={session_id}",
            }
        )
    for ticket in tickets:
        items.append(
            {
                "key": f"ticket-{ticket.id}",
                "type": "open_ticket",
                "type_label": f"待处理{ticket.kind}",
                "title": ticket.title,
                "detail": (ticket.summary or "").strip()[:80] or "交付物处于生效状态，待跟进处理",
                "expert_name": ticket.expert_name,
                "time": _iso(ticket.created_at),
                "session_id": ticket.session_id,
                "href": "/resources?tab=deliverables",
            }
        )
    for session in ongoing:
        items.append(
            {
                "key": f"session-{session.id}",
                "type": "ongoing_session",
                "type_label": "未完成会话",
                "title": session.title,
                "detail": (session.preview or "").strip()[:80] or f"{session.message_count or 0} 条消息，尚未产出结果",
                "expert_name": session.expert_name,
                "time": _iso(session.last_message_at),
                "session_id": session.id,
                "href": f"/console?session={session.id}",
            }
        )

    return {
        "counts": {
            "ongoing_sessions": ongoing_count,
            "open_tickets": ticket_count,
            "manual_review": len(manual_session_ids),
        },
        "items": items,
    }


BOARD_STEP_TOTAL = 4


async def task_board(db: AsyncSession, limit: int = 6) -> dict[str, Any]:
    """任务面板: four live counters plus the latest tasks (sessions) and consultations (tickets)."""
    from zoneinfo import ZoneInfo

    local_now = datetime.now(ZoneInfo("Asia/Shanghai"))
    today_start = local_now.replace(hour=0, minute=0, second=0, microsecond=0)
    yesterday_start = today_start - timedelta(days=1)

    async def count(model: Any, *conditions: Any) -> int:
        statement = select(func.count()).select_from(model)
        if conditions:
            statement = statement.where(*conditions)
        return int(await db.scalar(statement) or 0)

    async def daily(model: Any, column: Any, *conditions: Any) -> dict[str, int]:
        return {
            "today": await count(model, column >= today_start, *conditions),
            "yesterday": await count(model, column >= yesterday_start, column < today_start, *conditions),
        }

    sessions_model, tickets_model = ChatSessions, Deliverables
    ticket_kind = tickets_model.kind.in_(FOLLOW_UP_TICKET_KINDS)
    open_ticket = (tickets_model.status == "active") & ticket_kind

    total = await count(sessions_model)
    resolved = await count(sessions_model, sessions_model.status == "resolved")
    kpis = {
        "ongoing": {
            "value": await count(sessions_model, sessions_model.status == "ongoing"),
            **await daily(sessions_model, sessions_model.created_at, sessions_model.status == "ongoing"),
        },
        "consultations": {
            "value": await count(tickets_model, open_ticket),
            **await daily(tickets_model, tickets_model.created_at, ticket_kind),
        },
        "tasks": {"value": total, **await daily(sessions_model, sessions_model.created_at)},
        "completed": {
            "value": resolved,
            "rate": round(resolved * 100 / total, 1) if total else 0.0,
            **await daily(sessions_model, sessions_model.created_at, sessions_model.status == "resolved"),
        },
    }

    sessions = list(
        await db.scalars(
            select(sessions_model)
            .order_by(sessions_model.last_message_at.desc().nulls_last(), sessions_model.id.desc())
            .limit(limit)
        )
    )
    session_ids = [item.id for item in sessions] or [-1]
    latest_reply: dict[int, ChatMessages] = {}
    for message in await db.scalars(
        select(ChatMessages)
        .where(ChatMessages.session_id.in_(session_ids), ChatMessages.role == "assistant")
        .order_by(ChatMessages.id.desc())
    ):
        latest_reply.setdefault(message.session_id, message)

    def progress(session: ChatSessions) -> int:
        reply = latest_reply.get(session.id)
        if reply is None:
            return 0
        try:
            steps = json.loads(reply.steps_json or "[]")
        except json.JSONDecodeError:
            steps = []
        done = sum(1 for step in steps if isinstance(step, dict) and step.get("status") == "done")
        return min(100, round(done * 100 / BOARD_STEP_TOTAL))

    def stage(session: ChatSessions) -> str:
        if session.status == "resolved":
            return "completed"
        return "follow_up" if session.id in latest_reply else "pending"

    tickets = list(
        await db.scalars(
            select(tickets_model).where(ticket_kind).order_by(tickets_model.created_at.desc().nulls_last()).limit(limit)
        )
    )

    return {
        "kpis": kpis,
        "recent_tasks": [
            {
                "id": item.id,
                "title": item.title,
                "expert_name": item.expert_name,
                "intent": item.intent,
                "stage": stage(item),
                "progress": progress(item),
                "message_count": item.message_count or 0,
                "last_message_at": _iso(item.last_message_at) or _iso(item.created_at),
            }
            for item in sessions
        ],
        "consultations": [
            {
                "id": item.id,
                "title": item.title,
                "kind": item.kind,
                "tag": "售后" if "售后" in item.kind else "售前",
                "expert_name": item.expert_name,
                "status": item.status,
                "session_id": item.session_id,
                "summary": item.summary,
                "created_at": _iso(item.created_at),
            }
            for item in tickets
        ],
    }