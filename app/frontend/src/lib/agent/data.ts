/**
 * Data access for the platform modules.
 *
 * Every read goes through the backend (entities + agent metrics) so the
 * dashboard and the resource center share one source of truth. When the
 * backend is unreachable the same shapes are served from local seed data so
 * the demo stays complete.
 */

import { client } from '@/lib/api';
import * as seed from './seed';
import type { DashboardOverview, Deliverable, Expert, KnowledgeItem } from './types';

const ENTITY_LIMIT = 200;

function toItems<T>(payload: unknown): T[] {
  const data = payload as { data?: { items?: T[] } };
  return data?.data?.items ?? [];
}

export const dataSource = {
  mode: 'backend' as 'backend' | 'local',

  markLocal() {
    this.mode = 'local';
  },
};

async function guarded<T>(request: () => Promise<T>, fallback: () => T): Promise<T> {
  if (dataSource.mode === 'local') return fallback();
  try {
    return await request();
  } catch {
    dataSource.markLocal();
    return fallback();
  }
}

export async function fetchExperts(): Promise<Expert[]> {
  return guarded(
    async () => {
      const response = await client.entities.experts.query({ sort: 'id', limit: ENTITY_LIMIT });
      const items = toItems<Expert>(response);
      if (!items.length) throw new Error('empty experts');
      return items;
    },
    () => seed.experts,
  );
}

export async function createExpert(payload: Omit<Expert, 'id'>): Promise<Expert> {
  if (dataSource.mode === 'local') return seed.createLocalExpert(payload);
  const response = await client.entities.experts.create({ data: payload as Record<string, unknown> });
  return (response as unknown as { data: Expert }).data;
}

export async function updateExpert(id: number, payload: Partial<Expert>): Promise<Expert> {
  if (dataSource.mode === 'local') return seed.updateLocalExpert(id, payload);
  const response = await client.entities.experts.update({ id: String(id), data: payload as Record<string, unknown> });
  return (response as unknown as { data: Expert }).data;
}

export async function fetchKnowledge(): Promise<KnowledgeItem[]> {
  return guarded(
    async () => {
      const response = await client.entities.knowledge_items.query({ sort: '-hit_count', limit: ENTITY_LIMIT });
      const items = toItems<KnowledgeItem>(response);
      if (!items.length) throw new Error('empty knowledge');
      return items;
    },
    () => seed.knowledge,
  );
}

export async function createKnowledge(payload: Omit<KnowledgeItem, 'id'>): Promise<KnowledgeItem> {
  if (dataSource.mode === 'local') return seed.createLocalKnowledge(payload);
  const response = await client.entities.knowledge_items.create({ data: payload as Record<string, unknown> });
  return (response as unknown as { data: KnowledgeItem }).data;
}

export async function updateKnowledge(id: number, payload: Partial<KnowledgeItem>): Promise<KnowledgeItem> {
  if (dataSource.mode === 'local') return seed.updateLocalKnowledge(id, payload);
  const response = await client.entities.knowledge_items.update({ id: String(id), data: payload as Record<string, unknown> });
  return (response as unknown as { data: KnowledgeItem }).data;
}

export async function fetchDeliverables(): Promise<Deliverable[]> {
  return guarded(
    async () => {
      const response = await client.entities.deliverables.query({ sort: '-id', limit: ENTITY_LIMIT });
      const items = toItems<Deliverable>(response);
      if (!items.length) throw new Error('empty deliverables');
      return items;
    },
    () => seed.deliverables,
  );
}

export async function updateDeliverable(id: number, payload: Partial<Deliverable>): Promise<Deliverable> {
  if (dataSource.mode === 'local') return seed.updateLocalDeliverable(id, payload);
  const response = await client.entities.deliverables.update({ id: String(id), data: payload as Record<string, unknown> });
  return (response as unknown as { data: Deliverable }).data;
}

export async function fetchDashboard(days = 14): Promise<DashboardOverview> {
  return guarded(
    async () => {
      const response = await client.apiCall.invoke({
        url: `/api/v1/agent/metrics/overview?days=${days}`,
        method: 'GET',
      });
      const payload = (response as { data?: DashboardOverview }).data ?? (response as DashboardOverview);
      if (!payload?.kpis) throw new Error('empty metrics');
      return payload;
    },
    () => seed.buildLocalDashboard(days),
  );
}