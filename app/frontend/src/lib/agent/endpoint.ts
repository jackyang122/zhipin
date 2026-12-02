/**
 * Agent service configuration (persisted per browser in localStorage).
 *
 * Only the built-in Zhipin agent API (`/api/v1/agent/*`) is supported.
 * An empty Base URL means the default backend (same-origin `/api`).
 */

const STORAGE_KEY = 'zhipin.agentConfig';
const LEGACY_KEY = 'zhipin.agentBaseUrl';
export const ENDPOINT_EVENT = 'zhipin:agent-endpoint';
export const HEALTH_PATH = '/api/v1/agent/health';
export const OPENAI_CHAT_PATH = '/v1/chat/completions';
export const DEFAULT_ENDPOINT_LABEL = '默认后端（当前站点 /api）';
export const DEFAULT_OPENAI_MODEL = 'hermes-agent';
export const HERMES_PROXY_CHAT = '/api/v1/agent/hermes/chat';

export type AgentProtocol = 'zhipin';

export interface AgentConfig {
  protocol: AgentProtocol;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export const DEFAULT_CONFIG: AgentConfig = { protocol: 'zhipin', baseUrl: '', apiKey: '', model: '' };

export interface NormalizeResult {
  ok: boolean;
  value: string;
  error?: string;
}

export function normalizeBaseUrl(input: string): NormalizeResult {
  const raw = input.trim();
  if (!raw) return { ok: false, value: '', error: '请输入服务地址' };
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return { ok: false, value: raw, error: '地址格式不正确，示例：http://127.0.0.1:8642' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, value: raw, error: '仅支持 http 或 https 协议' };
  }
  if (parsed.search || parsed.hash) {
    return { ok: false, value: raw, error: '地址不能包含查询参数或锚点' };
  }
  // Users often paste ".../v1"; the OpenAI paths below already include it.
  const path = parsed.pathname.replace(/\/+$/, '').replace(/\/v1$/, '');
  return { ok: true, value: `${parsed.origin}${path}` };
}

export function getAgentConfig(): AgentConfig {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<AgentConfig> & { protocol?: string };
      if (parsed.protocol !== 'zhipin') {
        return { ...DEFAULT_CONFIG };
      }
      const base = parsed.baseUrl ? normalizeBaseUrl(parsed.baseUrl) : null;
      return {
        protocol: 'zhipin',
        baseUrl: base?.ok ? base.value : '',
        apiKey: '',
        model: '',
      };
    }
    const legacy = window.localStorage.getItem(LEGACY_KEY) ?? '';
    const base = normalizeBaseUrl(legacy);
    if (base.ok) return { ...DEFAULT_CONFIG, protocol: 'zhipin', baseUrl: base.value };
    return { ...DEFAULT_CONFIG };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export interface SaveResult {
  ok: boolean;
  config?: AgentConfig;
  error?: string;
  field?: 'baseUrl' | 'apiKey' | 'model';
}

export function validateConfig(input: AgentConfig): SaveResult {
  if (!input.baseUrl.trim()) {
    return { ok: true, config: { ...DEFAULT_CONFIG } };
  }
  const base = normalizeBaseUrl(input.baseUrl);
  if (!base.ok) return { ok: false, error: base.error, field: 'baseUrl' };
  return { ok: true, config: { protocol: 'zhipin', baseUrl: base.value, apiKey: '', model: '' } };
}

function broadcast(): void {
  window.dispatchEvent(new CustomEvent(ENDPOINT_EVENT, { detail: getAgentConfig() }));
}

export function saveAgentConfig(input: AgentConfig): SaveResult {
  const result = validateConfig(input);
  if (!result.ok || !result.config) return result;
  window.localStorage.setItem(STORAGE_KEY, JSON.stringify(result.config));
  window.localStorage.removeItem(LEGACY_KEY);
  broadcast();
  return result;
}

export function resetAgentConfig(): void {
  window.localStorage.removeItem(STORAGE_KEY);
  window.localStorage.removeItem(LEGACY_KEY);
  broadcast();
}

/** Base URL for the built-in agent API; '' = default backend. */
export function getAgentBaseUrl(): string {
  const config = getAgentConfig();
  return config.protocol === 'zhipin' ? config.baseUrl : '';
}

/** True when the built-in agent API is redirected to a custom host. */
export function isCustomEndpoint(): boolean {
  return getAgentBaseUrl() !== '';
}

/** True when chat answers are produced by an OpenAI-compatible gateway (disabled; Zhipin only). */
export function isExternalChatMode(): boolean {
  return false;
}

export function resolveAgentUrl(path: string): string {
  return `${getAgentBaseUrl()}${path}`;
}

export function describeConfig(config: AgentConfig): string {
  return config.baseUrl ? `智品接口 · ${config.baseUrl}` : DEFAULT_ENDPOINT_LABEL;
}

export interface ConnectionResult {
  ok: boolean;
  latencyMs: number;
  message: string;
}

async function timedFetch(url: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    window.clearTimeout(timer);
  }
}

function failure(error: unknown, latencyMs: number): ConnectionResult {
  const aborted = (error as Error)?.name === 'AbortError';
  return { ok: false, latencyMs, message: aborted ? '连接超时' : '无法连接，请检查地址或服务端 CORS 设置' };
}

/**
 * Connectivity test.
 * - zhipin: GET {base}/api/v1/agent/health → {ok:true}
 */
export async function testConnection(config: AgentConfig, timeoutMs = 8000): Promise<ConnectionResult> {
  const started = performance.now();
  const elapsed = () => Math.round(performance.now() - started);
  try {
    const response = await timedFetch(`${config.baseUrl}${HEALTH_PATH}`, {}, timeoutMs);
    if (!response.ok) return { ok: false, latencyMs: elapsed(), message: `服务返回 ${response.status}` };
    const body = (await response.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
    if (!body?.ok) return { ok: false, latencyMs: elapsed(), message: body?.message || '返回内容不是智能体健康检查格式' };
    return { ok: true, latencyMs: elapsed(), message: `连接成功 · ${elapsed()} ms` };
  } catch (error) {
    return failure(error, elapsed());
  }
}
