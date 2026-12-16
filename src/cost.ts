/** Claude API 價格（美元 / 每百萬 tokens），2026-11 官方定價 */
const PRICES: Record<string, { in: number; out: number; cacheRead: number; cacheWrite: number }> = {
  'claude-opus-5-5': { in: 4, out: 20, cacheRead: 0.2, cacheWrite: 5 },
  'claude-sonnet-5-5': { in: 2, out: 10, cacheRead: 0.1, cacheWrite: 2.5 },
  'claude-haiku-5-5': { in: 0.1, out: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  // 伺服器端備援可能改由這些模型回答
  'claude-opus-5': { in: 5, out: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-opus-4-8': { in: 5, out: 25, cacheRead: 0.5, cacheWrite: 6.25 },
  'claude-sonnet-5': { in: 2, out: 10, cacheRead: 0.2, cacheWrite: 2.5 },
};

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

export interface UsageEntry {
  id: string;
  at: number;
  kind: 'extract' | 'nearby' | 'search';
  /** 實際回答的模型 */
  model: string;
  input: number;
  output: number;
  usd: number;
  articleId?: string;
  label: string;
}

export function priceOf(model: string, requested: string) {
  return PRICES[model] ?? PRICES[requested] ?? PRICES['claude-opus-5-5'];
}

export function usdOf(u: Usage, model: string, requested: string) {
  const p = { ...priceOf(model, requested) };
  const cacheRead = u.cache_read_input_tokens ?? 0;
  const cacheWrite = u.cache_creation_input_tokens ?? 0;
  // Haiku 5.5：單次輸入超過 10 萬 tokens 改用較高價格
  if (model === 'claude-haiku-5-5' && u.input_tokens + cacheRead + cacheWrite > 100_000) {
    p.in = 0.5;
    p.out = 2.5;
  }
  return (u.input_tokens * p.in + u.output_tokens * p.out + cacheRead * p.cacheRead + cacheWrite * p.cacheWrite) / 1_000_000;
}

export function twd(usd: number, rate: number) {
  const v = usd * rate;
  if (v < 10) return `NT$${v.toFixed(2)}`;
  if (v < 100) return `NT$${v.toFixed(1)}`;
  return `NT$${Math.round(v).toLocaleString('zh-TW')}`;
}
