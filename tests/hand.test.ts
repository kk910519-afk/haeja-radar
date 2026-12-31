/** 손계산 예시 3건. 풀이는 docs/손계산.md 에 있다. 기대값은 코드가 아니라 종이 계산에서 왔다. */
import { describe, expect, it } from 'vitest';
import { dcf, finValue } from '../src/engine/valuation.ts';
import { scoreDcf } from '../src/engine/score.ts';
import { fxSplit } from '../src/engine/fx.ts';

describe('손계산 1: DCF', () => {
  it('성장률과 이익률이 일정하면 영구성장 공식과 같다 → 주당 16.00달러', () => {
    const r = dcf({ rev: 1000, g1: 0.03, gT: 0.03, m0: 0.2, m1: 0.2, tax: 0.25, wacc: 0.1, ronic: 0.15, ronicT: 0.15,
      netDebt: 1765.7142857 - 1600, minority: 0, shares: 100 });
    expect(r.years[0].nopat).toBeCloseTo(154.5, 6);   // 1000×1.03×20%×75%
    expect(r.years[0].reinvest).toBeCloseTo(30.9, 6); // 3%÷15% = 20%
    expect(r.years[0].fcff).toBeCloseTo(123.6, 6);
    expect(r.ev).toBeCloseTo(123.6 / 0.07, 4);
    expect(r.perShare).toBeCloseTo(16, 6);
  });
  it('은행: BPS 50, ROE 12%, 자본비용 9%, 성장 3% → PBR 1.5배, 75달러', () => {
    expect(finValue({ bvps: 50, roe: 0.12, ke: 0.09, g: 0.03 })).toBeCloseTo(75, 10);
  });
});

describe('손계산 2: 점수', () => {
  it('각 항목 손계산 합계 65.67점', () => {
    const s = scoreDcf({
      disc: 0.19,                                  // (0.19+0.30)/0.70×35 = 24.5
      roics: [0.2, 0.2, 0.08, 0.2], wacc: 0.1,     // 3/4×8 = 6, (0.20-0.10)/0.15×7 = 4.6667
      margins: [0.15, 0.15, 0.15, 0.15],           // 흔들림 0 → 6, 수준 (0.15-0.05)/0.20×4 = 2
      revCagr: 0.1, profitCagr: 0.05, consensus: 0.1, // 4 + 1.5 + 3 = 8.5
      netDebtEbitda: 1, coverage: 5.5, fcfPositive: 1, // 3 + 1.5 + 3 = 7.5
      vol: 0.35, revGrowthSd: 0.14, width: 0.4,    // 2 + 1.5 + 3 = 6.5
    });
    expect(s.parts.map((p) => +p.got.toFixed(4))).toEqual([24.5, 18.6667, 8.5, 7.5, 6.5]);
    expect(s.total).toBeCloseTo(65.6667, 3);
    expect(s.coverage).toBe(1);
  });
});

describe('손계산 3: 환율 분해', () => {
  it('100→120달러, 1300→1365원: 주가 +20%p, 환율 +6%p, 합계 +26%', () => {
    const r = fxSplit(100, 120, 1300, 1365);
    expect(r.price).toBeCloseTo(0.2, 12);
    expect(r.currency).toBeCloseTo(0.06, 12);
    expect(r.krw).toBeCloseTo(0.26, 12);
    expect(r.price + r.currency).toBeCloseTo(r.krw, 12);
  });
});
