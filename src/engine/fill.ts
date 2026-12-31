/**
 * 야후가 비워 둔 분기 칸을 SEC 신고값으로 채운다. 추정은 하지 않는다.
 * 회사마다 신고 항목이 다르므로, 두 자료가 겹치는 분기에서 값이 같았던 항목만 믿는다.
 */
import { dayDiff } from './per.ts';
import { ok, type N } from './stats.ts';

type Row = Record<string, N> & { d: string };
export type SecQuarters = Record<string, Record<string, Record<string, [number, string]>>>;
export interface Filled { d: string; k: string; tag: string }

const SIGN: Record<string, number> = { capex: -1 };
export const FILL_KEYS = ['rev', 'gp', 'ebit', 'ni', 'pti', 'tax', 'int', 'ocf', 'capex', 'sbc'];
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= Math.max(Math.abs(b) * tol, 1);

export function fillQuarters(rows: Row[], sec: SecQuarters | undefined, cur: string): { rows: Row[]; filled: Filled[] } {
  if (!sec) return { rows, filled: [] };
  const ends = Object.keys(sec), filled: Filled[] = [];
  const at = (d: string) => ends.find((e) => Math.abs(dayDiff(e, d)) <= 10);
  const out = rows.map((r) => ({ ...r }) as Row);
  for (const k of FILL_KEYS) {
    if (rows.every((r) => ok(r[k]))) continue;
    const seen = new Map<string, { same: number; close: number; all: number }>();
    for (const r of rows) {
      const e = at(r.d);
      if (!e || !ok(r[k])) continue;
      for (const [tag, [v]] of Object.entries(sec[e][k] ?? {})) {
        const s = seen.get(tag) ?? { same: 0, close: 0, all: 0 }, x = v * (SIGN[k] ?? 1);
        s.all++; if (near(x, r[k], 0.01)) s.same++; if (near(x, r[k], 0.05)) s.close++;
        seen.set(tag, s);
      }
    }
    // 겹친 분기 중 3개 이상, 4분의 3 이상이 1% 이내이고 나머지도 5% 이내(정정 신고)인 항목만 쓴다
    const tag = [...seen].filter(([t, s]) => t.endsWith(`|${cur}`) && s.same >= 3 && s.same / s.all >= 0.75 && s.close === s.all).sort((a, b) => b[1].same / b[1].all - a[1].same / a[1].all || b[1].all - a[1].all)[0]?.[0];
    if (!tag) continue;
    for (const r of out) {
      const e = at(r.d), v = e && sec[e][k]?.[tag]?.[0];
      if (!ok(r[k]) && ok(v)) { r[k] = v * (SIGN[k] ?? 1); filled.push({ d: r.d, k, tag: tag.split('|')[0] }); }
    }
  }
  for (const r of out) if (!ok(r.fcf) && ok(r.ocf) && ok(r.capex)) r.fcf = r.ocf + r.capex;
  return { rows: out, filled };
}
