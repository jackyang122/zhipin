/**
 * Task panel and automation (scheduled tasks) API access.
 *
 * Both are backend-only features: scheduling, run records and the task board
 * counters live in the database, so there is no local fallback here.
 */

import { client } from '@/lib/api';
import type { ScheduledTask, ScheduledTaskInput, TaskBoard, TaskRun } from './types';

type Method = 'GET' | 'POST' | 'PUT' | 'DELETE';

async function call<T>(url: string, method: Method = 'GET', data?: unknown): Promise<T> {
  const response = await client.apiCall.invoke({ url, method, data });
  return ((response as { data?: T }).data ?? response) as T;
}

export function errorMessage(error: unknown, fallback: string): string {
  const candidate = error as {
    response?: { data?: { detail?: unknown } };
    data?: { detail?: unknown };
    message?: string;
  };
  const detail = candidate?.response?.data?.detail ?? candidate?.data?.detail;
  if (typeof detail === 'string' && detail) return detail;
  return fallback;
}

export function fetchTaskBoard(limit = 6): Promise<TaskBoard> {
  return call<TaskBoard>(`/api/v1/agent/task-board?limit=${limit}`);
}

export function listTasks(): Promise<{ items: ScheduledTask[]; scheduler_available: boolean }> {
  return call('/api/v1/automation/tasks');
}

export function createTask(input: ScheduledTaskInput): Promise<ScheduledTask> {
  return call('/api/v1/automation/tasks', 'POST', input);
}

export function updateTask(id: number, input: ScheduledTaskInput): Promise<ScheduledTask> {
  return call(`/api/v1/automation/tasks/${id}`, 'PUT', input);
}

export function toggleTask(id: number, enabled: boolean): Promise<ScheduledTask> {
  return call(`/api/v1/automation/tasks/${id}/toggle`, 'POST', { enabled });
}

export function deleteTask(id: number): Promise<{ ok: boolean }> {
  return call(`/api/v1/automation/tasks/${id}`, 'DELETE');
}

export function runTask(id: number): Promise<TaskRun> {
  return call(`/api/v1/automation/tasks/${id}/run`, 'POST');
}

export function listRuns(taskId?: number | null): Promise<{ items: TaskRun[]; total: number }> {
  const query = taskId ? `?task_id=${taskId}&limit=100` : '?limit=100';
  return call(`/api/v1/automation/runs${query}`);
}
