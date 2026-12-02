import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { errorMessage, guideApi, type GuideProduct } from '@/lib/guide/api';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  sessionId: number | null;
  messageId: number | null;
  excerpt: string;
  products: GuideProduct[];
  onSaved: () => void;
}

export default function CorrectionDialog({ open, onOpenChange, sessionId, messageId, excerpt, products, onSaved }: Props) {
  const [correction, setCorrection] = useState('');
  const [sku, setSku] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!open) return;
    setCorrection('');
    setSku('');
    setError('');
  }, [open]);

  const submit = async () => {
    if (correction.trim().length < 2) {
      setError('请填写纠正后的话术或推品要求');
      return;
    }
    setSaving(true);
    try {
      await guideApi.createCorrection({
        session_id: sessionId,
        message_id: messageId,
        original_excerpt: excerpt.slice(0, 300),
        correction: correction.trim(),
        recommend_sku: sku || null,
      });
      toast.success('已记录纠正，之后的导购回复会遵循这条要求');
      onSaved();
      onOpenChange(false);
    } catch (err) {
      setError(errorMessage(err, '保存失败，请重试'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-[520px] border-hairline bg-panel">
        <DialogHeader>
          <DialogTitle className="text-ink-value">纠正话术 / 教它推品</DialogTitle>
          <DialogDescription className="text-ink-muted">提交后会写入商家纠正库，并注入后续每一轮导购的系统规则。</DialogDescription>
        </DialogHeader>
        <div className="rounded-[10px] bg-panel-2 px-3 py-2 text-[12px] leading-relaxed text-ink-muted">
          原回复摘录：{excerpt.slice(0, 120) || '（空）'}
          {excerpt.length > 120 ? '…' : ''}
        </div>
        <div className="space-y-1.5">
          <label htmlFor="correction-text" className="text-[12.5px] font-medium text-ink-value">
            正确话术 / 纠正说明
          </label>
          <textarea
            id="correction-text"
            rows={4}
            value={correction}
            onChange={(event) => {
              setCorrection(event.target.value);
              setError('');
            }}
            placeholder="例如：敏感肌刷酸后先推荐修护精华，不要推荐烟酰胺；需提醒白天防晒。"
            className="w-full rounded-[10px] border border-hairline bg-panel px-3 py-2 text-[13px] text-ink-value outline-none placeholder:text-ink-soft focus:border-brand"
          />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="correction-sku" className="text-[12.5px] font-medium text-ink-value">
            教它推品（可选）
          </label>
          <select
            id="correction-sku"
            value={sku}
            onChange={(event) => setSku(event.target.value)}
            className="w-full rounded-[10px] border border-hairline bg-panel px-3 py-2 text-[13px] text-ink-value outline-none focus:border-brand"
          >
            <option value="">不指定商品</option>
            {products.map((product) => (
              <option key={product.sku} value={product.sku}>
                {product.name}（{product.sku}）
              </option>
            ))}
          </select>
        </div>
        {error && <p className="text-[12px] text-danger">{error}</p>}
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className="rounded-[10px] border border-hairline !bg-transparent px-3.5 py-2 text-[13px] text-ink-muted hover:text-ink-value"
          >
            取消
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={saving}
            className="rounded-[10px] bg-brand px-4 py-2 text-[13px] font-medium text-white hover:bg-brand-strong disabled:opacity-60"
          >
            {saving ? '提交中…' : '提交纠正'}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
