/** Parse the structured ```products block that the guide prompt asks the model to append. */

export interface RecommendationItem {
  sku: string;
  reason: string;
}

export interface RecommendationBlock {
  mode: 'recommend' | 'compare';
  items: RecommendationItem[];
}

const BLOCK = /```products\s*([\s\S]*?)```/;
const OPEN = '```products';

function normalize(raw: unknown): RecommendationBlock | null {
  const source = Array.isArray(raw) ? { items: raw } : (raw as { mode?: unknown; items?: unknown });
  if (!source || !Array.isArray(source.items)) return null;
  const items = source.items
    .filter((item): item is { sku: unknown; reason?: unknown } => Boolean(item) && typeof item === 'object')
    .map((item) => ({ sku: String(item.sku ?? '').trim(), reason: String(item.reason ?? '').trim() }))
    .filter((item) => item.sku);
  if (!items.length) return null;
  return { mode: source.mode === 'compare' ? 'compare' : 'recommend', items: items.slice(0, 4) };
}

/**
 * Split a reply into display Markdown and its recommendation block.
 * While streaming, an unfinished block is hidden; an unparseable block
 * degrades to plain text (block = null, body = text without the fence).
 */
export function splitReply(text: string): { body: string; block: RecommendationBlock | null } {
  const match = BLOCK.exec(text);
  if (match) {
    let block: RecommendationBlock | null = null;
    try {
      block = normalize(JSON.parse(match[1].trim()));
    } catch {
      block = null;
    }
    const body = text.replace(match[0], '').trim();
    return { body: block ? body : `${body}${match[1].trim() ? `\n\n${match[1].trim()}` : ''}`, block };
  }
  const open = text.indexOf(OPEN);
  if (open >= 0) return { body: text.slice(0, open).trim(), block: null };
  return { body: text, block: null };
}

export function extractSkuRefs(text: string, known: string[]): string[] {
  const refs = Array.from(text.matchAll(/@([A-Za-z0-9-]+)/g), (match) => match[1].toUpperCase());
  return Array.from(new Set(refs.filter((sku) => known.includes(sku))));
}
