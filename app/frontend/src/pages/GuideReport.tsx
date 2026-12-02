import { useEffect, useState } from 'react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Database, Loader2 } from 'lucide-react';
import { PageScroll } from '@/components/shell/AppShell';
import { formatGmv, guideApi, type GuideReport } from '@/lib/guide/api';
import { useGuide } from '@/lib/guide/context';

export default function GuideReportPage() {
  const { productBySku } = useGuide();
  const [report, setReport] = useState<GuideReport | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    guideApi
      .report()
      .then(setReport)
      .catch(() => setError('战报数据加载失败，请刷新重试'));
  }, []);

  const today = report?.today;
  const kpis = today
    ? [
        { label: '今日归因 GMV', value: formatGmv(today.gmv), note: `较昨日转化率 ${today.conversion_delta_pp >= 0 ? '+' : ''}${today.conversion_delta_pp}%` },
        { label: '导购引导会话', value: today.guided_sessions.toLocaleString('zh-CN'), note: `精灵球点击 ${today.orb_clicks}` },
        { label: '引导成交单数', value: today.conversions.toLocaleString('zh-CN'), note: '归因窗口 24 小时' },
        { label: '导购转化率', value: `${today.conversion_rate}%`, note: '成交单数 / 引导会话' },
      ]
    : [];

  return (
    <PageScroll>
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <h1 className="text-[20px] font-semibold text-ink-value">导购战报</h1>
          <p className="mt-1 text-[13px] text-ink-muted">AI 导购归因 GMV 与转化表现（近 14 天）</p>
        </div>
        {report && (
          <span className="flex items-center gap-1.5 rounded-full border border-hairline bg-panel px-3 py-1 text-[11.5px] text-ink-muted">
            <Database className="h-3.5 w-3.5" aria-hidden />
            {report.source.attribution}
          </span>
        )}
      </div>

      {error && <p className="mt-4 rounded-[10px] bg-danger-tint px-3 py-2 text-[12.5px] text-danger">{error}</p>}
      {!report && !error && (
        <p className="mt-6 flex items-center gap-2 text-[13px] text-ink-muted">
          <Loader2 className="h-4 w-4 animate-spin" /> 正在加载战报…
        </p>
      )}

      {report && (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {kpis.map((item, index) => (
              <div key={item.label} className="tech-card p-4">
                <p className="text-[12.5px] text-ink-muted">{item.label}</p>
                <p className={`mt-1.5 font-mono-num text-[26px] font-semibold ${index === 0 ? 'text-brand' : 'text-ink-value'}`}>{item.value}</p>
                <p className={`mt-1 text-[12px] ${index === 0 ? 'text-ok-strong' : 'text-ink-soft'}`}>{item.note}</p>
              </div>
            ))}
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
            <div className="tech-card p-4">
              <p className="text-[13.5px] font-medium text-ink-value">归因 GMV 趋势</p>
              <div className="mt-3 h-[240px]">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={report.trend.map((item) => ({ ...item, label: item.day.slice(5) }))} margin={{ left: 0, right: 8, top: 8 }}>
                    <defs>
                      <linearGradient id="gmvFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#2563EB" stopOpacity={0.25} />
                        <stop offset="100%" stopColor="#2563EB" stopOpacity={0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke="#E5E7EB" vertical={false} />
                    <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#6B7280' }} axisLine={false} tickLine={false} />
                    <YAxis tick={{ fontSize: 11, fill: '#6B7280' }} axisLine={false} tickLine={false} width={52} />
                    <Tooltip
                      formatter={(value: number, name: string) => (name === 'gmv' ? [formatGmv(value), '归因 GMV'] : [value, name])}
                      contentStyle={{ borderRadius: 10, borderColor: '#E5E7EB', fontSize: 12 }}
                    />
                    <Area type="monotone" dataKey="gmv" stroke="#2563EB" strokeWidth={2} fill="url(#gmvFill)" />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="tech-card p-4">
              <p className="text-[13.5px] font-medium text-ink-value">导购带货 SKU 排行</p>
              <ul className="mt-3 space-y-3">
                {report.top_skus.map((item) => {
                  const product = productBySku.get(item.sku);
                  return (
                    <li key={item.sku} className="flex items-center gap-3">
                      {product?.image_url ? (
                        <img src={product.image_url} alt="" className="h-10 w-10 rounded-[8px] border border-hairline object-cover" />
                      ) : (
                        <span className="h-10 w-10 rounded-[8px] bg-panel-2" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex justify-between text-[12.5px]">
                          <span className="truncate font-medium text-ink-value">{item.name}</span>
                          <span className="font-mono-num text-ink-muted">{formatGmv(item.gmv)}</span>
                        </div>
                        <div className="mt-1.5 h-1.5 rounded-full bg-panel-2">
                          <div className="h-full rounded-full bg-gradient-to-r from-brand to-ok" style={{ width: `${item.share}%` }} />
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>

          <div className="tech-card mt-4 grid gap-4 p-4 sm:grid-cols-3">
            {[
              ['沙盒导购测试会话', report.live.sandbox_sessions],
              ['商家纠正话术条数', report.live.corrections_total],
              ['违禁功效词拦截次数', report.live.blocked_total],
            ].map(([label, value]) => (
              <div key={label as string}>
                <p className="text-[12.5px] text-ink-muted">{label}</p>
                <p className="mt-1 font-mono-num text-[22px] font-semibold text-ink-value">{value}</p>
              </div>
            ))}
            <p className="text-[11.5px] text-ink-soft sm:col-span-3">{report.source.live}</p>
          </div>
        </>
      )}
    </PageScroll>
  );
}
