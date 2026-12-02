"""HTTP surface of the agent adapter layer.

Five endpoints mirror the contract of a real agent backend, so the frontend
transport can be swapped without touching UI code:

1. POST /api/v1/agent/session/create    -> create a conversation session
2. POST /api/v1/agent/message/send      -> one turn (non-streaming fallback)
3. GET  /api/v1/agent/message/stream    -> SSE: step / result / delta callbacks
4. GET  /api/v1/agent/session/{id}      -> conversation history with steps/results
5. POST /api/v1/agent/knowledge/retrieve-> scoped knowledge retrieval
"""

from __future__ import annotations

import json
import logging
import os
import time
from typing import AsyncGenerator, Literal, Optional

import httpx

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field
from sqlalchemy import desc, select
from sqlalchemy.ext.asyncio import AsyncSession
from sse_starlette.sse import EventSourceResponse

from core.database import get_db
from models.chat_sessions import ChatSessions
from services import agent_platform as platform
from services import guide as guide_service

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/agent", tags=["agent"])


class SessionCreateRequest(BaseModel):
    expert_id: Optional[int] = None
    title: Optional[str] = None


class MessageSendRequest(BaseModel):
    message: str = Field(min_length=1, max_length=4000)
    session_id: Optional[int] = None
    expert_id: Optional[int] = None
    auto_route: bool = True


class KnowledgeRetrieveRequest(BaseModel):
    query: str = Field(min_length=1, max_length=500)
    categories: Optional[list[str]] = None
    limit: int = Field(default=4, ge=1, le=10)


class GuideTurn(BaseModel):
    """Merchant guide context: sales strategy, simulated page SKU and @-referenced SKUs."""

    strategy: str = Field(default=guide_service.DEFAULT_STRATEGY, max_length=20)
    scene_sku: Optional[str] = Field(default=None, max_length=40)
    sku_refs: list[str] = Field(default_factory=list, max_length=10)


class ExternalBeginRequest(MessageSendRequest):
    guide: Optional[GuideTurn] = None


class ExternalCompleteRequest(BaseModel):
    session_id: int
    user_message_id: int
    expert_id: Optional[int] = None
    auto_route: bool = True
    reply: str = Field(min_length=1, max_length=40000)
    model: str = Field(default="hermes-agent", max_length=120)
    duration_ms: int = 0
    steps: list[dict] = Field(default_factory=list)
    guide: Optional[GuideTurn] = None


@router.post("/message/external/begin")
async def external_begin(data: ExternalBeginRequest, db: AsyncSession = Depends(get_db)):
    """Open a turn answered by an external agent: store the user message, route, retrieve.

    Returns the session, route/retrieve steps, plain-text system prompt (with the
    knowledge block) and recent history so the browser can call the external
    OpenAI-compatible endpoint itself.
    """
    try:
        ctx = await platform.prepare_turn(
            db,
            session_id=data.session_id,
            message=data.message.strip(),
            expert_id=data.expert_id,
            auto_route=data.auto_route,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    system_prompt = platform.external_system_prompt(ctx["expert"], ctx["hits"])
    text = data.message.strip()
    if data.guide:
        await guide_service.ensure_seed(db)
        ctx["hits"] = await guide_service.product_hits(db, text, data.guide.scene_sku, data.guide.sku_refs)
        ctx["retrieve_title"] = "商品参数库检索"
        system_prompt = await guide_service.build_guide_prompt(
            db, strategy=data.guide.strategy, scene_sku=data.guide.scene_sku, sku_refs=data.guide.sku_refs
        )
        session = ctx["session"]
        head = text.split("：", 1)[0].strip()
        if (session.message_count or 0) == 0 and "：" in text and 2 <= len(head) <= 16:
            session.title = head
            await db.commit()
        await db.refresh(session)
        await db.refresh(ctx["user_message"])
    elif ctx.get("guide_prompt"):
        # Regular chat gets the same catalog, rules and ```products``` card format as the guide
        # sandbox; knowledge entries are appended only when something matched, so the model is
        # never told "nothing retrieved" for product questions.
        ctx["retrieve_title"] = "商品参数库检索"
        kb_hits = [hit for hit in ctx["hits"] if hit.get("source") != "商品参数库"]
        system_prompt = ctx["guide_prompt"] + (f"\n\n{platform._knowledge_block(kb_hits)}" if kb_hits else "")
    response = {
        "session": platform._session_row(ctx["session"]),
        "user_message": platform._message_row(ctx["user_message"]),
        "steps": platform.turn_steps(ctx),
        "system_prompt": system_prompt,
        "history": [
            {"role": item.role, "content": (item.content or "")[:1500]}
            for item in ctx["history"]
            if item.role in ("user", "assistant") and item.content
        ],
        "expert_id": ctx["expert"].id,
    }
    if data.guide:
        await guide_service.register_session(db, response["session"]["id"])
    return response


@router.post("/message/external/complete")
async def external_complete(data: ExternalCompleteRequest, db: AsyncSession = Depends(get_db)):
    """Persist the external agent's final answer with steps, refs and optional deliverable."""
    try:
        ctx = await platform.load_turn_context(
            db,
            session_id=data.session_id,
            user_message_id=data.user_message_id,
            expert_id=data.expert_id,
            auto_route=data.auto_route,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    ctx["model_label"] = data.model
    reply = data.reply
    extra_steps = data.steps[:20]
    if data.guide or "```products" in reply:
        # Compliance (banned words + unknown SKUs) runs once inside finalize_turn.
        await guide_service.ensure_seed(db)
        ctx["hits"] = await guide_service.product_hits(db, ctx["message"], data.guide.scene_sku if data.guide else None, data.guide.sku_refs if data.guide else [])
        ctx["retrieve_title"] = "商品参数库检索"
    payload = {
        "intent": ctx["routing"]["intent"],
        "reply": reply,
        "follow_up_questions": [],
        "deliverable": None,
        "fallback": False,
        "duration_ms": data.duration_ms,
        "engine_note": "外部智能体",
        "extra_steps": extra_steps,
    }
    turn = await platform.finalize_turn(db, ctx, payload)
    return {
        "session": turn["session"],
        "message": turn["message"],
        "routing": turn["routing"],
        "follow_up_questions": turn["follow_up_questions"],
        "model": turn["model"],
        "fallback": False,
    }


# ---------------------------------------------------------------------------
# Hermes (OpenAI-compatible) proxy: the key never reaches the browser and the
# https preview avoids mixed-content blocking of the http upstream.
# ---------------------------------------------------------------------------

HERMES_DEFAULT_MODEL = "hermes-agent"


def _hermes_config() -> tuple[str, str, str]:
    """Return (root, api_base, key) from runtime env; api_base always ends with /v1."""
    base = (os.environ.get("HERMES_BASE_URL") or "").strip().rstrip("/")
    key = (os.environ.get("HERMES_API_KEY") or "").strip()
    if not base or not key:
        raise HTTPException(status_code=503, detail="平台未配置 Hermes 服务（HERMES_BASE_URL / HERMES_API_KEY）")
    api = base if base.endswith("/v1") else f"{base}/v1"
    return api[: -len("/v1")], api, key


class HermesMessage(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str = Field(max_length=20000)


class HermesChatRequest(BaseModel):
    messages: list[HermesMessage] = Field(min_length=1, max_length=40)
    model: str = Field(default=HERMES_DEFAULT_MODEL, max_length=120)


@router.get("/hermes/health")
async def hermes_health():
    """Connectivity probe through the backend: upstream /health + authenticated /v1/models."""
    try:
        root, api, key = _hermes_config()
    except HTTPException as exc:
        return {"ok": False, "message": exc.detail}
    started = time.perf_counter()
    try:
        async with httpx.AsyncClient(timeout=10) as client:
            health = await client.get(f"{root}/health")
            models = await client.get(f"{api}/models", headers={"Authorization": f"Bearer {key}"})
    except httpx.HTTPError as exc:
        return {"ok": False, "message": f"无法连接 Hermes 服务（{type(exc).__name__}）"}
    latency_ms = int((time.perf_counter() - started) * 1000)
    version = None
    try:
        version = health.json().get("version")
    except ValueError:
        pass
    if models.status_code in (401, 403):
        return {"ok": False, "latency_ms": latency_ms, "version": version, "message": "Hermes 鉴权失败（401），请检查平台密钥"}
    model_ids: list[str] = []
    if models.status_code == 200:
        try:
            model_ids = [item.get("id") for item in models.json().get("data", []) if item.get("id")]
        except ValueError:
            pass
    ok = health.status_code == 200 and models.status_code == 200
    return {
        "ok": ok,
        "latency_ms": latency_ms,
        "version": version,
        "models": model_ids,
        "message": f"连接成功，鉴权通过 · v{version} · {latency_ms} ms" if ok else f"Hermes 返回 {health.status_code}/{models.status_code}",
    }


@router.post("/hermes/chat")
async def hermes_chat(data: HermesChatRequest):
    """Relay ``POST {HERMES_BASE_URL}/chat/completions`` (stream=true) SSE bytes unchanged."""
    _, api, key = _hermes_config()
    client = httpx.AsyncClient(timeout=httpx.Timeout(connect=15, read=300, write=30, pool=15))
    request = client.build_request(
        "POST",
        f"{api}/chat/completions",
        headers={"Authorization": f"Bearer {key}", "Accept": "text/event-stream"},
        json={
            "model": data.model or HERMES_DEFAULT_MODEL,
            "stream": True,
            "messages": [message.model_dump() for message in data.messages],
        },
    )
    try:
        upstream = await client.send(request, stream=True)
    except httpx.HTTPError as exc:
        await client.aclose()
        logger.warning("Hermes connect failed: %s", type(exc).__name__)
        raise HTTPException(status_code=502, detail="无法连接 Hermes 服务") from exc
    if upstream.status_code != 200:
        body = (await upstream.aread()).decode("utf-8", errors="ignore")[:300]
        await upstream.aclose()
        await client.aclose()
        status = upstream.status_code if upstream.status_code in (400, 401, 403, 404, 429) else 502
        raise HTTPException(status_code=status, detail=f"Hermes 返回 {upstream.status_code}：{body}")

    async def relay() -> AsyncGenerator[bytes, None]:
        try:
            async for chunk in upstream.aiter_raw():
                yield chunk
        except httpx.HTTPError as exc:
            logger.warning("Hermes stream interrupted: %s", type(exc).__name__)
            yield 'data: {"error": {"message": "外部智能体流式连接中断"}}\n\n'.encode()
        finally:
            await upstream.aclose()
            await client.aclose()

    return StreamingResponse(
        relay(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/health")
async def health():
    """Lightweight probe used by the frontend endpoint settings connectivity test."""
    try:
        _, _, model = platform._resolve_env_agent()
    except platform.HermesConfigError as exc:
        return {"ok": False, "service": "zhipin-agent", "message": str(exc)}
    return {"ok": True, "service": "zhipin-agent", "model": model}


@router.get("/sessions")
async def list_sessions(db: AsyncSession = Depends(get_db)):
    rows = list(
        await db.scalars(
            select(ChatSessions).order_by(desc(ChatSessions.last_message_at).nulls_last()).limit(60)
        )
    )
    return {
        "items": [
            {
                "id": row.id,
                "title": row.title,
                "expert_id": row.expert_id,
                "expert_name": row.expert_name,
                "expert_category": row.expert_category,
                "intent": row.intent,
                "status": row.status,
                "converted": bool(row.converted),
                "message_count": row.message_count or 0,
                "preview": row.preview,
                "last_message_at": platform.to_iso(row.last_message_at),
            }
            for row in rows
        ]
    }


@router.post("/session/create")
async def create_session(data: SessionCreateRequest, db: AsyncSession = Depends(get_db)):
    return await platform.create_session(db, expert_id=data.expert_id, title=data.title)


@router.get("/session/{session_id}")
async def get_session(session_id: int, db: AsyncSession = Depends(get_db)):
    conversation = await platform.load_conversation(db, session_id)
    if conversation is None:
        raise HTTPException(status_code=404, detail="会话不存在")
    return conversation


@router.post("/message/send")
async def send_message(data: MessageSendRequest, db: AsyncSession = Depends(get_db)):
    try:
        return await platform.handle_turn(
            db,
            session_id=data.session_id,
            message=data.message.strip(),
            expert_id=data.expert_id,
            auto_route=data.auto_route,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@router.get("/message/stream")
async def stream_message(
    message: str,
    session_id: Optional[int] = None,
    expert_id: Optional[int] = None,
    auto_route: bool = True,
    db: AsyncSession = Depends(get_db),
) -> EventSourceResponse:
    """SSE stream: ``session`` -> ``step`` -> live ``delta`` tokens -> ``result`` -> ``done``.

    Deltas are decoded from the model's token stream as it is generated, so
    the reply appears progressively instead of after the whole turn finishes.
    """

    def event(name: str, data: dict) -> dict:
        return {"event": name, "data": json.dumps(data, ensure_ascii=False)}

    async def event_generator() -> AsyncGenerator[dict, None]:
        text = message.strip()
        try:
            yield event("step", {"id": "route", "title": "意图识别与专家路由", "status": "running"})
            ctx = await platform.prepare_turn(
                db, session_id=session_id, message=text, expert_id=expert_id, auto_route=auto_route
            )
            yield event(
                "session",
                {
                    "session": platform._session_row(ctx["session"]),
                    "user_message": platform._message_row(ctx["user_message"]),
                },
            )
            for step in platform.turn_steps(ctx):
                yield event("step", step)
            yield event(
                "step",
                {"id": "generate", "title": "模型生成答复", "detail": f"{platform.active_model_name()} · 生成中", "status": "running"},
            )
            payload: dict | None = None
            async for kind, value in platform.stream_generate_turn(
                ctx["expert"], text, ctx["hits"], ctx["history"], ctx.get("guide_prompt")
            ):
                if kind == "delta":
                    yield event("delta", {"content": value})
                else:
                    payload = value
            assert payload is not None
            turn = await platform.finalize_turn(db, ctx, payload)
        except ValueError as exc:
            yield event("error", {"detail": str(exc)})
            return
        except Exception as exc:  # noqa: BLE001
            logger.error("stream_message failed: %s", exc)
            yield event("error", {"detail": "对话服务暂时不可用，请重试"})
            return

        for step in turn["message"]["steps"][2:]:
            yield event("step", step)

        yield {
            "event": "result",
            "data": json.dumps(
                {
                    "message": turn["message"],
                    "routing": turn["routing"],
                    "follow_up_questions": turn["follow_up_questions"],
                    "model": turn["model"],
                    "fallback": turn["fallback"],
                },
                ensure_ascii=False,
            ),
        }
        yield {"event": "done", "data": json.dumps({"ok": True}, ensure_ascii=False)}

    return EventSourceResponse(event_generator(), ping=15)


@router.post("/knowledge/retrieve")
async def retrieve(data: KnowledgeRetrieveRequest, db: AsyncSession = Depends(get_db)):
    hits = await platform.retrieve_knowledge(db, data.query, data.categories, data.limit)
    return {"items": hits, "total": len(hits)}


@router.get("/task-board")
async def task_board(limit: int = 6, db: AsyncSession = Depends(get_db)):
    """任务面板统计：进行中任务、待处理咨询、任务清单、已完成任务 + 最近任务 / 最新咨询。"""
    return await platform.task_board(db, limit=max(1, min(limit, 30)))


@router.get("/metrics/overview")
async def metrics_overview(days: int = 14, db: AsyncSession = Depends(get_db)):
    return await platform.overview(db, days=days)