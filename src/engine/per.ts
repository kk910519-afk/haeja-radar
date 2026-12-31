import { median, ok, type N } from './stats.ts';

export interface EpsFact { s: string; e: string; v: number; first: string; last: string }
export type Split = [string, number];
/** [이 날짜부터 알려진, 최근 12개월 희석 EPS] */
export type EpsStep = [string, number];

const DAY = 864e5;
export const dayDiff = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);
export const addDays = (d: string, n: number) => new Date(Date.parse(d) + n * DAY).toISOString().slice(0, 10);

/** 신고일 뒤에 있었던 분할을 반영해 오늘 주식 기준 EPS로 바꾼다 */
export const splitAdjust = (v: number, filed: string, splits: Split[]) =>
  splits.reduce((x, [d, r]) => (d > filed ? x / r : x), v);

/** SEC 분기·연간 EPS 사실에서 12개월 합계 계열을 만든다. 4분기는 연간에서 앞 세 분기를 뺀다. */
export function ttmSteps(facts: EpsFact[], splits: Split[]): { end: string; from: string; eps: number }[] {
  const adj = facts.map((f) => ({ ...f, v: splitAdjust(f.v, f.last, splits), n: dayDiff(f.s, f.e) }));
  const annual = adj.filter((f) => f.n > 300);
  const q = new Map(adj.filter((f) => f.n < 120).map((f) => [f.e, f]));
  for (const a of annual) {
    if (q.has(a.e)) continue;
    const inner = [...q.values()].filter((f) => f.s >= addDays(a.s, -5) && f.e < a.e);
    if (inner.length === 3) q.set(a.e, { ...a, s: addDays(inner.sort((x, y) => (x.e < y.e ? -1 : 1))[2].e, 1), v: a.v - inner.reduce((s, f) => s + f.v, 0), n: 90 });
  }
  const qs = [...q.values()].sort((x, y) => (x.e < y.e ? -1 : 1));
  const byEnd = new Map(annual.map((a) => [a.e, a]));
  const out: { end: string; from: string; eps: number }[] = [];
  for (let i = 0; i < qs.length; i++) {
    const a = byEnd.get(qs[i].e);
    if (a) { out.push({ end: a.e, from: a.first, eps: a.v }); continue; }
    if (i < 3) continue;
    const span = dayDiff(qs[i - 3].e, qs[i].e);
    if (span < 255 || span > 290) continue;
    out.push({ end: qs[i].e, from: qs[i].first, eps: qs[i].v + qs[i - 1].v + qs[i - 2].v + qs[i - 3].v });
  }
  for (const a of annual) if (!out.some((o) => o.end === a.e)) out.push({ end: a.e, from: a.first, eps: a.v });
  return out.sort((x, y) => (x.end < y.end ? -1 : 1));
}

/** 날짜별 PER. 그날 이미 공시된 EPS만 쓴다. 적자 구간은 null */
export function perSeries(dates: string[], px: N[], steps: EpsStep[]): N[] {
  let k = -1;
  return dates.map((d, i) => {
    while (k + 1 < steps.length && steps[k + 1][0] <= d) k++;
    const p = px[i];
    return k >= 0 && ok(p) && steps[k][1] > 0 ? p / steps[k][1] : null;
  });
}

export function perStats(series: N[]) {
  const v = series.filter(ok);
  const now = series.findLast(ok) ?? null;
  if (v.length < 250 || !ok(series.at(-1) ?? null)) return { now: series.at(-1) ?? null, pct: null, med: null, lo: null, hi: null, n: v.length };
  const s = [...v].sort((a, b) => a - b);
  return { now, pct: s.filter((x) => x <= now!).length / s.length, med: median(v), lo: s[Math.floor(s.length * 0.05)], hi: s[Math.floor(s.length * 0.95)], n: v.length };
}
