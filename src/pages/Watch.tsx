import { useState } from 'preact/hooks';
import { useData, type Index, type Row } from '../data.ts';
import { date, gapText, has, money, pct } from '../format.ts';
import { mine, setMine, type Mine, type Verdict } from '../state.ts';
import { Change, Gauge, Loading, Price, Tabs } from '../ui/bits.tsx';

export function Watch() {
  const { data, error, retry } = useData<Index>('index.json'), [tab, setTab] = useState<Verdict>('관심');
  const all = mine.value, count = (v: Verdict) => Object.values(all).filter((x) => x.verdict === v).length;
  if (!data) return <Loading error={error} retry={retry} />;
  const rows = data.rows.filter((r) => all[r.t]?.verdict === tab || (tab === '관심' && all[r.t]?.target && !all[r.t]?.verdict));
  const hit = rows.filter((r) => all[r.t].target && r.price <= all[r.t].target!), rest = rows.filter((r) => !hit.includes(r));
  const seen = () => rows.forEach((r) => setMine(r.t, { seen: { date: r.asOf, price: r.price, fair: r.fair[1], score: r.score, at: new Date().toISOString().slice(0, 10) } }));
  return (
    <div class="watch">
      <h1 class="page">관심종목</h1>
      <div class="w-top"><Tabs label="판단별 보기" value={tab} options={(['관심', '보류', '제외'] as const).map((v) => [v, `${v} ${count(v)}`] as const)} onChange={setTab} />
        {rows.length > 0 && <button type="button" class="btn" onClick={seen}>지금 값을 확인한 것으로 저장</button>}</div>
      {!rows.length ? <p class="empty">{tab === '관심' ? <>아직 담은 종목이 없습니다. <a href="#/">발굴</a>에서 종목을 열고 ‘관심’을 누르면 여기에 모입니다. 목표가를 적으면 닿았는지도 알려 줍니다.</> : `‘${tab}’로 표시한 종목이 없습니다.`}</p> : <>
        <p class="lead">{hit.length ? `${hit.length}개 종목이 목표가에 닿았습니다.` : '목표가에 닿은 종목은 아직 없습니다.'}</p>
        <ul class="w-list">{[...hit, ...rest].map((r) => <Item r={r} m={all[r.t]} key={r.t} />)}</ul>
        <p class="asof">가격은 {date(data.asOf)} 종가입니다. 판단과 메모, 목표가는 이 기기에만 저장됩니다.</p></>}
    </div>
  );
}

function Item({ r, m }: { r: Row; m: Mine }) {
  const s = m.seen, hit = !!m.target && r.price <= m.target;
  const dFair = s && has(s.fair) && has(r.fair[1]) ? r.fair[1] / s.fair - 1 : null, dScore = s ? r.score - s.score : null;
  return (
    <li class={hit ? 'hit' : ''}>
      <div class="w-head"><a href={`#/s/${r.t}`}><b>{r.ko}</b><small>{r.t}</small></a><Price v={r.price} /></div>
      <Gauge price={r.price} fair={r.fair} />
      <dl class="facts">
        <div><dt>적정가치 대비</dt><dd>{gapText(r.disc)}</dd></div>
        <div><dt>목표가</dt><dd class="num">{m.target ? <>{money(m.target)}<small>{hit ? '도달했습니다' : `${pct(1 - m.target / r.price)} 더 내려가야 도달`}</small></> : <a href={`#/s/${r.t}`}>적어 두기</a>}</dd></div>
        <div><dt>마지막 확인 이후</dt><dd>{s ? <><Change v={r.price / s.price - 1} /><small>{date(s.date)} {money(s.price)}에서</small></> : '기록 없음'}</dd></div>
        <div><dt>적정가치와 점수 변화</dt><dd class="num">{s ? <>{has(dFair) ? (Math.abs(dFair) < 5e-4 ? '변화 없음' : pct(dFair, 1, true)) : '확인 불가'}<small>점수 {Math.abs(dScore!) < 0.05 ? '변화 없음' : `${dScore! > 0 ? '+' : '−'}${Math.abs(dScore!).toFixed(1)}점`}</small></> : '기록 없음'}</dd></div>
      </dl>
      {m.memo && <blockquote>{m.memo}</blockquote>}
    </li>
  );
}
