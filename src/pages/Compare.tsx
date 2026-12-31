import { useEffect, useMemo, useState } from 'preact/hooks';
import { align, load, useData, type Detail, type Index, type Market, type N } from '../data.ts';
import { big, date, gapText, has, money, pct, times, shortDate } from '../format.ts';
import { compare, toggleCompare } from '../state.ts';
import { AsOf, Change, Gauge, Price } from '../ui/bits.tsx';
import { LineChart, type Series } from '../ui/charts.tsx';

export function Compare() {
  const list = compare.value, { data: m } = useData<Market>('market.json');
  const [ds, set] = useState<Record<string, Detail | null>>({});
  useEffect(() => { for (const t of list) if (!(t in ds)) load<Detail>(`s/${t}.json`).then((d) => set((x) => ({ ...x, [t]: d })), () => set((x) => ({ ...x, [t]: null }))); }, [list]);
  const cs = list.map((t) => ds[t]).filter((d): d is Detail => !!d);
  return (
    <div class="compare">
      <h1 class="page">비교</h1>
      <Picker />
      {!list.length ? <p class="empty">비교할 종목을 위에서 찾아 담아 보세요. 네 개까지 나란히 볼 수 있습니다.</p> : <>
        {m && cs.length > 0 && <Relative cs={cs} m={m} list={list} />}
        {list.some((t) => ds[t] === null) && <p class="empty">저장된 자료가 없는 종목이 있습니다. 인터넷에 연결한 뒤 다시 열어 보세요.</p>}
        {cs.length > 0 && <Table cs={cs} list={list} />}
      </>}
    </div>
  );
}

function Picker() {
  const { data } = useData<Index>('index.json'), [q, setQ] = useState(''), full = compare.value.length >= 4;
  const hits = useMemo(() => { const k = q.trim().toLowerCase().replace(/\s/g, ''); return !k || !data ? [] : data.rows.filter((r) => !compare.value.includes(r.t) && [r.t, r.ko, r.name].some((x) => x.toLowerCase().replace(/\s/g, '').includes(k))).sort((a, b) => +(b.t.toLowerCase() === k) - +(a.t.toLowerCase() === k) || (b.mcap ?? 0) - (a.mcap ?? 0)).slice(0, 6); }, [q, data, compare.value]);
  return (
    <div class="picker">
      <input type="search" aria-label="비교할 종목 찾기" placeholder={full ? '네 종목이 모두 찼습니다' : '이름이나 티커로 찾아 담기'} disabled={full} value={q} onInput={(e) => setQ(e.currentTarget.value)} />
      {hits.length > 0 && <ul>{hits.map((r) => <li><button type="button" onClick={() => { toggleCompare(r.t); setQ(''); }}><b>{r.ko}</b> <span>{r.t}</span><span class="num">{gapText(r.disc)}</span></button></li>)}</ul>}
      {q && data && !hits.length && <p class="asof">찾는 종목이 목록에 없습니다.</p>}
    </div>
  );
}

function Relative({ cs, m, list }: { cs: Detail[]; m: Market; list: string[] }) {
  const v = useMemo(() => {
    const n = Math.min(253, m.dates.length), dates = m.dates.slice(-n), idx = (a: N[]) => { const b = a.find(has); return a.map((x) => (has(x) && has(b) ? (x / b) * 100 : null)); };
    const series: Series[] = cs.map((d) => { const a = align(d, m); const map = new Map(a?.dates.map((x, i) => [x, a.px[i]])); return { key: d.t, label: d.ko, cls: `c${list.indexOf(d.t) + 1}`, data: idx(dates.map((x) => map.get(x) ?? null)), main: true }; });
    series.push({ key: 'spx', label: 'S&P500', cls: 'c-ma', data: idx(m.spx.slice(-n)), dash: true });
    return { dates, series };
  }, [cs, m]);
  return (
    <section>
      <header class="sec-head"><h2>최근 1년, 100에서 출발했다면</h2></header>
      <LineChart dates={v.dates} series={v.series} height={280} fmt={(x) => String(Math.round(x))} tip={(x) => x.toFixed(1)} label={`1년 상대 성과: ${v.series.map((s) => `${s.label} ${s.data.findLast(has)?.toFixed(0)}`).join(', ')}`} />
      <div class="legend">{v.series.map((s) => <span><i class={`key ${s.cls}`} />{s.label} <b class="num">{s.data.findLast(has)?.toFixed(0) ?? ''}</b></span>)}</div>
      <AsOf>달러 주가, {date(v.dates[0])}을 100으로 놓음</AsOf>
    </section>
  );
}

function Table({ cs, list }: { cs: Detail[]; list: string[] }) {
  const ret = (d: Detail) => { const a = d.px.slice(-253).filter(has); return a.length > 200 ? a[a.length - 1] / a[0] - 1 : null; };
  const part = (d: Detail, k: string) => { const p = d.score.parts.find((x) => x.key === k)!; return `${p.got.toFixed(0)}/${p.max}`; };
  const rows: [string, (d: Detail) => any][] = [
    ['현재가', (d) => <Price v={d.price} />], ['적정가치 대비', (d) => <><Gauge price={d.price} fair={d.fair} /><b>{gapText(d.disc)}</b></>], ['기본 적정가치', (d) => money(d.fair.base)], ['비관~낙관', (d) => <>{money(d.fair.bear)}<br />{money(d.fair.bull)}</>],
    ['필요한 안전마진', (d) => pct(d.required, 0)], ['총점', (d) => <b class="lg">{d.score.total.toFixed(0)}</b>], ['저평가', (d) => part(d, 'value')], ['해자', (d) => <>{part(d, 'moat')}<small>{d.moat}</small></>], ['성장', (d) => part(d, 'growth')], ['재무건전성', (d) => part(d, 'health')], ['불확실성', (d) => <>{part(d, 'certainty')}<small>{d.unc}</small></>],
    ['1년 수익률', (d) => <Change v={ret(d)} />], ['PER', (d) => times(d.per.now)], ['PER 5년 위치', (d) => (has(d.per.pct) ? `하위 ${pct(d.per.pct, 0)}` : pct(null))], ['PBR', (d) => times(d.pbr)], ['ROIC / ROE', (d) => { const h = d.hist[d.hist.length - 1]; return pct(d.type === 'fin' ? h?.roe : h?.roic); }], ['영업이익률', (d) => (d.type === 'fin' ? '해당 없음' : pct(d.ttm.margin))],
    ['매출 성장률', (d) => pct(d.gBasis.revCagr)], ['시가총액', (d) => big(d.mcap)], ['10년 10배 조건', (d) => (d.ten ? <>{big(d.ten.target)}<small>연 {pct(d.ten.rates[0].rate)}</small></> : pct(null))], ['재무 기준일', (d) => shortDate(d.dates.fin).slice(2)],
  ];
  return (
    <section>
      <div class="cmp-table" role="table" aria-label="종목 비교" style={{ '--n': cs.length }}>
        <div class="cmp-row head" role="row"><span role="columnheader" class="lab">종목</span>{cs.map((d) => <span role="columnheader"><i class={`key c${list.indexOf(d.t) + 1}`} /><a href={`#/s/${d.t}`}>{d.ko}</a><button type="button" onClick={() => toggleCompare(d.t)} aria-label={`${d.ko} 비교에서 빼기`}>빼기</button></span>)}</div>
        {rows.map(([l, f]) => <div class="cmp-row" role="row"><span role="rowheader" class="lab">{l}</span>{cs.map((d) => <span role="cell" class="num">{f(d)}</span>)}</div>)}
      </div>
      <AsOf>주가 {date(cs[0].dates.price)} 종가. 재무 기준일은 종목마다 다릅니다.</AsOf>
    </section>
  );
}
