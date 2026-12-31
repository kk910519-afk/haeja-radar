import { fillQuarters } from '../src/engine/fill.ts';
import { describe, expect, it } from 'vitest';
import { dcf, impliedGrowth, scenarioInput, tenBagger, type DcfInput } from '../src/engine/valuation.ts';
import { perSeries, perStats, splitAdjust, ttmSteps } from '../src/engine/per.ts';
import { ttm } from '../src/engine/analyze.ts';
import { certainty, scoreDcf, uncertaintyGrade } from '../src/engine/score.ts';
import { reasons, type ReasonInput } from '../src/engine/reasons.ts';

const base: DcfInput = { rev: 1000, g1: 0.08, gT: 0.03, m0: 0.2, m1: 0.18, tax: 0.21, wacc: 0.09, ronic: 0.2, ronicT: 0.12, netDebt: 100, minority: 0, shares: 50 };

describe('DCF', () => {
  it('비관 < 기본 < 낙관', () => {
    for (const x of [base, { ...base, g1: 0.25, ronic: 0.09, ronicT: 0.09 }, { ...base, g1: -0.03 }, { ...base, m0: 0.6, m1: 0.4, g1: 0.25, ronic: 0.09, ronicT: 0.09 }]) {
      const [a, b, c] = (['bear', 'base', 'bull'] as const).map((s) => dcf(scenarioInput(x, s)).perShare);
      expect(a).toBeLessThan(b);
      expect(b).toBeLessThan(c);
    }
  });
  it('새 투자가 자본비용만큼만 벌면 성장률을 올려도 가치가 늘지 않는다', () => {
    const f = (g1: number) => dcf({ ...base, m0: 0.18, ronic: 0.09, ronicT: 0.09, g1 }).ev;
    expect(f(0.15) / f(0.05)).toBeGreaterThan(0.98);
    expect(f(0.15) / f(0.05)).toBeLessThan(1.12);
  });
  it('역산한 성장률을 넣으면 현재가가 나온다', () => {
    const g = impliedGrowth(base, 60)!;
    expect(dcf({ ...base, g1: g }).perShare).toBeCloseTo(60, 4);
  });
  it('10배: 10년 25.9%, 20년 12.2%', () => {
    const t = tenBagger(1e9, 40);
    expect(t.target).toBe(1e10);
    expect(t.rates[0].rate).toBeCloseTo(0.2589, 4);
    expect(t.rates[2].rate).toBeCloseTo(0.122, 3);
    expect(t.epsRate20).toBeCloseTo(20 ** 0.1 - 1, 10);
  });
});

describe('PER', () => {
  const q = (s: string, e: string, v: number, f: string) => ({ s, e, v, first: f, last: f });
  const facts = [
    q('2024-01-01', '2024-03-31', 1, '2024-05-01'), q('2024-04-01', '2024-06-30', 1.1, '2024-08-01'), q('2024-07-01', '2024-09-30', 1.2, '2024-11-01'),
    q('2024-01-01', '2024-12-31', 4.6, '2025-02-10'), q('2025-01-01', '2025-03-31', 1.5, '2025-05-01'),
  ];
  it('4분기를 연간에서 빼서 구하고 12개월을 굴린다', () => {
    const s = ttmSteps(facts, []);
    expect(s.map((x) => [x.end, +x.eps.toFixed(2)])).toEqual([['2024-12-31', 4.6], ['2025-03-31', 5.1]]); // 1.1+1.2+1.3+1.5
    expect(s[1].from).toBe('2025-05-01');
  });
  it('신고 뒤의 분할만 반영한다', () => {
    expect(splitAdjust(10, '2024-05-01', [['2024-06-10', 10]])).toBe(1);
    expect(splitAdjust(10, '2024-07-01', [['2024-06-10', 10]])).toBe(10);
  });
  it('공시 전에는 옛 EPS를 쓰고 적자는 비운다', () => {
    const s = perSeries(['2025-01-01', '2025-02-10', '2025-05-01'], [46, 46, 46], [['2025-02-10', 4.6], ['2025-05-01', -1]]);
    expect(s).toEqual([null, 10, null]);
  });
  it('자료가 1년치에 못 미치면 위치를 말하지 않는다', () => {
    expect(perStats([10, 11, 12]).pct).toBeNull();
  });
});

describe('최근 12개월', () => {
  const Q = (d: string, ebit: number | null) => ({ d, rev: 10, ebit, ni: 1 }) as any;
  const a = [{ d: '2025-12-31', rev: 40, ebit: 8, ni: 4 } as any];
  it('매출만 채워진 최신 분기는 건너뛴다', () => {
    const r = ttm([Q('2025-06-30', 2), Q('2025-09-30', 2), Q('2025-12-31', 2), Q('2026-03-31', 3), Q('2026-06-30', null)], a, ['rev', 'ebit', 'ni']);
    expect([r.basis, r.row.d, r.row.ebit]).toEqual(['TTM', '2026-03-31', 9]);
  });
  it('분기가 비면 연간으로 돌아간다', () => {
    const r = ttm([Q('2025-09-30', 2), Q('2026-03-31', 3)], a, ['rev', 'ebit', 'ni']);
    expect([r.basis, r.row.d]).toEqual(['FY', '2025-12-31']);
  });
});

describe('점수와 문구', () => {
  it('없는 값은 0점이고 확인 불가로 표시된다', () => {
    const s = scoreDcf({ disc: null, roics: [0.2], wacc: 0.1, margins: [], revCagr: null, profitCagr: null, consensus: null, netDebtEbitda: null, coverage: null, fcfPositive: null, vol: null, revGrowthSd: null, width: null });
    expect(s.total).toBe(0);
    expect(s.coverage).toBe(0);
    expect(s.parts.reduce((x, p) => x + p.max, 0)).toBe(100);
    expect(s.parts.map((p) => p.max)).toEqual([35, 25, 20, 10, 10]);
  });
  it('불확실성 등급', () => {
    expect(uncertaintyGrade(certainty({ vol: 0.2, revGrowthSd: 0.03, width: 0.4 }))).toBe('낮음');
    expect(uncertaintyGrade(certainty({ vol: 0.6, revGrowthSd: 0.4, width: 2 }))).toBe('매우 높음');
  });
  it('이유는 항상 세 개씩, 지시 문구 없이', () => {
    const empty: ReasonInput = { fin: false, disc: null, required: 0.3, unc: '보통', moat: '약함', roic: null, hurdle: 0.09, roicYears: null, margin: null, marginMed: null, marginMin: null, marginCv: null, revCagr: null, profitCagr: null, consensus: null, implied: null, g1: null, netDebtEbitda: null, coverage: null, fcfPositive: null, fcfYield: null, netCash: false, equityAssets: null, perPct: null, per: null, perMed: null, vol: null, bear: null, base: null, price: 10, drawdown: null, nextEarnings: null, reit: false, captive: false, pbr: null, fairPbr: null, loss: false };
    const full = { ...empty, disc: 0.4, roic: 0.3, roicYears: [4, 4] as [number, number], margin: 0.3, marginMed: 0.3, marginMin: 0.28, marginCv: 0.05, revCagr: 0.12, consensus: 0.1, implied: 0.02, g1: 0.11, bear: 9, base: 16, vol: 0.45, perPct: 0.1, per: 12, perMed: 20, nextEarnings: '2027-02-01' };
    for (const r of [reasons(empty), reasons(full)]) {
      expect([r.pro.length, r.con.length, r.watch.length]).toEqual([3, 3, 3]);
      expect(JSON.stringify(r)).not.toMatch(/매수|매도|사세요|파세요|사라|팔아라|추천/);
    }
  });
});

describe('빈 분기 채우기', () => {
  const q = (d: string, ebit: number | null) => ({ d, ebit }) as any;
  const rows = [q('2025-09-30', 10), q('2025-12-31', 20), q('2026-03-31', 30), q('2026-06-30', null), q('2026-09-30', 50)];
  const sec = (vals: number[]) => Object.fromEntries(rows.map((r, i) => [r.d, { ebit: { 'OperatingIncomeLoss|USD': [vals[i], '2026-11-01'] } }])) as any;
  it('겹치는 분기가 모두 같을 때만 신고값을 쓴다', () => {
    const r = fillQuarters(rows, sec([10, 20, 30, 41, 50]), 'USD');
    expect(r.rows[3].ebit).toBe(41);
    expect(r.filled).toEqual([{ d: '2026-06-30', k: 'ebit', tag: 'OperatingIncomeLoss' }]);
  });
  it('한 분기라도 정의가 어긋나면 비워 둔다', () => {
    expect(fillQuarters(rows, sec([10, 25, 30, 41, 50]), 'USD').rows[3].ebit).toBeNull();
    expect(fillQuarters(rows, sec([10, 20, 30, 41, 50]), 'EUR').rows[3].ebit).toBeNull();
  });
});
