import { useEffect, useState } from 'preact/hooks';
import type { Detail } from './engine/analyze.ts';

export type { Detail };
export type N = number | null;
export interface Row {
  t: string; ko: string; name: string; sector: string; sub: string; type: 'dcf' | 'fin'; price: number; chg: N; mcap: N;
  fair: [N, N, N]; disc: N; score: number; parts: number[]; moat: string; unc: string; required: number; per: N; flags: string[]; asOf: string; fin: string; ok: boolean;
}
export interface Home {
  asOf: string; generated: string; krw: number; krwPrev: number; rf: number; spx: number; spxPrev: number;
  counts: { all: number; under: number; underMoat: number; valued: number };
  top: (Row & { spark: N[]; why: string; risk: string })[];
}
export interface Index { asOf: string; rows: Row[] }
export interface Market { dates: string[]; spx: N[]; krw: N[] }
export interface Quality { stocks: number; universe: number; missRate: number; missing: { label: string; miss: number; rate: number }[]; sec: Record<string, number>; skipped: { t: string; name: string; why: string }[] }
export interface Status { ok: boolean; asOf: string; attempted: string; message: string }

const cache = new Map<string, Promise<unknown>>();
export function load<T>(name: string): Promise<T> {
  let p = cache.get(name) as Promise<T> | undefined;
  if (!p) {
    p = fetch(`./data/${name}`).then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json() as Promise<T>; });
    p.catch(() => cache.delete(name));
    cache.set(name, p);
  }
  return p;
}
export function useData<T>(name: string | null): { data: T | null; error: boolean; retry: () => void } {
  const [s, set] = useState<{ name: string | null; data: T | null; error: boolean }>({ name: null, data: null, error: false });
  const [n, again] = useState(0);
  useEffect(() => {
    if (!name) return;
    let on = true;
    load<T>(name).then((data) => on && set({ name, data, error: false }), () => on && set({ name, data: null, error: true }));
    return () => { on = false; };
  }, [name, n]);
  const cur = s.name === name;
  return { data: cur ? s.data : null, error: cur && s.error, retry: () => again((x) => x + 1) };
}

/** 상세 가격 배열을 시장 날짜에 맞춘다. 두 파일의 저장 시점이 다를 수 있어 마지막 날짜로 정렬한다. */
export function align(d: Pick<Detail, 'px' | 'dates'>, m: Market): { dates: string[]; px: N[]; spx: N[]; krw: N[] } | null {
  const end = m.dates.indexOf(d.dates.fx);
  if (end < 0) return null;
  const off = end - (d.px.length - 1), from = Math.max(0, off);
  return { dates: m.dates.slice(from, end + 1), px: d.px.slice(from - off), spx: m.spx.slice(from, end + 1), krw: m.krw.slice(from, end + 1) };
}
