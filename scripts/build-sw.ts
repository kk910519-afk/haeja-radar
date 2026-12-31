/** dist/ 의 실제 파일 목록으로 서비스워커를 완성한다 */
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
const files = walk('dist').map((p) => relative('dist', p).replaceAll('\\', '/')).filter((p) => !p.startsWith('data/') && p !== 'sw.js' && !p.startsWith('shots/') && p !== '.nojekyll' && !p.endsWith('.txt'));
const h = createHash('sha256');
for (const f of files) h.update(f).update(readFileSync(join('dist', f)));
const v = h.digest('hex').slice(0, 10);
const code = readFileSync('src/sw.js', 'utf8').replaceAll('__VERSION__', v).replaceAll('__SHELL__', JSON.stringify(['./', ...files.map((f) => './' + f)]));
if (/__[A-Z]+__/.test(code)) throw new Error('서비스워커에 채워지지 않은 자리가 남음');
new Function(code); // 문법 오류가 있으면 빌드를 멈춘다
writeFileSync('dist/sw.js', code);
writeFileSync('dist/.nojekyll', '');
console.log(`서비스워커 ${v}: 앱 파일 ${files.length}개를 오프라인용으로 등록`);
