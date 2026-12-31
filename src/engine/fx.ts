/** 원화 수익률 = 주가 효과 + 환율 효과(정확히 합산된다)
 *  주가 효과: 환율이 그대로였을 때의 수익률
 *  환율 효과: 오른(내린) 뒤의 주식 가치에 환율 변화가 더한 몫 */
export function fxSplit(p0: number, p1: number, fx0: number, fx1: number) {
  const usd = p1 / p0 - 1, fx = fx1 / fx0 - 1;
  return { usd, fx, price: usd, currency: (1 + usd) * fx, krw: (p1 * fx1) / (p0 * fx0) - 1 };
}
