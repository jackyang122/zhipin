import { useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageScroll } from '@/components/shell/AppShell';
import { errorMessage, guideApi, ORB_THEMES, type OrbConfig, type OrbTheme } from '@/lib/guide/api';
import { useGuide } from '@/lib/guide/context';
import { cn } from '@/lib/utils';

const inputClass =
  'w-full rounded-[10px] border border-hairline bg-panel px-3 py-2 text-[13px] text-ink-value outline-none placeholder:text-ink-soft focus:border-brand';

export default function OrbSettings() {
  const { orb, setOrb, orbDraft, setOrbDraft } = useGuide();
  const [saving, setSaving] = useState(false);
  const form = orbDraft ?? orb;

  // Leaving the page discards unsaved preview edits.
  useEffect(() => () => setOrbDraft(null), [setOrbDraft]);

  if (!form || !orb) {
    return (
      <PageScroll>
        <p className="text-[13px] text-ink-muted">正在加载精灵球配置…</p>
      </PageScroll>
    );
  }

  const update = (patch: Partial<OrbConfig>) => setOrbDraft({ ...form, ...patch });
  const updateBubble = (index: number, patch: Partial<OrbConfig['bubbles'][number]>) =>
    update({ bubbles: form.bubbles.map((item, i) => (i === index ? { ...item, ...patch } : item)) });

  const save = async () => {
    if (!form.bubbles.some((item) => item.text.trim())) {
      toast.error('至少保留一条主动气泡话术');
      return;
    }
    setSaving(true);
    try {
      const res = await guideApi.saveOrb(form);
      setOrb(res.value);
      setOrbDraft(null);
      toast.success('精灵球配置已保存');
    } catch (err) {
      toast.error(errorMessage(err, '保存失败'));
    } finally {
      setSaving(false);
    }
  };

  const label = (text: string, node: React.ReactNode, hint?: string) => (
    <label className="block space-y-1.5">
      <span className="block text-[12.5px] font-medium text-ink-value">{text}</span>
      {node}
      {hint && <span className="block text-[11.5px] text-ink-soft">{hint}</span>}
    </label>
  );

  return (
    <PageScroll>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold text-ink-value">精灵球配置</h1>
          <p className="mt-1 text-[13px] text-ink-muted">小程序悬浮球外观与主动气泡话术 · 修改会实时显示在右侧手机预览</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setOrbDraft(null)}
            disabled={!orbDraft}
            className="rounded-[10px] border border-hairline !bg-transparent px-3.5 py-2 text-[13px] text-ink-muted disabled:opacity-50"
          >
            撤销修改
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!orbDraft || saving}
            className="rounded-[10px] bg-brand px-4 py-2 text-[13px] font-medium text-white hover:bg-brand-strong disabled:bg-hairline disabled:text-ink-soft"
          >
            {saving ? '保存中…' : '保存配置'}
          </button>
        </div>
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <section className="tech-card space-y-4 p-4">
          <p className="text-[14px] font-medium text-ink-value">外观</p>
          {label('精灵球名称', <input className={inputClass} value={form.name} maxLength={20} onChange={(e) => update({ name: e.target.value })} />)}
          <div className="space-y-1.5">
            <span className="block text-[12.5px] font-medium text-ink-value">主题配色</span>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="主题配色">
              {(Object.keys(ORB_THEMES) as OrbTheme[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={form.theme === key}
                  onClick={() => update({ theme: key })}
                  className={cn(
                    'flex items-center gap-2 rounded-[10px] border px-3 py-2 text-[12.5px]',
                    form.theme === key ? 'border-brand bg-brand-tint text-brand' : 'border-hairline !bg-transparent text-ink-muted',
                  )}
                >
                  <span className="h-5 w-5 rounded-full" style={{ background: `linear-gradient(135deg, ${ORB_THEMES[key].from}, ${ORB_THEMES[key].to})` }} />
                  {ORB_THEMES[key].label}
                </button>
              ))}
            </div>
          </div>
          {label(
            `尺寸：${form.size}px`,
            <input type="range" min={40} max={80} value={form.size} onChange={(e) => update({ size: Number(e.target.value) })} className="w-full accent-brand" />,
          )}
          <div className="grid grid-cols-2 gap-3">
            {label(
              '停靠位置',
              <select className={inputClass} value={form.position} onChange={(e) => update({ position: e.target.value as OrbConfig['position'] })}>
                <option value="right">右下角</option>
                <option value="left">左下角</option>
              </select>,
            )}
            {label(
              '距底部（px）',
              <input
                type="number"
                min={24}
                max={240}
                className={inputClass}
                value={form.bottom}
                onChange={(e) => update({ bottom: Math.max(24, Math.min(240, Number(e.target.value))) })}
              />,
            )}
          </div>
        </section>

        <section className="tech-card space-y-4 p-4">
          <p className="text-[14px] font-medium text-ink-value">主动导购气泡</p>
          <label className="flex items-center gap-2 text-[13px] text-ink">
            <input type="checkbox" className="h-4 w-4 accent-brand" checked={form.auto_popup} onChange={(e) => update({ auto_popup: e.target.checked })} />
            进入详情页后自动弹出气泡
          </label>
          {label(
            '弹出延迟（秒）',
            <input
              type="number"
              min={0}
              max={60}
              className={inputClass}
              value={form.delay_seconds}
              onChange={(e) => update({ delay_seconds: Math.max(0, Math.min(60, Number(e.target.value))) })}
            />,
          )}
          <label className="flex items-center gap-2 text-[13px] text-ink">
            <input type="checkbox" className="h-4 w-4 accent-brand" checked={form.show_mini_card} onChange={(e) => update({ show_mini_card: e.target.checked })} />
            气泡下方展示迷你商品推荐卡片
          </label>
          <div className="space-y-2">
            <span className="block text-[12.5px] font-medium text-ink-value">气泡话术（按顺序轮播，最多 6 条）</span>
            {form.bubbles.map((bubble, index) => (
              <div key={index} className="flex gap-2">
                <input
                  className={cn(inputClass, 'flex-1')}
                  value={bubble.text}
                  maxLength={40}
                  onChange={(e) => updateBubble(index, { text: e.target.value })}
                  aria-label={`气泡话术 ${index + 1}`}
                />
                <input
                  className={cn(inputClass, 'w-[120px]')}
                  value={bubble.trigger}
                  maxLength={20}
                  onChange={(e) => updateBubble(index, { trigger: e.target.value })}
                  aria-label={`触发时机 ${index + 1}`}
                />
                <button
                  type="button"
                  onClick={() => update({ bubbles: form.bubbles.filter((_, i) => i !== index) })}
                  className="rounded p-2 !bg-transparent text-ink-soft hover:text-danger"
                  aria-label={`删除气泡 ${index + 1}`}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
            {form.bubbles.length < 6 && (
              <button
                type="button"
                onClick={() => update({ bubbles: [...form.bubbles, { text: '', trigger: '进入页面' }] })}
                className="flex items-center gap-1 rounded-[10px] border border-dashed border-hairline !bg-transparent px-3 py-2 text-[12.5px] text-ink-muted hover:text-brand"
              >
                <Plus className="h-3.5 w-3.5" /> 添加气泡话术
              </button>
            )}
          </div>
        </section>
      </div>
      {orbDraft && <p className="mt-3 text-[12px] text-warn">有未保存的修改，右侧预览显示的是草稿效果。</p>}
    </PageScroll>
  );
}
