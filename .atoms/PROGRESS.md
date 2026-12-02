---
last_updated: 2026-12-01T09:08:47Z
---

# Requirements & Progress

## Requirements Overview

- 对话模块：支持多轮问答输入与消息流式展示，并可视化执行步骤与执行结果/产出
- 首页模块：展示业务经营信息看板（核心经营指标概览）
- 资源模块：管理知识数据（知识库文档/条目）与产出结果（对话生成的交付物）
- 专家应用模块：支持创建与配置垂类专家，首期提供售前客服、售后客服两类
- 支持多专家切换与路由，对话可绑定指定专家
- 代码中提供智能体调用适配层，接口形态与真实后端服务对齐，便于后续替换

## User Stories

- 作为业务运营人员，我希望在首页一屏看到关键经营信息，以便快速掌握业务状况
- 作为客服人员，我希望在对话框中向售前/售后专家提问并获得带执行过程的回答，以便直接复用到实际服务中
- 作为知识管理员，我希望在资源模块集中管理知识数据，以便专家回答基于最新知识
- 作为平台管理员，我希望创建并配置垂类专家（角色、知识范围、话术风格），以便快速上线新的服务场景
- 作为使用者，我希望在多个专家之间切换并让问题路由到合适的专家，以便获得更专业的答复
- 作为开发者，我希望前端通过统一适配层调用智能体，以便后端上线真实服务时无需改动 UI

## Task Breakdown

| ID | Task | Assignee | Status | Deps |
|----|------|----------|--------|------|
| T1 | 搭建前端项目脚手架、路由与整体布局（侧边导航 + 主内容区） | Alex | done |  |
| T2 | 定义智能体调用适配层接口（会话创建、发消息、流式增量、执行步骤/结果回调、知识库检索）并实现模拟实现 | Alex | done | T1 |
| T3 | 实现对话模块：消息列表、输入框、流式回复渲染、执行步骤与结果展示 | Alex | done | T2 |
| T4 | 实现首页经营信息看板与模拟经营数据 | Alex | done | T1 |
| T5 | 实现资源模块：知识数据列表/详情管理与产出结果管理 | Alex | done | T1,T2 |
| T6 | 实现专家应用模块：专家列表、创建与配置表单（售前客服、售后客服） | Alex | done | T5 |
| T7 | 实现多专家切换与路由，并将选中专家绑定到对话会话 | Alex | done | T3,T6 |
| T8 | 补齐模拟数据与空态/异常态处理，联调全流程并自测演示路径 | Alex | done | T4,T7 |
| T9 | 按参考图科技化改版（深色侧栏+圆角画布+青蓝/紫渐变发光），各页面换深色令牌 | Alex | done | T8 |
| T10 | 首页仅保留统计经营信息+待跟进事项（后端 overview.follow_ups：需人工确认/待处理工单/未完成会话，可跳转） | Alex | done | T8 |
| T11 | 改版验证：tsc+lint+build 通过，渲染检查 | Alex | done | T9,T10 |
| T12 | 对话工作台按参考图改版：居中大标题+大圆角输入框（@指定专家、+快捷问题、路由/专家下拉、圆形发送）、历史会话抽屉、居中消息流 | Alex | done | T11 |
| T13 | 原型重设计：外壳（新建任务+三项导航+任务列表）、任务面板（图2红框：4统计+最近任务/最新咨询，GET /api/v1/agent/task-board）、资料库（图3表格：名称/所有者/位置/时间+标签页+类型筛选）、自动化（图4卡片+运行记录；表 scheduled_tasks/task_runs；网关 trigger 调度+/api/v1/trigger/callback） | Alex | done | T12 |
| T14 | T13 验证：tsc+lint+build、Playwright 三页核心路径、任务面板渲染检查 | Alex | done | T13 |
| T15 | 左下角用户面板（用户名/套餐/积分 GET /api/v1/account/profile 表 account_profiles、升级权益弹窗、设置=智能体 Base URL 配置 endpoint.ts、退出登录）；修复对话结果不返回（真实流式 delta + 取消流错误永久降级 Mock） | Alex | done | T14 |
| T16 | T15 验证：tsc+lint+build、Playwright 面板/权益/设置校验/测试连接/持久化、自定义 URL 与恢复默认后对话完整返回、退出登录、其他页面无回退、截图渲染检查 | Alex | done | T15 |

## Progress Log

- 2026-12-01 T1 完成：FuncSea full 模板初始化，前端路由 / /console /resources /experts + 墨绿侧栏外壳
- 2026-12-01 后端就绪：funcsea initialize READY；建 6 张业务表（experts/knowledge_items/deliverables/chat_sessions/chat_messages/business_metric_snapshots）并灌入种子数据
- 2026-12-01 T2 完成：服务端 agent_platform（路由/检索/AI 生成/指标）+ 前端五接口契约与 HTTP/SSE、本地双实现
- 2026-12-01 T3–T7 完成：对话工作台、经营总览、资源中心、专家应用四页全部落地，指标口径收敛到后端单点定义
- 2026-12-01 校验：tsc + eslint + vite build 通过；Preview 已启动
- 2026-12-01 T8 进行中：按首轮渲染反馈修正侧栏导航换行、专家分布图尺寸、趋势半日下探问题，并补入演示会话
- 2026-12-01 T9–T11 完成：科技深色改版（AppShell/主题令牌/四页）+ 首页仅留 KPI 与待跟进事项（overview.follow_ups 实时数据）；tsc+lint+build 通过，渲染检查通过
- 2026-12-01 T12 完成：对话工作台参考图式改版（仅改 Console.tsx，数据流/适配层/session 参数不变）；tsc+lint+build 通过
- 2026-12-01 T12 回归：修复 adapter.ts SSE 解析（后端 CRLF 分隔导致前端收不到事件并报“对话流中断”）；售后问题接口实测路由售后专家+流式+步骤+售后工单；/console?session=9 浏览器打开正常；渲染检查截图仍落在首页，/console 视觉未经自动检查确认
- 2026-12-01 修复历史会话无法跳转：根因为当前会话只在首次加载时由 ?session= 决定，抽屉点击/前进后退不改 URL 或不响应 URL；改为 URL 作为当前会话唯一来源（抽屉、新建、首条消息都写 URL，URL 变化触发加载）。Playwright 实测抽屉切换、新建后切回、后退/前进、直接访问 session=7 均正确；tsc+lint+build 通过
- 2026-12-01 T13–T14 完成：原型重设计（导航仅任务面板/资源中心/自动化；经营总览移至 /overview、专家应用与 /console 保留但不在导航）；新增 mcp==1.25.0 依赖与 services/gateway.py；Playwright 实测三页核心路径通过，网关 list_jobs 可连通；未在网关创建启用状态的真实调度，定时回调未实测

- 2026-12-01 T15–T16 完成：根因=流式接口先同步整轮生成再回放（~30s 无输出）+ 流错误后永久切 Mock；改为 prepare/stream_generate/finalize 三段、从模型 token 流增量解析 reply 发 delta（首字约 3s）；Base URL 作用于适配层全部方法，任务面板统计/资料库/自动化/账户仍走默认后端；当前 AI 余额不足(403)时走本地兜底，结果完整返回
- 2026-12-01 T17 完成：按 Hermes 协议文档接入 OpenAI 兼容模式（/v1/chat/completions + Bearer Key + [DONE] + hermes.tool.progress）；设置新增协议/API Key/模型；新增 external/begin、external/complete；文档仅到 1.1 节，/v1/runs 与 /api/sessions 细节缺失未接入；用本地模拟 Hermes 服务验证流式、鉴权 401、持久化与恢复默认；真实 Hermes 实例未连通测试
- 2026-12-01 T18 完成：默认绑定 Hermes（平台代理）：后端 /api/v1/agent/hermes/chat（读 HERMES_BASE_URL/HERMES_API_KEY，SSE 原样转发）与 /hermes/health；实测 v0.21.4 连通，返回 choices[].delta.content + reasoning_content(不展示) + event: hermes.tool.progress{tool,emoji,label,toolCallId,status} + [DONE]；解析补 toolCallId/tool、完成事件保留 label；页面实测会话 24（问答）、25（售后）逐字返回并持久化；tsc+lint+build 通过
