/** 수치에서 "살 이유 / 말아야 할 이유 / 생각을 바꿀 신호"를 세 개씩 고른다. 지시가 아니라 근거의 나열이다. */
import { ok, type N } from './stats.ts';

export interface Reason { title: string; body: string }
export interface ReasonInput {
  fin: boolean; disc: N; required: number; unc: string; moat: string;
  roic: N; hurdle: number; roicYears: [number, number] | null; margin: N; marginMed: N; marginMin: N; marginCv: N;
  revCagr: N; profitCagr: N; consensus: N; implied: N; g1: N;
  netDebtEbitda: N; coverage: N; fcfPositive: N; fcfYield: N; netCash: boolean; equityAssets: N;
  perPct: N; per: N; perMed: N; vol: N; bear: N; base: N; price: number; drawdown: N;
  nextEarnings: string | null; reit: boolean; captive: boolean; pbr: N; fairPbr: N; loss: boolean;
}
const p = (v: number, d = 0) => `${(v * 100).toFixed(d).replace('-', '−')}%`;
const usd = (v: number) => `$${v >= 1000 ? Math.round(v).toLocaleString('en-US') : v.toFixed(v >= 100 ? 0 : 2)}`;
type C = [number, string, string];
const top3 = (c: C[]): Reason[] => c.sort((a, b) => b[0] - a[0]).slice(0, 3).map(([, title, body]) => ({ title, body }));

export function reasons(i: ReasonInput): { pro: Reason[]; con: Reason[]; watch: Reason[] } {
  const pro: C[] = [], con: C[] = [], watch: C[] = [];
  const hurdleName = i.fin ? '자기자본비용' : '자본비용', ret = i.fin ? 'ROE' : 'ROIC';

  if (ok(i.disc)) {
    if (i.disc >= i.required) pro.push([100 + i.disc * 50, '안전마진이 충분한 편', `기본 적정가치보다 ${p(i.disc)} 낮습니다. 불확실성 ‘${i.unc}’ 종목에 요구하는 ${p(i.required)}를 넘습니다.`]);
    else if (i.disc > 0.05) pro.push([60 + i.disc * 50, '적정가치보다 낮은 주가', `기본 적정가치보다 ${p(i.disc)} 낮습니다. 다만 요구 안전마진 ${p(i.required)}에는 못 미칩니다.`]);
    if (i.disc < 0) con.push([80 + Math.min(-i.disc, 2) * 40, '적정가치보다 비싼 주가', `기본 적정가치보다 ${p(-i.disc)} 높은 가격입니다. 기대가 이미 주가에 들어 있습니다.`]);
    else if (i.disc < i.required) con.push([62, '안전마진 부족', `할인율 ${p(i.disc)}는 불확실성 ‘${i.unc}’ 종목에 요구하는 ${p(i.required)}보다 작습니다.`]);
  } else con.push([95, '적정가치 확인 불가', '공개된 수치만으로는 이 모형의 적정가치를 계산할 수 없습니다.']);
  if (ok(i.bear) && i.price < i.bear) pro.push([98, '비관 시나리오보다 낮은 주가', `성장과 이익률을 낮춰 잡은 비관 적정가치 ${usd(i.bear)}보다도 낮습니다.`]);
  if (ok(i.bear) && ok(i.disc) && i.disc > 0 && i.price > i.bear) con.push([50 + (1 - i.bear / i.price) * 60, '비관 시나리오의 하락 폭', `가정이 빗나가면 적정가치는 ${usd(i.bear)}, 현재가보다 ${p(1 - i.bear / i.price)} 아래입니다.`]);

  if (ok(i.roic)) {
    const [a, n] = i.roicYears ?? [0, 0], gap = i.roic - i.hurdle;
    if (gap > 0 && a === n) pro.push([70 + Math.min(gap, 0.3) * 100, '꾸준히 남는 장사', `${ret}가 최근 ${n}개 연도 모두 ${hurdleName} ${p(i.hurdle, 1)}를 넘었습니다. 중앙값은 ${p(i.roic)}입니다.`]);
    else if (gap > 0) pro.push([45 + Math.min(gap, 0.3) * 60, `${hurdleName}을 넘는 수익성`, `${ret} 중앙값 ${p(i.roic, 1)}로 ${hurdleName} ${p(i.hurdle, 1)}를 웃돕니다. ${n}년 중 ${a}년이 그랬습니다.`]);
    else con.push([66 + Math.min(-gap, 0.2) * 80, '해자를 확인하기 어려움', `${ret} 중앙값 ${p(i.roic, 1)}가 ${hurdleName} ${p(i.hurdle, 1)}에 못 미칩니다. 성장해도 가치가 잘 쌓이지 않는 구조입니다.`]);
  }
  if (ok(i.marginCv) && ok(i.marginMed) && i.marginMed > 0) {
    if (i.marginCv <= 0.12) pro.push([52 + i.marginMed * 40, '흔들림이 적은 이익률', `영업이익률 중앙값 ${p(i.marginMed)}, 해마다의 흔들림은 평균의 ${p(i.marginCv)}에 그칩니다.`]);
    else if (i.marginCv >= 0.35) con.push([58 + Math.min(i.marginCv, 1) * 20, '출렁이는 이익률', `영업이익률의 흔들림이 평균의 ${p(i.marginCv)}입니다. 한 해 실적만으로 판단하기 어렵습니다.`]);
  }
  if (ok(i.margin) && ok(i.marginMed) && i.marginMed > 0 && i.margin > i.marginMed * 1.35) con.push([64, '평소보다 높은 이익률', `최근 영업이익률 ${p(i.margin)}는 중앙값 ${p(i.marginMed)}를 크게 웃돕니다. 되돌아가면 적정가치도 낮아집니다.`]);
  if (ok(i.revCagr)) {
    if (i.revCagr >= 0.08) pro.push([48 + Math.min(i.revCagr, 0.4) * 90, '빠른 매출 성장', `최근 매출이 연평균 ${p(i.revCagr, 1)} 늘었습니다.${ok(i.consensus) ? ` 증권사들은 앞으로 2년 평균 ${p(i.consensus, 1)}를 예상합니다.` : ''}`]);
    else if (i.revCagr < 0.02) con.push([60 + Math.min(0.02 - i.revCagr, 0.2) * 100, '멈춘 외형 성장', `최근 매출의 연평균 성장률이 ${p(i.revCagr, 1)}입니다.`]);
    else con.push([30, '느린 외형 성장', `최근 매출의 연평균 성장률은 ${p(i.revCagr, 1)}로 물가 상승을 조금 웃도는 수준입니다.`]);
  }
  if (ok(i.profitCagr) && i.profitCagr < -0.03) con.push([57 + Math.min(-i.profitCagr, 0.4) * 40, '줄어드는 이익', `${i.fin ? '순이익' : '영업이익'}이 최근 연평균 ${p(-i.profitCagr, 1)} 줄었습니다.`]);
  if (ok(i.implied) && ok(i.g1)) {
    if (i.implied > i.g1 + 0.02) con.push([68 + Math.min(i.implied - i.g1, 0.3) * 60, '높은 기대가 담긴 주가', `현재가가 맞으려면 5년간 매출이 연 ${p(i.implied, 1)} 늘어야 합니다. 기본 가정은 ${p(i.g1, 1)}입니다.`]);
    else if (i.implied < i.g1 - 0.02) pro.push([66 + Math.min(i.g1 - i.implied, 0.3) * 60, '낮은 기대가 담긴 주가', `현재가는 5년간 매출 성장률 연 ${p(i.implied, 1)}만 가정해도 설명됩니다. 기본 가정은 ${p(i.g1, 1)}입니다.`]);
  }
  if (!i.fin) {
    if (i.netCash) pro.push([50, '빚보다 많은 현금', '현금과 금융투자자산이 총차입금보다 많습니다.']);
    else if (ok(i.netDebtEbitda) && i.netDebtEbitda >= 3) con.push([56 + Math.min(i.netDebtEbitda, 8) * 3, '무거운 빚', `순차입금이 EBITDA의 ${i.netDebtEbitda.toFixed(1)}배입니다.`]);
    else if (ok(i.netDebtEbitda) && i.netDebtEbitda < 1.5) pro.push([36, '가벼운 빚', `순차입금이 EBITDA의 ${i.netDebtEbitda.toFixed(1)}배입니다.`]);
    if (ok(i.coverage) && i.coverage < 3) con.push([61, '빠듯한 이자 부담', `영업이익이 이자비용의 ${i.coverage.toFixed(1)}배입니다.`]);
    if (ok(i.fcfPositive) && i.fcfPositive < 1) con.push([59, '끊긴 현금흐름', `최근 연도 가운데 ${p(1 - i.fcfPositive)}는 잉여현금흐름이 적자였습니다.`]);
    if (ok(i.fcfYield) && i.fcfYield >= 0.05) pro.push([54 + Math.min(i.fcfYield, 0.15) * 100, '두둑한 잉여현금', `최근 연도 잉여현금흐름이 시가총액의 ${p(i.fcfYield, 1)}입니다.`]);
    else if (ok(i.fcfYield) && i.fcfYield < 0.02) con.push([44, '얇은 잉여현금', `최근 연도 잉여현금흐름이 시가총액의 ${p(i.fcfYield, 1)}에 그칩니다.`]);
  } else {
    if (ok(i.pbr) && ok(i.fairPbr)) (i.pbr < i.fairPbr ? pro : con).push([51, i.pbr < i.fairPbr ? 'ROE에 비해 낮은 PBR' : 'ROE에 비해 높은 PBR', `PBR ${i.pbr.toFixed(2)}배, ROE로 계산한 적정 PBR은 ${i.fairPbr.toFixed(2)}배입니다.`]);
    if (ok(i.equityAssets)) (i.equityAssets >= 0.1 ? pro : con).push([i.equityAssets >= 0.1 ? 42 : 46, i.equityAssets >= 0.1 ? '두꺼운 자기자본' : '큰 레버리지', `자기자본이 총자산의 ${p(i.equityAssets, 1)}입니다.`]);
  }
  if (ok(i.perPct) && ok(i.per) && ok(i.perMed)) {
    if (i.perPct <= 0.25) pro.push([63 - i.perPct * 40, '과거보다 낮은 PER', `PER ${i.per.toFixed(1)}배는 최근 5년 가운데 하위 ${p(Math.max(i.perPct, 0.01))}입니다. 중앙값은 ${i.perMed.toFixed(1)}배입니다.`]);
    else if (i.perPct >= 0.75) con.push([53 + i.perPct * 10, '과거보다 높은 PER', `PER ${i.per.toFixed(1)}배는 최근 5년 가운데 상위 ${p(Math.max(1 - i.perPct, 0.01))}입니다. 중앙값은 ${i.perMed.toFixed(1)}배입니다.`]);
  }
  if (ok(i.vol) && i.vol >= 0.4) con.push([49 + i.vol * 20, '큰 주가 변동', `최근 1년 주가 변동성이 연 ${p(i.vol)}입니다. 같은 할인율이라도 덜 믿을 만합니다.`]);
  if (ok(i.vol) && i.vol < 0.24) pro.push([33, '잔잔한 주가', `최근 1년 주가 변동성이 연 ${p(i.vol)}로 낮은 편입니다.`]);
  if (ok(i.drawdown) && i.drawdown <= -0.3) pro.push([22, '크게 식은 기대', `5년 고점보다 ${p(-i.drawdown)} 낮은 가격입니다.`]);
  if (ok(i.drawdown) && i.drawdown <= -0.4) con.push([48 - i.drawdown * 20, '이미 크게 떨어진 주가', `5년 고점보다 ${p(-i.drawdown)} 낮습니다. 시장이 반영한 나쁜 소식을 찾지 못했다면 싼 이유를 모르는 것입니다.`]);
  if (i.loss) con.push([90, '영업적자', '최근 12개월 영업손실 상태라 이익 기반 가치를 계산할 근거가 약합니다.']);
  if (i.reit) con.push([55, '모형과 맞지 않는 업종', '리츠는 감가상각이 실제보다 크게 잡혀 이 DCF가 가치를 낮게 볼 수 있습니다.']);
  if (i.captive) con.push([54, '할부금융 부채가 섞인 수치', '금융 자회사의 부채가 순차입금에 포함돼 적정가치가 낮게 나올 수 있습니다.']);

  // 어느 쪽이든 세 개가 안 되면 덜 뚜렷한 사실로 채운다(수치는 모두 실제 값)
  if (pro.length < 3 && ok(i.coverage) && i.coverage >= 3) pro.push([20, '감당할 만한 이자', `영업이익이 이자비용의 ${i.coverage.toFixed(1)}배입니다.`]);
  if (pro.length < 3 && ok(i.consensus) && i.consensus > 0) pro.push([19, '성장 예상', `증권사들은 앞으로 2년 매출이 평균 ${p(i.consensus, 1)} 늘 것으로 봅니다.`]);
  if (pro.length < 3 && ok(i.fcfPositive) && i.fcfPositive === 1) pro.push([18, '이어진 현금 창출', '집계된 모든 연도에 잉여현금흐름이 흑자였습니다.']);
  if (pro.length < 3 && ok(i.revCagr) && i.revCagr > 0) pro.push([17, '늘어난 매출', `최근 매출이 연평균 ${p(i.revCagr, 1)} 늘었습니다.`]);
  if (pro.length < 3 && ok(i.marginMed) && i.marginMed > 0) pro.push([16, '영업흑자 구조', `영업이익률 중앙값이 ${p(i.marginMed, 1)}입니다.`]);
  if (con.length < 3 && ok(i.vol) && i.vol < 0.4) con.push([15, '남아 있는 가격 위험', `최근 1년 주가 변동성은 연 ${p(i.vol)}입니다.`]);
  if (con.length < 3 && ok(i.consensus)) con.push([14, '예상치에 기댄 성장', `증권사들은 매출이 연 ${p(i.consensus, 1)} 는다고 보지만 예상은 자주 빗나갑니다.`]);
  if (con.length < 3 && ok(i.per)) con.push([13, '이익에 기대는 가격', `현재 PER은 ${i.per.toFixed(1)}배입니다. 이익이 줄면 주가 부담이 커집니다.`]);
  while (pro.length < 3) pro.push([1, '확인된 근거 부족', '공개된 수치에서 이 항목을 뒷받침할 근거를 더 찾지 못했습니다.']);
  while (con.length < 3) con.push([1, '확인된 근거 부족', '공개된 수치에서 이 항목을 뒷받침할 근거를 더 찾지 못했습니다.']);

  if (!i.fin && ok(i.marginMin) && ok(i.marginMed) && i.marginMed > 0) watch.push([80, '이익률이 무너질 때', `영업이익률이 최근 몇 년의 최저치 ${p(i.marginMin, 1)} 아래로 내려가면 해자 판단을 다시 해야 합니다.`]);
  if (i.fin && ok(i.roic)) watch.push([80, 'ROE가 자본비용 아래로 갈 때', `ROE가 ${p(i.hurdle, 1)}를 밑돌면 적정 PBR이 1배 아래로 내려갑니다.`]);
  if (ok(i.implied) && i.implied > 0) watch.push([75, '성장이 기대를 밑돌 때', `매출 성장률이 주가에 담긴 연 ${p(i.implied, 1)}보다 낮은 분기가 이어지는지 봅니다.`]);
  else if (ok(i.g1)) watch.push([70, '성장이 가정을 벗어날 때', `기본 가정은 5년간 연 ${p(i.g1, 1)}입니다. 실제 매출이 두 분기 연속 이보다 낮은지 봅니다.`]);
  if (ok(i.bear) && i.bear > 0 && ok(i.base) && i.price > i.bear) watch.push([60, '주가가 비관 구간에 들어설 때', `${usd(i.bear)} 아래에서는 나쁜 가정으로도 가격이 설명됩니다. 그때 사업이 그대로인지 확인합니다.`]);
  else if (ok(i.base)) watch.push([60, '주가가 적정가치에 닿을 때', `${usd(i.base)}를 넘으면 지금의 할인은 사라집니다.`]);
  if (!i.fin && ok(i.netDebtEbitda) && i.netDebtEbitda > 0.5) watch.push([50, '빚이 이익보다 빨리 늘 때', `순차입금 ÷ EBITDA가 지금의 ${i.netDebtEbitda.toFixed(1)}배에서 ${Math.max(i.netDebtEbitda * 1.4, 3).toFixed(1)}배를 넘는지 봅니다.`]);
  if (i.fin && ok(i.equityAssets)) watch.push([55, '자본이 얇아질 때', `자기자본 비율이 지금의 ${p(i.equityAssets, 1)}에서 ${p(i.equityAssets * 0.85, 1)} 아래로 줄어드는지 봅니다.`]);
  if (i.nextEarnings) watch.push([58, '다음 실적 발표', `${i.nextEarnings} 예정입니다. 매출과 이익률이 위 기준을 지키는지 확인할 첫 기회입니다.`]);
  if (watch.length < 3) watch.push([20, '현금흐름이 돌아설 때', '잉여현금흐름의 부호가 바뀌는지, 두 해 이상 이어지는지 봅니다.']);
  if (watch.length < 3) watch.push([19, '예상치가 바뀔 때', '증권사 매출 예상이 연속으로 낮아지는지 봅니다.']);
  if (watch.length < 3) watch.push([18, '공시가 채워질 때', '지금 확인 불가인 항목이 다음 공시에서 채워지는지 봅니다.']);
  return { pro: top3(pro), con: top3(con), watch: top3(watch) };
}
