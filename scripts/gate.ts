/** 품질 관문: 새 데이터가 이상하면 실패시켜 이전 데이터를 지킨다. 사용: node scripts/gate.ts [새 폴더] [이전 폴더] */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
const [cur = 'public/data', prev] = process.argv.slice(2);
const read = (d: string, n: string) => JSON.parse(readFileSync(join(d, n), 'utf8'));
const home = read(cur, 'home.json'), q = read(cur, 'quality.json'), idx = read(cur, 'index.json'), bad: string[] = [];
if (q.stocks < 400) bad.push(`종목 ${q.stocks}개 (400개 미만)`);
if (q.missRate > 0.1) bad.push(`핵심값 누락률 ${(q.missRate * 100).toFixed(1)}% (10% 초과)`);
if (home.top.length !== 10) bad.push(`상위 종목 ${home.top.length}개`);
if (!(home.krw > 500 && home.krw < 3000)) bad.push(`원/달러 환율 ${home.krw}`);
const age = (Date.now() - Date.parse(home.asOf)) / 864e5;
if (age > 6) bad.push(`가격 기준일이 ${age.toFixed(0)}일 전 (${home.asOf})`);
const fresh = idx.rows.filter((r: any) => r.asOf === home.asOf).length / idx.rows.length;
if (fresh < 0.9) bad.push(`기준일 가격이 있는 종목 ${(fresh * 100).toFixed(0)}%`);
if (prev && existsSync(join(prev, 'index.json'))) {
  const old = new Map(read(prev, 'index.json').rows.map((r: any) => [r.t, r]));
  const jump = idx.rows.filter((r: any) => { const o: any = old.get(r.t); return o && Math.abs(r.price / o.price - 1) > 0.5; });
  if (jump.length > 10) bad.push(`하루 새 50% 넘게 바뀐 종목 ${jump.length}개`);
  if (home.asOf < read(prev, 'home.json').asOf) bad.push('기준일이 이전 데이터보다 과거');
}
if (bad.length) { console.error('관문 실패:\n- ' + bad.join('\n- ')); process.exit(1); }
console.log(`관문 통과: ${q.stocks}종목, 누락률 ${(q.missRate * 100).toFixed(2)}%, 기준일 ${home.asOf}, 기준일 가격 ${(fresh * 100).toFixed(1)}%`);
