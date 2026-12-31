/** 적정가치 계산. 빌드 단계와 화면의 슬라이더가 이 파일을 함께 쓴다. */
import { clamp, ok, type N } from './stats.ts';

export const YEARS = 10;

export interface DcfInput {
  rev: number;       // 기준 매출(최근 12개월, USD)
  g1: number;        // 1~5년차 매출 성장률
  gT: number;        // 영구 성장률
  m0: number;        // 현재 영업이익률
  m1: number;        // 5년차 이후 목표 영업이익률
  tax: number;
  wacc: number;
  ronic: number;     // 1~10년차 새 투자의 수익률
  ronicT: number;    // 영구 구간 새 투자의 수익률
  netDebt: number;   // 순차입금(순현금이면 음수)
  minority: number;  // 비지배지분 + 우선주
  shares: number;    // 주식 수(ADR이면 ADR 환산)
}
export interface DcfYear { y: number; g: number; rev: number; margin: number; nopat: number; reinvest: number; fcff: number; pv: number }
export interface DcfResult { perShare: number; equity: number; ev: number; pvExplicit: number; pvTerminal: number; years: DcfYear[] }

/** y년차 성장률: 1~5년은 g1, 6~10년은 gT까지 직선으로 낮아지고 그 뒤는 gT */
export const growthAt = (i: Pick<DcfInput, 'g1' | 'gT'>, y: number) => (y <= 5 ? i.g1 : y >= YEARS ? i.gT : i.g1 + (i.gT - i.g1) * ((y - 5) / 5));

/** 잉여현금흐름 = 세후영업이익 - 재투자. 재투자는 다음 해 늘어날 매출이 낼 세후이익을 새 투자 수익률로 나눈 금액이다. */
export function dcf(i: DcfInput): DcfResult {
  let rev = i.rev, pvExplicit = 0, nopat = 0;
  const years: DcfYear[] = [], unit = i.m1 * (1 - i.tax);
  for (let y = 1; y <= YEARS; y++) {
    const g = growthAt(i, y);
    const margin = y >= 5 ? i.m1 : i.m0 + (i.m1 - i.m0) * (y / 5);
    rev *= 1 + g;
    nopat = rev * margin * (1 - i.tax);
    const reinvest = Math.max(0, (rev * growthAt(i, y + 1) * unit) / (y < YEARS ? i.ronic : i.ronicT));
    const fcff = nopat - reinvest;
    const pv = fcff / (1 + i.wacc) ** y;
    pvExplicit += pv;
    years.push({ y, g, rev, margin, nopat, reinvest, fcff, pv });
  }
  const tv = (nopat * (1 + i.gT) * (1 - i.gT / i.ronicT)) / (i.wacc - i.gT);
  const pvTerminal = tv / (1 + i.wacc) ** YEARS;
  const ev = pvExplicit + pvTerminal;
  const equity = ev - i.netDebt - i.minority;
  return { perShare: equity / i.shares, equity, ev, pvExplicit, pvTerminal, years };
}

/** 현재 주가를 정당화하는 1~5년차 성장률(역산). 범위 밖이면 null */
export function impliedGrowth(i: DcfInput, price: number): N {
  const f = (g: number) => dcf({ ...i, g1: g }).perShare - price;
  let lo = -0.15, hi = 0.6;
  if (!(f(lo) < 0 && f(hi) > 0)) return null;
  for (let k = 0; k < 60; k++) {
    const mid = (lo + hi) / 2;
    if (f(mid) > 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}

export type Scenario = 'bear' | 'base' | 'bull';
export const SCENARIO = {
  bear: { gRel: -0.35, gMin: -0.02, margin: 0.85, wacc: 0.0075, gT: 0.025 },
  base: { gRel: 0, gMin: 0, margin: 1, wacc: 0, gT: 0.03 },
  bull: { gRel: 0.25, gMin: 0.02, margin: 1.1, wacc: -0.0075, gT: 0.035 },
} as const;

/** 기본 가정에서 비관·낙관 가정을 만든다. 규칙은 DECISIONS.md 와 README 에 그대로 공개한다. */
export function scenarioInput(base: DcfInput, s: Scenario): DcfInput {
  if (s === 'base') return base;
  const r = SCENARIO[s];
  const step = s === 'bear' ? Math.min(r.gMin, r.gRel * Math.abs(base.g1)) : Math.max(r.gMin, r.gRel * Math.abs(base.g1));
  return { ...base, g1: base.g1 + step, m1: base.m1 * r.margin, wacc: base.wacc + r.wacc, gT: r.gT,
    ronic: Math.max(base.ronic, base.wacc + r.wacc), ronicT: Math.max(base.ronicT + r.wacc, base.wacc + r.wacc) };
}

/** 해자가 강할수록 10년 뒤에도 자본비용을 넘는 수익이 더 오래 남는다고 본다 */
export const MOAT_KEEP: Record<string, number> = { '강함': 0.5, '보통': 0.25, '약함': 0, '확인 불가': 0 };
export const terminalRonic = (moat: string, ronic: number, w: number) => w + (MOAT_KEEP[moat] ?? 0) * Math.max(0, ronic - w);

export interface FinInput { bvps: number; roe: number; ke: number; g: number }
/** 은행·보험: 적정 PBR = (ROE - g) / (자기자본비용 - g) */
export const fairPbr = (i: FinInput) => (i.roe - i.g) / (i.ke - i.g);
export const finValue = (i: FinInput) => i.bvps * fairPbr(i);
export function finScenario(b: FinInput, s: Scenario): FinInput {
  if (s === 'base') return b;
  return s === 'bear' ? { ...b, roe: b.roe * 0.85, ke: b.ke + 0.0075 } : { ...b, roe: b.roe * 1.1, ke: b.ke - 0.0075 };
}

export interface CapmInput { rf: number; beta: number; erp: number; country: number; spread: number; tax: number; equity: number; debt: number }
export const costOfEquity = (i: Pick<CapmInput, 'rf' | 'beta' | 'erp' | 'country'>) => i.rf + i.beta * i.erp + i.country;
export function wacc(i: CapmInput): number {
  const ke = costOfEquity(i), kd = (i.rf + i.spread + i.country) * (1 - i.tax), v = i.equity + i.debt;
  return clamp((i.equity / v) * ke + (i.debt / v) * kd, 0.065, 0.14);
}

export const discount = (price: N, fair: N): N => (ok(price) && ok(fair) && fair > 0 ? 1 - price / fair : null);

/** 10배가 되려면 필요한 조건 */
export function tenBagger(mcap: number, per: N) {
  const rate = (y: number) => 10 ** (1 / y) - 1;
  return {
    target: mcap * 10,
    rates: [10, 15, 20].map((y) => ({ years: y, rate: rate(y) })),
    /** 10년 뒤 PER이 20배로 수렴한다고 볼 때 필요한 이익 성장률 */
    epsRate20: ok(per) && per > 0 ? ((10 * per) / 20) ** (1 / 10) - 1 : null,
  };
}
