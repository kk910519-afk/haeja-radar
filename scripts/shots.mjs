/** 화면 점검: 네 화면을 폭·밝기별로 찍고 가로 넘침, 글자 잘림, 겹침, 콘솔 오류를 센다 */
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
const [dir = 'shots', base = 'http://localhost:4173/'] = process.argv.slice(2);
mkdirSync(dir, { recursive: true });
const PAGES = [['1-discover', '#/'], ['2-stock', '#/s/ADBE'], ['2b-bank', '#/s/JPM'], ['3-compare', '#/compare'], ['4-watch', '#/watch']];
if (process.env.EXTRA) PAGES.splice(0, PAGES.length, ['1-discover', '#/'], ['5-nofair', '#/s/BA'], ['6-extreme', '#/s/TSLA'], ['7-new', '#/s/ANT'], ['8-adr', '#/s/TSM'], ['2b-bank', '#/s/GL']);
const VIEWS = process.env.EXTRA ? [['320', { width: 320, height: 640 }, true], ['768', { width: 768, height: 1024 }, true], ['1440', { width: 1440, height: 900 }, false]] : [['390', { width: 390, height: 844 }, true], ['1440', { width: 1440, height: 900 }, false]];
const seed = (KRW) => {
  if (!location.protocol.startsWith('http')) return;
  if (KRW) localStorage.setItem('hr.currency', '"KRW"');
  localStorage.setItem('hr.compare', JSON.stringify(['MSFT', 'GOOGL', 'NVO', 'JPM']));
  localStorage.setItem('hr.mine', JSON.stringify({
    ADBE: { verdict: '관심', memo: '생성형 AI 경쟁이 이익률을 깎는지 다음 분기 확인', target: 210, seen: { date: '2026-12-15', price: 193.4, fair: 330, score: 85.1, at: '2026-12-16' } },
    NVO: { verdict: '관심', target: 35, seen: { date: '2026-12-22', price: 41.2, fair: 93.4, score: 87.3, at: '2026-12-23' } }, TSM: { verdict: '관심', seen: { date: '2026-12-01', price: 330, fair: 400, score: 78, at: '2026-12-01' } }, KO: { verdict: '보류' },
  }));
};
const audit = () => {
  const out = [], W = document.documentElement.clientWidth;
  if (document.documentElement.scrollWidth > W) out.push(`가로 넘침 ${document.documentElement.scrollWidth}>${W}`);
  const vis = (e) => { const r = e.getBoundingClientRect(); return e.checkVisibility({ visibilityProperty: true }) && r.width > 0 && r.height > 0; }; // 접힌 details 안쪽은 보이지 않으므로 뺀다
  const leaf = [...document.querySelectorAll('main *, header *, footer *')].filter((e) => vis(e) && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && !e.closest('.scroll, .skip, noscript, option, select'));
  const box = leaf.map((e) => { const g = document.createRange(); g.selectNodeContents(e); const r = g.getBoundingClientRect(), c = r.height * 0.18; return [e, { left: r.left, right: r.right, top: r.top + c, bottom: r.bottom - c }]; }); // 글꼴의 위아래 여백은 글자가 아니다
  for (const [e, r] of box) {
    if (r.left < -1 || r.right > W + 1) out.push(`화면 밖 글자 "${e.textContent.trim().slice(0, 24)}"`);
    if (e.scrollWidth > e.clientWidth + 2 && getComputedStyle(e).overflowX !== 'visible' && e.clientWidth) out.push(`잘린 글자 "${e.textContent.trim().slice(0, 24)}"`);
  }
  for (let a = 0; a < box.length; a++) for (let b = a + 1; b < box.length; b++) {
    const [e, r] = box[a], [f, s] = box[b];
    if (e.contains(f) || f.contains(e) || e.closest('.bar') || f.closest('.bar')) continue;
    const w = Math.min(r.right, s.right) - Math.max(r.left, s.left), h = Math.min(r.bottom, s.bottom) - Math.max(r.top, s.top);
    if (w > 3 && h > 2 && e.getClientRects().length === 1 && f.getClientRects().length === 1) out.push(`겹침 "${e.textContent.trim().slice(0, 18)}" / "${f.textContent.trim().slice(0, 18)}"`);
  }
  return [...new Set(out)];
};
const br = await chromium.launch({ channel: 'chrome' }); let bad = 0, count = 0;
for (const [vn, viewport, mobile] of VIEWS) for (const scheme of ['light', 'dark']) {
  const ctx = await br.newContext({ viewport, colorScheme: scheme, deviceScaleFactor: mobile ? 2 : 1, isMobile: mobile, hasTouch: mobile, serviceWorkers: 'allow', locale: 'ko-KR' });
  await ctx.addInitScript(seed, !!process.env.EXTRA);
  const p = await ctx.newPage(), errs = [];
  p.on('console', (m) => ['error', 'warning'].includes(m.type()) && errs.push(m.text())); p.on('pageerror', (e) => errs.push(String(e))); p.on('requestfailed', (r) => errs.push('요청 실패 ' + r.url())); p.on('response', (r) => r.status() >= 400 && errs.push(`${r.status()} ${r.url()}`));
  for (const [name, hash] of PAGES) {
    await p.goto('about:blank'); await p.goto(base + hash, { waitUntil: 'networkidle' }); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(700);
    const a = await p.evaluate(audit); count++;
    await p.screenshot({ path: `${dir}/${name}-${vn}-${scheme}.png` });
    await p.screenshot({ path: `${dir}/${name}-${vn}-${scheme}-full.png`, fullPage: true });
    bad += a.length + errs.length;
    console.log(`${name.padEnd(11)} ${vn.padEnd(5)} ${scheme.padEnd(6)} 넘침·잘림·겹침 ${a.length}, 콘솔·요청 오류 ${errs.length}${a.length ? '\n   ' + a.slice(0, 8).join('\n   ') : ''}${errs.length ? '\n   ' + errs.splice(0).slice(0, 5).join('\n   ') : ''}`);
  }
  await ctx.close();
}
await br.close();
console.log(`화면 ${count}장, 문제 ${bad}건`);
process.exitCode = bad ? 1 : 0;
