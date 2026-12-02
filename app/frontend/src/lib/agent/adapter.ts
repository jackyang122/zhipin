/**
 * Agent adapter implementation.
 *
 * `HttpAgentAdapter` talks to the Atoms Cloud backend through the web SDK:
 * REST for session/message/knowledge, SSE for step + delta + result callbacks.
 * `MockAgentAdapter` keeps the demo runnable with local rules when the backend
 * is unreachable. Both satisfy `AgentAdapter`, so pages never branch on
 * transport.
 */

import { client } from '@/lib/api';
import { ENDPOINT_EVENT, isCustomEndpoint, isExternalChatMode, resolveAgentUrl } from './endpoint';
import { streamViaOpenAI } from './openaiTransport';
import type {
  AgentAdapter,
  ChatMessage,
  ChatSession,
  CreateSessionInput,
  ExecutionStep,
  KnowledgeHit,
  SendMessageInput,
  StreamCallbacks,
  TurnResponse,
} from './types';

const AGENT_BASE = '/api/v1/agent';

/** Agent API URL honouring the configured Base URL (default: same-origin). */
function agentUrl(path: string): string {
  return resolveAgentUrl(`${AGENT_BASE}${path}`);
}

type EventHandler = (payload: Record<string, unknown>) => void;

function getErrorMessage(error: unknown, fallback: string): string {
  const anyError = error as {
    data?: { detail?: string };
    response?: { data?: { detail?: string } };
    message?: string;
  };
  return anyError?.data?.detail || anyError?.response?.data?.detail || anyError?.message || fallback;
}

/* -------------------------------------------------------------------------- */
/* HTTP transport                                                              */
/* -------------------------------------------------------------------------- */

export class HttpAgentAdapter implements AgentAdapter {
  async createSession(input: CreateSessionInput): Promise<ChatSession> {
    const response = await client.apiCall.invoke({
      url: agentUrl(`/session/create`),
      method: 'POST',
      data: { expert_id: input.expert_id ?? null, title: input.title ?? null },
    });
    return (response.data as { session: ChatSession }).session;
  }

  async sendMessage(input: SendMessageInput): Promise<TurnResponse> {
    const response = await client.apiCall.invoke({
      url: agentUrl(`/message/send`),
      method: 'POST',
      data: {
        message: input.message,
        session_id: input.session_id ?? null,
        expert_id: input.expert_id ?? null,
        auto_route: input.auto_route ?? true,
      },
      options: { timeout: 180_000 },
    });
    return response.data as TurnResponse;
  }

  /**
   * SSE transport. The backend emits named events: session, step, delta,
   * result, done, error. A real agent service only needs to emit the same
   * event names to reuse this method unchanged.
   */
  async streamMessage(input: SendMessageInput, callbacks: StreamCallbacks): Promise<void> {
    const params = new URLSearchParams({
      message: input.message,
      auto_route: String(input.auto_route ?? true),
    });
    if (input.session_id != null) params.set('session_id', String(input.session_id));
    if (input.expert_id != null) params.set('expert_id', String(input.expert_id));

    try {
      // `responseType: 'stream'` makes the SDK return the raw fetch Response,
      // so the same reader works for any SSE-compatible agent service.
      const response = (await client.apiCall.invoke({
        url: agentUrl(`/message/stream?${params.toString()}`),
        method: 'GET',
        options: { responseType: 'stream', headers: { Accept: 'text/event-stream' } },
      })) as unknown as Response;

      if (!response.ok || !response.body) {
        throw new Error(`对话流建立失败（${response.status}）`);
      }
      await this.consumeStream(response.body, callbacks);
    } catch (error) {
      callbacks.onError?.(getErrorMessage(error, '对话服务暂时不可用，请重试'));
    }
  }

  private async consumeStream(stream: ReadableStream<Uint8Array>, callbacks: StreamCallbacks) {
    const reader = stream.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finished = false;

    const dispatch = (event: string, rawData: string) => {
      if (!rawData) return;
      let payload: Record<string, unknown>;
      try {
        payload = JSON.parse(rawData) as Record<string, unknown>;
      } catch {
        return;
      }
      if (event === 'session') {
        callbacks.onSession?.(payload as never);
      } else if (event === 'step') {
        callbacks.onStep?.(payload as unknown as ExecutionStep);
      } else if (event === 'delta') {
        callbacks.onDelta?.(String(payload.content ?? ''));
      } else if (event === 'result') {
        callbacks.onResult?.(payload as never);
      } else if (event === 'error') {
        callbacks.onError?.(String(payload.detail ?? '对话失败'));
      } else if (event === 'done') {
        finished = true;
      }
    };

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      // SSE servers may use CRLF line endings; normalise so `\n\n` marks each event boundary.
      buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n?/g, '\n');
      let boundary = buffer.indexOf('\n\n');
      while (boundary >= 0) {
        const chunk = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        let event = 'message';
        const dataLines: string[] = [];
        for (const line of chunk.split('\n')) {
          if (line.startsWith('event:')) event = line.slice(6).trim();
          else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim());
        }
        dispatch(event, dataLines.join('\n'));
        boundary = buffer.indexOf('\n\n');
      }
    }
    if (!finished && buffer.trim()) {
      // Stream closed without an explicit done event.
      callbacks.onError?.('对话流中断，请重试');
    }
  }

  async retrieveKnowledge(query: string, categories?: string[], limit = 4): Promise<KnowledgeHit[]> {
    const response = await client.apiCall.invoke({
      url: agentUrl(`/knowledge/retrieve`),
      method: 'POST',
      data: { query, categories: categories ?? null, limit },
    });
    return (response.data as { items: KnowledgeHit[] }).items;
  }

  async getSession(sessionId: number): Promise<{ session: ChatSession; messages: ChatMessage[] }> {
    const response = await client.apiCall.invoke({
      url: agentUrl(`/session/${sessionId}`),
      method: 'GET',
    });
    return response.data as { session: ChatSession; messages: ChatMessage[] };
  }

  async listSessions(): Promise<ChatSession[]> {
    const response = await client.apiCall.invoke({ url: agentUrl(`/sessions`), method: 'GET' });
    return (response.data as { items: ChatSession[] }).items;
  }
}

/* -------------------------------------------------------------------------- */
/* Local transport (fallback)                                                  */
/* -------------------------------------------------------------------------- */

const ACTIVATION_RULE = '涉及合同条款、赔付诉求或安全风险时转人工处理。';

interface MockContext {
  sessions: Map<number, ChatSession>;
  messages: Map<number, ChatMessage[]>;
  nextId: number;
}

function emptyContext(): MockContext {
  return { sessions: new Map(), messages: new Map(), nextId: 1 };
}

const globalContext = (): MockContext => {
  const holder = globalThis as unknown as { __agentMock?: MockContext };
  if (!holder.__agentMock) holder.__agentMock = emptyContext();
  return holder.__agentMock;
};

const PRESALE_WORDS = ['价格', '报价', '选型', '参数', '折扣', '交期', '方案', '采购'];
const AFTERSALE_WORDS = ['售后', '退', '维修', '故障', '报修', '保修', '发票', '物流'];

function localIntent(message: string) {
  const afterHits = AFTERSALE_WORDS.filter((word) => message.includes(word));
  const preHits = PRESALE_WORDS.filter((word) => message.includes(word));
  if (afterHits.length > preHits.length) {
    return { intent: '售后支持', category: '售后客服', confidence: 0.86, reason: `命中售后意图词：${afterHits.slice(0, 3).join('、')}` };
  }
  if (preHits.length) {
    return { intent: '售前咨询', category: '售前客服', confidence: 0.84, reason: `命中售前意图词：${preHits.slice(0, 3).join('、')}` };
  }
  return { intent: '通用咨询', category: '', confidence: 0.45, reason: '未命中明确意图词，沿用当前绑定专家' };
}

/**
 * Demo-only transport. It mirrors the same contract and event order as the
 * HTTP adapter so the UI behaves identically when the backend is unavailable.
 */
export class MockAgentAdapter implements AgentAdapter {
  async createSession(input: CreateSessionInput): Promise<ChatSession> {
    const ctx = globalContext();
    const id = ctx.nextId++;
    const session: ChatSession = {
      id,
      title: input.title || '新的对话',
      expert_id: input.expert_id ?? null,
      expert_name: null,
      intent: '通用咨询',
      status: 'ongoing',
      converted: false,
      message_count: 0,
      preview: '',
      last_message_at: new Date().toISOString(),
    };
    ctx.sessions.set(id, session);
    ctx.messages.set(id, []);
    return session;
  }

  async sendMessage(input: SendMessageInput): Promise<TurnResponse> {
    const response = await this.buildTurn(input);
    return response;
  }

  async streamMessage(input: SendMessageInput, callbacks: StreamCallbacks): Promise<void> {
    const turn = await this.buildTurn(input);
    callbacks.onSession?.({ session: turn.session, user_message: turn.user_message });
    for (const step of turn.message.steps) {
      callbacks.onStep?.(step);
      await new Promise((resolve) => setTimeout(resolve, 180));
    }
    const text = turn.message.content;
    for (let index = 0; index < text.length; index += 14) {
      callbacks.onDelta?.(text.slice(index, index + 14));
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    callbacks.onResult?.({
      message: turn.message,
      routing: turn.routing,
      follow_up_questions: turn.follow_up_questions,
      model: turn.model,
      fallback: turn.fallback,
    });
  }

  async retrieveKnowledge(query: string, _categories?: string[], limit = 4): Promise<KnowledgeHit[]> {
    const { knowledge } = await import('./mockData');
    const tokens = Array.from(new Set(query.replace(/[^\u4e00-\u9fffa-zA-Z0-9]/g, ' ').split(/\s+/).filter(Boolean)));
    return knowledge
      .filter((item) => item.status === 'enabled')
      .map((item) => {
        const haystack = `${item.title}${item.summary}${item.content}${item.tags}`;
        const score = tokens.reduce((sum, token) => (haystack.includes(token) ? sum + 1 : sum), 0);
        return {
          id: item.id,
          title: item.title,
          category: item.category,
          snippet: item.summary ?? '',
          content: item.content ?? '',
          source: item.source,
          score,
        } as KnowledgeHit;
      })
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
  }

  async getSession(sessionId: number): Promise<{ session: ChatSession; messages: ChatMessage[] }> {
    const ctx = globalContext();
    const session = ctx.sessions.get(sessionId);
    if (!session) throw new Error('会话不存在');
    return { session, messages: ctx.messages.get(sessionId) ?? [] };
  }

  async listSessions(): Promise<ChatSession[]> {
    return Array.from(globalContext().sessions.values()).sort((a, b) => b.id - a.id);
  }

  private async buildTurn(input: SendMessageInput): Promise<TurnResponse> {
    const { experts, knowledge } = await import('./mockData');
    const ctx = globalContext();
    const routing = localIntent(input.message);
    let session: ChatSession;
    if (input.session_id && ctx.sessions.has(input.session_id)) {
      session = ctx.sessions.get(input.session_id)!;
    } else {
      session = await this.createSession({ expert_id: input.expert_id, title: input.message.slice(0, 24) });
    }
    const expert =
      experts.find((item) => item.id === (routing.category ? experts.find((e) => e.category === routing.category)?.id : input.expert_id)) ??
      experts.find((item) => item.id === (input.expert_id ?? session.expert_id)) ??
      experts[0];

    session.expert_id = expert.id;
    session.expert_name = expert.name;
    session.expert_category = expert.category;
    session.intent = routing.intent;
    session.preview = input.message.slice(0, 80);
    session.last_message_at = new Date().toISOString();
    session.title = session.title === '新的对话' ? input.message.slice(0, 24) : session.title;

    const scoped = knowledge.filter(
      (item) =>
        item.status === 'enabled' &&
        (expert.knowledge_categories ?? '').split(',').some((category) => category.trim() === item.category),
    );
    const words = input.message.split(/[\s，,。？?！!；;]/).filter((word) => word.length > 1);
    const hits = scoped
      .map((item) => ({
        id: item.id,
        title: item.title,
        category: item.category,
        snippet: item.summary ?? '',
        content: item.content ?? '',
        source: item.source,
        score: words.reduce((sum, word) => (item.content?.includes(word) ? sum + 1 : sum), 0),
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 3)
      .filter((item) => item.score > 0);

    const userId = ctx.nextId++;
    const userMessage: ChatMessage = {
      id: userId,
      session_id: session.id,
      role: 'user',
      content: input.message,
      steps: [],
      result: null,
      refs: [],
      created_at: new Date().toISOString(),
    };

    const wantsDeliverable = /报价|方案|选型|工单|清单|报修|总结/.test(input.message);
    const steps: ExecutionStep[] = [
      { id: 'route', title: '意图识别与专家路由', detail: `${routing.intent} · 置信度 ${Math.round(routing.confidence * 100)}%`, status: 'done', duration_ms: 40 },
      {
        id: 'retrieve',
        title: '知识检索',
        detail: hits.length ? `命中 ${hits.length} 条：${hits.map((hit) => hit.title).join('、')}` : '未命中知识条目，答复标记为需人工确认',
        status: 'done',
        duration_ms: 120,
      },
      { id: 'generate', title: '模型生成答复', detail: `claude-opus-5 · 本地演示通道 · ${ACTIVATION_RULE}`, status: 'done', duration_ms: 900 },
      {
        id: 'deliver',
        title: '产出归档',
        detail: wantsDeliverable && hits.length ? '已生成交付物并写入资源中心' : '本轮为纯问答，无需归档产出',
        status: 'done',
        duration_ms: 30,
      },
    ];

    const top = hits[0];
    const content = top
      ? `**结论**：依据《${top.title}》，${top.snippet}\n\n**要点**\n- 口径来自内部知识库，可直接用于答复客户。\n- 特殊情况需按升级规则转人工确认。\n\n**下一步**：${wantsDeliverable ? '已为您整理交付物，可在下方结果卡片查看。' : '补充客户场景后我可以生成可发送的答复。'}`
      : `**结论**：当前知识库没有匹配条目，我不能给出未经验证的结论。\n\n**需要补充**\n- 产品型号与使用场景\n- 问题出现的时间与现象\n\n**下一步**：补齐信息后重新检索知识库。`;

    const result =
      wantsDeliverable && top
        ? {
            deliverable_id: userId + 1,
            title: `${expert.category}跟进单 · ${input.message.slice(0, 16)}`,
            kind: expert.category === '售后客服' ? '售后工单' : '售前跟进单',
            summary: `基于《${top.title}》生成的服务跟进记录。`,
            content: `## 客户问题\n${input.message}\n\n## 参考知识\n- 《${top.title}》\n\n## 建议动作\n1. 按知识口径答复客户。\n2. 记录反馈并更新知识条目。`,
            status: 'active',
          }
        : null;

    const assistantMessage: ChatMessage = {
      id: userId + 1,
      session_id: session.id,
      role: 'assistant',
      content,
      steps,
      result,
      refs: hits.map((hit) => ({ id: hit.id, title: hit.title, category: hit.category, snippet: hit.snippet })),
      expert_name: expert.name,
      routing_note: null,
      created_at: new Date().toISOString(),
    };

    session.message_count = (session.message_count ?? 0) + 2;
    session.converted = session.converted || Boolean(result);
    const history = ctx.messages.get(session.id) ?? [];
    ctx.messages.set(session.id, [...history, userMessage, assistantMessage]);
    ctx.sessions.set(session.id, session);

    return {
      session,
      user_message: userMessage,
      message: assistantMessage,
      routing: {
        intent: routing.intent,
        confidence: routing.confidence,
        reason: routing.reason,
        expert_id: expert.id,
        expert_name: expert.name,
        expert_category: expert.category,
        switch_note: null,
      },
      follow_up_questions: ['是否需要生成可发送的答复？', '客户是否有明确的交付时间？'],
      model: 'claude-opus-5',
      fallback: true,
    };
  }
}

/* -------------------------------------------------------------------------- */
/* Active adapter                                                              */
/* -------------------------------------------------------------------------- */

const httpAdapter = new HttpAgentAdapter();
const mockAdapter = new MockAgentAdapter();

/**
 * Set after the default backend is unreachable so the demo keeps working.
 * Never used for a custom Base URL (errors must surface instead of silently
 * switching to local rules) and reset whenever the Base URL changes.
 */
let preferMock = false;

export function enableMockTransport(): void {
  if (!isCustomEndpoint()) preferMock = true;
}

export function resetMockTransport(): void {
  preferMock = false;
}

export function isMockTransport(): boolean {
  return preferMock;
}

if (typeof window !== 'undefined') {
  window.addEventListener(ENDPOINT_EVENT, resetMockTransport);
}

/** Only network-level failures (no HTTP response) justify local fallback. */
function isUnreachable(error: unknown): boolean {
  const anyError = error as { response?: unknown; status?: number; data?: unknown };
  return !anyError?.response && anyError?.status == null && anyError?.data == null;
}

/**
 * Delegates to the backend adapter and degrades to the local one only when the
 * default backend is unreachable, so the demo never ends in an empty state.
 */
/** Non-streaming turn over the OpenAI-compatible transport. */
async function collectStream(input: SendMessageInput): Promise<TurnResponse> {
  let opened: { session: ChatSession; user_message: ChatMessage } | null = null;
  let finished: Omit<TurnResponse, 'session' | 'user_message'> | null = null;
  let failure = '';
  await streamViaOpenAI(input, {
    onSession: (payload) => {
      opened = payload;
    },
    onResult: (payload) => {
      finished = payload;
    },
    onError: (message) => {
      failure = message;
    },
  });
  const begin = opened as { session: ChatSession; user_message: ChatMessage } | null;
  const end = finished as Omit<TurnResponse, 'session' | 'user_message'> | null;
  if (!begin || !end) throw new Error(failure || '外部智能体未返回结果');
  return { ...end, session: begin.session, user_message: begin.user_message };
}

export const agentAdapter: AgentAdapter = {
  async createSession(input) {
    if (preferMock) return mockAdapter.createSession(input);
    try {
      return await httpAdapter.createSession(input);
    } catch (error) {
      if (isCustomEndpoint() || !isUnreachable(error)) throw error;
      enableMockTransport();
      return mockAdapter.createSession(input);
    }
  },
  async sendMessage(input) {
    if (isExternalChatMode()) return collectStream(input);
    if (preferMock) return mockAdapter.sendMessage(input);
    try {
      return await httpAdapter.sendMessage(input);
    } catch (error) {
      if (isCustomEndpoint() || !isUnreachable(error)) throw error;
      enableMockTransport();
      return mockAdapter.sendMessage(input);
    }
  },
  async streamMessage(input, callbacks) {
    if (isExternalChatMode()) {
      await streamViaOpenAI(input, callbacks);
      return;
    }
    if (preferMock) {
      await mockAdapter.streamMessage(input, callbacks);
      return;
    }
    // Stream errors are surfaced to the page as-is; they no longer flip the
    // whole app to local rules, which used to hide later backend results.
    await httpAdapter.streamMessage(input, callbacks);
  },
  async retrieveKnowledge(query, categories, limit) {
    if (preferMock) return mockAdapter.retrieveKnowledge(query, categories, limit);
    try {
      return await httpAdapter.retrieveKnowledge(query, categories, limit);
    } catch (error) {
      if (isCustomEndpoint()) throw error;
      return mockAdapter.retrieveKnowledge(query, categories, limit);
    }
  },
  async getSession(sessionId) {
    if (preferMock) return mockAdapter.getSession(sessionId);
    return httpAdapter.getSession(sessionId);
  },
  async listSessions() {
    if (preferMock) return mockAdapter.listSessions();
    try {
      return await httpAdapter.listSessions();
    } catch (error) {
      if (isCustomEndpoint()) return [];
      return mockAdapter.listSessions();
    }
  },
};
