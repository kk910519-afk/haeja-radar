import { useMemo, useState } from 'preact/hooks';
import { useData, type Home, type Index, type Row } from '../data.ts';
import { date, gapText, has, pct, tone } from '../format.ts';
import { compare, toggleCompare } from '../state.ts';
import { Change, Gauge, Loading, Price, Spark } from '../ui/bits.tsx';

export function Discover() {
  const { data: h, error, retry } = useData<Home>('home.json');
  if (!h) return <Loading error={error} retry={retry} />;
  const c = h.counts;
  return (
    <div class="discover">
      <section class="lede">
        <h1>{c.all}개 가운데 {c.under}개가<br />안전마진을 갖췄습니다</h1>
        <p>적정가치보다 충분히 낮은 가격이라는 뜻이고, 그중 {c.underMoat}개는 해자 신호도 강합니다. 살 만한지는 근거를 읽고 직접 판단하세요.</p>
        <dl class="ticker">
          <div><dt>기준일</dt><dd class="num">{date(h.asOf)}</dd></div>
          <div><dt>S&P500</dt><dd class="num">{h.spx.toLocaleString('en-US')} <Change v={h.spx / h.spxPrev - 1} /></dd></div>
          <div><dt>원/달러</dt><dd class="num">{h.krw.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}원 <Change v={h.krw / h.krwPrev - 1} /></dd></div>
          <div><dt>미 국채 10년</dt><dd class="num">{h.rf.toFixed(2)}%</dd></div>
        </dl>
      </section>
      <section aria-labelledby="top10">
        <header class="sec-head"><h2 id="top10">상위 10개</h2><GaugeKey /></header>
        <ol class="top">
          <li class="cols" aria-hidden="true"><span>종목</span><span>최근 1년</span><span>현재가</span><span>적정가치 대비</span><span>점수</span><span>돋보이는 점과 걸리는 점</span></li>
          {h.top.map((d) => <TopRow d={d} key={d.t} />)}
        </ol>
        <p class="asof">가격은 {date(h.asOf)} 종가, 원화는 같은 날 환율입니다. 원자재·리츠·완성차처럼 모형이 맞지 않는 업종과 자료가 부족한 종목은 순위에서 뺐고, 아래 전체 목록에는 있습니다.</p>
      </section>
      <All />
    </div>
  );
}

const GaugeKey = () => (
  <p class="gkey"><span><i class="k-price" />현재가</span><span><i class="k-base" />기본 적정가치</span><span><i class="k-band" />비관~낙관</span></p>
);

function TopRow({ d }: { d: Home['top'][number] }) {
  const s = d.spark.filter(has), up = s.length > 1 && s[s.length - 1] >= s[0];
  return (
    <li>
      <a href={`#/s/${d.t}`} class="row">
        <span class="r-name"><b>{d.ko}</b><small>{d.t}<em>{d.sub}</em></small></span>
        <span class="r-spark"><Spark data={d.spark} up={up} /><small class={`num ${tone(up ? 1 : -1)}`}>{s.length > 1 ? pct(s[s.length - 1] / s[0] - 1, 0, true) : ''}</small></span>
        <Price v={d.price} class="r-price" />
        <span class="r-gauge"><Gauge price={d.price} fair={d.fair} /><strong class="num">{gapText(d.disc)}</strong></span>
        <span class="r-score"><b class="num">{Math.round(d.score)}</b><small>해자 {d.moat}</small></span>
        <span class="r-why"><span>{d.why}</span><span class="neg">{d.risk}</span></span>
      </a>
    </li>
  );
}

const SORTS = [['score', '점수 높은 순'], ['disc', '할인율 큰 순'], ['moat', '해자 점수 순'], ['growth', '성장 점수 순'], ['mcap', '시가총액 순']] as const;
type SortKey = (typeof SORTS)[number][0];
const sorters: Record<SortKey, (r: Row) => number> = { score: (r) => r.score, disc: (r) => r.disc ?? -1e9, moat: (r) => r.parts[1], growth: (r) => r.parts[2], mcap: (r) => r.mcap ?? 0 };

function All() {
  const { data, error, retry } = useData<Index>('index.json');
  const [q, setQ] = useState(''), [sector, setSector] = useState(''), [sort, setSort] = useState<SortKey>('score'), [n, setN] = useState(20);
  const rows = useMemo(() => {
    if (!data) return [];
    const k = q.trim().toLowerCase().replace(/\s/g, '');
    return data.rows.filter((r) => (!sector || r.sector === sector) && (!k || [r.t, r.ko, r.name, r.sub].some((x) => x.toLowerCase().replace(/\s/g, '').includes(k))))
      .sort((a, b) => sorters[sort](b) - sorters[sort](a));
  }, [data, q, sector, sort]);
  const sectors = useMemo(() => [...new Set(data?.rows.map((r) => r.sector) ?? [])].sort((a, b) => a.localeCompare(b, 'ko')), [data]);
  return (
    <section aria-labelledby="all" class="all">
      <header class="sec-head"><h2 id="all">전체 종목</h2></header>
      <div class="filters">
        <input type="search" aria-label="종목 검색" placeholder="이름이나 티커로 찾기" value={q} onInput={(e) => { setQ(e.currentTarget.value); setN(20); }} />
        <select aria-label="업종" value={sector} onChange={(e) => { setSector(e.currentTarget.value); setN(20); }}><option value="">모든 업종</option>{sectors.map((s) => <option value={s}>{s}</option>)}</select>
        <select aria-label="정렬" value={sort} onChange={(e) => setSort(e.currentTarget.value as SortKey)}>{SORTS.map(([v, l]) => <option value={v}>{l}</option>)}</select>
      </div>
      {!data ? <Loading error={error} retry={retry} /> : !rows.length ? <p class="empty">조건에 맞는 종목이 없습니다. 검색어를 줄이거나 업종을 ‘모든 업종’으로 바꿔 보세요.</p> : <>
        <ul class="list">{rows.slice(0, n).map((d) => (
          <li key={d.t}>
            <a href={`#/s/${d.t}`} class="lrow">
              <span class="r-name"><b>{d.ko}</b><small>{d.t}<em>{d.sub}</em></small></span>
              <Price v={d.price} class="r-price" />
              <span class="r-gauge"><Gauge price={d.price} fair={d.fair} /><strong class="num">{gapText(d.disc)}</strong></span>
              <span class="r-score"><b class="num">{Math.round(d.score)}</b></span>
            </a>
            <button type="button" class="cmp" aria-pressed={compare.value.includes(d.t)} disabled={!compare.value.includes(d.t) && compare.value.length >= 4} onClick={() => toggleCompare(d.t)} aria-label={`${d.ko} 비교에 담기`}>비교</button>
          </li>))}
        </ul>
        {n < rows.length && <button type="button" class="btn wide" onClick={() => setN(n + 40)}>{rows.length - n}개 더 보기</button>}
      </>}
    </section>
  );
}
