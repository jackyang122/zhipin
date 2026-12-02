/**
 * Agent adapter contract.
 *
 * The UI only depends on the types in this file and on `AgentAdapter`
 * (see `adapter.ts`). Swapping the local/mock transport for a real agent
 * service means reimplementing the five methods below — no page changes.
 */

export type ExpertCategory = '售前客服' | '售后客服';

export interface Expert {
  id: number;
  name: string;
  code: string;
  category: ExpertCategory | string;
  tagline?: string | null;
  role_prompt?: string | null;
  welcome_message?: string | null;
  tone_style?: string | null;
  knowledge_categories?: string | null;
  status?: string | null;
  escalation_rule?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface KnowledgeItem {
  id: number;
  title: string;
  category: string;
  summary?: string | null;
  content?: string | null;
  tags?: string | null;
  source?: string | null;
  status?: string | null;
  hit_count?: number | null;
  expert_scope?: string | null;
  created_at?: string | null;
}

export interface Deliverable {
  id: number;
  title: string;
  kind: string;
  summary?: string | null;
  content?: string | null;
  expert_name?: string | null;
  session_id?: number | null;
  conversation_ref?: string | null;
  status?: string | null;
  source?: string | null;
  created_at?: string | null;
}

export interface ChatSession {
  id: number;
  title: string;
  expert_id?: number | null;
  expert_name?: string | null;
  expert_category?: string | null;
  intent?: string | null;
  status?: string | null;
  converted?: boolean;
  message_count?: number;
  preview?: string | null;
  last_message_at?: string | null;
  created_at?: string | null;
}

/** One execution step reported by the agent during a turn. */
export interface ExecutionStep {
  id: string;
  title: string;
  detail?: string;
  status: 'pending' | 'running' | 'done' | 'failed';
  duration_ms?: number;
  meta?: { blocked?: string[]; marked?: string[]; unknown_skus?: string[] };
}

/** The deliverable produced by a turn, when the agent decided to archive one. */
export interface TurnResult {
  deliverable_id: number;
  title: string;
  kind: string;
  summary: string;
  content: string;
  status: string;
}

export interface KnowledgeRef {
  id: number;
  title: string;
  category: string;
  snippet: string;
}

export interface ChatMessage {
  id: number;
  session_id: number;
  role: 'user' | 'assistant';
  content: string;
  steps: ExecutionStep[];
  result: TurnResult | null;
  refs: KnowledgeRef[];
  expert_name?: string | null;
  routing_note?: string | null;
  duration_ms?: number | null;
  created_at?: string | null;
}

export interface RoutingInfo {
  intent: string;
  confidence: number;
  reason: string;
  expert_id: number;
  expert_name: string;
  expert_category: string;
  switch_note?: string | null;
}

export interface TurnResponse {
  session: ChatSession;
  user_message: ChatMessage;
  message: ChatMessage;
  routing: RoutingInfo;
  follow_up_questions: string[];
  model: string;
  fallback: boolean;
}

export interface KnowledgeHit extends KnowledgeRef {
  content: string;
  source?: string | null;
  score: number;
}

/* ------------------------------- callbacks -------------------------------- */

export interface StreamCallbacks {
  /** Conversation opened/updated and the user message stored. */
  onSession?: (payload: { session: ChatSession; user_message: ChatMessage }) => void;
  /** A step started or finished. */
  onStep?: (step: ExecutionStep) => void;
  /** Incremental answer text. */
  onDelta?: (text: string) => void;
  /** Final message with steps, knowledge refs and result. */
  onResult?: (payload: {
    message: ChatMessage;
    routing: RoutingInfo;
    follow_up_questions: string[];
    model: string;
    fallback: boolean;
  }) => void;
  onError?: (message: string) => void;
}

export interface CreateSessionInput {
  expert_id?: number | null;
  title?: string | null;
}

/** Merchant guide context for 智品导购大脑 sandbox turns. */
export interface GuideTurnContext {
  strategy: string;
  scene_sku?: string | null;
  sku_refs?: string[];
}

export interface SendMessageInput {
  message: string;
  guide?: GuideTurnContext | null;
  session_id?: number | null;
  expert_id?: number | null;
  auto_route?: boolean;
}

/**
 * The five adapter methods required by the product spec:
 * session create / send message / streaming delta / step+result callback /
 * knowledge retrieval. `getSession` and `listSessions` support history restore.
 */
export interface AgentAdapter {
  createSession(input: CreateSessionInput): Promise<ChatSession>;
  sendMessage(input: SendMessageInput): Promise<TurnResponse>;
  streamMessage(input: SendMessageInput, callbacks: StreamCallbacks): Promise<void>;
  retrieveKnowledge(query: string, categories?: string[], limit?: number): Promise<KnowledgeHit[]>;
  getSession(sessionId: number): Promise<{ session: ChatSession; messages: ChatMessage[] }>;
  listSessions(): Promise<ChatSession[]>;
}

/* --------------------------- business metrics ----------------------------- */

export type MetricKey =
  | 'conversations'
  | 'conversion_rate'
  | 'knowledge_hit_rate'
  | 'deliverables';

export interface MetricDefinition {
  key: MetricKey;
  label: string;
  unit: string;
  definition: string;
}

export interface TrendPoint {
  date: string;
  conversations: number;
  converted: number;
  answers: number;
  knowledge_hits: number;
  deliverables: number;
  presale_usage: number;
  aftersale_usage: number;
  conversion_rate: number;
  knowledge_hit_rate: number;
}

export interface DashboardOverview {
  period: { days: number; start: string; end: string };
  kpis: {
    conversations: number;
    conversion_rate: number;
    knowledge_hit_rate: number;
    deliverables: number;
    conversation_growth: number;
    converted: number;
    answers: number;
    knowledge_hits: number;
  };
  metric_definitions: MetricDefinition[];
  today: TrendPoint;
  trend: TrendPoint[];
  expert_usage: { name: string; value: number }[];
  recent_sessions: ChatSession[];
  recent_deliverables: Deliverable[];
  top_knowledge: { id: number; title: string; category: string; hit_count: number }[];
  totals: { experts: number; knowledge: number };
  follow_ups?: FollowUps;
}

export type FollowUpType = 'manual_review' | 'open_ticket' | 'ongoing_session';

export interface FollowUpItem {
  key: string;
  type: FollowUpType;
  type_label: string;
  title: string;
  detail: string;
  expert_name?: string | null;
  time?: string | null;
  session_id?: number | null;
  href: string;
}

export interface FollowUps {
  counts: { ongoing_sessions: number; open_tickets: number; manual_review: number };
  items: FollowUpItem[];
}

/* ------------------------------ task panel -------------------------------- */

export interface BoardCounter {
  value: number;
  today: number;
  yesterday: number;
  rate?: number;
}

export type BoardStage = 'pending' | 'follow_up' | 'completed';

export interface BoardTask {
  id: number;
  title: string;
  expert_name?: string | null;
  intent?: string | null;
  stage: BoardStage;
  progress: number;
  message_count: number;
  last_message_at?: string | null;
}

export interface BoardConsultation {
  id: number;
  title: string;
  kind: string;
  tag: '售前' | '售后' | string;
  expert_name?: string | null;
  status?: string | null;
  session_id?: number | null;
  summary?: string | null;
  created_at?: string | null;
}

export interface TaskBoard {
  kpis: {
    ongoing: BoardCounter;
    consultations: BoardCounter;
    tasks: BoardCounter;
    completed: BoardCounter;
  };
  recent_tasks: BoardTask[];
  consultations: BoardConsultation[];
}

/* ------------------------------ automation -------------------------------- */

export type ScheduleType = 'daily' | 'weekly' | 'hourly';

export interface ScheduledTask {
  id: number;
  name: string;
  instruction: string;
  expert_id?: number | null;
  auto_route: boolean;
  schedule_type: ScheduleType;
  schedule_time?: string | null;
  weekdays: string[];
  interval_hours?: number | null;
  cron?: string | null;
  timezone: string;
  schedule_label: string;
  enabled: boolean;
  schedule_error?: string | null;
  last_run_at?: string | null;
  last_run_status?: string | null;
  job: { state: 'unscheduled' | 'unknown' | 'removed' | 'active' | 'disabled' | string; next_run_at?: string | null };
  created_at?: string | null;
}

export interface ScheduledTaskInput {
  name: string;
  instruction: string;
  expert_id: number | null;
  auto_route: boolean;
  schedule_type: ScheduleType;
  schedule_time: string | null;
  weekdays: string[];
  interval_hours: number | null;
  enabled: boolean;
}

export interface TaskRun {
  id: number;
  task_id: number;
  task_name?: string | null;
  trigger: 'manual' | 'schedule' | string;
  status: 'running' | 'success' | 'failed' | 'timeout' | string;
  session_id?: number | null;
  deliverable_id?: number | null;
  expert_name?: string | null;
  summary?: string | null;
  error?: string | null;
  started_at?: string | null;
  finished_at?: string | null;
  duration_ms?: number | null;
}