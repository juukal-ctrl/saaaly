// tools/mock.mjs: palauttaa esimerkkidatan annetulle osoitteelle (e2e-testien verkkokutsujen korvaaja).
// Käyttö: node tools/mock.mjs <osoite> [skenaario] [nowMs]
// Tulos: { status, type, body } tekstille tai { status, type, b64 } kuville (esimerkkitilan tutkakuvat PNG:nä).
import { makeDemoFetch } from '../js/demo.js';

const [url, scenario = 'mixed', now] = process.argv.slice(2);
const res = await makeDemoFetch({ scenario, nowMs: now ? Number(now) : undefined })(url);
const type = res.headers.get('content-type') || 'application/json';
const out = { status: res.status, type };
if (type.startsWith('image/')) out.b64 = Buffer.from(await res.arrayBuffer()).toString('base64');
else out.body = await res.text();
process.stdout.write(JSON.stringify(out));
