# 智品Agent 设计规范（科技深色版）

参考：用户提供的界面截图（深色侧栏 + 大圆角主画布 + 顶部状态栏），在此基础上做科技化处理。

## 布局
- 左侧深色侧栏 256px（品牌标识、工作空间状态、垂直导航、底部提示卡）；移动端导航折叠为顶部两列网格。
- 主内容为圆角 20px 的「画布」容器，内含 40px 细网格背景与顶部柔光；顶部条显示面包屑与 LIVE 状态。
- 经营分析首页只包含：统计经营信息（4 个 KPI 卡）+ 待跟进事项（可筛选、可点击跳转列表）。

## 配色
| Token | HEX | 用途 |
|---|---|---|
| canvas | #0A0E16 | 页面底色 |
| panel / panel-2 | #111724 / #141B2A | 卡片、列表行 |
| hairline | #222B3C | 描边、分隔线 |
| ink-value / ink / ink-muted / ink-soft | #F5F8FC / #E3E8F1 / #9BA6B8 / #6F7A8E | 文字层级 |
| brand / brand-strong / brand-tint | #38BDF8 / #0EA5E9 / #0E2536 | 主色（青蓝） |
| on-brand | #04121C | 主色按钮上的文字（深色，保证对比） |
| neon / neon-tint | #A78BFA / #1F1A36 | 渐变强调（紫） |
| ok / warn / danger (+tint) | #34D399 / #FBBF24 / #F87171 | 状态色 |

## 科技化点缀
- 发光：主色元素使用 `shadow-[0_0_10px_rgba(56,189,248,.x)]`，大数字使用 `.glow-text`。
- 渐变：品牌标识、比率进度条、小节标题指示条使用 brand → neon 渐变。
- 卡片：`.tech-card`（16px 圆角、斜向微光渐变、细描边）；`.surface-card` 为普通深色卡。
- 不使用大面积投影，层级依靠色块和描边区分。

## 字体与组件
- UI：IBM Plex Sans / PingFang SC；数字：IBM Plex Mono 等宽（`.font-mono-num`）。
- 主按钮 `bg-brand text-on-brand`；轮廓按钮 `!bg-transparent`，悬停改描边色。
- 状态：加载用脉冲骨架，空态用虚线框说明，错误用 danger-tint 横幅 + 重试按钮。
