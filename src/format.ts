import { currency, krw } from './state.ts';

export const NA = '확인 불가';
const minus = (s: string) => s.replace('-', '−');
export const has = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** 주가. cur 를 주지 않으면 화면의 통화 설정을 따른다 */
export function money(v: number | null | undefined, cur = currency.value, fx = krw.value): string {
  if (!has(v)) return NA;
  if (cur === 'KRW') return `₩${Math.round(v * fx).toLocaleString('ko-KR')}`;
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
export function axisMoney(v: number, cur = currency.value): string {
  if (cur === 'KRW') return v >= 1e4 ? `${(v / 1e4).toLocaleString('ko-KR', { maximumFractionDigits: v < 1e5 ? 1 : 0 })}만` : Math.round(v).toLocaleString('ko-KR');
  return `$${v.toLocaleString('en-US', { maximumFractionDigits: v < 10 ? 1 : 0 })}`;
}
/** 시가총액·매출처럼 큰 금액 */
export function big(v: number | null | undefined, cur = currency.value, fx = krw.value): string {
  if (!has(v)) return NA;
  const x = cur === 'KRW' ? v * fx : v, a = Math.abs(x), unit = cur === 'KRW' ? '원' : '달러';
  const f = (n: number, d: number) => minus(n.toLocaleString('ko-KR', { minimumFractionDigits: d, maximumFractionDigits: d }));
  if (a >= 1e12) return `${f(x / 1e12, a >= 1e14 ? 0 : a >= 1e13 ? 1 : 2)}조 ${unit}`;
  return `${f(x / 1e8, a >= 1e9 ? 0 : 1)}억 ${unit}`;
}
export const pct = (v: number | null | undefined, d = 1, sign = false) =>
  has(v) ? minus(`${sign && v > 0 ? '+' : ''}${(v * 100).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })}%`) : NA;
export const times = (v: number | null | undefined, d = 1) => (has(v) ? `${v.toFixed(d)}배` : NA);
export const date = (s: string | null | undefined) => { if (!s) return NA; const [y, m, d] = s.split('-'); return `${y}년 ${+m}월 ${+d}일`; };
export const shortDate = (s: string) => s.replaceAll('-', '.');
export const tone = (v: number | null | undefined) => (!has(v) || Math.abs(v) < 5e-5 ? '' : v > 0 ? 'up' : 'down');

export function gapText(disc: number | null): string {
  if (!has(disc)) return NA;
  if (disc >= 0) return `${Math.round(disc * 100)}% 낮음`;
  return disc > -1 ? `${Math.round(-disc * 100)}% 높음` : `${(1 - disc).toFixed(1)}배`;
}
/** 문장 안에서 쓰는 형태 */
export const gapSentence = (disc: number | null) => (!has(disc) ? `적정가치 ${NA}` : disc > -1 ? `적정가치보다 ${gapText(disc)}` : `적정가치의 ${(1 - disc).toFixed(1)}배`);
export const FLAG: Record<string, string> = {
  extreme: '모형과 시장 가격의 차이가 매우 큽니다. 적정가치는 참고로만 보세요.',
  reit: '리츠는 감가상각 때문에 이 DCF가 가치를 낮게 봅니다.',
  captive: '금융 자회사 부채가 순차입금에 섞여 적정가치가 낮게 나올 수 있습니다.',
  commodity: '원자재 시세에 실적이 좌우돼 최근 이익률을 길게 연장하기 어렵습니다.',
  peak: '최근 이익률이 평소의 1.5배를 넘습니다. 적정가치가 높게 나올 수 있습니다.',
  stale: '이익까지 채워진 분기 자료가 오래됐습니다.',
  short: '연간 재무가 4개 연도에 못 미칩니다.',
  sec: '야후 수치와 SEC 신고 수치가 5% 넘게 다릅니다.',
  beta: '상장 기간이 짧아 베타를 구할 수 없어 1을 썼습니다.',
  tax: '세율을 구할 수 없어 미국 법정세율 21%를 썼습니다.',
  oldPrice: '가격이 최신 거래일보다 오래됐습니다.',
};
