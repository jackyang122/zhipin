/** 智品导购大脑 API client and shared types (backend: /api/v1/guide/*). */

import { client } from '@/lib/api';

export interface GuideProduct {
  id: number;
  sku: string;
  name: string;
  category: string;
  spec: string;
  price: number;
  ingredients: string[];
  efficacy: string[];
  skin_types: string[];
  selling_points: string;
  image_url: string;
  margin_rate: number;
  stock: number;
  is_featured: boolean;
  status: 'on_sale' | 'off_sale';
}

export type ProductInput = Omit<GuideProduct, 'id'>;

export interface RedlineRule {
  word: string;
  level: 'block' | 'mark';
  replace: string;
}

export interface OrbBubble {
  text: string;
  trigger: string;
}

export type OrbTheme = 'blue-green' | 'blue' | 'green' | 'violet';

export interface OrbConfig {
  name: string;
  theme: OrbTheme;
  size: number;
  position: 'left' | 'right';
  bottom: number;
  auto_popup: boolean;
  delay_seconds: number;
  show_mini_card: boolean;
  bubbles: OrbBubble[];
}

export interface ShopInfo {
  shop_name: string;
  engine_status: string;
}

export interface TodayStats {
  day: string;
  gmv: number;
  guided_sessions: number;
  conversions: number;
  conversion_rate: number;
  conversion_delta_pp: number;
  orb_clicks: number;
}

export interface SalesStrategy {
  name: string;
  rule: string;
}

export interface GuideBootstrap {
  products: GuideProduct[];
  redlines: RedlineRule[];
  orb: OrbConfig;
  shop: ShopInfo;
  strategies: SalesStrategy[];
  today: TodayStats;
}

export interface GuideSession {
  id: number;
  title: string;
  preview?: string | null;
  status?: string | null;
  message_count: number;
  expert_name?: string | null;
  last_message_at?: string | null;
}

export interface CorrectionRecord {
  id: number;
  session_id: number | null;
  message_id: number | null;
  original_excerpt: string | null;
  correction: string;
  recommend_sku: string | null;
  status: string;
  created_at: string | null;
}

export interface GuideReport {
  today: TodayStats;
  trend: { day: string; gmv: number; guided_sessions: number; conversions: number; conversion_rate: number }[];
  top_skus: { sku: string; name: string; gmv: number; share: number }[];
  live: { sandbox_sessions: number; corrections_total: number; blocked_total: number };
  source: { attribution: string; live: string };
}

export interface ComplianceResult {
  text: string;
  blocked: string[];
  marked: string[];
  unknown_skus: string[];
  passed: boolean;
}

export const ORB_THEMES: Record<OrbTheme, { label: string; from: string; to: string }> = {
  'blue-green': { label: '蓝绿渐变', from: '#2563EB', to: '#10B981' },
  blue: { label: '科技蓝', from: '#1D4ED8', to: '#38BDF8' },
  green: { label: '清新绿', from: '#047857', to: '#34D399' },
  violet: { label: '柔雾紫', from: '#7C3AED', to: '#EC4899' },
};

export function errorMessage(error: unknown, fallback: string): string {
  const anyError = error as { data?: { detail?: unknown }; response?: { data?: { detail?: unknown } }; message?: string };
  const detail = anyError?.data?.detail ?? anyError?.response?.data?.detail;
  return typeof detail === 'string' && detail ? detail : fallback;
}

async function call<T>(url: string, method: 'GET' | 'POST' | 'PUT' | 'DELETE' = 'GET', data?: unknown): Promise<T> {
  const response = await client.apiCall.invoke({ url, method, data });
  return response.data as T;
}

const BASE = '/api/v1/guide';

export const guideApi = {
  bootstrap: () => call<GuideBootstrap>(`${BASE}/bootstrap`),
  products: () => call<{ items: GuideProduct[] }>(`${BASE}/products`),
  createProduct: (input: ProductInput) => call<GuideProduct>(`${BASE}/products`, 'POST', input),
  updateProduct: (id: number, input: ProductInput) => call<GuideProduct>(`${BASE}/products/${id}`, 'PUT', input),
  deleteProduct: (id: number) => call<{ ok: boolean }>(`${BASE}/products/${id}`, 'DELETE'),
  saveRedlines: (items: RedlineRule[]) => call<{ items: RedlineRule[] }>(`${BASE}/redlines`, 'PUT', { items }),
  saveOrb: (value: OrbConfig) => call<{ value: OrbConfig }>(`${BASE}/orb`, 'PUT', { value }),
  check: (text: string) => call<ComplianceResult>(`${BASE}/compliance/check`, 'POST', { text }),
  corrections: () => call<{ items: CorrectionRecord[] }>(`${BASE}/corrections`),
  createCorrection: (input: {
    session_id?: number | null;
    message_id?: number | null;
    original_excerpt?: string;
    correction: string;
    recommend_sku?: string | null;
  }) => call<CorrectionRecord>(`${BASE}/corrections`, 'POST', input),
  deleteCorrection: (id: number) => call<{ ok: boolean }>(`${BASE}/corrections/${id}`, 'DELETE'),
  sessions: () => call<{ items: GuideSession[] }>(`${BASE}/sessions`),
  report: () => call<GuideReport>(`${BASE}/report`),
};

export function toProductInput(product: GuideProduct): ProductInput {
  const { id: _id, ...rest } = product;
  void _id;
  return rest;
}

export function formatPrice(value: number): string {
  return `¥${Number.isInteger(value) ? value : value.toFixed(2)}`;
}

export function formatGmv(value: number): string {
  return `¥${Math.round(value).toLocaleString('zh-CN')}`;
}
