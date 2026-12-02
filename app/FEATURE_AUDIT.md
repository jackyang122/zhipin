# 项目全局功能检查与清理报告

> 检查范围：`5db36cc0d6ab4a7197c3adcec6b1e4c0-code/app`（前端 React + TypeScript + Vite，后端 FastAPI + SQLAlchemy）

---

## 一、已保留的完整实现功能清单

### 1. 前端核心业务页面（均有真实后端 API 支撑）
| 模块 | 路由 | 对应文件 | 实现状态 |
| :--- | :--- | :--- | :--- |
| **导购仿真沙盒与接待监控** | `/` | `src/pages/GuideSandbox.tsx` | **已实现**。支持商品场景切换、`@SKU` 关联、销售策略切换、SSE 流式问答、合规防幻觉校验、纠正话术/教它推品、以及基于 `/api/v1/guide/report` 的沙盒会话监控。*(注：监控页标注当前展示沙盒会话，真实 C 端买家流量待线上接入)* |
| **导购战报** | `/report` | `src/pages/GuideReport.tsx` | **已实现**。对接 `/api/v1/guide/report`，展示归因 GMV、引导会话数、转化率及近期归因明细。 |
| **商品知识库** | `/products` | `src/pages/ProductLibrary.tsx` | **已实现**。支持护肤商品 SKU 的检索、新建、编辑、主推/库存/上下架状态管理，对接 `/api/v1/guide/*` 与商品接口。 |
| **推品与红线** | `/redlines` | `src/pages/Redlines.tsx` | **已实现**。支持违禁词拦截/标记/替换词配置、启停切换、新增与保存。 |
| **精灵球配置** | `/orb` | `src/pages/OrbSettings.tsx` | **已实现**。支持精灵球名称、主题色、尺寸、悬浮位置、主动欢迎气泡与迷你商品卡片开关配置，并与右侧预览实时联动。 |
| **C 端小程序精灵球实时预览** | 右侧常驻面板 | `src/components/guide/PhonePreview.tsx` | **已实现**。实时联动沙盒推荐与精灵球配置，支持展开半屏智能导购抽屉及一键复制微信小程序组件代码（wxml / wxss / js / json）。 |
| **账户资料与接口设置** | 左下角用户面板 | `src/components/shell/UserPanel.tsx`、`SettingsDialog.tsx` | **已实现**。对接 `/api/v1/account/profile`，支持切换接口模式（Hermes 代理 / 智品接口 / OpenAI 兼容）、服务地址配置及连通性测试。 |
| **认证回调页面** | `/auth/callback`、`/auth/error` | `src/pages/AuthCallback.tsx`、`AuthError.tsx` | **已实现**。处理平台 OAuth 登录回调与错误展示。 |

### 2. 后端服务与 API 路由
后端 `app/backend/routers/` 下共 24 个路由模块均无 `NotImplementedError`、`501` 或空桩实现，核心业务由以下模块支撑：
- **导购大脑核心**（`guide.py`、`guide_attributions.py`、`skincare_products.py`、`reply_corrections.py`、`merchant_configs.py`）：13 个导购业务接口 + 实体 CRUD，已接入本地 SQLite 数据库（`local_dev.db`）。
- **智能体与流式代理**（`agent_platform.py`、`chat_sessions.py`、`chat_messages.py`）：13 个智能体对话与 Hermes 代理转发接口，支持 SSE 流式输出与本地兜底。
- **账户、认证与系统设置**（`account.py`、`account_profiles.py`、`auth.py`、`user.py`、`settings.py`、`health.py`）。

---

## 二、已删除的未实现 / 废弃无入口功能

本次全局检查中，确认以下模块属于**未接入实际业务逻辑的占位功能**或**已从导航栏下线的废弃遗留代码**，已全部删除并清理相关引用：

| 删除项 | 原路径 | 判定原因 | 处理方式 |
| :--- | :--- | :--- | :--- |
| **升级权益弹窗** | `src/components/shell/UpgradeDialog.tsx` | 页面内明确提示“在线购买暂未接入，升级请联系商务顾问开通”，点击“联系商务开通”仅关闭弹窗，无实际业务实现。 | 删除文件，并从 `UserPanel.tsx` 移除“升级权益”入口按钮。 |
| **孤立未引用模板页** | `src/pages/HomePage.tsx`、`Index.tsx`、`LogoutCallbackPage.tsx` | 未在 `App.tsx` 路由中注册，全项目无任何引用。 | 直接删除。 |
| **遗留博客模板** | `src/pages/blog/`、`src/components/blog/` | 模板残留博客页面与组件，未在当前应用中启用且无引用。 | 整目录删除。 |
| **已下线旧版页面及组件** | `src/pages/TaskPanel.tsx`、`<br>Automation.tsx`、`Dashboard.tsx`、`Console.tsx`、`Resources.tsx`、`Experts.tsx`、`src/components/console/` | `App.tsx` 中已明确标注 `Legacy pages: removed from navigation`，在当前“智品导购大脑”导航中无入口。 | 删除上述页面与组件目录，并清理 `App.tsx` 中的对应遗留路由。 |

---

## 三、清理后验证结果
- **TypeScript 类型检查**（`npx tsc --noEmit`）：通过（退出码 `0`，无编译与引用错误）。
- **后端服务**（`uvicorn main:app --port 8000`）：所有路由正常加载，`/api/v1/guide/bootstrap` 返回 `200 OK`。
