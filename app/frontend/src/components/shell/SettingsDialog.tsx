import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  DEFAULT_CONFIG,
  describeConfig,
  getAgentConfig,
  resetAgentConfig,
  saveAgentConfig,
  testConnection,
  validateConfig,
  type AgentConfig,
  type ConnectionResult,
} from '@/lib/agent/endpoint';
import { cn } from '@/lib/utils';

interface SettingsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type FieldKey = 'baseUrl';

const inputClass =
  'w-full rounded-[10px] border bg-panel-2 px-3 py-2 font-mono-num text-[13px] text-ink-value outline-none placeholder:text-ink-soft focus:border-brand/60';

export default function SettingsDialog({ open, onOpenChange }: SettingsDialogProps) {
  const [active, setActive] = useState<AgentConfig>(DEFAULT_CONFIG);
  const [draft, setDraft] = useState<AgentConfig>(DEFAULT_CONFIG);
  const [error, setError] = useState<{ field?: FieldKey; message: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [probe, setProbe] = useState<ConnectionResult | null>(null);

  useEffect(() => {
    if (!open) return;
    const current = getAgentConfig();
    setActive(current);
    setDraft(current);
    setError(null);
    setProbe(null);
  }, [open]);

  const update = (patch: Partial<AgentConfig>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
    setError(null);
    setProbe(null);
  };

  const handleTest = async () => {
    const result = validateConfig(draft);
    if (!result.ok || !result.config) {
      setError({ field: result.field === 'baseUrl' ? 'baseUrl' : undefined, message: result.error ?? '配置无效' });
      return;
    }
    setTesting(true);
    setProbe(null);
    setProbe(await testConnection(result.config));
    setTesting(false);
  };

  const handleSave = () => {
    const result = saveAgentConfig(draft);
    if (!result.ok || !result.config) {
      setError({ field: result.field === 'baseUrl' ? 'baseUrl' : undefined, message: result.error ?? '配置无效' });
      return;
    }
    setActive(result.config);
    setDraft(result.config);
    setError(null);
    toast.success('已保存，新的对话将使用该配置');
  };

  const handleReset = () => {
    resetAgentConfig();
    setActive(DEFAULT_CONFIG);
    setDraft(DEFAULT_CONFIG);
    setError(null);
    setProbe(null);
    toast.success('已恢复默认后端');
  };

  const fieldError = (field: FieldKey) =>
    error?.field === field ? <p className="text-[12px] text-danger">{error.message}</p> : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[540px] border-hairline bg-panel text-ink">
        <DialogHeader>
          <DialogTitle className="text-ink-value">设置</DialogTitle>
          <DialogDescription className="text-ink-muted">
            配置智品智能体服务接口（/api/v1/agent/*），留空服务地址将使用当前站点默认后端。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-[12.5px] font-medium text-ink-value">接口协议</p>
            <div className="rounded-[10px] border border-brand/60 bg-brand-tint px-3 py-2 text-left text-ink-value">
              <span className="block text-[13px] font-medium">智品接口</span>
              <span className="mt-0.5 block text-[11px] text-ink-soft">/api/v1/agent/*，留空使用默认后端</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="agent-base-url" className="text-[12.5px] font-medium text-ink-value">
              服务地址（Base URL）
            </label>
            <input
              id="agent-base-url"
              value={draft.baseUrl}
              onChange={(event) => update({ baseUrl: event.target.value })}
              placeholder="留空使用默认后端"
              className={cn(inputClass, error?.field === 'baseUrl' ? 'border-danger' : 'border-hairline')}
            />
            {fieldError('baseUrl')}
          </div>

          {probe && (
            <p className={cn('text-[12px]', probe.ok ? 'text-ok' : 'text-danger')} role="status">
              {probe.message}
            </p>
          )}
          <p className="text-[12px] text-ink-soft">
            当前生效：<span className="font-mono-num text-ink-muted">{describeConfig(active)}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={handleReset}
            className="rounded-[10px] border border-hairline !bg-transparent px-3.5 py-2 text-[13px] text-ink-muted hover:text-ink-value"
          >
            恢复默认
          </button>
          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="rounded-[10px] border border-brand/50 !bg-transparent px-3.5 py-2 text-[13px] text-brand disabled:opacity-60"
          >
            {testing ? '测试中…' : '测试连接'}
          </button>
          <button
            type="button"
            onClick={handleSave}
            className="rounded-[10px] bg-brand px-4 py-2 text-[13px] font-medium text-on-brand hover:opacity-90"
          >
            保存
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
