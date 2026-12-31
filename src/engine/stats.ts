export type N = number | null;
export const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** a에서 0, b에서 1이 되는 직선 눈금. a > b 이면 작을수록 높은 점수. */
export const ramp = (v: number, a: number, b: number) => clamp((v - a) / (b - a), 0, 1);
export const mean = (a: number[]) => a.reduce((s, v) => s + v, 0) / a.length;
export function median(a: number[]): number {
  const s = [...a].sort((x, y) => x - y), m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
/** 표본 표준편차(n-1) */
export function stdev(a: number[]): number {
  const m = mean(a);
  return Math.sqrt(a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1));
}
export const cagr = (from: N, to: N, years: number): N =>
  ok(from) && ok(to) && from > 0 && to > 0 && years > 0 ? (to / from) ** (1 / years) - 1 : null;
