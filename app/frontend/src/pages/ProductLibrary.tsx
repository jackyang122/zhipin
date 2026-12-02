import { useMemo, useState } from 'react';
import { Pencil, Plus, Search, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { PageScroll } from '@/components/shell/AppShell';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { errorMessage, formatPrice, guideApi, type GuideProduct, type ProductInput } from '@/lib/guide/api';
import { useGuide } from '@/lib/guide/context';
import { cn } from '@/lib/utils';

const EMPTY: ProductInput = {
  sku: '',
  name: '',
  category: '精华',
  spec: '',
  price: 0,
  ingredients: [],
  efficacy: [],
  skin_types: [],
  selling_points: '',
  image_url: '',
  margin_rate: 0.5,
  stock: 0,
  is_featured: false,
  status: 'on_sale',
};

const CATEGORIES = ['全部', '精华', '面霜', '洁面', '防晒'];

const inputClass =
  'w-full rounded-[10px] border border-hairline bg-panel px-3 py-2 text-[13px] text-ink-value outline-none placeholder:text-ink-soft focus:border-brand';

function splitTags(value: string): string[] {
  return value
    .split(/[,，、\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

export default function ProductLibrary() {
  const { products, setProducts } = useGuide();
  const [keyword, setKeyword] = useState('');
  const [category, setCategory] = useState('全部');
  const [editing, setEditing] = useState<GuideProduct | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<GuideProduct | null>(null);

  const rows = useMemo(
    () =>
      products.filter(
        (item) =>
          (category === '全部' || item.category === category) &&
          (!keyword.trim() ||
            `${item.name}${item.sku}${item.ingredients.join('')}`.toLowerCase().includes(keyword.trim().toLowerCase())),
      ),
    [products, category, keyword],
  );

  const remove = async () => {
    if (!deleting) return;
    try {
      await guideApi.deleteProduct(deleting.id);
      setProducts((prev) => prev.filter((item) => item.id !== deleting.id));
      toast.success(`已删除 ${deleting.name}`);
    } catch (err) {
      toast.error(errorMessage(err, '删除失败'));
    } finally {
      setDeleting(null);
    }
  };

  return (
    <PageScroll>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold text-ink-value">商品知识库</h1>
          <p className="mt-1 text-[13px] text-ink-muted">商品参数与成分结构化管理 · AI 导购只引用此处的价格、成分与卖点</p>
        </div>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="flex items-center gap-1.5 rounded-[10px] bg-brand px-3.5 py-2 text-[13px] font-medium text-white hover:bg-brand-strong"
        >
          <Plus className="h-4 w-4" aria-hidden />
          新增商品
        </button>
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-soft" aria-hidden />
          <input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索商品名 / SKU / 成分"
            aria-label="搜索商品"
            className={cn(inputClass, 'w-[260px] pl-9')}
          />
        </div>
        {CATEGORIES.map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setCategory(item)}
            className={cn(
              'rounded-full px-3 py-1.5 text-[12.5px]',
              category === item ? 'bg-brand-tint font-medium text-brand' : 'border border-hairline !bg-transparent text-ink-muted hover:text-ink-value',
            )}
          >
            {item}
          </button>
        ))}
      </div>

      <div className="tech-card mt-4 overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-[13px]">
          <thead className="border-b border-hairline bg-panel-2 text-[12px] text-ink-muted">
            <tr>
              <th className="px-4 py-2.5 font-medium">商品</th>
              <th className="px-3 py-2.5 font-medium">核心成分</th>
              <th className="px-3 py-2.5 font-medium">适用肤质</th>
              <th className="px-3 py-2.5 font-medium">价格</th>
              <th className="px-3 py-2.5 font-medium">毛利率</th>
              <th className="px-3 py-2.5 font-medium">库存</th>
              <th className="px-3 py-2.5 font-medium">状态</th>
              <th className="px-3 py-2.5 text-right font-medium">操作</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-hairline">
            {rows.map((item) => (
              <tr key={item.id} className="align-top hover:bg-panel-2/60">
                <td className="px-4 py-3">
                  <div className="flex items-center gap-3">
                    {item.image_url ? (
                      <img src={item.image_url} alt="" className="h-11 w-11 rounded-[8px] border border-hairline object-cover" />
                    ) : (
                      <span className="h-11 w-11 rounded-[8px] bg-panel-2" />
                    )}
                    <div>
                      <p className="flex items-center gap-1 font-medium text-ink-value">
                        {item.name}
                        {item.is_featured && <Star className="h-3.5 w-3.5 fill-warn text-warn" aria-label="主推款" />}
                      </p>
                      <p className="font-mono-num text-[11.5px] text-ink-soft">
                        {item.sku} · {item.category} · {item.spec}
                      </p>
                    </div>
                  </div>
                </td>
                <td className="px-3 py-3">
                  <div className="flex max-w-[220px] flex-wrap gap-1">
                    {item.ingredients.map((tag) => (
                      <span key={tag} className="rounded-md bg-brand-tint px-1.5 py-0.5 text-[11px] text-brand">
                        {tag}
                      </span>
                    ))}
                  </div>
                </td>
                <td className="max-w-[160px] px-3 py-3 text-[12px] text-ink-muted">{item.skin_types.join('、')}</td>
                <td className="px-3 py-3 font-mono-num font-medium text-ink-value">{formatPrice(item.price)}</td>
                <td className="px-3 py-3 font-mono-num text-ink-muted">{Math.round(item.margin_rate * 100)}%</td>
                <td className="px-3 py-3 font-mono-num text-ink-muted">{item.stock}</td>
                <td className="px-3 py-3">
                  <span
                    className={cn(
                      'rounded-full px-2 py-0.5 text-[11.5px]',
                      item.status === 'on_sale' ? 'bg-ok-tint text-ok-strong' : 'bg-panel-2 text-ink-soft',
                    )}
                  >
                    {item.status === 'on_sale' ? '在售' : '已下架'}
                  </span>
                </td>
                <td className="px-3 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => setEditing(item)}
                    className="mr-1 rounded-md p-1.5 !bg-transparent text-ink-muted hover:text-brand"
                    aria-label={`编辑 ${item.name}`}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleting(item)}
                    className="rounded-md p-1.5 !bg-transparent text-ink-muted hover:text-danger"
                    aria-label={`删除 ${item.name}`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-[12.5px] text-ink-soft">
                  没有符合条件的商品
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <ProductDialog
        open={creating || Boolean(editing)}
        product={editing}
        onOpenChange={(open) => {
          if (!open) {
            setCreating(false);
            setEditing(null);
          }
        }}
        onSaved={(saved, isNew) => {
          setProducts((prev) => (isNew ? [...prev, saved] : prev.map((item) => (item.id === saved.id ? saved : item))));
          setCreating(false);
          setEditing(null);
        }}
      />

      <AlertDialog open={Boolean(deleting)} onOpenChange={(open) => !open && setDeleting(null)}>
        <AlertDialogContent className="border-hairline bg-panel">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-ink-value">删除商品</AlertDialogTitle>
            <AlertDialogDescription className="text-ink-muted">
              删除「{deleting?.name}」后，AI 导购将不再推荐该商品。此操作不可撤销。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="border-hairline !bg-transparent text-ink">取消</AlertDialogCancel>
            <AlertDialogAction onClick={remove} className="bg-danger text-white hover:bg-danger/90">
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </PageScroll>
  );
}

function ProductDialog({
  open,
  product,
  onOpenChange,
  onSaved,
}: {
  open: boolean;
  product: GuideProduct | null;
  onOpenChange: (open: boolean) => void;
  onSaved: (product: GuideProduct, isNew: boolean) => void;
}) {
  const initial = product ? { ...product } : { ...EMPTY };
  const [form, setForm] = useState<ProductInput>(initial);
  const [tags, setTags] = useState({ ingredients: '', efficacy: '', skin_types: '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [openedFor, setOpenedFor] = useState<number | 'new' | null>(null);

  const key = open ? (product?.id ?? 'new') : null;
  if (key !== openedFor) {
    setOpenedFor(key);
    if (open) {
      const base = product ? { ...product } : { ...EMPTY };
      setForm(base);
      setTags({
        ingredients: base.ingredients.join('，'),
        efficacy: base.efficacy.join('，'),
        skin_types: base.skin_types.join('，'),
      });
      setError('');
    }
  }

  const update = (patch: Partial<ProductInput>) => {
    setForm((prev) => ({ ...prev, ...patch }));
    setError('');
  };

  const submit = async () => {
    if (!form.sku.trim() || !form.name.trim()) {
      setError('SKU 与商品名称为必填');
      return;
    }
    if (!(form.price > 0)) {
      setError('价格必须大于 0');
      return;
    }
    const payload: ProductInput = {
      ...form,
      sku: form.sku.trim().toUpperCase(),
      ingredients: splitTags(tags.ingredients),
      efficacy: splitTags(tags.efficacy),
      skin_types: splitTags(tags.skin_types),
    };
    setSaving(true);
    try {
      const saved = product ? await guideApi.updateProduct(product.id, payload) : await guideApi.createProduct(payload);
      toast.success(product ? '商品参数已更新' : '商品已加入知识库');
      onSaved(saved, !product);
    } catch (err) {
      setError(errorMessage(err, '保存失败，请重试'));
    } finally {
      setSaving(false);
    }
  };

  const field = (label: string, node: React.ReactNode, wide = false) => (
    <label className={cn('space-y-1.5', wide && 'sm:col-span-2')}>
      <span className="block text-[12.5px] font-medium text-ink-value">{label}</span>
      {node}
    </label>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] max-w-[640px] overflow-y-auto border-hairline bg-panel">
        <DialogHeader>
          <DialogTitle className="text-ink-value">{product ? '编辑商品参数' : '新增商品'}</DialogTitle>
          <DialogDescription className="text-ink-muted">成分、功效、适用肤质用逗号分隔；保存后立即用于导购回复。</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {field('SKU', <input className={inputClass} value={form.sku} onChange={(e) => update({ sku: e.target.value })} placeholder="LJ-XX-30" />)}
          {field('商品名称', <input className={inputClass} value={form.name} onChange={(e) => update({ name: e.target.value })} />)}
          {field(
            '品类',
            <select className={inputClass} value={form.category} onChange={(e) => update({ category: e.target.value })}>
              {CATEGORIES.slice(1).map((item) => (
                <option key={item}>{item}</option>
              ))}
            </select>,
          )}
          {field('规格', <input className={inputClass} value={form.spec} onChange={(e) => update({ spec: e.target.value })} placeholder="30ml" />)}
          {field(
            '价格（元）',
            <input type="number" min={0} className={inputClass} value={form.price} onChange={(e) => update({ price: Number(e.target.value) })} />,
          )}
          {field(
            '毛利率（%）',
            <input
              type="number"
              min={0}
              max={100}
              className={inputClass}
              value={Math.round(form.margin_rate * 100)}
              onChange={(e) => update({ margin_rate: Math.max(0, Math.min(100, Number(e.target.value))) / 100 })}
            />,
          )}
          {field(
            '库存',
            <input type="number" min={0} className={inputClass} value={form.stock} onChange={(e) => update({ stock: Number(e.target.value) })} />,
          )}
          {field(
            '状态',
            <select className={inputClass} value={form.status} onChange={(e) => update({ status: e.target.value as ProductInput['status'] })}>
              <option value="on_sale">在售</option>
              <option value="off_sale">已下架</option>
            </select>,
          )}
          {field(
            '核心成分',
            <input className={inputClass} value={tags.ingredients} onChange={(e) => setTags((p) => ({ ...p, ingredients: e.target.value }))} placeholder="5%泛醇B5，积雪草" />,
            true,
          )}
          {field('主要功效', <input className={inputClass} value={tags.efficacy} onChange={(e) => setTags((p) => ({ ...p, efficacy: e.target.value }))} />)}
          {field('适用肤质', <input className={inputClass} value={tags.skin_types} onChange={(e) => setTags((p) => ({ ...p, skin_types: e.target.value }))} />)}
          {field(
            '卖点话术',
            <textarea rows={3} className={inputClass} value={form.selling_points} onChange={(e) => update({ selling_points: e.target.value })} />,
            true,
          )}
          {field('商品图片 URL', <input className={inputClass} value={form.image_url} onChange={(e) => update({ image_url: e.target.value })} />, true)}
          <label className="flex items-center gap-2 text-[13px] text-ink sm:col-span-2">
            <input type="checkbox" checked={form.is_featured} onChange={(e) => update({ is_featured: e.target.checked })} className="h-4 w-4 accent-brand" />
            设为高毛利主推款
          </label>
        </div>
        {error && <p className="text-[12px] text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-[10px] border border-hairline !bg-transparent px-3.5 py-2 text-[13px] text-ink-muted"
          >
            取消
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={saving}
            className="rounded-[10px] bg-brand px-4 py-2 text-[13px] font-medium text-white hover:bg-brand-strong disabled:opacity-60"
          >
            {saving ? '保存中…' : '保存'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
