# 当前对话问答实现说明

本文档说明当前项目中**智品 Agent 对话问答**的完整端到端实现，涵盖前端请求、后端编排、环境变量路由、流式生成、异常报错与落库归档。

---

## 1. 整体架构概览

```text
前端 (SettingsDialog / HttpAgentAdapter)
  │  GET /api/v1/agent/message/stream (SSE)
  ▼
后端路由 (app/backend/routers/agent_platform.py)
  ├─ 1. prepare_turn()          ──► 会话加载 + 意图/专家路由 + 知识库检索
  ├─ 2. stream_generate_turn()  ──► 读取 .env (HERMES_BASE_URL / HERMES_API_KEY) 调用 Hermes
  └─ 3. finalize_turn()         ──► 落库消息、步骤、参考知识与可选交付物
```

---

## 2. 前端交互与配置

### 2.1 接口配置（仅保留智品接口）
- **文件**：
  - `app/frontend/src/lib/agent/endpoint.ts`
  - `app/frontend/src/components/shell/SettingsDialog.tsx`
- **逻辑**：
  - 协议固定为 `zhipin`（`/api/v1/agent/*`），配置保存在浏览器 `localStorage`（`zhipin.agentConfig`）。
  - `baseUrl` 留空时默认请求当前站点同源 `/api`；若填写自定义地址，会通过 `normalizeBaseUrl` 校验协议与格式。
  - 点击设置弹窗中的**测试连接**时，前端调用 `GET {baseUrl}/api/v1/agent/health`，并直接展示后端返回的连接状态或错误提示 `message`。

### 2.2 对话请求与流式消费
- **文件**：`app/frontend/src/lib/agent/adapter.ts`
- **逻辑**：
  - `HttpAgentAdapter.streamMessage` 发起 `GET /api/v1/agent/message/stream`（`Accept: text/event-stream`）。
  - 监听后端推送的 SSE 命名事件：
    - `session`：返回新建或已有的会话信息及用户消息记录。
    - `step`：实时更新执行步骤（意图识别、知识检索、模型生成、产出归档）。
    - `delta`：增量渲染模型输出的文本内容。
    - `result`：返回完整助手消息、路由结果、追问建议与模型标识。
    - `done`：流结束。
    - `error`：展示后端返回的错误提示（如 Hermes 未配置）。

---

## 3. 后端问答编排流程

核心逻辑分布在 `app/backend/routers/agent_platform.py` 与 `app/backend/services/agent_platform.py`。

### 3.1 环境路由与强校验
- **函数**：`_resolve_env_agent()`、`active_model_name()`（`app/backend/services/agent_platform.py`）
- **逻辑**：
  - 从运行时环境变量（`app/backend/.env`）读取：
    - `HERMES_BASE_URL`（自动去除末尾 `/` 并补齐 `/v1`）
    - `HERMES_API_KEY`
    - `HERMES_MODEL`（可选，默认 `hermes-agent`）
  - **未配置直接报错**：若 `HERMES_BASE_URL` 或 `HERMES_API_KEY` 缺失，立即抛出 `HermesConfigError(ValueError)`，提示：
    > `平台未配置 Hermes 服务，请在后端 .env 中设置 HERMES_BASE_URL 和 HERMES_API_KEY`
  - `/api/v1/agent/health` 同样会调用 `_resolve_env_agent()` 检查配置，未配置时返回 `{"ok": false, "message": "..."}`。

### 3.2 阶段一：`prepare_turn`（会话、路由与知识检索）
1. **会话管理**：根据 `session_id` 加载 `ChatSessions`，为空时自动创建新会话。
2. **意图识别与专家路由**：调用 `pick_expert`，结合关键词规则（`PRESALE_KEYWORDS` / `AFTERSALE_KEYWORDS`）与专家配置自动选择或沿用当前专家。
3. **历史上下文**：从 `ChatMessages` 拉取当前会话最近 8 条消息（按顺序裁剪）。
4. **知识库检索**：调用 `retrieve_knowledge(db, message, categories, limit=4)`：
   - 仅检索 `KnowledgeItems` 中 `status == "enabled"` 的条目。
   - 按中英文分词命中标题（权重 `2.4`）和正文/摘要/标签（权重 `0.55`）打分，返回前 4 条。
   - 若限定分类未命中，会回退到全量启用知识库打分（权重乘以 `0.8`）。
5. **落库用户消息**：写入 `ChatMessages`，并更新会话标题、意图与预览摘要。

### 3.3 阶段二：`stream_generate_turn`（模型流式生成与校验）
1. **拼装提示词（`_turn_messages`）**：
   - System Prompt（`_build_system_prompt`）：注入专家定位、话术风格、知识范围、升级规则，并要求输出包含 `intent`、`reply`、`follow_up_questions`、`deliverable` 的严格 JSON。
   - 历史消息：附带最近 8 条对话（每条截断至 1500 字）。
   - User Prompt：通过 `_knowledge_block(hits)` 拼入本轮命中的知识片段与客户问题。
2. **调用 Hermes（`_stream_model_text`）**：
   - 使用 `AsyncOpenAI(api_key=api_key, base_url=api_base)` 请求 `${HERMES_BASE_URL}/v1/chat/completions`（`stream=True`）。
   - 通过 `extract_partial_reply` 实时从流式 JSON 中解码 `reply` 字段增量，推送 `delta` 事件。
3. **结果解析与容错**：
   - 优先使用 `validate_turn_payload` 解析完整 JSON。
   - 若模型返回的是纯 Markdown 文本（非 JSON 包装且长度 `>= 8`），自动包装为标准响应结构。
   - 若为不完整 JSON，尝试调用 `_repair_payload` 修复一次。
4. **错误与降级处理**：
   - **`HermesConfigError` 不降级**：直接向上抛出，由 SSE 路由返回 `error` 事件（或同步接口返回 HTTP `400`），前端直接提示用户补齐 `.env` 配置。
   - **其他模型调用异常**：降级到 `_fallback_turn` 本地规则，若命中知识则基于首条知识生成模板回复，未命中则提示补充信息。

### 3.4 阶段三：`finalize_turn`（归档与落库）
1. **交付物生成**：若模型返回了 `deliverable` 或问题命中交付触发词且有知识依据，则写入 `Deliverables` 表并将当前会话标记为已转化（`converted = True`）。
2. **消息与步骤落库**：将 `reply`、执行步骤 `steps_json`（路由、检索、模型生成、产出归档）、参考知识 `refs_json` 写入 `ChatMessages` 并更新 `ChatSessions` 统计信息。
3. **推送完成**：SSE 路由依次发送剩余 `step`、`result` 与 `done` 事件。

---

## 4. 相关扩展模块说明

项目中另有一套商品导购业务模块位于 `app/backend/services/guide.py`（包含商品参数库检索 `product_hits`、导购提示词 `build_guide_prompt`、红线词与 SKU 防幻觉校验 `check_text`），目前尚未接入 `services/agent_platform.py` 的智品主对话链路，后续如需升级为“商品参数库 + 知识库”双路问答，可直接在该模块基础上集成。
