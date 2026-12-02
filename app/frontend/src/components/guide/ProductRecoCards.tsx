import { formatPrice, type GuideProduct } from '@/lib/guide/api';
import type { RecommendationBlock } from '@/lib/guide/parse';
import { cn } from '@/lib/utils';

interface Props {
  block: RecommendationBlock;
  productBySku: Map<string, GuideProduct>;
}

function Thumb({ product, size = 'h-14 w-14' }: { product: GuideProduct; size?: string }) {
  return (
    <div className={cn('shrink-0 overflow-hidden rounded-[10px] border border-hairline bg-panel-2', size)}>
      {product.image_url && <img src={product.image_url} alt={product.name} className="h-full w-full object-cover" />}
    </div>
  );
}

function IngredientTags({ items }: { items: string[] }) {
  return (
    <div className="flex flex-wrap gap-1">
      {items.slice(0, 3).map((item, index) => (
        <span
          key={item}
          className={cn(
            'rounded-md px-1.5 py-0.5 text-[11px]',
            index === 0 ? 'bg-brand-tint font-medium text-brand' : 'bg-ok-tint text-ok-strong',
          )}
        >
          {item}
        </span>
      ))}
    </div>
  );
}

/** Structured product recommendation / comparison cards parsed from the reply's ```products block. */
export default function ProductRecoCards({ block, productBySku }: Props) {
  const rows = block.items
    .map((item) => ({ item, product: productBySku.get(item.sku) }))
    .filter((row): row is { item: (typeof block.items)[number]; product: GuideProduct } => Boolean(row.product));
  if (!rows.length) return null;

  if (block.mode === 'compare' && rows.length > 1) {
    return (
      <div className="mt-3 overflow-x-auto rounded-[14px] border border-hairline bg-panel" data-testid="compare-card">
        <p className="border-b border-hairline px-3.5 py-2 text-[12px] font-medium text-ink-muted">商品参数对比</p>
        <div className="grid min-w-[420px]" style={{ gridTemplateColumns: `88px repeat(${rows.length}, minmax(0, 1fr))` }}>
          <div />
          {rows.map(({ product }) => (
            <div key={product.sku} className="flex flex-col items-center gap-1.5 px-2 py-3 text-center">
              <Thumb product={product} />
              <p className="text-[12.5px] font-semibold text-ink-value">{product.name}</p>
              <p className="text-[13px] font-semibold text-[#E11D48]">{formatPrice(product.price)}</p>
            </div>
          ))}
          {(
            [
              ['核心成分', (p: GuideProduct) => <IngredientTags items={p.ingredients} />],
              ['主要功效', (p: GuideProduct) => p.efficacy.join('、')],
              ['适用肤质', (p: GuideProduct) => p.skin_types.join('、')],
            ] as const
          ).map(([label, render]) => (
            <div key={label} className="contents">
              <div className="border-t border-hairline px-3 py-2 text-[11.5px] text-ink-muted">{label}</div>
              {rows.map(({ product }) => (
                <div key={product.sku} className="border-t border-hairline px-2 py-2 text-[12px] text-ink">
                  {render(product)}
                </div>
              ))}
            </div>
          ))}
          <div className="border-t border-hairline px-3 py-2 text-[11.5px] text-ink-muted">推荐理由</div>
          {rows.map(({ item, product }) => (
            <div key={product.sku} className="border-t border-hairline px-2 py-2 text-[12px] text-ink">
              {item.reason || '—'}
            </div>
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="mt-3 grid gap-2 sm:grid-cols-2" data-testid="reco-card">
      {rows.map(({ item, product }) => (
        <div key={product.sku} className="flex gap-3 rounded-[14px] border border-hairline bg-panel p-3 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
          <Thumb product={product} size="h-16 w-16" />
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[13px] font-semibold leading-snug text-ink-value">{product.name}</p>
              <span className="shrink-0 text-[14px] font-semibold text-[#E11D48]">{formatPrice(product.price)}</span>
            </div>
            <IngredientTags items={product.ingredients} />
            {item.reason && <p className="text-[12px] leading-relaxed text-ink-muted">推荐理由：{item.reason}</p>}
            <p className="font-mono-num text-[10.5px] text-ink-soft">SKU {product.sku}{product.is_featured ? ' · 主推款' : ''}</p>
          </div>
        </div>
      ))}
    </div>
  );
}
