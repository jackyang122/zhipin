import { useEffect, useState } from 'react';
import { Check, ChevronRight, Code2, Headphones, MoreHorizontal, ShoppingCart, Star, Wifi, X } from 'lucide-react';
import { toast } from 'sonner';
import { ORB_THEMES, formatPrice } from '@/lib/guide/api';
import { useGuide } from '@/lib/guide/context';
import { buildOrbComponentCode, copyText } from '@/lib/guide/orbCode';
import { cn } from '@/lib/utils';

/** Phone height 620 vs. a 812pt device → scale real offsets accordingly. */
const SCALE = 0.76;

function OrbFace() {
  return (
    <span className="relative flex h-full w-full items-center justify-center">
      {/* Top glossy highlight */}
      <span className="pointer-events-none absolute inset-x-2 top-1 h-2.5 rounded-full bg-white/30 blur-[1px]" />
      {/* Cute glowing eyes */}
      <span className="relative flex items-center gap-1.5">
        <span className="h-2.5 w-1.5 rounded-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.95)]" />
        <span className="h-2.5 w-1.5 rounded-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.95)]" />
      </span>
    </span>
  );
}

export default function PhonePreview() {
  const { data, products, productBySku, sceneSku, orb: savedOrb, orbDraft, latest, typing } = useGuide();
  const orb = orbDraft ?? savedOrb;
  const scene = productBySku.get(sceneSku) ?? products[0];
  const [bubbleOpen, setBubbleOpen] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [bubbleIndex, setBubbleIndex] = useState(0);

  useEffect(() => {
    if (latest || typing) setBubbleOpen(true);
  }, [latest, typing]);

  useEffect(() => {
    setBubbleIndex(0);
  }, [orb?.bubbles.length]);

  if (!orb || !scene) {
    return <div className="grid h-full place-items-center text-[12px] text-ink-soft">正在加载预览…</div>;
  }

  const theme = ORB_THEMES[orb.theme] ?? ORB_THEMES['blue-green'];
  const recoItem = latest?.block.items.find((item) => productBySku.has(item.sku));
  const miniProduct = recoItem ? productBySku.get(recoItem.sku) : scene;
  const bubbleText = orb.bubbles[bubbleIndex % Math.max(orb.bubbles.length, 1)]?.text ?? '';
  const side = orb.position;
  const orbSize = Math.round(orb.size * SCALE + 6);
  const shopShortName = data?.shop.shop_name.replace('旗舰店', '') || '澜肌护肤';
  const heroPoints = Array.from(new Set([...scene.efficacy, ...scene.skin_types])).slice(0, 4);
  const infoTags = Array.from(new Set([...scene.ingredients.slice(0, 2), ...scene.skin_types.slice(0, 1)]));

  const handleCopy = async () => {
    const ok = await copyText(buildOrbComponentCode(orb, data?.shop ?? null, scene.sku));
    if (ok) toast.success('已复制精灵球小程序组件代码（wxml / wxss / js / json）');
    else toast.error('复制失败，请检查浏览器剪贴板权限');
  };

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-hairline px-5 py-4">
        <p className="text-[14px] font-semibold text-ink-value">C端小程序精灵球实时预览</p>
        <p className="mt-0.5 text-[11.5px] text-ink-soft">
          真实还原买家端体验，所见即所得{orbDraft ? ' · 配置预览中' : ''}
        </p>
      </div>

      <div className="scrollbar-slim flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-4 py-4">
        <div className="relative h-[620px] w-[296px] shrink-0 overflow-hidden rounded-[42px] border-[8px] border-[#111827] bg-white shadow-[0_18px_40px_rgba(16,24,40,0.18)]">
          {/* Dynamic island */}
          <div className="absolute left-1/2 top-1.5 z-30 h-[16px] w-[82px] -translate-x-1/2 rounded-full bg-[#111827]" />

          {/* Status bar */}
          <div className="relative z-20 flex h-[30px] items-end justify-between px-5 pb-0.5 text-[10.5px] font-semibold text-ink-value">
            <span>9:41</span>
            <span className="flex items-center gap-1.5 text-ink-value">
              <span className="flex items-end gap-[1.5px]" aria-hidden>
                <span className="h-1 w-[2px] rounded-[1px] bg-ink-value" />
                <span className="h-1.5 w-[2px] rounded-[1px] bg-ink-value" />
                <span className="h-2 w-[2px] rounded-[1px] bg-ink-value" />
                <span className="h-2.5 w-[2px] rounded-[1px] bg-ink-value" />
              </span>
              <Wifi className="h-3 w-3" aria-hidden />
              <span className="flex items-center">
                <span className="h-2.5 w-4 rounded-[2px] border border-ink-value p-[1px]">
                  <span className="block h-full w-full rounded-[1px] bg-ink-value" />
                </span>
              </span>
            </span>
          </div>

          {/* WeChat mini-program header */}
          <div className="relative z-20 flex h-[36px] items-center justify-between border-b border-hairline/70 px-3">
            <span className="w-12" />
            <span className="text-[12.5px] font-semibold text-ink-value">{shopShortName}</span>
            <span className="flex items-center gap-1.5 rounded-full border border-hairline bg-white/90 px-2 py-0.5">
              <MoreHorizontal className="h-3.5 w-3.5 text-ink-value" aria-hidden />
              <span className="h-3 w-px bg-hairline" />
              <span className="grid h-3 w-3 place-items-center rounded-full border-[1.5px] border-ink-value">
                <span className="h-1 w-1 rounded-full bg-ink-value" />
              </span>
            </span>
          </div>

          {/* Scrollable product detail */}
          <div className="scrollbar-slim absolute inset-x-0 bottom-[52px] top-[66px] overflow-y-auto bg-white">
            {/* Hero banner with overlay selling points */}
            <div className="relative h-[238px] w-full overflow-hidden bg-gradient-to-br from-[#EAF3FA] via-[#F2F7FB] to-[#DDEAF4]">
              {scene.image_url && (
                <img
                  src={scene.image_url}
                  alt={scene.name}
                  className="absolute inset-y-0 right-0 h-full w-[78%] object-cover object-center"
                />
              )}
              <div className="absolute inset-0 bg-gradient-to-r from-[#EEF5FA]/95 via-[#EEF5FA]/75 to-transparent" />

              <div className="relative z-10 flex h-full flex-col justify-between p-3.5">
                <div>
                  <p className="text-[10px] font-medium text-ink-muted">
                    专研{scene.skin_types[0] || '敏感肌'}修护
                  </p>
                  <p className="mt-0.5 max-w-[160px] text-[17px] font-bold leading-tight tracking-tight text-[#0F172A]">
                    {scene.name.replace(/\s*\d+(ml|g)$/i, '')}
                  </p>
                  <p className="mt-1 max-w-[155px] truncate text-[9.5px] text-ink-muted">
                    {scene.efficacy.join(' · ')}
                  </p>
                </div>

                <div className="space-y-1.5 pb-1">
                  {heroPoints.map((pt) => (
                    <div key={pt} className="flex items-center gap-1.5">
                      <span className="grid h-3.5 w-3.5 shrink-0 place-items-center rounded-full bg-[#D1FAE5] text-[#059669]">
                        <Check className="h-2.5 w-2.5 stroke-[2.5]" />
                      </span>
                      <span className="rounded bg-white/75 px-1.5 py-0.5 text-[10px] font-medium text-[#1E293B] backdrop-blur-[2px]">
                        {pt}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              <span className="absolute bottom-2.5 right-2.5 z-10 rounded-full bg-black/45 px-2 py-0.5 text-[10px] font-medium text-white">
                1/5
              </span>
            </div>

            {/* Price & title section */}
            <div className="space-y-2 px-3 py-2.5">
              <div className="flex items-baseline justify-between">
                <p className="text-[20px] font-bold leading-none text-[#EF4444]">
                  {formatPrice(scene.price)}
                </p>
                <span className="text-[10.5px] text-ink-soft">
                  已售 {(scene.stock * 4 + 592).toLocaleString()}
                </span>
              </div>

              <div className="flex items-center justify-between gap-1">
                <p className="truncate text-[13.5px] font-semibold text-ink-value">
                  {shopShortName.replace('护肤', '')} {scene.name}
                </p>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-soft" aria-hidden />
              </div>

              <div className="flex flex-wrap gap-1">
                {infoTags.map((item) => (
                  <span
                    key={item}
                    className="rounded-[5px] bg-[#EFF6FF] px-1.5 py-0.5 text-[10px] font-medium text-[#2563EB]"
                  >
                    {item}
                  </span>
                ))}
              </div>

              <p className="text-[11px] leading-relaxed text-ink-muted">{scene.selling_points}</p>
            </div>
          </div>

          {/* Bottom mini-program action bar */}
          <div className="absolute inset-x-0 bottom-0 z-10 flex h-[52px] items-center gap-2 border-t border-hairline bg-white px-2.5">
            <span className="flex w-7 flex-col items-center text-[9px] text-ink-muted">
              <Headphones className="h-3.5 w-3.5" aria-hidden />
              客服
            </span>
            <span className="flex w-7 flex-col items-center text-[9px] text-ink-muted">
              <Star className="h-3.5 w-3.5" aria-hidden />
              收藏
            </span>
            <span className="flex w-8 flex-col items-center text-[9px] text-ink-muted">
              <ShoppingCart className="h-3.5 w-3.5" aria-hidden />
              购物车
            </span>
            <span className="flex-1 rounded-full bg-[#FFF1EB] py-1.5 text-center text-[11px] font-semibold text-[#FF4D26]">
              加入购物车
            </span>
            <span className="flex-1 rounded-full bg-gradient-to-r from-[#FF4D26] to-[#EF233C] py-1.5 text-center text-[11px] font-semibold text-white">
              立即购买
            </span>
          </div>

          {/* Floating guide orb & bubble */}
          <div
            className={cn('absolute z-30 flex flex-col', side === 'right' ? 'right-2.5 items-end' : 'left-2.5 items-start')}
            style={{ bottom: Math.max(58, Math.round(orb.bottom * SCALE)) }}
          >
            {bubbleOpen && !sheetOpen && (
              <div
                className={cn(
                  'bubble-in relative mb-2 w-[232px] rounded-[14px] border border-[#DBEAFE] bg-gradient-to-b from-[#EFF6FF] to-white p-2.5 shadow-[0_10px_28px_rgba(37,99,235,0.16)]',
                  side === 'right' ? 'mr-1' : 'ml-1',
                )}
                data-testid="orb-bubble"
              >
                <div className="flex items-start gap-1.5">
                  <div className="min-w-0 flex-1 text-[11px] leading-snug text-ink-value">
                    {typing ? (
                      <p className="font-semibold text-brand">正在为你匹配商品参数库…</p>
                    ) : latest ? (
                      <p className="font-semibold text-ink-value">根据你的问题，推荐这款：</p>
                    ) : (
                      <p className="font-medium text-ink-value">{bubbleText}</p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setBubbleOpen(false)}
                    className="rounded p-0.5 !bg-transparent text-ink-soft hover:text-ink-value"
                    aria-label="关闭气泡"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>

                {orb.show_mini_card && miniProduct && (
                  <button
                    type="button"
                    onClick={() => setSheetOpen(true)}
                    className="mt-2 flex w-full items-center gap-2 rounded-[10px] border border-[#E2E8F0] bg-white p-1.5 text-left transition-colors hover:border-brand/40"
                    data-testid="orb-mini-card"
                  >
                    {miniProduct.image_url && (
                      <img src={miniProduct.image_url} alt="" className="h-9 w-9 shrink-0 rounded-md object-cover" />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[11px] font-semibold text-ink-value">
                        {shopShortName.replace('护肤', '')} {miniProduct.name}
                      </p>
                      <p className="truncate text-[9.5px] text-ink-muted">
                        {recoItem?.reason || `${miniProduct.efficacy[0] || '舒缓修护'} · ${miniProduct.skin_types[0] || '敏感肌适用'}`}
                      </p>
                    </div>
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-ink-soft" aria-hidden />
                  </button>
                )}

                {latest && <p className="mt-1.5 text-[9.5px] font-medium text-ok-strong">● 已同步沙盒最新推荐</p>}
              </div>
            )}

            <button
              type="button"
              onClick={() => {
                setSheetOpen((prev) => !prev);
                setBubbleIndex((prev) => prev + 1);
              }}
              aria-label={`打开${orb.name}`}
              className="orb-glow relative grid place-items-center rounded-full border-2 border-white/80 text-white transition-transform hover:scale-105 active:scale-95"
              style={{
                width: orbSize,
                height: orbSize,
                background: `radial-gradient(circle at 30% 25%, #93C5FD 0%, ${theme.from} 45%, ${theme.to} 100%)`,
              }}
            >
              <OrbFace />
            </button>
          </div>

          {/* Interactive guide drawer sheet */}
          {sheetOpen && (
            <div className="bubble-in absolute inset-x-0 bottom-0 z-20 h-[62%] rounded-t-[18px] border-t border-hairline bg-white shadow-[0_-8px_24px_rgba(16,24,40,0.12)]">
              <div className="flex items-center justify-between border-b border-hairline px-3 py-2.5">
                <p className="text-[12.5px] font-semibold text-ink-value">{orb.name} · 智能导购</p>
                <button type="button" onClick={() => setSheetOpen(false)} className="!bg-transparent text-ink-soft" aria-label="收起">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="scrollbar-slim h-[calc(100%-42px)] space-y-2 overflow-y-auto px-3 py-2.5 text-[11.5px]">
                {latest ? (
                  <>
                    <p className="ml-auto w-fit max-w-[85%] rounded-[10px] bg-brand px-2.5 py-1.5 text-white">{latest.question}</p>
                    <p className="w-fit max-w-[92%] rounded-[10px] bg-panel-2 px-2.5 py-1.5 leading-relaxed text-ink">
                      {latest.answer.slice(0, 110)}
                      {latest.answer.length > 110 ? '…' : ''}
                    </p>
                    {latest.block.items.map((item) => {
                      const product = productBySku.get(item.sku);
                      if (!product) return null;
                      return (
                        <div key={item.sku} className="flex items-center gap-2 rounded-[10px] border border-hairline p-1.5">
                          {product.image_url && <img src={product.image_url} alt="" className="h-9 w-9 rounded-md object-cover" />}
                          <div className="min-w-0 flex-1">
                            <p className="truncate font-medium text-ink-value">{product.name}</p>
                            <p className="truncate text-[10px] text-ink-muted">{item.reason}</p>
                          </div>
                          <span className="font-semibold text-[#EF4444]">{formatPrice(product.price)}</span>
                        </div>
                      );
                    })}
                  </>
                ) : (
                  <p className="rounded-[10px] bg-panel-2 px-2.5 py-2 text-ink">
                    你好，我是{orb.name}。告诉我你的肤质和困扰，我会依据商品参数为你匹配。
                  </p>
                )}
              </div>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="mt-4 flex w-[296px] items-center justify-center gap-1.5 rounded-[10px] border border-brand/35 bg-white py-2.5 text-[13px] font-medium text-brand shadow-sm transition-colors hover:bg-brand-tint/40"
        >
          <Code2 className="h-4 w-4" aria-hidden />
          一键复制小程序组件代码
        </button>
        <p className="mt-2 w-[296px] text-center text-[11px] text-ink-soft">微信小程序自定义组件，含 wxml / wxss / js / json</p>
      </div>
    </div>
  );
}
