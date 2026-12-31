import { useEffect, useMemo, useState } from 'preact/hooks';
import { align, useData, type Detail, type Market, type N } from '../data.ts';
import { fxSplit } from '../engine/fx.ts';
import { perSeries } from '../engine/per.ts';
import { axisMoney, big, date, FLAG, gapSentence, has, money, NA, pct, times } from '../format.ts';
import { compare, currency, krw, mine, setMine, toggleCompare, type Verdict } from '../state.ts';
import { AsOf, Change, Gauge, Loading, Price, Tabs } from '../ui/bits.tsx';
import { Bars, LineChart, Range, type Series } from '../ui/charts.tsx';
import { DcfLab } from './DcfLab.tsx';

export function Stock({ t }: { t: string }) {
  const { data: d, error, retry } = useData<Detail>(`s/${t}.json`);
  const { data: m } = useData<Market>('market.json');
  useEffect(() => { if (d) document.title = `${d.ko} ${d.t} | 해자레이더`; return () => { document.title = '해자레이더'; }; }, [d]);
  if (!d) return <Loading error={error} retry={retry} />;
  const unit = d.type === 'fin' ? 'PBR·ROE' : 'DCF';
  const inCmp = compare.value.includes(d.t);
  return (
    <article class="stock">
      <header class="s-head">
        <div>
          <p class="s-sub">{d.t}<span>{d.sector}, {d.sub}</span></p>
          <h1>{d.ko}</h1>
        </div>
        <div class="s-price"><Price v={d.price} /><p><Change v={d.chg} d={2} /> <span class="asof">{date(d.dates.price)} 종가</span></p></div>
      </header>

      <div class="s-grid">
        <div class="s-main">
          <section class="verdict">
            <h2>{gapSentence(d.disc)}</h2>
            <Gauge price={d.price} fair={d.fair} big />
            <dl class="fair3">
              <div><dt>비관</dt><dd class="num">{money(d.fair.bear)}</dd></div>
              <div><dt>기본</dt><dd class="num">{money(d.fair.base)}</dd></div>
              <div><dt>낙관</dt><dd class="num">{money(d.fair.bull)}</dd></div>
            </dl>
            <p class="say">{has(d.disc)
              ? <>불확실성이 ‘{d.unc}’이라 {pct(d.required, 0)} 넘게 싸야 안전마진이 있다고 봅니다. {d.disc >= d.required ? '지금 가격은 그 기준을 넘습니다.' : '지금 가격은 그 기준에 못 미칩니다.'}{has(d.implied) && <> 현재가에는 5년간 연 {pct(d.implied)} 매출 성장이 담겨 있습니다.</>}</>
              : <>{d.whyNot}. 근거 없는 숫자를 대신 채우지 않았습니다.</>}</p>
            {d.flags.filter((f) => FLAG[f]).length > 0 && <ul class="flags">{d.flags.filter((f) => FLAG[f]).map((f) => <li>{FLAG[f]}</li>)}</ul>}
            <AsOf>{unit} 자체 계산. 재무 {date(d.dates.fin)}, 주가 {date(d.dates.price)} 기준</AsOf>
          </section>
          {m ? <PriceSection d={d} m={m} /> : <p class="boot">차트를 불러오는 중</p>}
          <section class="reasons">
            <ReasonList title="살 이유" items={d.reasons.pro} cls="pro" />
            <ReasonList title="말아야 할 이유" items={d.reasons.con} cls="con" />
            <ReasonList title="생각을 바꿀 신호" items={d.reasons.watch} cls="watch" />
          </section>
          <Business d={d} />
          {m && <PerSection d={d} m={m} />}
          <DcfLab d={d} key={d.t} />
          <Ten d={d} />
        </div>
        <aside class="s-side">
          <Mine d={d} />
          <button type="button" class="btn wide add" aria-pressed={inCmp} disabled={!inCmp && compare.value.length >= 4} onClick={() => toggleCompare(d.t)}>{inCmp ? '비교에서 빼기' : compare.value.length >= 4 ? '비교는 4종목까지' : '비교에 담기'}</button>
          <ScoreCard d={d} />
          <Sources d={d} />
        </aside>
      </div>
    </article>
  );
}

const ReasonList = ({ title, items, cls }: { title: string; items: { title: string; body: string }[]; cls: string }) => (
  <div class={cls}><h2>{title}</h2><ol>{items.map((r) => <li><h3>{r.title}</h3><p>{r.body}</p></li>)}</ol></div>
);

const RANGES = [['1m', '1개월'], ['6m', '6개월'], ['1y', '1년'], ['5y', '5년']] as const;
type RangeKey = (typeof RANGES)[number][0];
const LEN: Record<RangeKey, number> = { '1m': 21, '6m': 126, '1y': 252, '5y': 1e9 };

function PriceSection({ d, m }: { d: Detail; m: Market }) {
  const [r, setR] = useState<RangeKey>('1y'), [band, setBand] = useState(true), cur = currency.value;
  const a = useMemo(() => align(d, m), [d, m]);
  const v = useMemo(() => {
    if (!a) return null;
    const conv = a.px.map((p, i) => (has(p) ? (cur === 'KRW' ? (has(a.krw[i]) ? p * a.krw[i]! : null) : p) : null));
    const ma: N[] = []; let sum = 0; const q: number[] = [];
    for (const p of conv) { if (has(p)) { q.push(p); sum += p; if (q.length > 200) sum -= q.shift()!; } ma.push(q.length === 200 ? sum / 200 : null); }
    const last = a.px.findLastIndex(has), s = Math.max(a.px.findIndex(has), last - LEN[r]), cut = <T,>(x: T[]) => x.slice(s, last + 1);
    const series: Series[] = [{ key: 'px', label: '주가', cls: 'c-ink', data: cut(conv), main: true }, { key: 'ma', label: '200일 평균', cls: 'c-ma', data: cut(ma) }];
    const p0 = a.px[s]!, p1 = a.px[last]!, fx = has(a.krw[s]) && has(a.krw[last]) ? fxSplit(p0, p1, a.krw[s]!, a.krw[last]!) : null;
    const first = a.px.findIndex(has), fresh = r === '5y' ? first > 5 : last - first < LEN[r];
    const y = a.px.slice(Math.max(0, last - 252), last + 1).filter(has), hi = Math.max(...y), lo = Math.min(...y), all = a.px.filter(has), top = Math.max(...all);
    return { fresh, firstLate: first > 5, dates: cut(a.dates), series, ret: p1 / p0 - 1, spx: has(a.spx[s]) && has(a.spx[last]) ? a.spx[last]! / a.spx[s]! - 1 : null, fx, from: a.dates[s], to: a.dates[last],
      hi, lo, pos: hi > lo ? (p1 - lo) / (hi - lo) : null, dd: p1 / top - 1, top, topDate: a.dates[a.px.indexOf(top)], fx0: a.krw[s], fx1: a.krw[last], ma: ma[last] };
  }, [a, r, cur]);
  if (!v) return <p class="empty">저장된 가격과 시장 날짜가 맞지 않습니다. 인터넷에 연결해 새로 불러오세요.</p>;
  const k = cur === 'KRW' ? krw.value : 1, f = d.fair, on = band && has(f.base) && has(f.bear) && has(f.bull);
  const name = v.fresh ? '상장 이후' : RANGES.find((x) => x[0] === r)![1];
  return (
    <section class="px">
      <header class="sec-head"><h2>주가 추이</h2><Tabs label="기간" value={r} options={RANGES} onChange={setR} /></header>
      <LineChart dates={v.dates} series={v.series} height={320} band={on ? { lo: f.bear! * k, mid: f.base! * k, hi: f.bull! * k, label: '' } : null}
        fmt={(x) => axisMoney(x)} tip={(x) => money(x / k)} label={`${d.ko} ${name} 주가. ${pct(v.ret, 1, true)}`} />
      <div class="legend">
        <span><i class="key c-ink" />주가</span><span><i class="key c-ma" />200일 평균 {has(v.ma) ? money(v.ma / k) : NA}</span>
        <label><input type="checkbox" checked={band} disabled={!has(f.base)} onChange={(e) => setBand(e.currentTarget.checked)} /><i class="k-band" />적정가치 구간 겹치기</label>
      </div>
      <dl class="facts">
        <div><dt>{name} 수익률</dt><dd><Change v={cur === 'KRW' ? v.fx?.krw : v.ret} /></dd></div>
        <div><dt>같은 기간 S&P500</dt><dd><Change v={v.spx} /><small>{has(v.spx) ? `${pct(Math.abs(v.ret - v.spx), 1)}p ${v.ret >= v.spx ? '앞섬' : '뒤처짐'} (달러)` : NA}</small></dd></div>
        <div><dt>{v.firstLate ? '상장 이후' : '5년'} 고점 대비</dt><dd><Change v={v.dd} /><small>고점 {money(v.top)}, {v.topDate.slice(0, 7).replace('-', '.')}</small></dd></div>
        <div class="wide"><dt>52주 범위에서의 위치</dt><dd><Range pos={v.pos} left={money(v.lo)} right={money(v.hi)} label="52주 위치" /></dd></div>
      </dl>
      {v.fx && <div class="fxsplit">
        <h3>원화로 본 {name} 수익률 <Change v={v.fx.krw} /></h3>
        <FxBar price={v.fx.price} fx={v.fx.currency} />
        <p class="asof">{date(v.from)}부터 {date(v.to)}까지. 환율 {v.fx0!.toFixed(1)}원에서 {v.fx1!.toFixed(1)}원. 배당과 세금, 수수료는 뺀 값입니다.</p>
      </div>}
    </section>
  );
}
function FxBar({ price, fx }: { price: number; fx: number }) {
  const m = Math.max(Math.abs(price), Math.abs(fx), 0.001);
  const Row = ({ l, v }: { l: string; v: number }) => <div class="fxrow"><span>{l}</span><div><i class={v >= 0 ? 'pos' : 'neg'} style={{ width: `${(Math.abs(v) / m) * 50}%` }} /></div><b class="num">{pct(v, 1, true)}p</b></div>;
  return <><Row l="주가 효과" v={price} /><Row l="환율 효과" v={fx} /></>;
}

function Business({ d }: { d: Detail }) {
  const k = currency.value === 'KRW' ? krw.value : 1, vals = d.hist.flatMap((h) => [h.rev]).filter(has), mx = Math.max(...vals, 0) * k;
  const [div, unit] = currency.value === 'KRW' ? (mx >= 1e13 ? [1e12, '조 원'] : [1e8, '억 원']) : mx >= 1e11 ? [1e9, '십억 달러'] : [1e6, '백만 달러'];
  const fmt = (v: number) => { const x = (v * k) / div; return x.toLocaleString('en-US', { maximumFractionDigits: Math.abs(x) < 10 ? 1 : 0 }).replace('-', '−'); };
  const bars = (key: 'rev' | 'ebit' | 'ni' | 'fcf') => d.hist.map((h) => ({ label: h.d.slice(2, 4) + '.' + h.d.slice(5, 7), v: h[key] as N }));
  const fin = d.type === 'fin';
  return (
    <section class="biz">
      <header class="sec-head"><h2>실적 추이</h2><span class="asof">단위 {unit}</span></header>
      <div class="bars3">
        <Bars title="매출" items={bars('rev')} fmt={fmt} />
        <Bars title={fin ? '순이익' : '영업이익'} items={bars(fin ? 'ni' : 'ebit')} fmt={fmt} />
        <Bars title="잉여현금흐름" items={bars('fcf')} fmt={fmt} sub={fin ? '금융업은 참고만' : undefined} />
      </div>
      <details><summary>연도별 표로 보기</summary>
        <div class="scroll" tabIndex={0} role="region" aria-label="연도별 실적 표"><table><thead><tr><th scope="col">결산</th>{d.hist.map((h) => <th scope="col" class="num">{h.d.slice(0, 7).replace('-', '.')}</th>)}</tr></thead><tbody>
          {([['매출', (h) => big(h.rev)], ['영업이익', (h) => big(h.ebit)], ['순이익', (h) => big(h.ni)], ['잉여현금흐름', (h) => big(h.fcf)], ['영업이익률', (h) => pct(h.margin)], fin ? ['ROE', (h) => pct(h.roe)] : ['ROIC', (h) => pct(h.roic)]] as [string, (h: Detail['hist'][number]) => string][])
            .map(([l, f]) => <tr><th scope="row">{l}</th>{d.hist.map((h) => <td class="num">{f(h)}</td>)}</tr>)}
        </tbody></table></div>
      </details>
      <AsOf>야후 파이낸스 연간 재무, 마지막 결산 {date(d.hist[d.hist.length - 1]?.d)}.{d.cur !== 'USD' && ` ${d.cur} 실적을 ${date(d.dates.fx)} 환율 하나로 바꿔 성장률이 환율에 흔들리지 않습니다.`}</AsOf>
    </section>
  );
}

function PerSection({ d, m }: { d: Detail; m: Market }) {
  const p = d.per, a = useMemo(() => align(d, m), [d, m]);
  const s = useMemo(() => (a && p.steps.length ? perSeries(a.dates, a.px, p.steps) : null), [a, p]);
  if (!s || !has(p.med)) return <section class="per"><header class="sec-head"><h2>PER의 5년 위치</h2></header><p>{has(p.now) ? `현재 PER은 ${times(p.now)}입니다. ` : ''}적자이거나 이익 자료가 짧아 과거와 비교할 수 없습니다. {NA}로 둡니다.</p></section>;
  const cap = p.hi! * 1.6, data = s.map((v) => (has(v) && v <= cap ? v : null));
  return (
    <section class="per">
      <header class="sec-head"><h2>PER의 5년 위치</h2></header>
      <p class="say">{has(p.now) && has(p.pct) ? <>지금 PER {times(p.now)}는 최근 5년 가운데 {p.pct <= 0.5 ? `낮은 쪽 ${pct(Math.max(p.pct, 0.01), 0)}` : `높은 쪽 ${pct(Math.max(1 - p.pct, 0.01), 0)}`} 안에 있습니다. 중앙값은 {times(p.med)}입니다.</> : <>지금은 적자라 PER이 없습니다. 흑자였던 기간의 중앙값은 {times(p.med)}입니다.</>}</p>
      <LineChart dates={a!.dates} height={190} label={`최근 5년 PER, 현재 ${times(p.now)}`} fmt={(v) => `${Math.round(v)}배`} tip={(v) => times(v)}
        series={[{ key: 'per', label: 'PER', cls: 'c-ink', data, main: true }, { key: 'med', label: '5년 중앙값', cls: 'c-ma', data: data.map(() => p.med), dash: true }]} />
      <AsOf>그날까지 공시된 최근 12개월 희석 EPS로 계산. 자료: {p.method}</AsOf>
    </section>
  );
}

function Ten({ d }: { d: Detail }) {
  if (!d.ten) return null;
  const t = d.ten;
  return (
    <section class="ten">
      <header class="sec-head"><h2>10배가 되려면</h2></header>
      <p class="say">시가총액이 {big(d.mcap)}에서 <b class="num">{big(t.target)}</b>까지 커져야 합니다.{d.mcap! * 10 > 5e12 && ' 지금 세계에서 가장 큰 기업들과 맞먹거나 넘는 규모입니다.'}</p>
      <dl class="facts">{t.rates.map((r) => <div><dt>{r.years}년 안에</dt><dd class="num">연 {pct(r.rate)}</dd></div>)}
        <div><dt>10년 뒤 PER이 20배라면</dt><dd class="num">{has(t.epsRate20) ? `이익 연 ${pct(t.epsRate20)}` : NA}</dd></div></dl>
      <AsOf>필요한 연평균 상승률을 계산한 값이며 예측이 아닙니다. 최근 매출 성장률은 연 {pct(d.gBasis.revCagr)}입니다.</AsOf>
    </section>
  );
}

const VERDICTS: Verdict[] = ['관심', '보류', '제외'];
export const snapshot = (d: Detail) => ({ date: d.dates.price, price: d.price, fair: d.fair.base, score: d.score.total, at: new Date().toISOString().slice(0, 10) });
function Mine({ d }: { d: Detail }) {
  const v = mine.value[d.t] ?? {};
  const [target, setTarget] = useState(v.target ? String(v.target) : '');
  return (
    <section class="mine">
      <h2>내 판단</h2>
      <div class="seg" role="group" aria-label="내 판단">{VERDICTS.map((x) => <button type="button" aria-pressed={v.verdict === x} onClick={() => setMine(d.t, v.verdict === x ? { verdict: undefined } : { verdict: x, seen: v.seen ?? snapshot(d) })}>{x}</button>)}</div>
      <label>목표가(달러)<input type="number" inputMode="decimal" min="0" step="0.01" placeholder={has(d.fair.bear) && d.fair.bear > 0 ? `예: ${d.fair.bear.toFixed(0)}` : '도달하면 알려 줄 가격'} value={target}
        onInput={(e) => { const s = e.currentTarget.value, n = parseFloat(s); setTarget(s); setMine(d.t, { target: n > 0 ? n : undefined, seen: v.seen ?? snapshot(d) }); }} /></label>
      <label>메모<textarea rows={4} placeholder="왜 관심이 가는지, 무엇을 더 확인할지" value={v.memo ?? ''} onInput={(e) => setMine(d.t, { memo: e.currentTarget.value, seen: v.seen ?? snapshot(d) })} /></label>
      <p class="asof">이 기기의 브라우저에만 저장됩니다. 브라우저 데이터를 지우면 함께 사라집니다.</p>
    </section>
  );
}

function ScoreCard({ d }: { d: Detail }) {
  const val = (v: N, u: string) => (!has(v) ? NA : u === 'pct' ? pct(v) : u === 'pp' ? `${pct(v)}p` : u === 'x' ? (v >= 99 ? '매우 큼' : times(v)) : v.toFixed(2));
  return (
    <section class="score">
      <h2>평가 <b class="num">{d.score.total.toFixed(1)}</b><small>/ 100</small></h2>
      {d.score.parts.map((p) => (
        <details><summary><span>{p.label}</span><i class="meter"><i style={{ width: `${(p.got / p.max) * 100}%` }} /></i><b class="num">{p.got.toFixed(1)}<small>/{p.max}</small></b></summary>
          <ul>{p.items.map((i) => <li><span>{i.label}<small>{i.rule}</small></span><span class="num"><b>{val(i.value, i.unit)}</b><small>{i.missing ? '0점 처리' : `${i.got.toFixed(1)}/${i.max}점`}</small></span></li>)}</ul></details>
      ))}
      <p class="asof">해자 신호 {d.moat}, 불확실성 {d.unc}. 공개 수치로 매긴 자체 등급이며 모닝스타 등급이 아닙니다. 항목을 누르면 기준과 값이 보입니다.</p>
    </section>
  );
}

function Sources({ d }: { d: Detail }) {
  const s = d.sec;
  return (
    <section class="src">
      <h2>참고와 출처</h2>
      <h3>모닝스타 공개 적정가치</h3>
      {d.ms ? <p><b class="num">{money(d.ms.fair)}</b> <span class="asof">({date(d.ms.date)} 기준)</span><br /><a href={d.ms.url} target="_blank" rel="noreferrer">{d.ms.title}</a><br /><small>{d.ms.note}. 점수에는 넣지 않습니다.</small></p>
        : <p>{NA}<br /><small>무료로 공개된 최근 값을 찾지 못했습니다.</small></p>}
      <h3>SEC 교차확인: {s.status}</h3>
      {s.rows.length ? <table class="mini"><thead><tr><th scope="col">{'end' in s ? s.end!.slice(0, 7).replace('-', '.') : ''}</th><th scope="col">야후</th><th scope="col">SEC</th><th scope="col">차이</th></tr></thead><tbody>
        {s.rows.map((r) => <tr title={r.tag}><th scope="row">{r.label}</th><td class="num">{compact(r.yahoo)}</td><td class="num">{compact(r.sec)}</td><td class="num">{pct(r.diff, 1, true)}</td></tr>)}</tbody></table>
        : <p><small>{'why' in s ? s.why : NA}</small></p>}
      {s.rows.length > 0 && <p class="asof">단위 {'cur' in s ? s.cur : ''} 십억. {s.rows[0].form} {date(s.rows[0].filed)} 신고</p>}
      <ul class="dates">
        <li>주가와 환율 <span class="num">{d.dates.price}</span></li><li>손익 {d.ttm.basis === 'TTM' ? '최근 12개월' : '연간'} <span class="num">{d.dates.fin}</span></li><li>재무상태표 <span class="num">{d.dates.bs}</span></li><li>재무 수집일 <span class="num">{d.dates.fetched}</span></li>
        <li>다음 실적 예정 <span class="num">{d.nextEarnings ?? NA}</span></li>
      </ul>
      {d.ttm.filled.length > 0 && <p class="asof">야후가 비워 둔 분기 값 {d.ttm.filled.length}개는 SEC 신고값으로 채웠습니다({[...new Set(d.ttm.filled.map((f) => f.d.slice(0, 7).replace('-', '.')))].join(', ')}).</p>}
      <p><a href={`https://finance.yahoo.com/quote/${d.t.replace('.', '-')}`} target="_blank" rel="noreferrer">야후 파이낸스</a>{'cik' in s && s.cik && <>{' '}<a href={`https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=${s.cik}&type=10-K`} target="_blank" rel="noreferrer">SEC 공시 원문</a></>}</p>
    </section>
  );
}
const compact = (v: number) => (v / 1e9).toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) < 1e10 ? 2 : 1, minimumFractionDigits: 1 }).replace('-', '−');
