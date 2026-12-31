/** store/(원자료) → public/data/(화면용). 사용: node scripts/compute.ts [store] [out] */
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { analyze, lastIdx, type Detail, type Market, type Morningstar, type Raw, type Universe } from '../src/engine/analyze.ts';
import { ok, type N } from '../src/engine/stats.ts';
import { dayDiff } from '../src/engine/per.ts';

const [store = 'store', out = 'public/data'] = process.argv.slice(2);
const read = (p: string) => JSON.parse(readFileSync(p, 'utf8'));
const prices = read(join(store, 'prices.json')) as Market & { closes: Record<string, N[]>; splits: Record<string, [string, number][]> };
const universe = read(join(store, 'universe.json')).items as Universe[];
const ko = Object.fromEntries(readFileSync('config/names_ko.txt', 'utf8').split(/[|\r\n]+/).filter(Boolean).map((x) => { const k = x.indexOf('='); return [x.slice(0, k), x.slice(k + 1)]; }));
const msAll = read('config/morningstar.json').items as Record<string, Morningstar>;
/** 같은 회사의 다른 주식 종류는 순위에서 하나만 보여 준다 */
const TWIN: Record<string, string> = { GOOG: 'GOOGL', FOX: 'FOXA', NWS: 'NWSA' };

const all: Detail[] = [], skipped: { t: string; name: string; why: string }[] = [];
for (const u of universe) {
  const p = join(store, 'raw', `${u.t}.json`), px = prices.closes[u.t];
  if (!px || lastIdx(px) < 0) { skipped.push({ t: u.t, name: ko[u.t] ?? u.name, why: '가격 없음' }); continue; }
  if (!existsSync(p)) { skipped.push({ t: u.t, name: ko[u.t] ?? u.name, why: '재무 없음' }); continue; }
  const raw = read(p) as Raw;
  if (!raw.annual.some((r) => ok(r.rev) || ok(r.ni))) { skipped.push({ t: u.t, name: ko[u.t] ?? u.name, why: '연간 재무 없음' }); continue; }
  all.push(analyze(u, ko[u.t] ?? u.name, raw, prices, px, prices.splits[u.t] ?? [], msAll[u.t] ?? null));
}

const lastDate = prices.dates.at(-1)!;
/** 순위에 넣는 조건: 모형을 믿기 어려운 신호가 없고, 100점 가운데 90점어치 이상이 실제 값으로 채워진 종목 */
const BLOCK = ['extreme', 'reit', 'captive', 'commodity', 'stale', 'oldPrice', 'short', 'peak', 'sec', 'beta'];
const eligible = (d: Detail) => ok(d.disc) && d.disc > 0 && d.score.coverage >= 0.9 && !d.flags.some((f) => BLOCK.includes(f)) && !TWIN[d.t];
const ranked = [...all].sort((a, b) => b.score.total - a.score.total);
const top = ranked.filter(eligible).slice(0, 10);

/** 첫 화면의 한 줄 근거: 종목마다 다른 실제 수치로 적는다. 할인율은 수위계가 이미 보여 주므로 뺀다 */
const P = (v: number, n = 0) => `${(v * 100).toFixed(n).replace('-', '−')}%`;
const itemOf = (d: Detail, label: string) => { const v = d.score.parts.flatMap((p) => p.items).find((i) => i.label.startsWith(label)); return v && !v.missing ? v : null; };
function strength(d: Detail): string {
  const ret = d.hist.map((h) => (d.type === 'fin' ? h.roe : h.roic)).filter(ok).sort((a, b) => a - b), med = ret[ret.length >> 1];
  const c: [number, string][] = [];
  if (ok(med)) c.push([(med - (d.type === 'fin' ? d.capm.ke! : d.capm.wacc!)) / 0.3, `${d.type === 'fin' ? 'ROE' : 'ROIC'} ${P(med)}, 자본비용 ${P((d.type === 'fin' ? d.capm.ke : d.capm.wacc)!)}`]);
  if (ok(d.gBasis.revCagr)) c.push([d.gBasis.revCagr / 0.18, `매출 연 ${P(d.gBasis.revCagr)} 성장`]);
  if (ok(d.per.pct) && ok(d.per.now)) c.push([(0.3 - d.per.pct) / 0.36, `PER ${d.per.now.toFixed(1)}배, 5년 중 하위 ${P(Math.max(d.per.pct, 0.01))}`]);
  return c.sort((a, b) => b[0] - a[0])[0]?.[1] ?? d.reasons.pro[0].title;
}
function weakness(d: Detail): string {
  const c: [number, string][] = [], high = Math.max(...d.px.filter(ok)), dd = d.price / high - 1, g = itemOf(d, '증권사'), nd = itemOf(d, '순차입금'), pg = itemOf(d, d.type === 'fin' ? '순이익 연평균' : '영업이익 연평균');
  if (dd < -0.25) c.push([-dd, `5년 고점보다 ${P(-dd)} 하락`]);
  if (ok(d.vol)) c.push([(d.vol - 0.2) * 1.6, `주가 변동성 연 ${P(d.vol)}`]);
  if (g && ok(g.value)) c.push([(0.07 - g.value) * 8, `예상 매출 성장 연 ${P(g.value, 1)}`]);
  if (pg && ok(pg.value) && pg.value < 0.02) c.push([0.45 - pg.value, `이익 연 ${P(pg.value, 1)}`]);
  if (nd && ok(nd.value) && nd.value > 1.5) c.push([nd.value / 6, `순차입금이 EBITDA의 ${nd.value.toFixed(1)}배`]);
  return c.sort((a, b) => b[0] - a[0])[0]?.[1] ?? d.reasons.con[0].title;
}
const spark = (d: Detail) => {
  const a = d.px.slice(-253), o: N[] = [];
  for (let i = a.length - 1; i >= 0; i -= 5) o.unshift(a[i]);
  if ((a.length - 1) % 5) o.unshift(a[0]); // 상세 화면의 1년 수익률과 시작일을 맞춘다
  return o.map((v) => (ok(v) ? +v.toPrecision(4) : null));
};
const row = (d: Detail) => ({
  t: d.t, ko: d.ko, name: d.name, sector: d.sector, sub: d.sub, type: d.type, price: d.price, chg: d.chg, mcap: d.mcap,
  fair: [d.fair.bear, d.fair.base, d.fair.bull], disc: d.disc, score: d.score.total, parts: d.score.parts.map((p) => +p.got.toFixed(1)),
  moat: d.moat, unc: d.unc, required: d.required, per: d.per.now, flags: d.flags, asOf: d.dates.price, fin: d.dates.fin, ok: eligible(d),
});

rmSync(join(out, 's'), { recursive: true, force: true });
mkdirSync(join(out, 's'), { recursive: true });
const save = (n: string, o: unknown) => writeFileSync(join(out, n), JSON.stringify(o));

const krw = prices.fx.KRW, withDisc = all.filter((d) => ok(d.disc) && !TWIN[d.t]);
// 핵심값 누락률
const F: [string, (d: Detail) => unknown][] = [
  ['종가', (d) => d.price], ['시가총액', (d) => d.mcap], ['매출', (d) => d.ttm.rev], ['순이익', (d) => d.ttm.ni ?? d.hist.at(-1)?.ni],
  ['영업이익(금융은 자기자본)', (d) => (d.type === 'fin' ? d.bvps : d.ttm.ebit)], ['ROIC(금융은 ROE)', (d) => (d.type === 'fin' ? d.hist.at(-1)?.roe : d.hist.at(-1)?.roic)],
  ['매출 성장률', (d) => d.gBasis.revCagr], ['재무 4개 연도', (d) => (d.hist.length >= 4 ? 1 : null)], ['적정가치', (d) => d.fair.base], ['PER 5년 위치', (d) => d.per.pct],
];
const missing = F.map(([label, f]) => { const miss = all.filter((d) => !ok(f(d))); return { label, miss: miss.length, rate: miss.length / all.length, sample: miss.slice(0, 8).map((d) => d.t) }; });
const missRate = missing.reduce((s, m) => s + m.miss, 0) / (F.length * all.length);
const quality = { stocks: all.length, universe: universe.length, skipped, missRate: +missRate.toFixed(4), missing, sec: Object.fromEntries(['일치', '근접', '차이 있음', '확인 불가'].map((k) => [k, all.filter((d) => d.sec.status === k).length])) };

const meta = {
  asOf: lastDate, generated: new Date().toISOString(), krw: krw.at(-1), krwPrev: krw.at(-2), rf: prices.tnx.at(-1), spx: prices.spx.at(-1), spxPrev: prices.spx.at(-2),
  counts: { all: all.length, under: withDisc.filter((d) => d.disc! >= d.required).length, underMoat: withDisc.filter((d) => d.disc! >= d.required && d.moat === '강함').length, valued: withDisc.length },
};
save('home.json', { ...meta, top: top.map((d) => ({ ...row(d), spark: spark(d), why: strength(d), risk: weakness(d) })) });
save('index.json', { asOf: lastDate, rows: ranked.map(row) });
save('market.json', { dates: prices.dates, spx: prices.spx, krw });
save('quality.json', quality);
for (const d of all) save(`s/${d.t}.json`, d);

console.log(`기준일 ${lastDate} | 적재 ${all.length}/${universe.length} | 제외 ${skipped.map((s) => `${s.t}(${s.why})`).join(', ') || '없음'}`);
console.log('핵심값 누락률', (missRate * 100).toFixed(2) + '%');
for (const m of missing) console.log(`  ${m.label.padEnd(20)} ${String(m.miss).padStart(4)}  ${(m.rate * 100).toFixed(1)}%  ${m.sample.join(' ')}`);
console.log('SEC 교차확인', JSON.stringify(quality.sec));
console.log('14일 넘게 다시 받지 못한 재무', all.filter((d) => dayDiff(d.dates.fetched, lastDate) > 14).length);
console.log('상위 10:', top.map((d) => `${d.ko} ${d.score.total}`).join(' / '));
if (readdirSync(join(out, 's')).length !== all.length) throw new Error('상세 파일 수가 맞지 않음');
