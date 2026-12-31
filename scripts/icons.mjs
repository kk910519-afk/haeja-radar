import sharp from 'sharp';
import { writeFileSync } from 'node:fs';
// 해자(고리)와 성(네모). 고리의 끊긴 자리는 다리
const art = (pad, r) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" rx="${r}" fill="#12302d"/><g transform="translate(256 256) scale(${pad})"><circle r="158" fill="none" stroke="#3fb3a4" stroke-width="46" stroke-dasharray="860 132.7" transform="rotate(115)"/><rect x="-62" y="-62" width="124" height="124" rx="10" fill="#f3f5f1"/><rect x="-20" y="62" width="40" height="126" fill="#f3f5f1"/></g></svg>`;
writeFileSync('public/icons/icon.svg', art(1, 112));
for (const [f, s, pad, r] of [['icon-192', 192, 1, 112], ['icon-512', 512, 1, 112], ['maskable-512', 512, 0.8, 0], ['apple-180', 180, 0.92, 0]]) await sharp(Buffer.from(art(pad, r))).resize(s, s).png({ compressionLevel: 9 }).toFile(`public/icons/${f}.png`);
