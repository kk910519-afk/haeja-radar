import { useEffect, useState } from 'preact/hooks';
import { useData, type Home, type Index, type Quality, type Status } from './data.ts';
import { date, pct } from './format.ts';
import { compare, currency, krw, mine, offline, theme, type Theme } from './state.ts';
import { Discover } from './pages/Discover.tsx';
import { Stock } from './pages/Stock.tsx';
import { Compare } from './pages/Compare.tsx';
import { Watch } from './pages/Watch.tsx';

const parse = () => { const p = location.hash.replace(/^#\/?/, '').split('/'); return { page: p[0] || 'home', arg: decodeURIComponent(p[1] ?? '') }; };
const NAV = [['home', '#/', '발굴'], ['compare', '#/compare', '비교'], ['watch', '#/watch', '관심종목']] as const;

export function App() {
  const [r, set] = useState(parse);
  const { data: home } = useData<Home>('home.json');
  useEffect(() => { const f = () => { set(parse()); scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  if (home && home.krw !== krw.value) krw.value = home.krw;
  const nav = (cls: string) => <nav class={cls} aria-label="주 메뉴">{NAV.map(([k, h, l]) => <a href={h} aria-current={r.page === k ? 'page' : undefined}>{l}{k === 'compare' && compare.value.length > 0 && <sup class="num">{compare.value.length}</sup>}</a>)}</nav>;
  return (
    <>
      <a class="skip" href="#main" onClick={(e) => { e.preventDefault(); document.getElementById('main')?.focus(); }}>본문으로</a>
      <header class="bar"><div class="in">
        <a class="brand" href="#/"><svg viewBox="0 0 32 32" aria-hidden="true"><circle cx="16" cy="16" r="12" /><rect x="11.5" y="11.5" width="9" height="9" rx="1" /></svg>해자레이더</a>
        {nav('nav-top')}
        <div class="tools">
          <div class="cur" role="group" aria-label="표시 통화">{(['USD', 'KRW'] as const).map((c) => <button type="button" aria-pressed={currency.value === c} aria-label={c === 'USD' ? '달러로 보기' : '원화로 보기'} onClick={() => (currency.value = c)}>{c === 'USD' ? '$' : '₩'}</button>)}</div>
        </div>
      </div></header>
      <Notice home={home} />
      <main id="main" tabIndex={-1}>{r.page === 's' && r.arg ? <Stock t={r.arg} key={r.arg} /> : r.page === 'compare' ? <Compare /> : r.page === 'watch' ? <Watch /> : <Discover />}</main>
      <Footer home={home} />
      {nav('nav-bottom')}
    </>
  );
}

function Notice({ home }: { home: Home | null }) {
  const { data: s } = useData<Status>('status.json');
  const days = home ? Math.floor((Date.now() - Date.parse(home.asOf + 'T21:00:00Z')) / 864e5) : 0;
  const msg = offline.value ? `오프라인입니다. 마지막으로 저장한 ${home ? date(home.asOf) : ''} 자료를 보여 줍니다.`
    : s && !s.ok ? `${date(s.attempted.slice(0, 10))} 자동 갱신에 실패해 ${date(s.asOf)} 자료를 그대로 보여 줍니다. ${s.message}`
    : days >= 5 ? `자료가 ${days}일째 새로 고쳐지지 않았습니다. 마지막 기준일은 ${date(home!.asOf)}입니다.` : '';
  return msg ? <p class="notice" role="status">{msg}</p> : null;
}

function Footer({ home }: { home: Home | null }) {
  const [open, setOpen] = useState(false), { data: q } = useData<Quality>(open ? 'quality.json' : null), [save, setSave] = useState('');
  const saveAll = async () => {
    const sw = navigator.serviceWorker?.controller;
    if (!sw) { setSave('이 브라우저에서는 아직 저장할 수 없습니다. 페이지를 한 번 새로 고친 뒤 다시 눌러 주세요.'); return; }
    const idx = (await (await fetch('./data/index.json')).json()) as Index, ch = new MessageChannel();
    ch.port1.onmessage = (e) => setSave(e.data.done === e.data.total ? `${e.data.total}개 종목을 모두 저장했습니다.` : `${e.data.done} / ${e.data.total} 저장 중`);
    setSave('저장 중');
    sw.postMessage({ type: 'save', urls: idx.rows.map((r) => `./data/s/${r.t}.json`) }, [ch.port2]);
  };
  return (
    <footer class="foot"><div class="in">
      <div class="f-set">
        <label>화면 밝기<select value={theme.value} onChange={(e) => (theme.value = e.currentTarget.value as Theme)}><option value="auto">기기 설정 따르기</option><option value="light">밝게</option><option value="dark">어둡게</option></select></label>
        <button type="button" class="btn" onClick={saveAll}>전체 종목을 오프라인용으로 저장</button><span aria-live="polite">{save}</span>
      </div>
      <details onToggle={(e) => setOpen(e.currentTarget.open)}><summary>자료 상태와 한계</summary>
        {q && <><p>{q.universe}개 가운데 {q.stocks}개 종목을 담았고 핵심값 누락률은 {pct(q.missRate)}입니다. SEC 신고와 맞춰 보니 일치 {q.sec['일치']}개, 5% 이내 {q.sec['근접']}개, 차이 {q.sec['차이 있음']}개, 확인 불가 {q.sec['확인 불가']}개입니다.</p>
          <ul>{q.missing.map((m) => <li>{m.label} 누락 {m.miss}개({pct(m.rate)})</li>)}</ul></>}
        <p>적정가치는 공개 재무로 만든 단순한 10년 모형의 결과입니다. 할인율을 0.75%p만 바꿔도 크게 달라지고, 대규모 투자를 하는 기업이나 무형자산이 큰 기업은 낮게 나오기 쉽습니다. 한 종목의 숫자보다 가정을 바꿨을 때 얼마나 흔들리는지를 보세요.</p>
      </details>
      <p>개인이 공부하려고 만든 화면입니다. 투자 권유가 아니며 숫자에는 오류가 있을 수 있습니다. 자료: 야후 파이낸스, SEC EDGAR, 위키백과.{home && ` ${date(home.asOf)} 기준.`}</p>
    </div></footer>
  );
}

/** 상위 10개와 내가 표시한 종목은 조용히 저장해 둔다 */
export async function warm() {
  const reg = await navigator.serviceWorker?.ready, h = await fetch('./data/home.json').then((r) => r.json() as Promise<Home>).catch(() => null);
  if (reg?.active && h) reg.active.postMessage({ type: 'save', urls: [...new Set([...h.top.map((d) => d.t), ...Object.keys(mine.value), ...compare.value])].map((t) => `./data/s/${t}.json`) });
}
