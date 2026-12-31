/** 갱신 결과를 화면에 알린다. 사용: node scripts/status.ts ok|fail [이유] [폴더] */
import { readFileSync, writeFileSync } from 'node:fs';
const [state, message = '', dir = 'public/data'] = process.argv.slice(2);
const home = JSON.parse(readFileSync(`${dir}/home.json`, 'utf8'));
writeFileSync(`${dir}/status.json`, JSON.stringify({ ok: state === 'ok', asOf: home.asOf, attempted: new Date().toISOString(), message: state === 'ok' ? '' : message }));
console.log(`상태 기록: ${state}, 기준일 ${home.asOf} ${message}`);
