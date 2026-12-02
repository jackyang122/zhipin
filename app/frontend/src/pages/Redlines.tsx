import { useEffect, useState } from 'react';
import { Loader2, Plus, ShieldAlert, ShieldCheck, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageScroll } from '@/components/shell/AppShell';
import {
  errorMessage,
  formatPrice,
  guideApi,
  toProductInput,
  type ComplianceResult,
  type CorrectionRecord,
  type GuideProduct,
  type RedlineRule,
} from '@/lib/guide/api';
import { useGuide } from '@/lib/guide/context';
import { cn } from '@/lib/utils';

const inputClass =
  'rounded-[10px] border border-hairline bg-panel px-3 py-2 text-[13px] text-ink-value outline-none placeholder:text-ink-soft focus:border-brand';

export default function Redlines() {
  const { data, products, setProducts, setRedlines, productBySku } = useGuide();
  const [rules, setRules] = useState<RedlineRule[]>([]);
  const [dirty, setDirty] = useState(false);
  const [draft, setDraft] = useState<RedlineRule>({ word: '', level: 'block', replace: '' });
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [testText, setTestText] = useState('这款精华能治疗泛红，是市面上最好的修护精华，用了立刻见效。');
  const [testResult, setTestResult] = useState<ComplianceResult | null>(null);
  const [corrections, setCorrections] = useState<CorrectionRecord[]>([]);

  useEffect(() => {
    if (data && !dirty) setRules(data.redlines);
  }, [data, dirty]);

  useEffect(() => {
    guideApi
      .corrections()
      .then((res) => setCorrections(res.items))
      .catch(() => setCorrections([]));
  }, []);

  const toggleFeatured = async (product: GuideProduct) => {
    setTogglingId(product.id);
    try {
      const saved = await guideApi.updateProduct(product.id, { ...toProductInput(product), is_featured: !product.is_featured });
      setProducts((prev) => prev.map((item) => (item.id === saved.id ? saved : item)));
      toast.success(saved.is_featured ? `已设为主推：${saved.name}` : `已取消主推：${saved.name}`);
    } catch (err) {
      toast.error(errorMessage(err, '更新失败'));
    } finally {
      setTogglingId(null);
    }
  };

  const addRule = () => {
    const word = draft.word.trim();
    if (!word) return;
    if (rules.some((item) => item.word === word)) {
      toast.error('该违禁词已存在');
      return;
    }
    setRules((prev) => [...prev, { ...draft, word, replace: draft.replace.trim() }]);
    setDraft({ word: '', level: 'block', replace: '' });
    setDirty(true);
  };

  const saveRules = async () => {
    setSaving(true);
    try {
      const res = await guideApi.saveRedlines(rules);
      setRules(res.items);
      setRedlines(res.items);
      setDirty(false);
      toast.success('红线词库已保存，立即对新回复生效');
    } catch (err) {
      toast.error(errorMessage(err, '保存失败'));
    } finally {
      setSaving(false);
    }
  };

  const runTest = async () => {
    if (dirty) {
      toast.message('请先保存词库，再用最新规则检测');
      return;
    }
    try {
      setTestResult(await guideApi.check(testText));
    } catch (err) {
      toast.error(errorMessage(err, '检测失败'));
    }
  };

  const removeCorrection = async (id: number) => {
    try {
      await guideApi.deleteCorrection(id);
      setCorrections((prev) => prev.filter((item) => item.id !== id));
    } catch (err) {
      toast.error(errorMessage(err, '删除失败'));
    }
  };

  const featured = products.filter((item) => item.is_featured);

  return (
    <PageScroll>
      <h1 className="text-[20px] font-semibold text-ink-value">推品与红线</h1>
      <p className="mt-1 text-[13px] text-ink-muted">配置高毛利主推款与合规违禁词；「高毛利主推型」策略会优先推荐主推款，违禁词在回复输出前自动拦截或标注。</p>

      <section className="tech-card mt-5 p-4">
        <div className="flex items-center justify-between">
          <p className="text-[14px] font-medium text-ink-value">高毛利主推款</p>
          <span className="text-[12px] text-ink-muted">已选 {featured.length} 款</span>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          {products.map((item) => (
            <div
              key={item.id}
              className={cn(
                'flex items-center gap-3 rounded-[12px] border p-2.5',
                item.is_featured ? 'border-brand/40 bg-brand-tint' : 'border-hairline bg-panel',
              )}
            >
              {item.image_url ? (
                <img src={item.image_url} alt="" className="h-11 w-11 rounded-[8px] object-cover" />
              ) : (
                <span className="h-11 w-11 rounded-[8px] bg-panel-2" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13px] font-medium text-ink-value">{item.name}</p>
                <p className="text-[11.5px] text-ink-muted">
                  {formatPrice(item.price)} · 毛利 {Math.round(item.margin_rate * 100)}% · 库存 {item.stock}
                </p>
              </div>
              <button
                type="button"
                onClick={() => toggleFeatured(item)}
                disabled={togglingId === item.id}
                aria-pressed={item.is_featured}
                className={cn(
                  'flex items-center gap-1 rounded-full px-2.5 py-1 text-[11.5px] font-medium',
                  item.is_featured ? 'bg-brand text-white' : 'border border-hairline !bg-transparent text-ink-muted hover:text-brand',
                )}
              >
                {togglingId === item.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Star className="h-3 w-3" />}
                {item.is_featured ? '主推中' : '设为主推'}
              </button>
            </div>
          ))}
        </div>
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.25fr_1fr]">
        <section className="tech-card p-4">
          <div className="flex items-center justify-between">
            <p className="text-[14px] font-medium text-ink-value">合规违禁词库</p>
            <button
              type="button"
              onClick={saveRules}
              disabled={!dirty || saving}
              className="rounded-[10px] bg-brand px-3.5 py-1.5 text-[12.5px] font-medium text-white hover:bg-brand-strong disabled:bg-hairline disabled:text-ink-soft"
            >
              {saving ? '保存中…' : dirty ? '保存词库' : '已保存'}
            </button>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <input
              className={cn(inputClass, 'w-[140px]')}
              value={draft.word}
              onChange={(e) => setDraft((p) => ({ ...p, word: e.target.value }))}
              placeholder="违禁词"
              aria-label="违禁词"
            />
            <select
              className={inputClass}
              value={draft.level}
              onChange={(e) => setDraft((p) => ({ ...p, level: e.target.value as RedlineRule['level'] }))}
              aria-label="处理方式"
            >
              <option value="block">拦截替换</option>
              <option value="mark">仅标注</option>
            </select>
            <input
              className={cn(inputClass, 'w-[140px]')}
              value={draft.replace}
              onChange={(e) => setDraft((p) => ({ ...p, replace: e.target.value }))}
              placeholder="替换为（可空）"
              aria-label="替换词"
              disabled={draft.level === 'mark'}
            />
            <button
              type="button"
              onClick={addRule}
              className="flex items-center gap-1 rounded-[10px] border border-brand/40 !bg-transparent px-3 py-2 text-[12.5px] text-brand"
            >
              <Plus className="h-3.5 w-3.5" /> 添加
            </button>
          </div>
          <ul className="mt-3 divide-y divide-hairline rounded-[12px] border border-hairline">
            {rules.map((rule) => (
              <li key={rule.word} className="flex items-center gap-2 px-3 py-2 text-[13px]">
                <span className="font-medium text-ink-value">{rule.word}</span>
                <span
                  className={cn(
                    'rounded-full px-2 py-0.5 text-[11px]',
                    rule.level === 'block' ? 'bg-danger-tint text-danger' : 'bg-warn-tint text-warn',
                  )}
                >
                  {rule.level === 'block' ? '拦截' : '标注'}
                </span>
                {rule.level === 'block' && <span className="text-[12px] text-ink-muted">→ {rule.replace || '（删除）'}</span>}
                <button
                  type="button"
                  onClick={() => {
                    setRules((prev) => prev.filter((item) => item.word !== rule.word));
                    setDirty(true);
                  }}
                  className="ml-auto rounded p-1 !bg-transparent text-ink-soft hover:text-danger"
                  aria-label={`删除违禁词 ${rule.word}`}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </section>

        <section className="tech-card p-4">
          <p className="text-[14px] font-medium text-ink-value">话术合规检测</p>
          <textarea
            rows={4}
            className={cn(inputClass, 'mt-3 w-full')}
            value={testText}
            onChange={(e) => {
              setTestText(e.target.value);
              setTestResult(null);
            }}
            aria-label="待检测话术"
          />
          <button
            type="button"
            onClick={runTest}
            className="mt-2 rounded-[10px] bg-ok px-3.5 py-1.5 text-[12.5px] font-medium text-white hover:bg-ok-strong"
          >
            检测话术
          </button>
          {testResult && (
            <div className="mt-3 space-y-2 rounded-[12px] bg-panel-2 p-3 text-[12.5px]" data-testid="redline-test-result">
              <p className="flex items-center gap-1.5 font-medium text-ink-value">
                {testResult.blocked.length ? <ShieldAlert className="h-4 w-4 text-danger" /> : <ShieldCheck className="h-4 w-4 text-ok" />}
                拦截 {testResult.blocked.length} 处{testResult.blocked.length ? `：${testResult.blocked.join('、')}` : ''}
                {testResult.marked.length ? ` · 标注：${testResult.marked.join('、')}` : ''}
              </p>
              <p className="leading-relaxed text-ink">输出话术：{testResult.text}</p>
            </div>
          )}
        </section>
      </div>

      <section className="tech-card mt-4 p-4">
        <p className="text-[14px] font-medium text-ink-value">商家纠正记录（教它推品）</p>
        <p className="mt-0.5 text-[12px] text-ink-muted">来自沙盒回复下方「纠正话术/教它推品」，会注入后续每一轮导购的系统规则。</p>
        {corrections.length === 0 && <p className="mt-3 text-[12.5px] text-ink-soft">暂无纠正记录</p>}
        <ul className="mt-3 space-y-2">
          {corrections.map((item) => (
            <li key={item.id} className="flex items-start gap-3 rounded-[12px] border border-hairline px-3 py-2.5 text-[12.5px]">
              <div className="min-w-0 flex-1">
                <p className="text-ink-value">{item.correction}</p>
                <p className="mt-0.5 text-[11.5px] text-ink-soft">
                  {item.recommend_sku ? `推品：${productBySku.get(item.recommend_sku)?.name ?? item.recommend_sku} · ` : ''}
                  {item.session_id ? `测试对话 #${item.session_id}` : '手动添加'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => removeCorrection(item.id)}
                className="rounded p-1 !bg-transparent text-ink-soft hover:text-danger"
                aria-label="删除纠正记录"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </li>
          ))}
        </ul>
      </section>
    </PageScroll>
  );
}
