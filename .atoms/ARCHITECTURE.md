---
last_updated: 2026-12-01T01:45:00Z
---

# Architecture Design

## System Overview

智品Agent 是前后端分离的 Agent 运营平台：React + Vite 前端（`app/frontend`）通过 `@metagptx/web-sdk` 访问 FastAPI 后端（`app/backend`），数据落在 Atoms Cloud PostgreSQL，答复生成走后端 AIHub（模型 `claude-opus-5`）。

四个页面共享同一套数据口径：经营总览、对话工作台、资源中心、专家应用。

## Tech Stack

| 层 | 选型 |
|---|---|
| 前端 | React 18 + TypeScript + Vite + Tailwind + shadcn/ui + Recharts + markdown-to-jsx |
| 后端 | FastAPI + SQLAlchemy 2.0 AsyncSession + SSE（sse-starlette） |
| 数据 | Atoms Cloud PostgreSQL（FuncSea，db_mode=single） |
| AI | `services/aihub.py` → `GenTxtRequest(model="claude-opus-5")` |
| 鉴权 | FuncSea 内置 OIDC（`dependencies/auth.get_current_user`），未新建第二套用户体系 |

## 智能体调用适配层接口契约

前端契约文件：`app/frontend/src/lib/agent/types.ts`（`AgentAdapter`）；实现：`src/lib/agent/adapter.ts`（`HttpAgentAdapter` / `MockAgentAdapter`）。
UI 只依赖 `agentAdapter`，替换真实智能体服务时只改适配层实现，页面零改动。

五个必需接口与后端路由一一对应：

| # | 契约方法 | HTTP 接口 | 说明 |
|---|---|---|---|
| 1 | `createSession({expert_id?, title?})` | `POST /api/v1/agent/session/create` | 返回 `{session}`；未指定专家时绑定首个启用专家 |
| 2 | `sendMessage({message, session_id?, expert_id?, auto_route?})` | `POST /api/v1/agent/message/send` | 一次完整 turn（非流式兜底），返回 `TurnResponse` |
| 3 | `streamMessage(input, callbacks)` | `GET /api/v1/agent/message/stream`（SSE） | 事件：`session` → `step`(多次) → `delta`(多次) → `result` → `done`，异常走 `error` |
| 4 | `onStep` / `onResult` 回调 | 同上 SSE 事件体 | `step` 载荷 `{id,title,detail,status,duration_ms}`；`result` 载荷 `{message,routing,follow_up_questions,model,fallback}`，`message.result` 为交付物 |
| 5 | `retrieveKnowledge(query, categories?, limit?)` | `POST /api/v1/agent/knowledge/retrieve` | 按专家知识范围过滤 `status=enabled`，返回带 `score` 的命中条目 |

辅助接口：`GET /api/v1/agent/sessions`（会话列表）、`GET /api/v1/agent/session/{id}`（历史含步骤/结果）、`GET /api/v1/agent/metrics/overview`（经营看板）。

降级策略：仅默认后端网络不可达时切 `MockAgentAdapter`；自定义地址或 OpenAI 模式下直接报错，不静默降级；配置变更重置降级状态。

### 外部智能体（OpenAI 兼容 / Hermes API Server v0.21.4）

配置（`src/lib/agent/endpoint.ts`，localStorage `zhipin.agentConfig`）：`protocol`（`zhipin` | `openai`）、`baseUrl`（自动去掉末尾 `/v1`）、`apiKey`（仅存浏览器本地）、`model`（默认 `hermes-agent`）。

OpenAI 模式下一轮对话（`src/lib/agent/openaiTransport.ts`）：
1. 默认后端 `POST /api/v1/agent/message/external/begin` → 写用户消息、专家路由、知识检索，返回 `{session,user_message,steps,system_prompt(含知识依据),history,expert_id}`。
2. 浏览器 `POST {base}/v1/chat/completions`，Header `Authorization: Bearer <key>`，body `{model,stream:true,messages:[system,...history,user]}`；解析 `data: {choices[].delta.content}` 到 `data: [DONE]`；`event: hermes.tool.progress`（或 `object=hermes.tool.progress`）映射为 `tool:<id>` 执行步骤。
3. 默认后端 `POST /api/v1/agent/message/external/complete` `{session_id,user_message_id,expert_id,reply,model,duration_ms,steps}` → 持久化答复、步骤、知识引用、交付物，返回 `result` 载荷。
连通性测试：`GET {base}/health`（`status=ok`）+ `GET {base}/v1/models`（带 Bearer，校验鉴权）。
走默认后端的能力：会话创建/列表/历史、意图路由、知识检索、执行步骤持久化、交付物、经营统计。

默认绑定（`protocol=hermes`）：前端请求平台代理 `POST /api/v1/agent/hermes/chat`（body `{messages, model}`），后端从环境变量 `HERMES_BASE_URL`（含 `/v1`）与 `HERMES_API_KEY` 组装 `POST {base}/chat/completions`（`stream:true`, `model=hermes-agent`）并原样转发 SSE；连通性 `GET /api/v1/agent/hermes/health`（上游 `/health` + `/v1/models`）。密钥不下发前端，且避免 https 预览请求 http 上游的混合内容拦截。
实测返回格式（v0.21.4）：`data: {choices:[{delta:{role|reasoning_content|content}, finish_reason}]}`，结尾 `data: [DONE]`；工具事件 `event: hermes.tool.progress` + `data: {tool, emoji, label, toolCallId, status: running|completed}`（completed 不带 label）。前端只展示 `content`，`reasoning_content` 忽略。

## 经营指标单一口径

定义只在 `app/backend/services/agent_platform.py::METRIC_DEFINITIONS` 出现一次，经 `GET /api/v1/agent/metrics/overview` 返回给首页；对话结果写入 `deliverables` 与 `chat_sessions.converted`，看板再从这两处聚合，因此「会话转化率」「产出交付物」与对话执行结果同源。

- 对话量：周期内新建会话数（多轮只计 1 次）
- 会话转化率：产生有效交付物的会话数 ÷ 同期对话量
- 知识命中率：命中至少 1 条知识的答复数 ÷ 同期答复总数
- 产出交付物：周期内归档到资源中心的交付物数

趋势窗口只统计已结束的自然日，`today` 字段单独返回当日实时值，避免半日数据造成假性下滑。

## Module Design

| Module | Responsibility | Key Files |
|---|---|---|
| 应用外壳 | 侧栏导航 + 四路由 | `src/App.tsx`、`src/components/shell/AppShell.tsx` |
| 经营总览 | 4 指标卡（含口径 Popover）、双系列趋势、专家分布、最近会话、交付物、知识 Top5 | `src/pages/Dashboard.tsx` |
| 对话工作台 | 会话列表、专家切换、意图路由开关、流式答复、执行步骤时间线、结果卡预览/归档 | `src/pages/Console.tsx`、`components/console/*` |
| 资源中心 | 知识数据（检索/筛选/新建/启停/预览）与产出结果（预览/归档） | `src/pages/Resources.tsx` |
| 专家应用 | 专家卡片、创建与编辑（角色设定、知识范围、话术、欢迎语、升级规则） | `src/pages/Experts.tsx` |
| 适配层 | 五接口契约 + HTTP/SSE 与本地实现 | `src/lib/agent/{types,adapter,data,seed,mockData}.ts` |
| 后端编排 | 路由、检索、AI 生成与校验、落库、指标聚合 | `app/backend/services/agent_platform.py`、`routers/agent_platform.py` |

## Tech Decisions

| Decision | Choice | Rationale |
|----------|--------|-----------|
| 流式实现 | SSE 命名事件（step/delta/result） | 与真实智能体回调形态一致，前端解析逻辑可复用 |
| AI 输出 | 严格 JSON + 一次修复重试 + 本地兜底 | 关键结构化输出不可裸 `json.loads`，失败也要给用户可见结果 |
| 检索 | 中文二元组 + 拉丁词根打分，按专家知识范围过滤 | 无需向量库即可演示命中与溯源，接口形态对齐真实检索 |
| 持久化 | 后端表而非 localStorage | 专家配置、知识、产出、会话需跨会话留存 |
| 指标口径 | 后端单点定义 + 前端只渲染 | 避免多处重复定义导致口径漂移 |

## File Tree Plan

```
app/backend/
  services/agent_platform.py   # 编排/检索/生成/指标
  routers/agent_platform.py    # 五接口 + 会话/指标
app/frontend/src/
  lib/agent/{types,adapter,data,seed,mockData}.ts
  components/shell/AppShell.tsx
  components/console/{StepTimeline,ResultCard}.tsx
  pages/{Dashboard,Console,Resources,Experts}.tsx
```

## Implementation Guide

- 前端校验：`cd app/frontend && pnpm exec tsc -p tsconfig.app.json --noEmit && pnpm run lint && pnpm run build`
- 后端校验：`cd app/backend && python -m py_compile services/agent_platform.py routers/agent_platform.py`
- 数据表：`experts`、`knowledge_items`、`deliverables`、`chat_sessions`、`chat_messages`、`business_metric_snapshots`
- 新增专家→对话工作台立即可选；对话产生交付物→资源中心与首页交付物计数同步变化