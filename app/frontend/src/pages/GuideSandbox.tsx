import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import Markdown from 'markdown-to-jsx';
import {
  ArrowUp,
  AtSign,
  Check,
  ChevronDown,
  ChevronRight,
  Loader2,
  MonitorSmartphone,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  Wand2,
} from 'lucide-react';
import { agentAdapter } from '@/lib/agent/adapter';
import type { ChatMessage, ExecutionStep } from '@/lib/agent/types';
import { formatGmv, formatPrice, guideApi, type GuideProduct, type GuideReport } from '@/lib/guide/api';
import { useGuide } from '@/lib/guide/context';
import { extractSkuRefs, splitReply } from '@/lib/guide/parse';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import ProductRecoCards from '@/components/guide/ProductRecoCards';
import CorrectionDialog from '@/components/guide/CorrectionDialog';
import { cn } from '@/lib/utils';

interface LiveTurn {
  steps: ExecutionStep[];
  deltas: string;
  error?: string;
}

type Tab = 'sandbox' | 'monitor';

const STRATEGY_ORDER = ['专业顾问型', '高毛利主推型', '清仓组合型'];

const SUGGESTIONS = [
  '敏感肌刷酸后精华推荐：我是敏感肌，最近刷酸后脸有点泛红紧绷，想买一瓶精华，推荐哪款？',
  'B5与玻色因款参数对比：修护精华和玻色因精华有什么区别？我 28 岁混干皮，该选哪个？',
  '油皮夏季护肤组合：油皮夏天出油多还有痘印，帮我搭一套洁面到防晒的组合',
];

const MD_CLASS =
  'prose prose-sm max-w-none text-[13.5px] leading-relaxed text-ink prose-headings:text-ink-value prose-strong:text-ink-value prose-p:my-1.5 prose-ul:my-1.5 prose-li:my-0.5';

function timeLabel(value?: string | null) {
  if (!value) return '';
  const date = new Date(value);
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function StepList({ steps }: { steps: ExecutionStep[] }) {
  return (
    <ol className="space-y-1.5">
      {steps.map((step) => (
        <li key={step.id} className="flex items-start gap-2 text-[12px]">
          <span
            className={cn(
              'mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full',
              step.status === 'done' && 'bg-ok-tint text-ok',
              step.status === 'running' && 'bg-brand-tint text-brand',
              step.status === 'failed' && 'bg-danger-tint text-danger',
              step.status === 'pending' && 'bg-panel-2 text-ink-soft',
            )}
          >
            {step.status === 'running' ? <Loader2 className="h-2.5 w-2.5 animate-spin" /> : <Check className="h-2.5 w-2.5" />}
          </span>
          <span className="min-w-0">
            <span className="font-medium text-ink-value">{step.title}</span>
            {step.detail && <span className="ml-1.5 text-ink-muted">{step.detail}</span>}
          </span>
        </li>
      ))}
    </ol>
  );
}

function StepsToggle({ steps }: { steps: ExecutionStep[] }) {
  const [open, setOpen] = useState(false);
  if (!steps.length) return null;
  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="flex items-center gap-1 !bg-transparent text-[11.5px] text-ink-muted hover:text-brand"
      >
        <ChevronRight className={cn('h-3 w-3 transition-transform', open && 'rotate-90')} />
        执行过程 · {steps.length} 步
      </button>
      {open && (
        <div className="mt-2 rounded-[10px] border border-hairline bg-panel-2 px-3 py-2.5">
          <StepList steps={steps} />
        </div>
      )}
    </div>
  );
}

function AssistantMessage({
  message,
  onCorrect,
  productBySku,
}: {
  message: ChatMessage;
  onCorrect: () => void;
  productBySku: Map<string, GuideProduct>;
}) {
  const { body, block } = splitReply(message.content);
  const compliance = message.steps.find((step) => step.id === 'compliance');
  const blocked = compliance?.meta?.blocked ?? [];
  const priceHint = block?.items.map((item) => productBySku.get(item.sku)).find(Boolean);
  return (
    <div className="flex gap-3" data-testid="assistant-message">
      <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand to-ok text-[12px] font-semibold text-white">
        智
      </span>
      <div className="min-w-0 flex-1 rounded-[16px] rounded-tl-[6px] border border-hairline bg-panel px-4 py-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        <Markdown className={MD_CLASS}>{body || '（无文本内容）'}</Markdown>
        {block && <ProductRecoCards block={block} productBySku={productBySku} />}
        <StepsToggle steps={message.steps} />
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-hairline pt-2.5">
          <span className="mr-auto text-[11px] text-ink-soft">
            {timeLabel(message.created_at)}
            {priceHint ? ` · 推荐价 ${formatPrice(priceHint.price)}` : ''}
          </span>
          {compliance ? (
            <span
              className="flex items-center gap-1 rounded-full bg-ok-tint px-2.5 py-1 text-[11.5px] font-medium text-ok-strong"
              title={compliance.detail}
              data-testid="compliance-badge"
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden />✓ 已通过合规防幻觉校验
              {blocked.length > 0 && <span className="font-normal">（已拦截 {blocked.length} 处）</span>}
            </span>
          ) : (
            <span className="rounded-full bg-panel-2 px-2.5 py-1 text-[11.5px] text-ink-soft" title="该回复生成于合规校验接入之前">
              未经合规校验
            </span>
          )}
          <button
            type="button"
            onClick={onCorrect}
            className="flex items-center gap-1 rounded-full border border-brand/40 !bg-transparent px-2.5 py-1 text-[11.5px] font-medium text-brand hover:!bg-brand-tint"
          >
            <Wand2 className="h-3.5 w-3.5" aria-hidden />
            纠正话术/教它推品
          </button>
        </div>
      </div>
    </div>
  );
}

export default function GuideSandbox() {
  const { data, products, productBySku, sceneSku, setSceneSku, refreshSessions, sessions, setLatest, setTyping } = useGuide();
  const [searchParams, setSearchParams] = useSearchParams();
  const urlSessionId = Number(searchParams.get('session') ?? 0) || null;
  const wantsNew = Boolean(searchParams.get('new')) && !urlSessionId;

  const [tab, setTab] = useState<Tab>('sandbox');
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [activeSessionId, setActiveSessionId] = useState<number | null>(null);
  const [live, setLive] = useState<LiveTurn | null>(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [strategy, setStrategy] = useState('高毛利主推型');
  const [loadError, setLoadError] = useState('');
  const [loading, setLoading] = useState(false);
  const [correctionFor, setCorrectionFor] = useState<ChatMessage | null>(null);
  const [report, setReport] = useState<GuideReport | null>(null);
  const shownSessionRef = useRef<number | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const scene = productBySku.get(sceneSku) ?? products[0];
  const strategies = useMemo(() => {
    const list = data?.strategies ?? [];
    return STRATEGY_ORDER.map((name) => list.find((item) => item.name === name)).filter(Boolean) as { name: string; rule: string }[];
  }, [data]);

  const syncLatest = useCallback(
    (list: ChatMessage[], sessionId: number | null) => {
      for (let index = list.length - 1; index >= 0; index -= 1) {
        const message = list[index];
        if (message.role !== 'assistant') continue;
        const { body, block } = splitReply(message.content);
        if (!block) continue;
        const question = list.slice(0, index).reverse().find((item) => item.role === 'user')?.content ?? '';
        setLatest({ block, question, answer: body, sessionId });
        return;
      }
      setLatest(null);
    },
    [setLatest],
  );

  useEffect(() => {
    if (!wantsNew) return;
    shownSessionRef.current = null;
    setActiveSessionId(null);
    setMessages([]);
    setLive(null);
    setLoadError('');
    setLatest(null);
  }, [wantsNew, setLatest]);

  useEffect(() => {
    if (!urlSessionId || urlSessionId === shownSessionRef.current) return;
    let cancelled = false;
    setLoading(true);
    setLive(null);
    setLoadError('');
    setTab('sandbox');
    agentAdapter
      .getSession(urlSessionId)
      .then((history) => {
        if (cancelled) return;
        shownSessionRef.current = history.session.id;
        setActiveSessionId(history.session.id);
        setMessages(history.messages);
        syncLatest(history.messages, history.session.id);
      })
      .catch(() => {
        if (!cancelled) setLoadError(`测试对话 #${urlSessionId} 加载失败，请从左侧重新选择。`);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [urlSessionId, syncLatest]);

  useEffect(() => {
    if (tab !== 'monitor') return;
    guideApi
      .report()
      .then(setReport)
      .catch(() => setReport(null));
  }, [tab, sessions.length]);

  useEffect(() => {
    const node = scrollRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [messages, live]);

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || sending) return;
    const refs = extractSkuRefs(question, products.map((item) => item.sku));
    setSending(true);
    setTyping(true);
    setInput('');
    setLoadError('');
    setTab('sandbox');

    const optimistic: ChatMessage = {
      id: -Date.now(),
      session_id: activeSessionId ?? 0,
      role: 'user',
      content: question,
      steps: [],
      result: null,
      refs: [],
      created_at: new Date().toISOString(),
    };
    setMessages((prev) => [...prev, optimistic]);
    setLive({ steps: [{ id: 'route', title: '意图识别', status: 'running' }], deltas: '' });

    await agentAdapter.streamMessage(
      {
        message: question,
        session_id: activeSessionId,
        auto_route: true,
        guide: { strategy, scene_sku: sceneSku, sku_refs: refs },
      },
      {
        onSession: (payload) => {
          shownSessionRef.current = payload.session.id;
          setActiveSessionId(payload.session.id);
          setSearchParams({ session: String(payload.session.id) }, { replace: true });
          setMessages((prev) => prev.map((item) => (item.id === optimistic.id ? payload.user_message : item)));
        },
        onStep: (step) =>
          setLive((prev) => (prev ? { ...prev, steps: [...prev.steps.filter((item) => item.id !== step.id), step] } : prev)),
        onDelta: (chunk) => setLive((prev) => (prev ? { ...prev, deltas: prev.deltas + chunk } : prev)),
        onResult: (payload) => {
          setMessages((prev) => {
            const next = [...prev, payload.message];
            syncLatest(next, payload.message.session_id);
            return next;
          });
          setLive(null);
          void refreshSessions();
        },
        onError: (message) =>
          setLive((prev) => ({ steps: prev?.steps ?? [], deltas: prev?.deltas ?? '', error: message })),
      },
    );
    setSending(false);
    setTyping(false);
  };

  const mentionMatch = /(^|\s)@([^\s@]*)$/.exec(input);
  const mentionQuery = mentionMatch ? mentionMatch[2].toLowerCase() : null;
  const mentionOptions =
    mentionQuery === null
      ? []
      : products
          .filter((item) => item.sku.toLowerCase().includes(mentionQuery) || item.name.toLowerCase().includes(mentionQuery))
          .slice(0, 6);
  const refsInInput = extractSkuRefs(input, products.map((item) => item.sku));

  const insertMention = (sku: string) => {
    setInput((prev) => prev.replace(/@([^\s@]*)$/, `@${sku} `));
    textareaRef.current?.focus();
  };

  const today = data?.today;
  const delta = today?.conversion_delta_pp ?? 0;
  const liveParts = live ? splitReply(live.deltas) : null;

  return (
    <div className="flex h-full min-h-[640px] flex-col">
      <header className="flex flex-wrap items-center gap-3 border-b border-hairline bg-panel px-5 py-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex items-center gap-2 rounded-[10px] border border-hairline bg-panel-2 px-3 py-2 text-[13px] text-ink-value hover:border-brand/50"
            >
              <MonitorSmartphone className="h-4 w-4 text-brand" aria-hidden />
              当前模拟页面：{scene ? `${scene.name} 详情页` : '加载中'}
              <ChevronDown className="h-3.5 w-3.5 text-ink-soft" aria-hidden />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-[280px] border-hairline bg-panel">
            <DropdownMenuLabel className="text-[11.5px] text-ink-muted">选择买家所在的小程序页面</DropdownMenuLabel>
            <DropdownMenuSeparator />
            {products.map((item) => (
              <DropdownMenuItem key={item.sku} onSelect={() => setSceneSku(item.sku)} className="flex items-center gap-2 text-[13px]">
                {item.image_url && <img src={item.image_url} alt="" className="h-7 w-7 rounded object-cover" />}
                <span className="flex-1 truncate">{item.name} 详情页</span>
                {item.sku === sceneSku && <Check className="h-3.5 w-3.5 text-brand" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <div className="flex rounded-[10px] bg-panel-2 p-1" role="tablist" aria-label="工作模式">
          {(
            [
              ['sandbox', '仿真沙盒测试'],
              ['monitor', '买家接待监控'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={cn(
                'rounded-[8px] px-3 py-1.5 text-[12.5px] transition-colors',
                tab === key ? 'bg-panel font-medium text-brand shadow-sm' : '!bg-transparent text-ink-muted hover:text-ink-value',
              )}
            >
              {label}
            </button>
          ))}
        </div>

        <span
          className="ml-auto flex items-center gap-1.5 rounded-full bg-ok-tint px-3.5 py-1.5 text-[12.5px] font-medium text-ok-strong ring-1 ring-ok/30"
          title="来源：导购归因数据（演示种子数据，未接入真实订单）"
          data-testid="gmv-capsule"
        >
          <TrendingUp className="h-3.5 w-3.5" aria-hidden />
          今日归因 GMV：<span className="font-mono-num">{today ? formatGmv(today.gmv) : '—'}</span>（转化率 {delta >= 0 ? '+' : ''}
          {delta}%）
        </span>
      </header>

      {tab === 'monitor' ? (
        <div className="scrollbar-slim min-h-0 flex-1 overflow-y-auto px-5 py-5">
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              ['今日引导会话', today?.guided_sessions ?? 0, '归因数据'],
              ['沙盒测试会话', report?.live.sandbox_sessions ?? sessions.length, '实时统计'],
              ['违禁词拦截次数', report?.live.blocked_total ?? 0, '实时统计'],
            ].map(([label, value, source]) => (
              <div key={label as string} className="tech-card p-4">
                <p className="text-[12px] text-ink-muted">{label}</p>
                <p className="mt-1 font-mono-num text-[24px] font-semibold text-ink-value">{value}</p>
                <p className="mt-1 text-[11px] text-ink-soft">{source}</p>
              </div>
            ))}
          </div>
          <div className="tech-card mt-4 overflow-hidden">
            <p className="border-b border-hairline px-4 py-3 text-[13px] font-medium text-ink-value">最近接待记录</p>
            {sessions.length === 0 && <p className="px-4 py-6 text-[12.5px] text-ink-soft">暂无接待记录，先在仿真沙盒中发起一次测试。</p>}
            <ul className="divide-y divide-hairline">
              {sessions.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => setSearchParams({ session: String(item.id) })}
                    className="flex w-full items-center gap-3 !bg-transparent px-4 py-3 text-left hover:!bg-panel-2"
                  >
                    <span className="grid h-8 w-8 place-items-center rounded-full bg-brand-tint text-[12px] font-semibold text-brand">买</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink-value">{item.title}</span>
                      <span className="block truncate text-[12px] text-ink-muted">{item.preview}</span>
                    </span>
                    <span className="text-[11.5px] text-ink-soft">{item.message_count} 条 · {timeLabel(item.last_message_at)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <p className="mt-3 text-[11.5px] text-ink-soft">当前小程序尚未接入真实买家流量，监控列表展示的是沙盒导购测试会话。</p>
        </div>
      ) : (
        <div ref={scrollRef} className="scrollbar-slim min-h-0 flex-1 overflow-y-auto px-5 py-5">
          <div className="mx-auto w-full max-w-[760px] space-y-5">
            {loadError && <p className="rounded-[10px] bg-danger-tint px-3 py-2 text-[12.5px] text-danger">{loadError}</p>}
            {loading && (
              <p className="flex items-center gap-2 text-[12.5px] text-ink-muted">
                <Loader2 className="h-4 w-4 animate-spin" /> 正在加载测试对话…
              </p>
            )}
            {!loading && messages.length === 0 && !live && (
              <div className="pt-10 text-center">
                <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-br from-brand to-ok text-white">
                  <Sparkles className="h-5 w-5" aria-hidden />
                </span>
                <h1 className="mt-4 text-[22px] font-semibold text-ink-value">导购沙盒：模拟买家提问</h1>
                <p className="mt-1.5 text-[13px] text-ink-muted">回复仅依据商品参数库生成，经违禁词拦截与 SKU 防幻觉校验后展示</p>
                <div className="mx-auto mt-6 grid max-w-[640px] gap-2 text-left">
                  {SUGGESTIONS.map((item) => (
                    <button
                      key={item}
                      type="button"
                      onClick={() => void send(item)}
                      className="rounded-[12px] border border-hairline bg-panel px-4 py-3 text-[13px] text-ink hover:border-brand/50 hover:text-brand"
                    >
                      <span className="font-medium text-ink-value">{item.split('：')[0]}</span>
                      <span className="text-ink-muted">：{item.split('：')[1]}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((message) =>
              message.role === 'user' ? (
                <div key={message.id} className="flex justify-end">
                  <div className="max-w-[78%] rounded-[16px] rounded-br-[6px] bg-brand px-4 py-2.5 text-[13.5px] leading-relaxed text-white">
                    {message.content}
                  </div>
                </div>
              ) : (
                <AssistantMessage
                  key={message.id}
                  message={message}
                  onCorrect={() => setCorrectionFor(message)}
                  productBySku={productBySku}
                />
              ),
            )}

            {live && (
              <div className="flex gap-3">
                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-gradient-to-br from-brand to-ok text-[12px] font-semibold text-white">
                  智
                </span>
                <div className="min-w-0 flex-1 rounded-[16px] rounded-tl-[6px] border border-hairline bg-panel px-4 py-3">
                  <div className="mb-2 rounded-[10px] bg-panel-2 px-3 py-2">
                    <StepList steps={live.steps} />
                  </div>
                  {liveParts?.body ? (
                    <Markdown className={MD_CLASS} data-testid="live-reply">
                      {liveParts.body}
                    </Markdown>
                  ) : (
                    !live.error && (
                      <p className="flex items-center gap-2 text-[12.5px] text-ink-muted">
                        <Loader2 className="h-3.5 w-3.5 animate-spin" /> 正在依据商品参数库生成导购话术…
                      </p>
                    )
                  )}
                  {live.error && <p className="mt-2 rounded-[8px] bg-danger-tint px-3 py-2 text-[12.5px] text-danger">{live.error}</p>}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      <div className="border-t border-hairline bg-panel px-5 pb-3 pt-3">
        <div className="relative mx-auto w-full max-w-[760px]">
          {mentionOptions.length > 0 && (
            <div className="absolute bottom-full left-0 z-20 mb-2 w-[320px] rounded-[12px] border border-hairline bg-panel p-1 shadow-lg">
              <p className="px-2 py-1 text-[11px] text-ink-soft">关联商品 SKU</p>
              {mentionOptions.map((item) => (
                <button
                  key={item.sku}
                  type="button"
                  onClick={() => insertMention(item.sku)}
                  className="flex w-full items-center gap-2 rounded-[8px] !bg-transparent px-2 py-1.5 text-left text-[12.5px] hover:!bg-panel-2"
                >
                  {item.image_url && <img src={item.image_url} alt="" className="h-7 w-7 rounded object-cover" />}
                  <span className="flex-1 truncate text-ink-value">{item.name}</span>
                  <span className="font-mono-num text-[11px] text-ink-soft">{item.sku}</span>
                </button>
              ))}
            </div>
          )}
          <div className="rounded-[16px] border border-hairline bg-panel shadow-[0_2px_10px_rgba(16,24,40,0.05)] focus-within:border-brand/60">
            <textarea
              ref={textareaRef}
              value={input}
              rows={2}
              onChange={(event) => setInput(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void send(input);
                }
              }}
              placeholder="模拟买家提问，例如：敏感肌刷酸后用哪款精华？输入 @ 关联商品 SKU"
              aria-label="模拟买家提问"
              className="block w-full resize-none rounded-t-[16px] bg-transparent px-4 pt-3 text-[13.5px] text-ink-value outline-none placeholder:text-ink-soft"
            />
            <div className="flex flex-wrap items-center gap-2 px-3 pb-2.5 pt-1">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex items-center gap-1 rounded-[8px] border border-hairline bg-panel-2 px-2.5 py-1.5 text-[12.5px] text-ink-value hover:border-brand/50"
                    data-testid="strategy-trigger"
                  >
                    销售策略：<span className="font-medium text-brand">{strategy}</span>
                    <ChevronDown className="h-3.5 w-3.5 text-ink-soft" aria-hidden />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-[300px] border-hairline bg-panel">
                  {strategies.map((item) => (
                    <DropdownMenuItem key={item.name} onSelect={() => setStrategy(item.name)} className="flex flex-col items-start gap-0.5">
                      <span className="flex w-full items-center justify-between text-[13px] font-medium text-ink-value">
                        {item.name}
                        {strategy === item.name && <Check className="h-3.5 w-3.5 text-brand" />}
                      </span>
                      <span className="text-[11.5px] leading-snug text-ink-muted">{item.rule}</span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <button
                type="button"
                onClick={() => {
                  setInput((prev) => (prev && !prev.endsWith(' ') ? `${prev} @` : `${prev}@`));
                  textareaRef.current?.focus();
                }}
                className="flex items-center gap-1 rounded-[8px] border border-hairline !bg-transparent px-2.5 py-1.5 text-[12.5px] text-ink-muted hover:text-brand"
              >
                <AtSign className="h-3.5 w-3.5" aria-hidden />
                关联商品SKU
              </button>
              {refsInInput.map((sku) => (
                <span key={sku} className="rounded-md bg-brand-tint px-1.5 py-0.5 font-mono-num text-[11px] text-brand">
                  {productBySku.get(sku)?.name ?? sku}
                </span>
              ))}
              <button
                type="button"
                onClick={() => void send(input)}
                disabled={!input.trim() || sending}
                aria-label="发送"
                className="ml-auto grid h-9 w-9 place-items-center rounded-full bg-brand text-white hover:bg-brand-strong disabled:bg-hairline disabled:text-ink-soft"
              >
                {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <p className="mt-2 text-center text-[11.5px] text-ink-soft">100% 依据商家商品参数库生成 · 违禁功效词自动拦截</p>
        </div>
      </div>

      <CorrectionDialog
        open={Boolean(correctionFor)}
        onOpenChange={(open) => !open && setCorrectionFor(null)}
        sessionId={correctionFor?.session_id ?? null}
        messageId={correctionFor && correctionFor.id > 0 ? correctionFor.id : null}
        excerpt={correctionFor ? splitReply(correctionFor.content).body : ''}
        products={products}
        onSaved={() => undefined}
      />
    </div>
  );
}
