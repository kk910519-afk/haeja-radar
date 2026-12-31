/** 원자료 한 종목 → 화면용 상세 데이터. 네트워크를 쓰지 않는 순수 계산. */
import { cagr, clamp, mean, median, ok, stdev, type N } from './stats.ts';
import { costOfEquity, dcf, discount, fairPbr, finScenario, finValue, impliedGrowth, scenarioInput, tenBagger, terminalRonic, wacc, type DcfInput, type FinInput, type Scenario } from './valuation.ts';
import { certainty, moatGrade, REQUIRED_MARGIN, scoreDcf, scoreFin, uncertaintyGrade } from './score.ts';
import { addDays, dayDiff, perSeries, perStats, ttmSteps, type EpsFact, type EpsStep, type Split } from './per.ts';
import { fillQuarters, type SecQuarters } from './fill.ts';
import { reasons } from './reasons.ts';
import { isCaptive, isCommodity, isFin, isReit, SECTOR_KO, SUB_KO } from './labels.ts';

type Row = Record<string, N> & { d: string };
export interface Raw {
  t: string; fetched: string; info: Record<string, any>; annual: any[]; quarter: any[];
  est: Record<string, { avg: N; g: N; n: N }>;
  sec: null | { cik?: number; error?: string; name?: string; fetched?: string; annual?: Record<string, Record<string, Record<string, [number, string, string, string]>>>; eps?: EpsFact[]; quarters?: SecQuarters };
}
export interface Universe { t: string; name: string; sector: string; sub: string; idx: string[]; cik: number | null; em: boolean }
export interface Market { dates: string[]; spx: N[]; tnx: N[]; fx: Record<string, N[]> }
export interface Morningstar { fair: number; moat: string | null; date: string; published: string; url: string; title: string; quotedDiscount: number; note: string }

/** 공개하는 고정 가정 */
export const FIXED = { erp: 0.045, spread: 0.015, em: 0.01, gCap: 0.25, gFloor: -0.03, ronicCap: 0.4, roeCap: 0.3, finG: 0.03, gT: 0.03, betaMin: 0.6, betaMax: 1.9 };

const pct = (a: N, b: N): N => (ok(a) && ok(b) && b !== 0 ? a / b : null);
const r4 = (v: N) => (ok(v) ? +v.toFixed(4) : null);
const sig = (v: N, n = 6) => (ok(v) ? +v.toPrecision(n) : null);
const last = <T,>(a: T[]) => a[a.length - 1];
export const lastIdx = (a: N[]) => { for (let i = a.length - 1; i >= 0; i--) if (ok(a[i])) return i; return -1; };

/** 매출·이익이 모두 채워진 가장 최근의 연속 4개 분기를 합친다. 야후는 새 분기의 매출만 먼저 채우는 일이 있다. */
export function ttm(quarter: Row[], annual: Row[], need: string[]): { row: Row; basis: 'TTM' | 'FY' } {
  const fy = last(annual.filter((r) => need.every((k) => ok(r[k])))) ?? last(annual.filter((r) => ok(r.rev))) ?? last(annual);
  for (let e = quarter.length; e >= 4; e--) {
    const q = quarter.slice(e - 4, e);
    if (fy && q[3].d < fy.d) break;
    const span = dayDiff(q[0].d, q[3].d);
    if (span <= 250 || span >= 290 || !q.every((r) => need.every((k) => ok(r[k])))) continue;
    const row = { ...q[3] } as Row;
    for (const k of ['rev', 'gp', 'ebit', 'ni', 'eps', 'tax', 'pti', 'int', 'ebitda', 'ocf', 'capex', 'fcf', 'sbc'])
      row[k] = q.every((r) => ok(r[k])) ? q.reduce((s, r) => s + (r[k] as number), 0) : null;
    return { row, basis: 'TTM' };
  }
  return { row: { ...fy }, basis: 'FY' };
}

/** 5년 주간 수익률로 구한 베타에 블룸 보정(0.67β+0.33) */
export function weeklyBeta(px: N[], spx: N[]): N {
  const x: number[] = [], y: number[] = [];
  for (let i = px.length - 1; i >= 5; i -= 5) {
    const a = px[i], b = px[i - 5], c = spx[i], d = spx[i - 5];
    if (ok(a) && ok(b) && ok(c) && ok(d)) { y.push(a / b - 1); x.push(c / d - 1); }
  }
  if (x.length < 50) return null;
  const mx = mean(x), my = mean(y);
  let cov = 0, v = 0;
  x.forEach((xi, i) => { cov += (xi - mx) * (y[i] - my); v += (xi - mx) ** 2; });
  return clamp(0.67 * (cov / v) + 0.33, FIXED.betaMin, FIXED.betaMax);
}

function crossCheck(raw: Raw, annual: Row[]) {
  const s = raw.sec;
  if (!s?.annual) return { status: '확인 불가', why: s?.error ?? 'SEC 재무 자료 없음', rows: [] };
  const cur = raw.info.financialCurrency;
  for (const row of [...annual].reverse()) {
    const end = Object.keys(s.annual).find((e) => Math.abs(dayDiff(e, row.d)) <= 10);
    if (!end) continue;
    const f = s.annual[end];
    // 회사마다 쓰는 신고 항목이 달라(순매출·총매출, 지배주주·보통주) 정의가 가장 가까운 항목과 비교하고 항목 이름을 남긴다
    const mk = (label: string, key: string, y: N) => {
      const c = Object.entries(f[key] ?? {}).filter(([, v]) => v[2] === cur);
      if (!ok(y) || !c.length) return null;
      const [tag, v] = c.reduce((a, b) => (Math.abs(b[1][0] - y) < Math.abs(a[1][0] - y) ? b : a));
      return { label, yahoo: y, sec: v[0], diff: v[0] ? r4(y / v[0] - 1) : null, filed: v[1], form: v[3], tag: tag.split('|')[0] };
    };
    const rows = [mk('매출', 'rev', row.rev), mk('순이익', 'ni', row.ni), mk('영업현금흐름', 'ocf', row.ocf)].filter((x) => x !== null);
    if (!rows.length) continue;
    const worst = Math.max(...rows.map((x) => Math.abs(x.diff ?? 0)));
    return { status: worst <= 0.01 ? '일치' : worst <= 0.05 ? '근접' : '차이 있음', end, cur, cik: s.cik, rows };
  }
  return { status: '확인 불가', why: '같은 결산일의 SEC 자료 없음', cik: s.cik, rows: [] };
}

const NICE = [0.1, 0.2, 0.25, 1 / 3, 0.5, 5 / 9, 1, 1.5, 2, 3, 4, 5, 6, 8, 10, 15, 20, 24, 25, 40, 50, 100];

/** PER 계열에 쓸 EPS. 미국 신고 기업은 SEC 분기, 나머지는 야후 연간 */
function epsSteps(u: Universe, raw: Raw, annual: Row[], splits: Split[], shares: N, fx: number): { steps: EpsStep[]; method: string } {
  const usd = raw.info.financialCurrency === 'USD', domestic = usd && !u.idx.includes('ADR');
  const facts = raw.sec?.eps ?? [];
  if (domestic && facts.length >= 8) {
    const s = ttmSteps(facts, splits), y = last(annual.filter((r) => ok(r.eps)));
    const same = y && s.find((x) => Math.abs(dayDiff(x.end, y.d)) <= 10);
    if (same && s.length >= 6 && Math.abs(same.eps - y.eps!) <= Math.max(0.1, Math.abs(y.eps!) * 0.12))
      return { steps: s.map((x) => [x.from, sig(x.eps, 5)!]), method: 'SEC 분기 신고(신고일 기준)' };
  }
  const rows = annual.filter((r) => ok(r.ni) && ok(r.dsh) && r.dsh > 0);
  if (rows.length < 3 || !ok(shares) || shares <= 0) return { steps: [], method: '확인 불가' };
  const ratioRaw = last(rows).dsh! / shares;
  const nice = NICE.reduce((a, b) => (Math.abs(b / ratioRaw - 1) < Math.abs(a / ratioRaw - 1) ? b : a));
  if (Math.abs(nice / ratioRaw - 1) > 0.15) return { steps: [], method: '확인 불가' };
  // 분할이 끼어 있으면 연도별 주식 수가 같은 기준인지 알 수 없다
  const dsh = rows.map((r) => r.dsh!);
  if (Math.max(...dsh) / Math.min(...dsh) > 1.6) return { steps: [], method: '확인 불가' };
  return { steps: rows.map((r) => [addDays(r.d, domestic ? 75 : 110), sig(r.ni! / fx / (r.dsh! / nice), 5)!]), method: `야후 연간 실적(결산 ${domestic ? 75 : 110}일 뒤부터 적용)` };
}

export function analyze(u: Universe, ko: string, raw: Raw, m: Market, pxAll: N[], splits: Split[], ms: Morningstar | null) {
  const n = m.dates.length, pi = lastIdx(pxAll), price = pxAll[pi] as number, asOf = m.dates[pi];
  const cur: string = raw.info.financialCurrency || 'USD', fxArr = cur === 'USD' ? null : m.fx[cur];
  const fx = cur === 'USD' ? 1 : fxArr ? (fxArr[lastIdx(fxArr)] as number) : null;
  const flags: string[] = [];
  const conv = (r: any): Row => {
    const o = { d: r.d } as Row;
    for (const k in r) if (k !== 'd') o[k] = !ok(r[k]) ? null : k === 'dsh' ? r[k] : ok(fx) ? r[k] / fx : null;
    return o;
  };
  const annualRaw = raw.annual as Row[];
  const annual = annualRaw.map(conv).filter((r) => ok(r.ebit) || ok(r.ni));
  const { rows: quarterRaw, filled } = fillQuarters(raw.quarter as Row[], raw.sec?.quarters, cur), quarter = quarterRaw.map(conv);
  const { row: T, basis } = ttm(quarter, annual, isFin(u.t, u.sub) ? ['rev', 'ni'] : ['rev', 'ebit', 'ni']);
  const bs = last([...annual, ...quarter].filter((r) => ok(r.eq) || ok(r.assets)).sort((a, b) => (a.d < b.d ? -1 : 1))) ?? T;
  const fin = isFin(u.t, u.sub), reit = isReit(u.sub), captive = isCaptive(u.sub), adr = u.idx.includes('ADR');

  // 주식 수: ADR 환산 주식 수. 미국 기업은 희석 주식 수가 조금 더 크면 그 값을 쓴다
  const implied: N = raw.info.impliedSharesOutstanding ?? raw.info.sharesOutstanding ?? null;
  const dil = last(quarter.filter((r) => ok(r.dsh)))?.dsh ?? null;
  const shares: N = ok(implied) && ok(dil) && !adr && dil / implied > 1 && dil / implied < 1.15 ? dil : implied;
  const mcap = ok(implied) ? price * implied : null;

  const rf = (m.tnx[lastIdx(m.tnx)] as number) / 100;
  const beta = weeklyBeta(pxAll, m.spx);
  if (beta === null) flags.push('beta');
  const country = u.em ? FIXED.em : 0;
  const taxes = annual.filter((r) => ok(r.tax) && ok(r.pti) && r.pti > 0).map((r) => clamp(r.tax! / r.pti!, 0.1, 0.3));
  const tax = taxes.length ? median(taxes) : 0.21;
  if (!taxes.length) flags.push('tax');
  const ke = costOfEquity({ rf, beta: beta ?? 1, erp: FIXED.erp, country });
  const W = ok(mcap) ? wacc({ rf, beta: beta ?? 1, erp: FIXED.erp, country, spread: FIXED.spread, tax, equity: mcap, debt: bs.debt ?? 0 }) : ke;

  // 수익성 이력
  const hist = annual.slice(-5).map((r) => {
    const gross = ok(r.eqt ?? r.eq) && ok(r.debt) ? (r.eqt ?? r.eq)! + r.debt : ok(r.eqt ?? r.eq) ? (r.eqt ?? r.eq)! : null;
    const net = ok(gross) ? gross - (r.cash ?? 0) : null;
    const ic = ok(net) && net > 0 ? net : ok(gross) && gross > 0 ? gross : null;
    return {
      d: r.d, rev: sig(r.rev), ebit: sig(r.ebit), ni: sig(r.ni), fcf: sig(r.fcf), eq: sig(r.eq),
      margin: r4(pct(r.ebit, r.rev)), roic: ok(r.ebit) && ok(ic) ? r4((r.ebit * (1 - tax)) / ic) : null,
      roe: ok(r.eq) && r.eq > 0 ? r4(pct(r.ni, r.eq)) : null,
    };
  });
  const vals = (k: 'margin' | 'roic' | 'roe' | 'rev' | 'fcf' | 'ni') => hist.map((h) => h[k]).filter(ok);
  const margins = vals('margin'), roics = vals('roic'), roes = vals('roe'), revs = vals('rev');
  if (hist.length < 4) flags.push('short');
  const g3 = (k: 'rev' | 'ebit' | 'ni') => {
    const a = hist.filter((h) => ok(h[k])).slice(-4);
    return a.length >= 3 ? cagr(a[0][k], last(a)[k], Math.round(dayDiff(a[0].d, last(a).d) / 365.25)) : null;
  };
  const revCagr = g3('rev'), profitCagr = g3(fin ? 'ni' : 'ebit');
  const eg = [raw.est.rev0y?.g, raw.est['rev+1y']?.g].filter(ok);
  const consensus = eg.length ? mean(eg) : null;
  const revGrowth = revs.slice(1).map((v, i) => v / revs[i] - 1);
  const revGrowthSd = revGrowth.length >= 3 ? stdev(revGrowth) : null;

  // 가격 통계
  const y1 = pxAll.slice(Math.max(0, pi - 252), pi + 1).filter(ok);
  const lr = y1.slice(1).map((v, i) => Math.log(v / y1[i]));
  const vol = lr.length >= 200 ? stdev(lr) * Math.sqrt(252) : null;
  const high5 = Math.max(...pxAll.filter(ok));

  // 적정가치
  const gParts = [revCagr, consensus].filter(ok);
  const g1 = gParts.length ? clamp(mean(gParts), FIXED.gFloor, FIXED.gCap) : null;
  const m0 = pct(T.ebit, T.rev), mMed = margins.length >= 3 ? median(margins) : null;
  const m1 = ok(m0) && ok(mMed) ? (m0 + mMed) / 2 : null;
  const roicMed = roics.length >= 3 ? median(roics) : null;
  const netDebt = ok(bs.debt) && ok(bs.cash) ? bs.debt - bs.cash - (bs.lti ?? 0) : null;
  const minority = (bs.minr ?? 0) + (bs.pref ?? 0);
  const fair: Record<Scenario, N> = { bear: null, base: null, bull: null };
  let input: DcfInput | null = null, finInput: FinInput | null = null, whyNot: string | null = null;
  const S: Scenario[] = ['bear', 'base', 'bull'];
  const bvps = ok(bs.eq) && ok(shares) && shares > 0 ? bs.eq / shares : null;

  if (fin) {
    const roeN = roes.length >= 3 ? clamp(median(roes), 0, FIXED.roeCap) : null;
    if (ok(bvps) && bvps > 0 && ok(roeN)) {
      finInput = { bvps, roe: roeN, ke, g: FIXED.finG };
      for (const s of S) { const v = finValue(finScenario(finInput, s)); fair[s] = v > 0 ? v : null; }
      if (!ok(fair.base)) whyNot = 'ROE가 성장률보다 낮아 PBR 모형이 성립하지 않음';
    } else whyNot = !ok(bvps) || bvps <= 0 ? '자기자본 확인 불가' : 'ROE 이력 3년 미만';
  } else if (!ok(T.rev) || T.rev <= 0) whyNot = '매출 확인 불가';
  else if (!ok(g1)) whyNot = '성장률을 정할 근거 부족';
  else if (!ok(m1)) whyNot = '영업이익률 이력 3년 미만';
  else if (m1 <= 0) whyNot = '영업적자가 이어져 이익 기반 계산 불가';
  else if (!ok(netDebt) || !ok(shares) || shares <= 0) whyNot = !ok(shares) ? '주식 수 확인 불가' : '순차입금 확인 불가';
  else {
    const ronic = clamp(roicMed ?? W, W, Math.max(W, FIXED.ronicCap));
    input = { rev: T.rev, g1, gT: FIXED.gT, m0: m0!, m1, tax, wacc: W, ronic, ronicT: W, netDebt, minority, shares };
  }

  // 해자 등급은 적정가치와 무관하므로 먼저 구해 영구 구간 수익률에 반영한다
  const pre = fin
    ? scoreFin({ disc: null, vol, revGrowthSd, width: null, revCagr, profitCagr, consensus, roes, ke, equityAssets: null, profitYears: null })
    : scoreDcf({ disc: null, vol, revGrowthSd, width: null, revCagr, profitCagr, consensus, roics, wacc: W, margins, netDebtEbitda: null, coverage: null, fcfPositive: null });
  const moat = moatGrade(pre);
  if (input) {
    input.ronicT = terminalRonic(moat, input.ronic, W);
    for (const s of S) { const v = dcf(scenarioInput(input, s)).perShare; fair[s] = v > 0 ? v : null; }
    if (!ok(fair.base)) whyNot = '빚을 빼면 모형상 주주 몫이 남지 않음';
    if (ok(fair.base) && !ok(fair.bear)) fair.bear = 0;
  }
  const disc = discount(price, fair.base);
  const width = ok(fair.base) && ok(fair.bear) && ok(fair.bull) ? (fair.bull - fair.bear) / fair.base : null;

  const ebitda = T.ebitda ?? last(annual)?.ebitda ?? null;
  const ebitNow = T.ebit, intNow = T.int ?? last(annual.filter((r) => ok(r.int)))?.int ?? null;
  const coverage = ok(ebitNow) && ok(intNow) && intNow > 0 ? ebitNow / intNow : ok(bs.debt) && bs.debt === 0 ? 99 : null;
  const netDebtEbitda = !ok(netDebt) ? null : netDebt <= 0 ? 0 : ok(ebitda) && ebitda > 0 ? netDebt / ebitda : ok(ebitda) ? 99 : null;
  const fcfs = vals('fcf'), fcfPositive = fcfs.length ? fcfs.filter((v) => v > 0).length / fcfs.length : null;
  const equityAssets = pct(bs.eq, bs.assets), nis = vals('ni');
  const cert = { vol, revGrowthSd, width };
  const score = fin
    ? scoreFin({ disc, ...cert, revCagr, profitCagr, consensus, roes, ke, equityAssets, profitYears: nis.length ? nis.filter((v) => v > 0).length / nis.length : null })
    : scoreDcf({ disc, ...cert, revCagr, profitCagr, consensus, roics, wacc: W, margins, netDebtEbitda, coverage, fcfPositive });
  const unc = uncertaintyGrade(certainty(cert)), required = REQUIRED_MARGIN[unc];

  // PER
  const { steps, method } = epsSteps(u, raw, annualRaw, splits, implied, fx ?? 1);
  const per = perStats(perSeries(m.dates, pxAll, steps));
  const imp = input ? impliedGrowth(input, price) : null;

  if (reit) flags.push('reit');
  if (captive) flags.push('captive');
  if (isCommodity(u.sub)) flags.push('commodity');
  if (ok(disc) && ok(fair.base) && (fair.base / price > 2.5 || fair.base / price < 1 / 3)) flags.push('extreme');
  if (ok(m0) && ok(mMed) && mMed > 0 && m0 > mMed * 1.5) flags.push('peak');
  if (dayDiff(T.d, asOf) > (basis === 'FY' ? 500 : 200)) flags.push('stale');
  if (n - 1 - pi > 0) flags.push('oldPrice');
  const sec = crossCheck(raw, annualRaw);
  if (sec.status === '차이 있음') flags.push('sec');

  const ets = raw.info.earningsTimestampStart, nextE = ets ? new Date(ets * 1000).toISOString().slice(0, 10) : null;
  const next = nextE && nextE >= asOf ? nextE : null;
  const fyFcf = last(annual)?.fcf ?? null;
  const txt = reasons({
    fin, disc, required, unc, moat, roic: fin ? (roes.length >= 3 ? median(roes) : null) : roicMed, hurdle: fin ? ke : W,
    roicYears: fin ? [roes.filter((v) => v > ke).length, roes.length] : [roics.filter((v) => v > W).length, roics.length],
    margin: fin ? null : m0, marginMed: fin ? null : mMed, marginMin: margins.length >= 3 ? Math.min(...margins) : null,
    marginCv: !fin && margins.length >= 3 && mean(margins) > 0 ? stdev(margins) / mean(margins) : null,
    revCagr, profitCagr, consensus, implied: imp, g1: input ? g1 : null, netDebtEbitda, coverage: fin ? null : coverage, fcfPositive: fin ? null : fcfPositive,
    fcfYield: fin ? null : pct(fyFcf, mcap), netCash: ok(netDebt) && netDebt < 0, equityAssets, perPct: per.pct, per: per.now, perMed: per.med, vol,
    bear: fair.bear, base: fair.base, price, drawdown: price / high5 - 1, nextEarnings: next, reit, captive,
    pbr: ok(bvps) && bvps > 0 ? price / bvps : null, fairPbr: finInput ? fairPbr(finInput) : null, loss: !fin && ok(ebitNow) && ebitNow < 0,
  });
  const slim = (o: any) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'number' ? sig(v, 8) : v]));
  const start = pxAll.findIndex(ok);

  return {
    t: u.t, ko, name: u.name, sector: SECTOR_KO[u.sector] ?? u.sector, sub: SUB_KO[u.sub] ?? u.sub, idx: u.idx, type: fin ? 'fin' as const : 'dcf' as const,
    price: +price.toFixed(2), chg: r4(pi > 0 && ok(pxAll[pi - 1]) ? price / (pxAll[pi - 1] as number) - 1 : null),
    mcap: sig(mcap), shares, fair: { bear: sig(fair.bear, 7), base: sig(fair.base, 7), bull: sig(fair.bull, 7) }, disc: r4(disc), whyNot,
    score: { total: +score.total.toFixed(1), coverage: +score.coverage.toFixed(2), parts: score.parts.map((q) => ({ ...q, got: +q.got.toFixed(2), items: q.items.map((x) => ({ ...x, got: +x.got.toFixed(2), value: r4(x.value) })) })) },
    moat, unc, required, implied: r4(imp),
    dcf: input ? slim(input) as unknown as DcfInput : null, fin: finInput ? slim(finInput) as unknown as FinInput : null,
    capm: { rf: r4(rf), beta: r4(beta), erp: FIXED.erp, country, ke: r4(ke), wacc: r4(W), tax: r4(tax) },
    gBasis: { revCagr: r4(revCagr), consensus: r4(consensus), analysts: raw.est.rev0y?.n ?? null },
    hist, ttm: { d: T.d, basis, rev: sig(T.rev), ebit: sig(T.ebit), ni: sig(T.ni), fcf: sig(T.fcf), margin: r4(m0), filled: basis === 'TTM' ? filled.filter((f) => f.d <= T.d && dayDiff(f.d, T.d) < 290) : [] },
    pbr: r4(ok(bvps) && bvps > 0 ? price / bvps : null), bvps: sig(bvps),
    per: { now: sig(per.now, 4), pct: r4(per.pct), med: sig(per.med, 4), lo: sig(per.lo, 4), hi: sig(per.hi, 4), method, steps },
    vol: r4(vol), ten: ok(mcap) ? tenBagger(mcap, per.now) : null, reasons: txt, flags, sec, ms, nextEarnings: next,
    cur, dates: { price: asOf, fin: T.d, bs: bs.d, fetched: raw.fetched, fx: m.dates[n - 1] },
    start, px: pxAll.slice(start).map((v) => (ok(v) ? +v.toFixed(2) : null)),
  };
}
export type Detail = ReturnType<typeof analyze>;
