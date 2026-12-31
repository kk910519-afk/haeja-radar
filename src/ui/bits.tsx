import type { ComponentChildren } from 'preact';
import { currency } from '../state.ts';
import { date, gapSentence, has, money, NA, pct, tone } from '../format.ts';
import type { N } from '../data.ts';

export const Change = ({ v, d = 1 }: { v: N | undefined; d?: number }) => <span class={`num ${tone(v)}`}>{pct(v, d, true)}</span>;
export const AsOf = ({ children }: { children: ComponentChildren }) => <p class="asof">{children}</p>;

/** 두 통화를 함께. 선택한 통화가 앞에 온다 */
export function Price({ v, class: c = '' }: { v: number; class?: string }) {
  const a = currency.value, b = a === 'USD' ? 'KRW' : 'USD';
  return <span class={`price ${c}`}><b class="num">{money(v, a)}</b><small class="num">{money(v, b)}</small></span>;
}

/** 수위계: 기본 적정가치를 늘 가운데에 두고 현재가의 위치를 같은 자로 보여 준다(0 ~ 적정가치의 2배) */
export function Gauge({ price, fair, big = false }: { price: number; fair: [N, N, N] | { bear: N; base: N; bull: N }; big?: boolean }) {
  const [bear, base, bull] = Array.isArray(fair) ? fair : [fair.bear, fair.base, fair.bull];
  if (!has(base) || base <= 0) return <div class={`gauge none ${big ? 'big' : ''}`} role="img" aria-label="적정가치 확인 불가"><i class="g-track" /><span>적정가치 확인 불가</span></div>;
  const x = (v: number) => Math.min(100, Math.max(0, (v / base) * 50));
  const p = x(price), over = price / base > 2;
  const cheap = price < base;
  return (
    <div class={`gauge ${big ? 'big' : ''}`} role="img" aria-label={`현재가 ${money(price)}, 적정가치 비관 ${money(bear)}, 기본 ${money(base)}, 낙관 ${money(bull)}. ${gapSentence(1 - price / base)}`}>
      <i class="g-track" />
      <i class="g-band" style={{ left: `${x(bear ?? 0)}%`, right: `${100 - x(bull ?? base)}%` }} />
      <i class={`g-gap ${cheap ? 'cheap' : 'dear'}`} style={cheap ? { left: `${p}%`, right: '50%' } : { left: '50%', right: `${100 - p}%` }} />
      <i class="g-base" />
      <i class={`g-price ${over ? 'over' : ''}`} style={{ left: `${p}%` }} />
      {big && <div class="g-labels" aria-hidden="true">
        <span style={{ left: `clamp(48px, ${p}%, calc(100% - 48px))` }}>현재가 {money(price)}</span>
      </div>}
    </div>
  );
}

export function Spark({ data, up }: { data: N[]; up: boolean }) {
  const v = data.map((y, i) => [i, y] as const).filter((p): p is readonly [number, number] => has(p[1]));
  if (v.length < 2) return <span class="muted">{NA}</span>;
  const W = 120, H = 36, lo = Math.min(...v.map((p) => p[1])), hi = Math.max(...v.map((p) => p[1]));
  const pts = v.map(([i, y]) => [2 + (i / (data.length - 1)) * (W - 7), 4 + (1 - (y - lo) / (hi - lo || 1)) * (H - 8)] as [number, number]);
  const end = pts[pts.length - 1];
  return (
    <svg class="spark" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`최근 1년 주가, ${pct(v[v.length - 1][1] / v[0][1] - 1, 0, true)}`}>
      <path d={smooth(pts)} fill="none" class={up ? 's-up' : 's-down'} />
      <circle cx={end[0]} cy={end[1]} r="2.6" class={up ? 'f-up' : 'f-down'} />
    </svg>
  );
}

/** 단조 3차 보간. 봉우리를 만들어 내지 않으면서 선을 부드럽게 잇는다 */
export function smooth(p: [number, number][]): string {
  const n = p.length;
  if (n < 3) return p.map((q, i) => `${i ? 'L' : 'M'}${q[0].toFixed(1)},${q[1].toFixed(1)}`).join('');
  const s: number[] = [], m: number[] = [];
  for (let i = 0; i < n - 1; i++) s.push((p[i + 1][1] - p[i][1]) / (p[i + 1][0] - p[i][0] || 1));
  m[0] = s[0]; m[n - 1] = s[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = s[i - 1] * s[i] <= 0 ? 0 : (2 * s[i - 1] * s[i]) / (s[i - 1] + s[i]);
  let d = `M${p[0][0].toFixed(1)},${p[0][1].toFixed(1)}`;
  for (let i = 0; i < n - 1; i++) {
    const h = (p[i + 1][0] - p[i][0]) / 3;
    d += `C${(p[i][0] + h).toFixed(1)},${(p[i][1] + m[i] * h).toFixed(1)} ${(p[i + 1][0] - h).toFixed(1)},${(p[i + 1][1] - m[i + 1] * h).toFixed(1)} ${p[i + 1][0].toFixed(1)},${p[i + 1][1].toFixed(1)}`;
  }
  return d;
}

export function Tabs<T extends string>({ value, options, onChange, label }: { value: T; options: readonly (readonly [T, string])[]; onChange: (v: T) => void; label: string }) {
  return <div class="tabs" role="group" aria-label={label}>{options.map(([v, l]) => <button type="button" aria-pressed={v === value} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

export function Loading({ error, retry }: { error: boolean; retry: () => void }) {
  return error
    ? <div class="empty"><p>데이터를 불러오지 못했습니다. 인터넷에 연결된 뒤 다시 시도하면 이 기기에도 저장됩니다.</p><button type="button" class="btn" onClick={retry}>다시 불러오기</button></div>
    : <p class="boot" aria-live="polite">불러오는 중</p>;
}
export const priceNote = (d: string) => `${date(d)} 종가`;
