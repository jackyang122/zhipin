/**
 * OpenAI-compatible chat transport (Hermes API Server `/v1/chat/completions`).
 *
 * One turn:
 * 1. Default backend `POST /api/v1/agent/message/external/begin` stores the user
 *    message, routes the expert and retrieves knowledge (returns system prompt).
 * 2. Browser calls `POST {base}/v1/chat/completions` with `stream: true` and
 *    `Authorization: Bearer <key>`; parses `data: {choices[].delta.content}`
 *    chunks until `data: [DONE]`, plus `hermes.tool.progress` events as steps.
 * 3. Default backend `POST /api/v1/agent/message/external/complete` persists the
 *    answer, steps, knowledge refs and optional deliverable.
 */

import { client } from '@/lib/api';
import { getAgentConfig, HERMES_PROXY_CHAT, OPENAI_CHAT_PATH } from './endpoint';
import type { ChatMessage, ChatSession, ExecutionStep, RoutingInfo, SendMessageInput, StreamCallbacks } from './types';

interface BeginResponse {
  session: ChatSession;
  user_message: ChatMessage;
  steps: ExecutionStep[];
  system_prompt: string;
  history: { role: 'user' | 'assistant'; content: string }[];
  expert_id: number;
}

interface CompleteResponse {
  session: ChatSession;
  message: ChatMessage;
  routing: RoutingInfo;
  follow_up_questions: string[];
  model: string;
  fallback: boolean;
}

export interface OpenAIChunkHandlers {
  onText: (text: string) => void;
  onTool: (step: ExecutionStep) => void;
}

function toolStep(payload: Record<string, unknown>): ExecutionStep | null {
  const name = String(payload.tool_name ?? payload.name ?? payload.tool ?? '').trim();
  if (!name || name === '_thinking') return null;
  const label = String(payload.label ?? payload.preview ?? payload.message ?? '').trim();
  const emoji = String(payload.emoji ?? '').trim();
  const raw = String(payload.status ?? payload.state ?? 'running').toLowerCase();
  const status: ExecutionStep['status'] =
    raw.includes('fail') || raw.includes('error')
      ? 'failed'
      : raw.includes('complete') || raw.includes('done') || raw.includes('finish') || raw === 'success'
        ? 'done'
        : 'running';
  const id = String(payload.toolCallId ?? payload.tool_call_id ?? payload.id ?? name);
  return {
    id: `tool:${id}`,
    title: `${emoji ? `${emoji} ` : ''}工具调用 · ${name}`,
    detail: label || undefined,
    status,
  };
}

/**
 * Parse an OpenAI-style SSE body. Returns true when `[DONE]` was received.
 * Exported for unit verification with recorded responses.
 */
export async function parseOpenAIStream(
  stream: ReadableStream<Uint8Array>,
  handlers: OpenAIChunkHandlers,
): Promise<boolean> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let done = false;

  const dispatch = (event: string, data: string) => {
    if (!data) return;
    if (data === '[DONE]') {
      done = true;
      return;
    }
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(data) as Record<string, unknown>;
    } catch {
      return;
    }
    if (event.startsWith('hermes.tool') || payload.object === 'hermes.tool.progress') {
      const step = toolStep(payload);
      if (step) handlers.onTool(step);
      return;
    }
    const error = payload.error as { message?: string } | undefined;
    if (error) throw new Error(error.message || '外部智能体返回错误');
    const choices = (payload.choices as { delta?: { content?: string | null } }[] | undefined) ?? [];
    for (const choice of choices) {
      const text = choice?.delta?.content;
      if (text) handlers.onText(text);
    }
  };

  while (!done) {
    const { value, done: ended } = await reader.read();
    if (ended) break;
    buffer = (buffer + decoder.decode(value, { stream: true })).replace(/\r\n?/g, '\n');
    let boundary = buffer.indexOf('\n\n');
    while (boundary >= 0) {
      const chunk = buffer.slice(0, boundary);
      buffer = buffer.slice(boundary + 2);
      let event = 'message';
      const lines: string[] = [];
      for (const line of chunk.split('\n')) {
        if (line.startsWith(':')) continue;
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) lines.push(line.slice(5).replace(/^ /, ''));
      }
      dispatch(event, lines.join('\n').trim());
      boundary = buffer.indexOf('\n\n');
    }
  }
  if (!done && buffer.trim()) {
    for (const line of buffer.split('\n')) {
      if (line.startsWith('data:')) dispatch('message', line.slice(5).trim());
    }
  }
  reader.cancel().catch(() => undefined);
  return done;
}

function httpError(status: number, body: string): string {
  let detail = '';
  try {
    const parsed = JSON.parse(body) as { error?: { message?: string } | string; detail?: string };
    detail = typeof parsed.error === 'string' ? parsed.error : parsed.error?.message || parsed.detail || '';
  } catch {
    detail = body.slice(0, 120);
  }
  if (status === 401) return '外部智能体鉴权失败（401），请在设置中检查 API Key';
  return `外部智能体请求失败（${status}）${detail ? `：${detail}` : ''}`;
}

export async function streamViaOpenAI(input: SendMessageInput, callbacks: StreamCallbacks): Promise<void> {
  const config = getAgentConfig();
  let begin: BeginResponse;
  try {
    const response = await client.apiCall.invoke({
      url: '/api/v1/agent/message/external/begin',
      method: 'POST',
      data: {
        message: input.message,
        session_id: input.session_id ?? null,
        expert_id: input.expert_id ?? null,
        auto_route: input.auto_route ?? true,
        guide: input.guide ?? null,
      },
    });
    begin = response.data as BeginResponse;
  } catch {
    callbacks.onError?.('会话服务暂时不可用，请重试');
    return;
  }

  callbacks.onSession?.({ session: begin.session, user_message: begin.user_message });
  begin.steps.forEach((step) => callbacks.onStep?.(step));
  callbacks.onStep?.({ id: 'generate', title: '模型生成答复', detail: `${config.model} · 外部智能体生成中`, status: 'running' });

  const started = performance.now();
  const tools = new Map<string, ExecutionStep>();
  let reply = '';
  const messages = [
    { role: 'system', content: begin.system_prompt },
    ...begin.history,
    { role: 'user', content: input.message },
  ];
  // Hermes mode goes through the platform proxy (same origin, key stays server-side);
  // OpenAI mode calls the configured gateway directly with the locally stored key.
  const viaProxy = config.protocol === 'hermes';
  const platformToken = window.localStorage.getItem('token');
  try {
    const response = await fetch(viaProxy ? HERMES_PROXY_CHAT : `${config.baseUrl}${OPENAI_CHAT_PATH}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
        ...(viaProxy
          ? platformToken
            ? { Authorization: `Bearer ${platformToken}` }
            : {}
          : { Authorization: `Bearer ${config.apiKey}` }),
      },
      body: JSON.stringify(viaProxy ? { model: config.model, messages } : { model: config.model, stream: true, messages }),
    });
    if (!response.ok || !response.body) {
      throw new Error(httpError(response.status, await response.text().catch(() => '')));
    }
    await parseOpenAIStream(response.body, {
      onText: (text) => {
        reply += text;
        callbacks.onDelta?.(text);
      },
      onTool: (step) => {
        // Hermes sends the label only on the "running" event; keep it on completion.
        const merged = { ...tools.get(step.id), ...step, detail: step.detail ?? tools.get(step.id)?.detail };
        tools.set(step.id, merged);
        callbacks.onStep?.(merged);
      },
    });
  } catch (error) {
    const message = (error as Error)?.message;
    callbacks.onError?.(
      message && message.startsWith('外部智能体') ? message : '无法连接外部智能体，请检查设置中的地址与跨域配置',
    );
    return;
  }

  if (!reply.trim()) {
    callbacks.onError?.('外部智能体未返回内容');
    return;
  }

  try {
    const response = await client.apiCall.invoke({
      url: '/api/v1/agent/message/external/complete',
      method: 'POST',
      data: {
        session_id: begin.session.id,
        user_message_id: begin.user_message.id,
        expert_id: begin.expert_id,
        auto_route: false,
        reply,
        model: config.model,
        duration_ms: Math.round(performance.now() - started),
        steps: [...tools.values()].map((step) => ({ ...step, status: step.status === 'running' ? 'done' : step.status })),
        guide: input.guide ?? null,
      },
    });
    const result = response.data as CompleteResponse;
    callbacks.onResult?.({
      message: result.message,
      routing: result.routing,
      follow_up_questions: result.follow_up_questions,
      model: result.model,
      fallback: false,
    });
  } catch {
    callbacks.onError?.('回复已生成，但保存到会话记录失败，请重试');
  }
}
