import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { N } from '../data.ts';
import { has, pct, shortDate } from '../format.ts';
import { smooth } from './bits.tsx';

export function useWidth(): [{ current: HTMLDivElement | null }, number] {
  const ref = useRef<HTMLDivElement>(null), [w, set] = useState(0);
  useEffect(() => {
    const el = ref.current!, o = new ResizeObserver(() => set(Math.round(el.clientWidth)));
    set(Math.round(el.clientWidth));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [ref, w];
}
/** 1·2·2.5·5 단위로 떨어지는 눈금 */
export function ticks(lo: number, hi: number, n = 4): number[] {
  const raw = (hi - lo) / n, p = 10 ** Math.floor(Math.log10(raw || 1)), step = [1, 2, 2.5, 5, 10].map((k) => k * p).find((k) => k >= raw) ?? raw;
  const out: number[] = [];
  for (let v = Math.ceil(lo / step) * step; v <= hi + step * 1e-6; v += step) out.push(+v.toPrecision(10));
  return out;
}

export interface Series { key: string; label: string; cls: string; data: N[]; dash?: boolean; main?: boolean }
export interface Band { lo: number; mid: number; hi: number; label: string }

const reduce = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const SAMPLES = 180;

export function LineChart({ dates, series, band, fmt, tip, height = 300, label, zero = false }: {
  dates: string[]; series: Series[]; band?: Band | null; fmt: (v: number) => string; tip?: (v: number, key: string) => string; height?: number; label: string; zero?: boolean;
}) {
  const [ref, W] = useWidth(), [hover, setHover] = useState<number | null>(null);
  const n = dates.length, H = height, T = 14, B = 26, L = 4, R = 54;
  const all = series.flatMap((s) => s.data.filter(has));
  let lo = Math.min(...all, ...(band ? [band.lo] : [])), hi = Math.max(...all, ...(band ? [band.hi] : []));
  if (zero) lo = Math.min(0, lo);
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.06;
  lo = zero && lo === 0 ? 0 : lo - pad; hi += pad;
  if (!zero && lo < 0 && Math.min(...all) >= 0) lo = 0;

  // 기간을 바꾸면 이전 모양에서 새 모양으로 부드럽게 옮겨 간다
  const shapes = useMemo(() => {
    const k = Math.min(SAMPLES, n);
    return series.map((s) => Array.from({ length: k }, (_, j) => {
      const i = Math.round((j / (k - 1 || 1)) * (n - 1)), v = s.data[i];
      return has(v) ? (v - lo) / (hi - lo) : null;
    }));
  }, [dates, series, lo, hi]);
  const prev = useRef<N[][]>([]), [draw, setDraw] = useState<N[][]>(shapes);
  useEffect(() => {
    const from = prev.current, to = shapes;
    if (!from.length || from.length !== to.length || reduce()) { prev.current = to; setDraw(to); return; }
    let raf = 0; const t0 = performance.now();
    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / 380), e = 1 - (1 - p) ** 3;
      const cur = to.map((s, a) => s.map((v, j) => {
        const f = from[a]?.length ? from[a][Math.round((j / (s.length - 1 || 1)) * (from[a].length - 1))] : null;
        return has(v) && has(f) ? f + (v - f) * e : v;
      }));
      prev.current = cur; setDraw(cur);
      if (p < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [shapes]);

  const iw = Math.max(10, W - L - R), ih = H - T - B;
  const X = (i: number) => L + (i / (n - 1 || 1)) * iw, Y = (v: number) => T + (1 - (v - lo) / (hi - lo)) * ih;
  const path = (s: N[]) => {
    const runs: [number, number][][] = [[]];
    s.forEach((v, j) => { if (has(v)) runs[runs.length - 1].push([L + (j / (s.length - 1 || 1)) * iw, T + (1 - v) * ih]); else if (runs[runs.length - 1].length) runs.push([]); });
    return runs.filter((r) => r.length > 1).map(smooth).join('');
  };
  const xt = useMemo(() => {
    // 해·달·주가 바뀌는 첫 거래일에만 눈금을 둔다
    const days = (Date.parse(dates[n - 1]) - Date.parse(dates[0])) / 864e5, narrow = W < 520;
    const mon = (d: string) => +d.slice(0, 4) * 12 + +d.slice(5, 7), week = (d: string) => Math.floor((Date.parse(d) / 864e5 + 3) / 7);
    const step = days > 200 && days <= 400 ? (narrow ? 3 : 2) : 1;
    return dates.map((d, i) => ({ d, i })).filter(({ d, i }) => i > 0 && (days > 400 ? d.slice(0, 4) !== dates[i - 1].slice(0, 4) : days > 60 ? mon(d) !== mon(dates[i - 1]) && (mon(d) - 1) % step === 0 : week(d) !== week(dates[i - 1])))
      .map(({ d, i }) => ({ i, text: days > 400 || (days > 60 && d.slice(5, 7) === '01') ? `${d.slice(0, 4)}년` : days > 60 ? `${+d.slice(5, 7)}월` : `${+d.slice(5, 7)}.${+d.slice(8)}` }))
      .filter((t) => (t.i / (n - 1)) * iw > 16 && (t.i / (n - 1)) * iw < iw - 6)
      .reduce<{ i: number; text: string }[]>((a, t) => (a.length && ((t.i - a[a.length - 1].i) / (n - 1)) * iw < 44 ? a : [...a, t]), []);
  }, [dates, W]);

  const at = (e: PointerEvent) => {
    const r = (e.currentTarget as Element).getBoundingClientRect();
    setHover(Math.min(n - 1, Math.max(0, Math.round(((e.clientX - r.left - L) / iw) * (n - 1)))));
  };
  const key = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
    if (!d) return;
    e.preventDefault();
    setHover((h) => Math.min(n - 1, Math.max(0, (h ?? n - 1) + d * (e.shiftKey ? 20 : 1))));
  };
  const show = tip ?? ((v: number) => fmt(v));

  return (
    <div class="chart" ref={ref} style={{ height: `${H}px` }}>
      {W > 0 && <svg width={W} height={H} role="img" aria-label={label} tabIndex={0} onPointerMove={at} onPointerDown={at} onPointerLeave={() => setHover(null)} onKeyDown={key} onBlur={() => setHover(null)}>
        {ticks(lo, hi).map((v) => <g key={v}><line class="grid" x1={L} x2={L + iw} y1={Y(v)} y2={Y(v)} /><text class="ax" x={W - R + 8} y={Y(v) + 4}>{fmt(v)}</text></g>)}
        {xt.map((t) => <text class="ax" x={X(t.i)} y={H - 7} text-anchor="middle">{t.text}</text>)}
        {band && <g><rect class="c-band" x={L} width={iw} y={Y(band.hi)} height={Math.max(1, Y(band.lo) - Y(band.hi))} /><line class="c-mid" x1={L} x2={L + iw} y1={Y(band.mid)} y2={Y(band.mid)} /></g>}
        {[...series].reverse().map((s) => { const k = series.indexOf(s); return draw[k] && <path key={s.key} d={path(draw[k])} class={`ln ${s.cls} ${s.main ? 'main' : ''}`} fill="none" stroke-dasharray={s.dash ? '5 4' : undefined} />; })}
        {hover === null && series.filter((s) => s.main).map((s) => { const k = s.data.findLastIndex(has); return k >= 0 && <circle class={`dot ${s.cls}`} cx={X(k)} cy={Y(s.data[k] as number)} r="4" />; })}
        {hover !== null && <g><line class="cross" x1={X(hover)} x2={X(hover)} y1={T} y2={H - B} />{series.map((s) => has(s.data[hover]) && <circle class={`dot ${s.cls}`} cx={X(hover)} cy={Y(s.data[hover] as number)} r="4" />)}</g>}
      </svg>}
      {hover !== null && <div class="tip" style={X(hover) > W / 2 ? { right: `${W - X(hover) + 12}px` } : { left: `${X(hover) + 12}px` }}>
        <time>{shortDate(dates[hover])}</time>
        {series.map((s) => <p key={s.key}><i class={`key ${s.cls}`} /><b class="num">{has(s.data[hover]) ? show(s.data[hover] as number, s.key) : '없음'}</b> <span>{s.label}</span></p>)}
      </div>}
    </div>
  );
}

/** 연도별 막대. 값은 막대 끝에 적고, 누르면 정확한 값을 보여 준다 */
export function Bars({ title, items, fmt, sub }: { title: string; items: { label: string; v: N; note?: string }[]; fmt: (v: number) => string; sub?: string }) {
  const [ref, W] = useWidth(), v = items.map((i) => i.v).filter(has), hi = Math.max(0, ...v), lo = Math.min(0, ...v), H = 148, T = 20, B = 24;
  const Y = (x: number) => T + (1 - (x - lo) / (hi - lo || 1)) * (H - T - B), slot = W / items.length, bw = Math.min(24, slot * 0.55);
  return (
    <figure class="bars">
      <figcaption><b>{title}</b>{sub && <span>{sub}</span>}</figcaption>
      <div ref={ref} style={{ height: `${H}px` }}>
        {W > 0 && <svg width={W} height={H} role="img" aria-label={`${title}: ${items.map((i) => `${i.label} ${has(i.v) ? fmt(i.v) : '확인 불가'}`).join(', ')}`}>
          <line class="grid" x1="0" x2={W} y1={Y(0)} y2={Y(0)} />
          {items.map((it, i) => {
            const cx = slot * (i + 0.5);
            if (!has(it.v)) return <g><text class="ax" x={cx} y={Y(0) - 6} text-anchor="middle">없음</text><text class="ax" x={cx} y={H - 6} text-anchor="middle">{it.label}</text></g>;
            const y = Y(it.v), y0 = Y(0), h = Math.max(1.5, Math.abs(y - y0)), r = Math.min(4, h), x = cx - bw / 2;
            const d = it.v >= 0
              ? `M${x},${y0}V${y0 - h + r}q0,${-r} ${r},${-r}h${bw - 2 * r}q${r},0 ${r},${r}V${y0}Z`
              : `M${x},${y0}V${y0 + h - r}q0,${r} ${r},${r}h${bw - 2 * r}q${r},0 ${r},${-r}V${y0}Z`;
            return <g><path d={d} class={`bar ${it.v < 0 ? 'neg' : ''} ${i === items.length - 1 ? 'last' : ''}`} /><text class="bv num" x={cx} y={it.v >= 0 ? y0 - h - 6 : y0 - 6} text-anchor="middle">{fmt(it.v)}</text><text class="ax" x={cx} y={H - 6} text-anchor="middle">{it.label}</text></g>;
          })}
        </svg>}
      </div>
    </figure>
  );
}

/** 낮음~높음 사이의 위치 */
export function Range({ pos, left, right, label }: { pos: N; left: string; right: string; label: string }) {
  return <div class="range"><div class="r-track" role="img" aria-label={`${label}: ${has(pos) ? pct(pos, 0) : '확인 불가'} 지점`}>{has(pos) && <i style={{ left: `${Math.min(100, Math.max(0, pos * 100))}%` }} />}</div><div class="r-ends num"><span>{left}</span><span>{right}</span></div></div>;
}
