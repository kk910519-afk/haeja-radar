import { useMemo, useState } from 'preact/hooks';
import type { Detail } from '../data.ts';
import { dcf, fairPbr, finScenario, finValue, scenarioInput, terminalRonic, type DcfInput, type FinInput, type Scenario } from '../engine/valuation.ts';
import { big, date, gapSentence, has, money, pct, times } from '../format.ts';
import { AsOf, Gauge } from '../ui/bits.tsx';

const S: [Scenario, string][] = [['bear', '비관'], ['base', '기본'], ['bull', '낙관']];

function Slider({ label, hint, v, base, min, max, step, onInput }: { label: string; hint: string; v: number; base: number; min: number; max: number; step: number; onInput: (v: number) => void }) {
  const lo = Math.min(min, base), hi = Math.max(max, base), same = Math.abs(v - base) < 1e-9;
  return (
    <label class="slider"><span><b>{label}</b><output class="num">{pct(v)}</output></span>
      <input type="range" min={lo * 100} max={hi * 100} step={step * 100} value={v * 100} aria-label={label} aria-valuetext={pct(v)} onInput={(e) => onInput(+e.currentTarget.value / 100)} />
      <small>{hint}{!same && <em class="num"> 처음 값 {pct(base)}</em>}</small></label>
  );
}

export function DcfLab({ d }: { d: Detail }) {
  if (d.dcf) return <Dcf d={d} base={d.dcf} />;
  if (d.fin) return <Fin d={d} base={d.fin} />;
  return <section class="lab"><header class="sec-head"><h2>적정가치 계산</h2></header><p>{d.whyNot}. 이 종목의 적정가치는 확인 불가로 둡니다.</p></section>;
}

function Result({ d, fair, changed, reset }: { d: Detail; fair: Record<Scenario, number>; changed: boolean; reset: () => void }) {
  const f = (v: number) => (v > 0 ? v : null), disc = fair.base > 0 ? 1 - d.price / fair.base : null;
  return (
    <div class="lab-out" aria-live="polite">
      <p><span>기본 적정가치</span><b class="num hero">{money(f(fair.base))}</b><span>현재가 {money(d.price)}, {disc === null ? '주주 몫이 남지 않는 가정입니다' : gapSentence(disc)}</span></p>
      <Gauge price={d.price} fair={{ bear: Math.max(0, fair.bear), base: f(fair.base), bull: f(fair.bull) }} />
      <p class="lab-3 num">{S.map(([k, l]) => <span>{l} {money(f(fair[k]))}</span>)}</p>
      <button type="button" class="btn" disabled={!changed} onClick={reset}>처음 가정으로 되돌리기</button>
    </div>
  );
}

function Dcf({ d, base }: { d: Detail; base: DcfInput }) {
  const [i, set] = useState(base), changed = (['g1', 'm1', 'wacc', 'gT', 'ronic'] as const).some((k) => Math.abs(i[k] - base[k]) > 1e-9);
  const up = (p: Partial<DcfInput>) => set((x) => { const n = { ...x, ...p }; n.ronic = 'ronic' in p ? n.ronic : Math.max(n.ronic, n.wacc); n.ronicT = terminalRonic(d.moat, n.ronic, n.wacc); return n; });
  const out = useMemo(() => { const r = {} as Record<Scenario, ReturnType<typeof dcf>>; for (const [k] of S) r[k] = dcf(scenarioInput(i, k)); return r; }, [i]);
  const c = d.capm, y = out.base.years, sc = S.map(([k]) => scenarioInput(i, k));
  return (
    <section class="lab">
      <header class="sec-head"><h2>가정을 바꿔 보기</h2></header>
      <div class="lab-grid">
        <div class="sliders">
          <Slider label="1~5년차 매출 성장률" hint={`과거 ${pct(d.gBasis.revCagr)}와 증권사 예상 ${pct(d.gBasis.consensus)}의 평균, −3~25%로 제한.`} v={i.g1} base={base.g1} min={-0.1} max={0.4} step={0.005} onInput={(g1) => up({ g1 })} />
          <Slider label="5년 뒤 영업이익률" hint={`현재 ${pct(base.m0)}와 여러 해 중앙값의 평균.`} v={i.m1} base={base.m1} min={0.01} max={0.7} step={0.005} onInput={(m1) => up({ m1 })} />
          <Slider label="할인율(WACC)" hint={`무위험 ${pct(c.rf, 2)} + 베타 ${c.beta?.toFixed(2) ?? '1.00'} × 위험 프리미엄 ${pct(c.erp)}${c.country ? ` + 신흥국 ${pct(c.country)}` : ''}, 부채 비중 반영.`} v={i.wacc} base={base.wacc} min={0.055} max={0.16} step={0.0025} onInput={(w) => up({ wacc: w })} />
          <Slider label="영구 성장률" hint="11년차부터의 성장률. 할인율보다 훨씬 낮아야 합니다." v={i.gT} base={base.gT} min={0} max={0.04} step={0.0025} onInput={(gT) => up({ gT })} />
          <Slider label="새 투자의 수익률" hint="여러 해 ROIC의 중앙값. 할인율과 40% 사이로 제한." v={i.ronic} base={base.ronic} min={0.05} max={0.6} step={0.01} onInput={(ronic) => up({ ronic })} />
        </div>
        <Result d={d} fair={{ bear: out.bear.perShare, base: out.base.perShare, bull: out.bull.perShare }} changed={changed} reset={() => set(base)} />
      </div>
      <details><summary>가정과 계산 과정 모두 보기</summary>
        <div class="scroll" tabIndex={0} role="region" aria-label="시나리오별 가정 표"><table><thead><tr><th scope="col">가정</th>{S.map(([, l]) => <th scope="col" class="num">{l}</th>)}</tr></thead><tbody>
          {([['1~5년차 매출 성장률', (x) => pct(x.g1)], ['현재 영업이익률', (x) => pct(x.m0)], ['5년 뒤 영업이익률', (x) => pct(x.m1)], ['할인율', (x) => pct(x.wacc, 2)], ['영구 성장률', (x) => pct(x.gT)], ['새 투자의 수익률', (x) => pct(x.ronic)], ['영구 구간 투자 수익률', (x) => pct(x.ronicT)], ['세율', (x) => pct(x.tax)], ['기준 매출', (x) => big(x.rev)], ['순차입금', (x) => big(x.netDebt)], ['비지배지분·우선주', (x) => big(x.minority)], ['주식 수', (x) => `${(x.shares / 1e8).toFixed(2)}억 주`]] as [string, (x: DcfInput) => string][])
            .map(([l, f]) => <tr><th scope="row">{l}</th>{sc.map((x) => <td class="num">{f(x)}</td>)}</tr>)}
        </tbody></table></div>
        <div class="scroll" tabIndex={0} role="region" aria-label="기본 시나리오 연도별 계산 표"><table><thead><tr><th scope="col">기본</th><th scope="col">성장률</th><th scope="col">매출</th><th scope="col">세후영업이익</th><th scope="col">재투자</th><th scope="col">잉여현금</th><th scope="col">현재가치</th></tr></thead><tbody>
          {y.map((r) => <tr><th scope="row">{r.y}년차</th><td class="num">{pct(r.g)}</td><td class="num">{big(r.rev)}</td><td class="num">{big(r.nopat)}</td><td class="num">{big(r.reinvest)}</td><td class="num">{big(r.fcff)}</td><td class="num">{big(r.pv)}</td></tr>)}
        </tbody></table></div>
        <p>10년 현재가치 {big(out.base.pvExplicit)} + 이후 가치 {big(out.base.pvTerminal)}({pct(out.base.pvTerminal / out.base.ev, 0)}) − 순차입금 {big(i.netDebt)} − 비지배지분·우선주 {big(i.minority)} = 주주 가치 {big(out.base.equity)}.</p>
        <p>비관은 성장률을 35%(최소 2%p) 낮추고 이익률 ×0.85, 할인율 +0.75%p, 영구 성장률 −0.5%p입니다. 낙관은 성장률을 25%(최소 2%p) 높이고 이익률 ×1.1, 할인율 −0.75%p, 영구 성장률 +0.5%p입니다.</p>
      </details>
      <AsOf>금리와 주가 {date(d.dates.price)}, 손익 {date(d.dates.fin)}, 재무상태 {date(d.dates.bs)} 기준</AsOf>
    </section>
  );
}

function Fin({ d, base }: { d: Detail; base: FinInput }) {
  const [i, set] = useState(base), changed = (['roe', 'ke', 'g'] as const).some((k) => Math.abs(i[k] - base[k]) > 1e-9);
  const fair = { bear: finValue(finScenario(i, 'bear')), base: finValue(i), bull: finValue(finScenario(i, 'bull')) };
  return (
    <section class="lab">
      <header class="sec-head"><h2>가정을 바꿔 보기</h2></header>
      <p class="say">은행과 보험은 빚이 영업 재료라 DCF 대신 적정 PBR로 계산합니다. 지금 PBR은 {times(d.pbr, 2)}, 이 가정의 적정 PBR은 {has(fairPbr(i)) && fairPbr(i) > 0 ? times(fairPbr(i), 2) : '0배 이하'}입니다.</p>
      <div class="lab-grid">
        <div class="sliders">
          <Slider label="지속 가능한 ROE" hint="여러 해 ROE의 중앙값, 30%까지만 인정." v={i.roe} base={base.roe} min={0.02} max={0.35} step={0.005} onInput={(roe) => set({ ...i, roe })} />
          <Slider label="자기자본비용" hint={`무위험 ${pct(d.capm.rf, 2)} + 베타 ${d.capm.beta?.toFixed(2) ?? '1.00'} × 위험 프리미엄 ${pct(d.capm.erp)}${d.capm.country ? ` + 신흥국 ${pct(d.capm.country)}` : ''}.`} v={i.ke} base={base.ke} min={0.06} max={0.16} step={0.0025} onInput={(ke) => set({ ...i, ke })} />
          <Slider label="장기 성장률" hint="자기자본이 오래 늘어나는 속도." v={i.g} base={base.g} min={0} max={0.045} step={0.0025} onInput={(g) => set({ ...i, g })} />
        </div>
        <Result d={d} fair={fair} changed={changed} reset={() => set(base)} />
      </div>
      <details><summary>계산 과정 보기</summary><p>적정 PBR = (ROE − 성장률) ÷ (자기자본비용 − 성장률) = ({pct(i.roe)} − {pct(i.g)}) ÷ ({pct(i.ke, 2)} − {pct(i.g)}) = {fairPbr(i).toFixed(2)}배. 주당 순자산 {money(i.bvps)}를 곱합니다.</p><p>비관은 ROE ×0.85와 자기자본비용 +0.75%p, 낙관은 ROE ×1.1과 −0.75%p입니다.</p></details>
      <AsOf>금리와 주가 {date(d.dates.price)}, 자기자본 {date(d.dates.bs)} 기준</AsOf>
    </section>
  );
}
