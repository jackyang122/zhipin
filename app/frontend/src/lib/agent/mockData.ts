/**
 * Local seed data for the offline transport. It mirrors the backend seed rows
 * so the demo renders identically when the backend is unreachable.
 */

import type { Deliverable, Expert, KnowledgeItem } from './types';

export const experts: Expert[] = [
  {
    id: 1,
    name: '售前客服专家',
    code: 'presale',
    category: '售前客服',
    tagline: '承接产品选型、报价与方案咨询，推动留资与商机',
    welcome_message: '您好，我是售前客服专家。可以帮您做产品选型、参数对比、报价与交期确认。请告诉我使用场景和大致数量。',
    tone_style: '专业、主动、结论先行',
    knowledge_categories: '产品资料,报价政策,方案案例',
    status: 'active',
    escalation_rule: '涉及非标定制、招投标条款、最终价格审批时转人工销售跟进。',
  },
  {
    id: 2,
    name: '售后客服专家',
    code: 'aftersale',
    category: '售后客服',
    tagline: '处理安装调试、故障报修与退换货，沉淀服务工单',
    welcome_message: '您好，我是售后客服专家。请描述设备型号、现象与发生时间，我会先做初步排查并为您创建服务工单。',
    tone_style: '耐心、流程清晰、共情',
    knowledge_categories: '售后政策,故障手册',
    status: 'active',
    escalation_rule: '涉及安全风险、批量性故障、赔付诉求时立即转人工并标注紧急。',
  },
];

export const knowledge: KnowledgeItem[] = [
  {
    id: 1,
    title: 'XC-2000 工业视觉检测机技术参数与选型指引',
    category: '产品资料',
    summary: 'XC-2000 系列的核心参数、适用行业与选型判定条件。',
    content:
      'XC-2000 工业视觉检测机：检测精度 0.02mm，最大检测速度 120 件/分钟，支持 2D/3D 复合检测。适用行业：3C 精密结构件、五金冲压件、医疗器械注塑件。选型判定：单件检测时间要求 <0.5s 且精度要求 ≤0.05mm 时选 XC-2000；幅面超过 300×300mm 建议选 XC-3000。交付：标准机型 30 天，非标夹具 45-60 天。',
    tags: 'XC-2000,视觉检测,选型,精度,交期',
    source: '产品部 · 产品手册 v3.2',
    status: 'enabled',
    hit_count: 186,
  },
  {
    id: 2,
    title: '2026 年度报价政策与折扣审批线',
    category: '报价政策',
    summary: '标准折扣区间、审批权限与报价有效期口径。',
    content:
      '标准机型对外报价有效期 30 天。折扣审批线：销售经理 ≤8%，区域总监 ≤15%，超过 15% 需总经理审批。整机质保 24 个月。批量采购 ≥5 台可申请项目价。报价单必须包含型号、配置、数量、交期与质保条款。',
    tags: '报价,折扣,审批,质保,有效期',
    source: '销售管理部 · 2026 报价政策',
    status: 'enabled',
    hit_count: 142,
  },
  {
    id: 3,
    title: '3C 行业头部客户视觉检测产线升级案例',
    category: '方案案例',
    summary: '某 3C 结构件客户产线升级的配置、周期与效果口径。',
    content:
      '客户年产能 1200 万件，原人工抽检漏检率 6%。方案：4 台 XC-2000 + 中央数据看板，接入 MES 追溯。实施周期：方案确认 10 天、设备到货 32 天、联调 8 天。验收口径：漏检率降至 0.3%，检测人力减少 6 人/班。',
    tags: '案例,3C,漏检率,MES,产线升级',
    source: '方案中心 · 客户案例库',
    status: 'enabled',
    hit_count: 97,
  },
  {
    id: 4,
    title: '售后三包与退换货处理规则',
    category: '售后政策',
    summary: '7 天无理由、15 天换货与三包期限的适用条件。',
    content:
      '整机自签收起 7 天内非人为损坏可申请退货，15 天内可申请换货，需保留原包装与全部配件。整机质保 24 个月，核心部件质保 12 个月。私自拆机、非原厂配件导致的损坏不适用三包。质量问题物流费由我方承担。申请路径：售后系统提交工单 → 48 小时内响应。',
    tags: '三包,退换货,质保,物流费,工单',
    source: '客户服务部 · 服务政策',
    status: 'enabled',
    hit_count: 168,
  },
  {
    id: 5,
    title: 'XC 系列设备故障代码与现场排查手册',
    category: '故障手册',
    summary: '常见 E 类报警代码含义与三步排查法。',
    content:
      'E-101 图像采集超时：检查相机网线与供电。E-204 光源亮度异常：确认光源控制器输出电流在 1.2-1.5A，更换备用光源测试。E-318 通讯断开：检查 PLC 网段与防火墙策略。涉及安全联锁异常必须升级人工并标注紧急。',
    tags: '故障代码,E-101,E-204,排查,安全',
    source: '技术支持部 · 现场手册',
    status: 'enabled',
    hit_count: 205,
  },
  {
    id: 6,
    title: '安装调试标准作业流程与验收清单',
    category: '故障手册',
    summary: '到场安装的 6 个步骤与客户签收验收项。',
    content:
      '步骤：到场确认场地电源与气源、设备就位校正、上电自检烧录配置、样品试跑标定、客户培训、签署验收单。验收项：连续运行 4 小时无报警、精度达标、MES 数据回传正常。',
    tags: '安装,调试,验收,培训,场地',
    source: '技术支持部 · 实施 SOP',
    status: 'enabled',
    hit_count: 88,
  },
  {
    id: 7,
    title: '跨境客户报价汇率与关税口径说明',
    category: '报价政策',
    summary: '外贸报价的币种、汇率基准与关税责任划分。',
    content:
      '跨境报价默认 FOB 深圳，币种 USD，汇率按报价当日中行现汇卖出价上浮 1.5% 锁定 30 天。关税与增值税由买方承担。CE 认证随机提供，UL 认证需单独下单并增加 15 天交期。',
    tags: '跨境,FOB,汇率,关税,CE,交期',
    source: '国际业务部 · 外贸口径',
    status: 'enabled',
    hit_count: 63,
  },
  {
    id: 8,
    title: '客户投诉升级与赔付审批流程',
    category: '售后政策',
    summary: '投诉分级、响应时限与赔付审批权限。',
    content:
      'A 类（停线/安全事故）30 分钟首响、2 小时到场；B 类 2 小时首响、24 小时方案；C 类 8 小时首响。赔付审批：≤5000 元客服主管审批，5000-50000 元服务总监审批，>50000 元法务与总经理会签。',
    tags: '投诉,分级,赔付,审批,根因',
    source: '客户服务部 · 投诉管理规范',
    status: 'enabled',
    hit_count: 54,
  },
  {
    id: 9,
    title: 'XP-Vision 软件版本升级说明（草稿）',
    category: '产品资料',
    summary: '3.2 版本新增功能，待产品部确认后启用。',
    content: 'XP-Vision 3.2 新增缺陷分类模型自动训练与报告导出。该条目仍在产品部审核中，暂不作为对外答复依据。',
    tags: 'XP-Vision,升级,版本,草稿',
    source: '产品部 · 内测稿',
    status: 'disabled',
    hit_count: 0,
  },
];

export const deliverables: Deliverable[] = [
  {
    id: 1,
    title: 'XC-2000 选型建议 · 3C 结构件客户 A',
    kind: '选型建议',
    summary: '基于 0.03mm 精度与 90 件/分钟节拍，推荐 XC-2000 ×2。',
    content:
      '## 客户需求\n- 检测对象：铝合金结构件，幅面 180×120mm\n- 精度要求：0.03mm；节拍：90 件/分钟\n\n## 选型结论\n- 推荐 XC-2000 两台，配置 8MP 相机模组\n\n## 下一步\n- 安排样件测试，确认夹具方案后出具正式报价单',
    expert_name: '售前客服专家',
    conversation_ref: '官网 · 3C 结构件客户',
    status: 'active',
    source: 'seed',
  },
  {
    id: 2,
    title: '售后工单 · E-204 光源亮度异常',
    kind: '售后工单',
    summary: '客户反馈 E-204 报警，已确认光源控制器电流偏低。',
    content:
      '## 现象\nXC-2000 运行 14 个月后出现 E-204 报警。\n\n## 排查记录\n1. 光源控制器输出 0.9A（正常 1.2-1.5A）\n2. 更换备用光源后报警消失\n\n## 处理结论\n- 光源模组在质保外，按备件价更换',
    expert_name: '售后客服专家',
    conversation_ref: '企业微信 · 华南客户',
    status: 'active',
    source: 'seed',
  },
  {
    id: 3,
    title: '跨境客户报价摘要 · 越南代理商',
    kind: '报价要点',
    summary: 'FOB 深圳、USD 锁定 30 天、CE 随机、UL 需加 15 天。',
    content:
      '## 报价口径\n- 贸易条款：FOB 深圳；币种 USD\n- 汇率上浮 1.5% 锁定 30 天\n\n## 认证与交期\n- CE 认证随机提供\n- UL 认证 +15 天交期',
    expert_name: '售前客服专家',
    conversation_ref: 'WhatsApp · 越南代理商',
    status: 'active',
    source: 'seed',
  },
  {
    id: 4,
    title: '客户投诉复盘 · A 类停线事件根因',
    kind: '解决方案摘要',
    summary: '通讯中断导致停线 46 分钟，输出根因与改进项。',
    content:
      '## 根因\nPLC 与视觉主机网段冲突，交换机未启用 QoS。\n\n## 改进项\n1. 实施 SOP 增加网段规划确认表\n2. 交付清单补充 QoS 配置',
    expert_name: '售后客服专家',
    conversation_ref: '400 热线 · 华东客户',
    status: 'archived',
    source: 'seed',
  },
];