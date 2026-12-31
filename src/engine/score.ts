/** 100점 평가. 값이 없으면 0점으로 두고 "확인 불가"라고 적는다. 추정해 채우지 않는다. */
import { mean, median, ok, ramp, stdev, type N } from './stats.ts';

export interface Item { label: string; max: number; got: number; value: N; unit: 'pct' | 'pp' | 'x' | 'ratio' | 'num'; missing: boolean; rule: string }
export interface Part { key: 'value' | 'moat' | 'growth' | 'health' | 'certainty'; label: string; max: number; got: number; items: Item[] }
export interface Score { total: number; parts: Part[]; coverage: number }

const item = (label: string, max: number, value: N, unit: Item['unit'], rule: string, f: (v: number) => number): Item => {
  const missing = !ok(value);
  return { label, max, value, unit, rule, missing, got: missing ? 0 : max * f(value) };
};
const part = (key: Part['key'], label: string, items: Item[]): Part =>
  ({ key, label, items, max: items.reduce((s, i) => s + i.max, 0), got: items.reduce((s, i) => s + i.got, 0) });

export interface CertaintyInput { vol: N; revGrowthSd: N; width: N }
interface Common extends CertaintyInput { disc: N; revCagr: N; profitCagr: N; consensus: N }
export interface DcfScoreInput extends Common {
  roics: number[]; wacc: number; margins: number[];
  netDebtEbitda: N; coverage: N; fcfPositive: N;
}
export interface FinScoreInput extends Common { roes: number[]; ke: number; equityAssets: N; profitYears: N }

const undervalue = (d: N) => part('value', '저평가', [
  item('적정가치 대비 할인율', 35, d, 'pct', '−30%면 0점, +40%면 만점', (v) => ramp(v, -0.3, 0.4)),
]);
export const certainty = (i: CertaintyInput) => part('certainty', '불확실성', [
  item('1년 주가 변동성', 4, i.vol, 'pct', '연 20% 이하 만점, 50% 이상 0점', (v) => ramp(v, 0.5, 0.2)),
  item('매출 성장률의 흔들림', 3, i.revGrowthSd, 'pp', '표준편차 3%p 이하 만점, 25%p 이상 0점', (v) => ramp(v, 0.25, 0.03)),
  item('비관~낙관 폭', 3, i.width, 'pct', '기본값의 40% 이하 만점, 150% 이상 0점', (v) => ramp(v, 1.5, 0.4)),
]);

const finish = (parts: Part[]): Score => {
  const items = parts.flatMap((p) => p.items);
  return {
    total: parts.reduce((s, p) => s + p.got, 0), parts,
    coverage: items.filter((i) => !i.missing).reduce((s, i) => s + i.max, 0) / 100,
  };
};

export function scoreDcf(i: DcfScoreInput): Score {
  const r = i.roics.length >= 3 ? i.roics : null, m = i.margins.length >= 3 ? i.margins : null;
  const mm = m ? mean(m) : null;
  return finish([
    undervalue(i.disc),
    part('moat', '해자', [
      item('ROIC가 자본비용을 넘은 해', 8, r && r.filter((x) => x > i.wacc).length / r.length, 'pct', '모든 해면 만점', (v) => v),
      item('ROIC 초과폭(중앙값)', 7, r && median(r) - i.wacc, 'pp', '0%p면 0점, 15%p면 만점', (v) => ramp(v, 0, 0.15)),
      item('영업이익률 흔들림', 6, m && mm! > 0 ? stdev(m) / mm! : null, 'pct', '평균의 5% 이하 만점, 40% 이상 0점', (v) => ramp(v, 0.4, 0.05)),
      item('영업이익률 수준(중앙값)', 4, m && median(m), 'pct', '5%면 0점, 25%면 만점', (v) => ramp(v, 0.05, 0.25)),
    ]),
    part('growth', '성장', [
      item('매출 연평균 성장(최대 3년)', 8, i.revCagr, 'pct', '0%면 0점, 20%면 만점', (v) => ramp(v, 0, 0.2)),
      item('영업이익 연평균 성장(최대 3년)', 6, i.profitCagr, 'pct', '0%면 0점, 20%면 만점', (v) => ramp(v, 0, 0.2)),
      item('증권사 예상 매출 성장(2년 평균)', 6, i.consensus, 'pct', '0%면 0점, 20%면 만점', (v) => ramp(v, 0, 0.2)),
    ]),
    part('health', '재무건전성', [
      item('순차입금 ÷ EBITDA', 4, i.netDebtEbitda, 'x', '0배 이하 만점, 4배 이상 0점', (v) => ramp(v, 4, 0)),
      item('이자보상배율', 3, i.coverage, 'x', '10배 이상 만점, 1배 이하 0점', (v) => ramp(v, 1, 10)),
      item('잉여현금흐름이 흑자인 해', 3, i.fcfPositive, 'pct', '모든 해면 만점', (v) => v),
    ]),
    certainty(i),
  ]);
}

export function scoreFin(i: FinScoreInput): Score {
  const r = i.roes.length >= 3 ? i.roes : null;
  return finish([
    undervalue(i.disc),
    part('moat', '해자', [
      item('ROE가 자본비용을 넘은 해', 10, r && r.filter((x) => x > i.ke).length / r.length, 'pct', '모든 해면 만점', (v) => v),
      item('ROE 초과폭(중앙값)', 5, r && median(r) - i.ke, 'pp', '0%p면 0점, 10%p면 만점', (v) => ramp(v, 0, 0.1)),
      item('ROE 흔들림', 10, r && stdev(r), 'pp', '표준편차 1.5%p 이하 만점, 8%p 이상 0점', (v) => ramp(v, 0.08, 0.015)),
    ]),
    part('growth', '성장', [
      item('매출 연평균 성장(최대 3년)', 8, i.revCagr, 'pct', '0%면 0점, 15%면 만점', (v) => ramp(v, 0, 0.15)),
      item('순이익 연평균 성장(최대 3년)', 6, i.profitCagr, 'pct', '0%면 0점, 15%면 만점', (v) => ramp(v, 0, 0.15)),
      item('증권사 예상 매출 성장(2년 평균)', 6, i.consensus, 'pct', '0%면 0점, 15%면 만점', (v) => ramp(v, 0, 0.15)),
    ]),
    part('health', '재무건전성', [
      item('자기자본 ÷ 총자산', 6, i.equityAssets, 'pct', '5%면 0점, 12%면 만점', (v) => ramp(v, 0.05, 0.12)),
      item('순이익이 흑자인 해', 4, i.profitYears, 'pct', '모든 해면 만점', (v) => v),
    ]),
    certainty(i),
  ]);
}

export type MoatGrade = '강함' | '보통' | '약함' | '확인 불가';
export function moatGrade(s: Score): MoatGrade {
  const p = s.parts.find((x) => x.key === 'moat')!;
  if (p.items[0].missing) return '확인 불가';
  return p.got >= 20 ? '강함' : p.got >= 12 ? '보통' : '약함';
}
export type Uncertainty = '낮음' | '보통' | '높음' | '매우 높음';
export function uncertaintyGrade(p: Part): Uncertainty {
  return p.got >= 7.5 ? '낮음' : p.got >= 5 ? '보통' : p.got >= 2.5 ? '높음' : '매우 높음';
}
/** 불확실할수록 더 크게 요구하는 안전마진 */
export const REQUIRED_MARGIN: Record<Uncertainty, number> = { '낮음': 0.2, '보통': 0.3, '높음': 0.4, '매우 높음': 0.5 };
