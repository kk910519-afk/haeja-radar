/** PWA 설치 조건과 오프라인 재실행 점검. 사용: node scripts/pwa-check.mjs [주소] [캡처 폴더] */
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
const [url = 'http://localhost:4173/', dir = 'shots/pwa'] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const profile = mkdtempSync(join(tmpdir(), 'hr-pwa-')), opt = { channel: 'chrome', viewport: { width: 390, height: 844 }, locale: 'ko-KR' };
let ctx = await chromium.launchPersistentContext(profile, opt), p = await ctx.newPage(), bad = 0;
const say = (ok, m) => { console.log(ok ? '통과' : '실패', m); if (!ok) bad++; };
await p.goto(url, { waitUntil: 'networkidle' });
await p.evaluate(() => Promise.race([navigator.serviceWorker.ready.then(() => 1), new Promise((_, no) => setTimeout(() => no(new Error('서비스워커가 20초 안에 설치되지 않음')), 20000))]));
await p.waitForFunction(() => !!navigator.serviceWorker.controller, null, { timeout: 20000 });
const cdp = await ctx.newCDPSession(p);
const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
say(installabilityErrors.length === 0, `설치 조건 오류 ${installabilityErrors.length}건 ${JSON.stringify(installabilityErrors)}`);
const man = await cdp.send('Page.getAppManifest'), m = JSON.parse(man.data);
say(man.errors.length === 0, `매니페스트 오류 ${man.errors.length}건: ${m.name}, ${m.display}, 아이콘 ${m.icons.map((i) => `${i.sizes} ${i.purpose}`).join(' / ')}`);
say(await p.locator('meta[name=robots][content*=noindex]').count() === 1, 'noindex 메타 태그');
await p.waitForTimeout(9000); // 상위 10개 상세 자동 저장
const saved = await p.evaluate(async () => (await (await caches.open('hr-data')).keys()).length);
say(saved >= 15, `기기에 저장된 자료 ${saved}개`);
await ctx.close();
// 브라우저를 완전히 껐다가 네트워크 없이 다시 연다
ctx = await chromium.launchPersistentContext(profile, { ...opt, offline: true }); p = await ctx.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
await p.goto(url, { waitUntil: 'load' }); await p.waitForSelector('.top .row');
say(await p.locator('.top .row').count() === 10, `오프라인 재실행: 상위 ${await p.locator('.top .row').count()}종목 표시, 안내 "${(await p.locator('.notice').textContent()).trim()}"`);
await p.screenshot({ path: `${dir}/offline-home.png` });
await p.locator('.top .row').first().click(); await p.waitForSelector('.stock h1'); await p.waitForSelector('.chart svg');
say(true, `오프라인 상세: ${await p.locator('.stock h1').textContent()}, 차트 ${await p.locator('.chart svg').count()}개`);
await p.screenshot({ path: `${dir}/offline-stock.png` });
await p.evaluate(() => { location.hash = '#/watch'; }); await p.waitForSelector('.watch h1');
say(errs.length === 0, `오프라인 관심종목 열림, 스크립트 오류 ${errs.length}건`);
await ctx.close();
console.log(bad ? `문제 ${bad}건` : 'PWA 점검 모두 통과'); process.exitCode = bad ? 1 : 0;
