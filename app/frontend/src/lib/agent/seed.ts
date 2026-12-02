/**
 * Local seed store for the offline mode.
 *
 * Kept in module memory so create/update still behave like real persistence
 * during a demo session. Metric definitions and the computation live here once
 * and match the backend `agent_platform` definitions.
 */

import { deliverables as seedDeliverables, experts as seedExperts, knowledge as seedKnowledge } from './mockData';
import type {
  DashboardOverview,
  Deliverable,
  Expert,
  FollowUps,
  KnowledgeItem,
  MetricDefinition,
  TrendPoint,
} from './types';

export const experts: Expert[] = [...seedExperts];
export const knowledge: KnowledgeItem[] = [...seedKnowledge];
export const deliverables: Deliverable[] = [...seedDeliverables];

let sequence = 100;

export const METRIC_DEFINITIONS: MetricDefinition[] = [
  {
    key: 'conversations',
    label: '对话量',
    unit: '会话',
    definition: '统计周期内新建的对话会话总数，同一会话的多轮往返只计 1 次。',
  },
  {
    key: 'conversion_rate',
    label: '会话转化率',
    unit: '%',
    definition: '统计周期内产生了有效交付物（跟进单、工单、方案摘要等）的会话数 ÷ 同期对话量。',
  },
  {
    key: 'knowledge_hit_rate',
    label: '知识命中率',
    unit: '%',
    definition: '统计周期内至少命中一条知识条目的答复数 ÷ 同期答复总数，衡量回答是否有知识依据。',
  },
  {
    key: 'deliverables',
    label: '产出交付物',
    unit: '份',
    definition: '统计周期内由对话沉淀并归档到资源中心的交付物数量，与资源模块的产出结果同源统计。',
  },
];

export function createLocalExpert(payload: Omit<Expert, 'id'>): Expert {
  const record: Expert = { ...payload, id: ++sequence };
  experts.push(record);
  return record;
}

export function updateLocalExpert(id: number, payload: Partial<Expert>): Expert {
  const index = experts.findIndex((item) => item.id === id);
  if (index < 0) throw new Error('专家不存在');
  experts[index] = { ...experts[index], ...payload };
  return experts[index];
}

export function createLocalKnowledge(payload: Omit<KnowledgeItem, 'id'>): KnowledgeItem {
  const record: KnowledgeItem = { ...payload, id: ++sequence };
  knowledge.unshift(record);
  return record;
}

export function updateLocalKnowledge(id: number, payload: Partial<KnowledgeItem>): KnowledgeItem {
  const index = knowledge.findIndex((item) => item.id === id);
  if (index < 0) throw new Error('知识条目不存在');
  knowledge[index] = { ...knowledge[index], ...payload };
  return knowledge[index];
}

export function updateLocalDeliverable(id: number, payload: Partial<Deliverable>): Deliverable {
  const index = deliverables.findIndex((item) => item.id === id);
  if (index < 0) throw new Error('交付物不存在');
  deliverables[index] = { ...deliverables[index], ...payload };
  return deliverables[index];
}

export function addLocalDeliverable(record: Omit<Deliverable, 'id'>): Deliverable {
  const created: Deliverable = { ...record, id: ++sequence };
  deliverables.unshift(created);
  return created;
}

/** Fourteen days of演示趋势，最后一天为当天。 */
const TREND_SEED = [
  [118, 34, 226, 196, 31, 71, 47],
  [126, 38, 243, 210, 36, 74, 52],
  [134, 41, 258, 226, 38, 79, 55],
  [97, 27, 186, 158, 25, 56, 41],
  [82, 22, 157, 132, 20, 47, 35],
  [141, 45, 272, 239, 41, 82, 59],
  [149, 47, 288, 252, 44, 87, 62],
  [156, 51, 301, 267, 47, 91, 65],
  [163, 55, 314, 281, 50, 95, 68],
  [171, 58, 330, 298, 53, 100, 71],
  [112, 33, 215, 186, 29, 65, 47],
  [94, 26, 179, 152, 23, 54, 40],
  [178, 62, 342, 311, 57, 104, 74],
];

function buildTrend(days: number): TrendPoint[] {
  const today = new Date();
  const rows = TREND_SEED.slice(-days);
  return rows.map((row, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (rows.length - 1 - index));
    const [conversations, converted, answers, hits, deliverableCount, presale, aftersale] = row;
    return {
      date: date.toISOString().slice(0, 10),
      conversations,
      converted,
      answers,
      knowledge_hits: hits,
      deliverables: deliverableCount,
      presale_usage: presale,
      aftersale_usage: aftersale,
      conversion_rate: conversations ? Number(((converted * 100) / conversations).toFixed(1)) : 0,
      knowledge_hit_rate: answers ? Number(((hits * 100) / answers).toFixed(1)) : 0,
    };
  });
}

export function buildLocalDashboard(days = 14): DashboardOverview {
  const span = Math.max(7, Math.min(days, 14));
  const trend = buildTrend(span);
  const sum = (key: keyof TrendPoint) => trend.reduce((total, point) => total + Number(point[key]), 0);
  const conversations = sum('conversations');
  const converted = sum('converted');
  const answers = sum('answers');
  const hits = sum('knowledge_hits');
  const half = Math.max(1, Math.floor(span / 2));
  const recent = trend.slice(-half).reduce((total, point) => total + point.conversations, 0);
  const previous = trend.slice(0, half).reduce((total, point) => total + point.conversations, 0);
  const today = {
    ...trend[trend.length - 1],
    date: new Date().toISOString().slice(0, 10),
  };

  return {
    period: { days: span, start: trend[0].date, end: trend[trend.length - 1].date },
    kpis: {
      conversations,
      conversion_rate: conversations ? Number(((converted * 100) / conversations).toFixed(1)) : 0,
      knowledge_hit_rate: answers ? Number(((hits * 100) / answers).toFixed(1)) : 0,
      deliverables: sum('deliverables'),
      conversation_growth: previous ? Number((((recent - previous) * 100) / previous).toFixed(1)) : 0,
      converted,
      answers,
      knowledge_hits: hits,
    },
    metric_definitions: METRIC_DEFINITIONS,
    today,
    trend,
    expert_usage: [
      { name: '售前客服', value: sum('presale_usage') },
      { name: '售后客服', value: sum('aftersale_usage') },
    ],
    recent_sessions: [],
    recent_deliverables: deliverables.slice(0, 4),
    top_knowledge: [...knowledge]
      .filter((item) => item.status === 'enabled')
      .sort((a, b) => (b.hit_count ?? 0) - (a.hit_count ?? 0))
      .slice(0, 5)
      .map((item) => ({ id: item.id, title: item.title, category: item.category, hit_count: item.hit_count ?? 0 })),
    totals: { experts: experts.length, knowledge: knowledge.length },
    follow_ups: buildLocalFollowUps(),
  };
}

const FOLLOW_UP_TICKET_KINDS = ['售后工单', '售前跟进单'];

function buildLocalFollowUps(): FollowUps {
  const tickets = deliverables.filter(
    (item) => item.status === 'active' && FOLLOW_UP_TICKET_KINDS.includes(item.kind),
  );
  return {
    counts: { ongoing_sessions: 0, open_tickets: tickets.length, manual_review: 0 },
    items: tickets.slice(0, 8).map((item) => ({
      key: `ticket-${item.id}`,
      type: 'open_ticket',
      type_label: `待处理${item.kind}`,
      title: item.title,
      detail: (item.summary ?? '').slice(0, 80) || '交付物处于生效状态，待跟进处理',
      expert_name: item.expert_name,
      time: item.created_at,
      session_id: item.session_id,
      href: '/resources?tab=deliverables',
    })),
  };
}