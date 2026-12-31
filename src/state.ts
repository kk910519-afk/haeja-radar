import { effect, signal } from '@preact/signals';

const get = <T,>(k: string, d: T): T => { try { const v = localStorage.getItem(k); return v === null ? d : (JSON.parse(v) as T); } catch { return d; } };
const put = (k: string, v: unknown) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 저장 공간이 막혀 있으면 화면에서만 유지 */ } };

export type Currency = 'USD' | 'KRW';
export type Theme = 'auto' | 'light' | 'dark';
export type Verdict = '관심' | '보류' | '제외';
export interface Seen { date: string; price: number; fair: number | null; score: number; at: string }
/** 내 판단과 메모. 이 기기의 브라우저에만 저장하고 어디로도 보내지 않는다. */
export interface Mine { verdict?: Verdict; memo?: string; target?: number; seen?: Seen }

export const currency = signal<Currency>(get('hr.currency', 'USD'));
export const mine = signal<Record<string, Mine>>(get('hr.mine', {}));
export const compare = signal<string[]>(get('hr.compare', []));
export const krw = signal<number>(get('hr.krw', 0));
export const offline = signal(!navigator.onLine);
export const theme = signal<Theme>((() => { try { return (localStorage.getItem('hr.theme') as Theme) || 'auto'; } catch { return 'auto'; } })());

effect(() => put('hr.currency', currency.value));
effect(() => put('hr.mine', mine.value));
effect(() => put('hr.compare', compare.value));
effect(() => put('hr.krw', krw.value));
effect(() => {
  const t = theme.value;
  if (t === 'auto') delete document.documentElement.dataset.theme; else document.documentElement.dataset.theme = t;
  try { t === 'auto' ? localStorage.removeItem('hr.theme') : localStorage.setItem('hr.theme', t); } catch { /* 무시 */ }
});
addEventListener('online', () => (offline.value = false));
addEventListener('offline', () => (offline.value = true));

export function setMine(t: string, patch: Partial<Mine>) {
  const next = { ...mine.value[t], ...patch };
  for (const k of Object.keys(next) as (keyof Mine)[]) if (next[k] === undefined || next[k] === '') delete next[k];
  const all = { ...mine.value };
  if (Object.keys(next).filter((k) => k !== 'seen').length) all[t] = next; else delete all[t];
  mine.value = all;
}
export function toggleCompare(t: string) {
  const c = compare.value;
  compare.value = c.includes(t) ? c.filter((x) => x !== t) : c.length < 4 ? [...c, t] : c;
}
