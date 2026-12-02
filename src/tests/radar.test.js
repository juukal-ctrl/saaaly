// Tutkan aikajana ja oma tutkaennuste (js/radar.js): kuvien ajat, lähteen valinta, liikkeen arviointi, siirto eteenpäin,
// himmeneminen, aikajanan rakenne ja tekstit. Laskenta on puhdasta typed array -koodia, joten se testataan ilman selainta.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fmiCovers, radarSource, fmiFrameTimes, probeLatest, wmsTime, frameBox, boxFits, fmiUrl, isImage, kmPerPx, premultiply, unpremultiply, rainField, blockShift, motionVectors, motionField, estimateMotion, nextDisplacement, advect, crispen, buildTimeline, nearestStep, stepLabel, OBS_COUNT, FMI_STEP, FMI_COLORS } from '../js/radar.js';
import { makeView, panView, zoomView } from '../js/geomap.js';

const MIN = 60000;
const HOUR = 3600000;
const TZ = 'Europe/Helsinki';

// ---------- Ajat ja lähde ----------

test('tutka: havaintokuvien ajat 5 minuutin välein, uusin vähintään 5 min vanha', () => {
  const now = Date.parse('2026-10-14T17:04:00Z');
  const t = fmiFrameTimes(now);
  assert.equal(t.length, OBS_COUNT);
  assert.equal(wmsTime(t[t.length - 1]), '2026-10-14T16:55:00Z');
  assert.equal(wmsTime(t[0]), '2026-10-14T14:55:00Z');
  for (let i = 1; i < t.length; i++) assert.equal(t[i] - t[i - 1], FMI_STEP);
  // Tasan rajalla uusin on 5 min sitten; back siirtää sarjaa askelen taaksepäin
  assert.equal(wmsTime(fmiFrameTimes(Date.parse('2026-10-14T17:05:00Z')).at(-1)), '2026-10-14T17:00:00Z');
  assert.equal(wmsTime(fmiFrameTimes(now, { back: 1 }).at(-1)), '2026-10-14T16:50:00Z');
});

test('tutka: ajat ovat UTC:tä, joten kellonsiirto ei sotke sarjaa (teksti on paikallista aikaa)', () => {
  const now = Date.parse('2026-10-25T01:32:00Z'); // syksyn siirto Suomessa klo 04 -> 03 (01.00Z)
  const t = fmiFrameTimes(now);
  for (let i = 1; i < t.length; i++) assert.equal(t[i] - t[i - 1], 5 * MIN);
  assert.equal(stepLabel({ t: Date.parse('2026-10-25T00:55:00Z'), kind: 'obs' }, now, TZ), 'klo 3.55 · havainto');
  assert.equal(stepLabel({ t: Date.parse('2026-10-25T01:00:00Z'), kind: 'obs' }, now, TZ), 'klo 3.00 · havainto');
  const spring = fmiFrameTimes(Date.parse('2026-03-29T01:10:00Z'));
  assert.ok(spring.every((x, i) => i === 0 || x - spring[i - 1] === 5 * MIN));
});

test('tutka: puuttuva uusin kuva -> sarja siirtyy askelen taaksepäin; jos sekin puuttuu, lähde ei vastaa', async () => {
  const now = Date.parse('2026-10-14T17:04:00Z');
  const asked = [];
  const r = await probeLatest(now, (t) => {
    asked.push(wmsTime(t));
    return t <= Date.parse('2026-10-14T16:50:00Z');
  });
  assert.deepEqual(asked, ['2026-10-14T16:55:00Z', '2026-10-14T16:50:00Z']);
  assert.ok(r.ok);
  assert.equal(wmsTime(r.times.at(-1)), '2026-10-14T16:50:00Z');
  assert.equal(r.times.length, OBS_COUNT);
  const first = await probeLatest(now, async () => true);
  assert.equal(wmsTime(first.times.at(-1)), '2026-10-14T16:55:00Z');
  assert.equal((await probeLatest(now, async () => false)).ok, false);
});

test('tutka: Suomessa Ilmatieteen laitos, muualla tai sen ollessa poissa RainViewer', () => {
  assert.ok(fmiCovers(22.27, 60.45) && fmiCovers(25.47, 65.01) && fmiCovers(27.0, 69.9));
  assert.ok(!fmiCovers(-4.42, 36.72) && !fmiCovers(10.75, 59.91) && !fmiCovers(24.75, 58.5));
  assert.equal(radarSource({ lon: 22.27, lat: 60.45 }), 'fmi');
  assert.equal(radarSource({ lon: -4.42, lat: 36.72 }), 'rv');
  assert.equal(radarSource({ lon: 22.27, lat: 60.45, fmiDown: true }), 'rv');
  assert.equal(radarSource({ lon: 22.27, lat: 60.45, canDecode: false }), 'rv');
  assert.equal(radarSource({ lon: -4.42, lat: 36.72, demo: true }), 'fmi'); // esimerkkitilan kuvat tehdään paikallisesti
});

// ---------- Kuva-alue ja osoite ----------

test('tutka: kuva-alue peittää näkymän reunuksineen, pysyy samana pienessä siirrossa ja osoite on WMS GetMap', () => {
  const v = makeView({ lon: 22.27, lat: 60.45, km: 320, w: 412, h: 760 });
  const b = frameBox(v);
  assert.ok(b.w <= 768 && b.h <= 768 && b.w >= 64 && b.h >= 64, `${b.w}x${b.h}`);
  const vw = v.w / v.scale;
  const vh = v.h / v.scale;
  assert.ok(b.x0 <= v.cx - vw * 0.65 && b.x1 >= v.cx + vw * 0.65 && b.y0 <= v.cy - vh * 0.65 && b.y1 >= v.cy + vh * 0.65, 'reunus puuttuu');
  assert.ok(Math.abs((b.x1 - b.x0) / b.res - b.w) < 1e-6);
  assert.equal(frameBox(panView(v, 6, -4)).key, b.key, 'pieni siirto vaihtoi kuvat');
  assert.ok(boxFits(b, panView(v, 30, 20)));
  assert.ok(!boxFits(b, panView(v, 400, 0)), 'kaukana alueen ulkopuolella');
  assert.ok(!boxFits(b, zoomView(v, 3)), 'tarkkuus ei riitä lähelle zoomatessa');
  assert.ok(!boxFits(null, v));
  const big = frameBox(makeView({ lon: 22.27, lat: 60.45, km: 1500, w: 1400, h: 900 }));
  assert.ok(Math.max(big.w, big.h) <= 768);
  const url = fmiUrl({ x0: 0.5, x1: 0.5 + 1 / 400, y0: 0.5 - 1 / 400, y1: 0.5, w: 256, h: 256 }, Date.parse('2026-10-14T16:55:00Z'));
  assert.equal(url, 'https://openwms.fmi.fi/geoserver/wms?service=WMS&version=1.3.0&request=GetMap&layers=Radar:suomi_dbz_eureffin&styles=&crs=EPSG:3857&bbox=0,0,100188,100188&width=256&height=256&format=image/png&transparent=true&time=2026-10-14T16:55:00Z');
  assert.ok(kmPerPx(b, b.w) > 0.5 && kmPerPx(b, b.w) < 3, `${kmPerPx(b, b.w)} km/px`);
});

test('tutka: vain kuvavastaus kelpaa (WMS-virhe tulee XML:nä tilalla 200)', () => {
  const res = (status, type) => ({ ok: status < 300, status, headers: new Map([['content-type', type]]) });
  assert.ok(isImage(res(200, 'image/png')));
  assert.ok(!isImage(res(200, 'application/vnd.ogc.se_xml')));
  assert.ok(!isImage(res(500, 'image/png')));
  assert.ok(!isImage(null));
});

// ---------- Liike ----------

const W = 96;
const H = 128;
const BLOBS = [[30, 40, 7], [60, 70, 9], [45, 100, 6], [70, 30, 5], [20, 85, 4]];
function blobs(sx, sy, w = W, h = H) {
  const f = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let v = 0;
      for (const [cx, cy, r] of BLOBS) v += Math.exp(-((x - cx - sx) ** 2 + (y - cy - sy) ** 2) / (r * r));
      f[y * w + x] = Math.min(1, v);
    }
  }
  return f;
}

test('liike: lohkovertailu löytää siirtymän alle solun tarkkuudella', () => {
  const A = blobs(0, 0);
  const B = blobs(2.4, -1.3);
  const r = blockShift(A, B, W, H, 50, 60, 20, 5);
  assert.ok(Math.abs(r.dx - 2.4) < 0.25 && Math.abs(r.dy + 1.3) < 0.25, JSON.stringify(r));
  assert.ok(r.conf > 0.5 && !r.edge);
});

test('liike: siirtyvistä sadealueista arvioitu nopeus vastaa todellista (myös joka solussa)', () => {
  for (const [u, v] of [[0.12, -0.05], [-0.08, 0.1], [0, 0]]) {
    const frames = [30, 20, 10, 0].map((ago) => ({ t: -ago * MIN, f: blobs(-u * ago, -v * ago) }));
    const m = estimateMotion(frames, W, H);
    assert.ok(m.n >= 10, `vektoreita ${m.n}`);
    assert.ok(Math.abs(m.median[0] - u) < 0.015 && Math.abs(m.median[1] - v) < 0.015, `${m.median} != ${u},${v}`);
    for (const [x, y] of [[30, 40], [60, 70], [48, 64]]) {
      assert.ok(Math.abs(m.u[y * W + x] - u) < 0.03 && Math.abs(m.v[y * W + x] - v) < 0.03, `(${x},${y}) ${m.u[y * W + x]},${m.v[y * W + x]}`);
    }
  }
});

test('liike: poikkeava vektori karsitaan, eikä tyhjästä kuvasta keksitä liikettä', () => {
  const good = Array.from({ length: 12 }, (_, i) => ({ x: (i % 4) * 20 + 10, y: Math.floor(i / 4) * 30 + 10, u: 0.1, v: 0.02, wt: 10 }));
  const m = motionField([...good, { x: 40, y: 40, u: -0.6, v: 0.5, wt: 10 }], 80, 90);
  assert.ok(Math.abs(m.u[40 * 80 + 40] - 0.1) < 0.005 && Math.abs(m.v[40 * 80 + 40] - 0.02) < 0.005, `${m.u[40 * 80 + 40]}`);
  assert.equal(m.n, 12);
  const empty = new Float32Array(W * H);
  assert.deepEqual(motionVectors(empty, empty, W, H, 10), []);
  const z = estimateMotion([{ t: 0, f: empty }, { t: 10 * MIN, f: empty }], W, H);
  assert.deepEqual(z.median, [0, 0]);
  assert.equal(z.n, 0);
  assert.ok(z.u.every((x) => x === 0));
});

test('liike: karkea sadekenttä on solujen peittävyyden keskiarvo', () => {
  const rgba = new Uint8ClampedArray(8 * 4 * 4);
  for (let x = 0; x < 4; x++) rgba[x * 4 + 3] = 255; // vasemman yläsolun ylärivi
  const r = rainField(rgba, 8, 4, 4);
  assert.equal(r.w, 2);
  assert.equal(r.h, 1);
  assert.ok(Math.abs(r.f[0] - 0.25) < 1e-6 && r.f[1] === 0);
});

// ---------- Siirto ja himmeneminen ----------

function blobImage(w, h, cx, cy) {
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const a = Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / 18);
    const i = (y * w + x) * 4;
    rgba[i] = 60;
    rgba[i + 1] = 140;
    rgba[i + 2] = 255;
    rgba[i + 3] = Math.round(a * 255);
  }
  return rgba;
}
const centroid = (buf, w) => {
  let s = 0;
  let sx = 0;
  let sy = 0;
  for (let i = 3; i < buf.length; i += 4) {
    const k = (i - 3) / 4;
    s += buf[i];
    sx += buf[i] * (k % w);
    sy += buf[i] * Math.floor(k / w);
  }
  return [sx / s, sy / s, s];
};

test('ennuste: tasainen liike siirtää sadealueen oikean matkan, ja askeleet kertyvät', () => {
  const w = 64;
  const h = 48;
  const cell = 4;
  const gw = w / cell;
  const gh = h / cell;
  const src = premultiply(blobImage(w, h, 20, 24));
  const u = new Float32Array(gw * gh).fill(0.2); // solua/min -> 5 min = 1 solu = 4 px
  const v = new Float32Array(gw * gh).fill(-0.1);
  let d = nextDisplacement(null, u, v, gw, gh, 5);
  let c = centroid(advect(src, w, h, d, gw, gh, cell), w);
  assert.ok(Math.abs(c[0] - 24) < 0.15 && Math.abs(c[1] - 22) < 0.15, `${c}`);
  d = nextDisplacement(d, u, v, gw, gh, 5);
  c = centroid(advect(src, w, h, d, gw, gh, cell), w);
  assert.ok(Math.abs(c[0] - 28) < 0.15 && Math.abs(c[1] - 20) < 0.15, `${c}`);
  // Alue, jonne tuli dataa kuvan ulkopuolelta, on tyhjä
  const far = advect(src, w, h, { dx: new Float32Array(gw * gh).fill(20), dy: new Float32Array(gw * gh) }, gw, gh, cell);
  assert.equal(far[(24 * w + 2) * 4 + 3], 0);
});

test('ennuste: ei himmennystä — siirto säilyttää sateen määrän ja peittävyyden', () => {
  const w = 40;
  const h = 40;
  const src = premultiply(blobImage(w, h, 20, 20));
  const before = centroid(src, w);
  const moved = advect(src, w, h, { dx: new Float32Array(100).fill(1), dy: new Float32Array(100) }, 10, 10, 4);
  const after = centroid(moved, w);
  assert.ok(Math.abs(after[2] - before[2]) / before[2] < 1e-6, 'siirto muutti sateen määrää');
  assert.ok(Math.abs(after[0] - before[0] - 4) < 1e-6);
  // Solun koko voi olla eri vaaka- ja pystysuunnassa (liike lasketaan pienemmästä kuvasta kuin siirretään)
  const xy = advect(src, w, h, { dx: new Float32Array(100).fill(1), dy: new Float32Array(100).fill(1) }, 10, 10, [4, 2]);
  const c = centroid(xy, w);
  assert.ok(Math.abs(c[0] - before[0] - 4) < 1e-6 && Math.abs(c[1] - before[1] - 2) < 1e-6, `${c}`);
});

/** Ilmatieteen laitoksen värisiä renkaita (peittävät), keskellä rankin sade. */
function fmiBlob(w, h, cx, cy) {
  const pal = FMI_COLORS.map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)));
  const rgba = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const r = Math.hypot(x - cx, (y - cy) * 1.4);
    const k = Math.floor(pal.length - r / 2.2);
    if (k < 0) continue;
    const i = (y * w + x) * 4;
    rgba.set([...pal[Math.min(pal.length - 1, k)], 255], i);
  }
  return { rgba, pal: new Set(pal.map((c) => c.join())) };
}

test('ennuste: Ilmatieteen laitoksen värinen sadealue pysyy peittävänä ja täsmälleen selitteen värisenä koko 2 tunnin ennusteen', () => {
  const w = 96;
  const h = 80;
  const cell = 4;
  const gw = w / cell;
  const gh = h / cell;
  const { rgba, pal } = fmiBlob(w, h, 30, 40);
  const src = premultiply(rgba);
  // Kaareva, murtolukuinen liike: kuvapisteet osuvat lähtökuvan pisteiden väliin
  const u = new Float32Array(gw * gh);
  const v = new Float32Array(gw * gh);
  for (let k = 0; k < gw * gh; k++) {
    u[k] = 0.137 + 0.01 * (k % gw) / gw;
    v[k] = -0.053 + 0.02 * Math.floor(k / gw) / gh;
  }
  let d = null;
  const buf = new Float32Array(src.length);
  for (let lead = 5; lead <= 120; lead += 5) {
    d = nextDisplacement(d, u, v, gw, gh, 5);
    advect(src, w, h, d, gw, gh, cell, buf);
    const { data, cover } = crispen(buf);
    let wet = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      assert.equal(data[i + 3], 255, `+${lead} min: läpikuultava kuvapiste`);
      assert.ok(pal.has(`${data[i]},${data[i + 1]},${data[i + 2]}`), `+${lead} min: uusi väri ${data.slice(i, i + 3)}`);
      wet++;
    }
    assert.ok(wet > 300 && cover > 0.04, `+${lead} min: sade katosi (${wet})`);
  }
});

test('ennuste: terävöitys poistaa reunojen haamut ja tekee muusta täysin peittävää omalla värillään', () => {
  // Oikean FMI-kuvan reunaväri (peittävyys 166/255) ja heikko haamu (20/255)
  const rgba = new Uint8ClampedArray([142, 224, 229, 166, 60, 140, 255, 20, 64, 152, 87, 255, 0, 0, 0, 0]);
  const { data, cover } = crispen(premultiply(rgba));
  assert.deepEqual([...data.slice(0, 4)], [142, 224, 229, 255]);
  assert.deepEqual([...data.slice(4, 8)], [0, 0, 0, 0]);
  assert.deepEqual([...data.slice(8, 12)], [64, 152, 87, 255]);
  assert.equal(cover, 0.5);
});

test('ennuste: esikerrottu väri palautuu ennalleen ja läpinäkyvä pysyy läpinäkyvänä', () => {
  const rgba = new Uint8ClampedArray([60, 140, 255, 200, 0, 0, 0, 0, 255, 0, 0, 10]);
  const out = unpremultiply(premultiply(rgba));
  assert.deepEqual([...out.data.slice(0, 4)], [60, 140, 255, 200]);
  assert.deepEqual([...out.data.slice(4, 8)], [0, 0, 0, 0]);
  assert.ok(Math.abs(out.cover - 1 / 3) < 1e-9);
});

// ---------- Aikajana ----------

test('aikajana: havainnot -> tutkaennuste -> malliennuste 48 h asti, välit enintään 15 min ensimmäiset 6 h', () => {
  const now = Date.parse('2026-10-14T17:04:00Z');
  const obs = fmiFrameTimes(now);
  const tl = buildTimeline({ obs, nowMs: now });
  const st = tl.steps;
  assert.deepEqual(tl.segs.map((g) => [g.kind, g.to - g.from + 1]).slice(0, 2), [['obs', 25], ['nowcast', 24]]);
  assert.equal(tl.segs[2].kind, 'model');
  assert.equal(st[25].t - st[24].t, 5 * MIN);
  assert.equal(st[48].lead, 120);
  for (let i = 1; i < st.length; i++) assert.ok(st[i].t > st[i - 1].t, 'ajat eivät kasva');
  for (let i = 1; i < st.length && st[i].t <= now + 6 * HOUR; i++) assert.ok(st[i].t - st[i - 1].t <= 15 * MIN, `aukko ${i}`);
  assert.ok(st.filter((s) => s.res === 15).every((s) => s.t % (15 * MIN) === 0));
  assert.ok(st.filter((s) => s.res === 60).every((s) => s.t % HOUR === 0));
  assert.ok(st.at(-1).t <= now + 48 * HOUR && st.at(-1).t > now + 47 * HOUR);
  assert.equal(st[0].t, obs[0]);
  // "nyt" (17.04) on ennusteaskelten 17.00 ja 17.05 välissä, lähempänä jälkimmäistä
  assert.ok(Math.abs(tl.nowAt - 25.8) < 1e-9, `${tl.nowAt}`);
  assert.equal(nearestStep(st, now), 26);
});

test('aikajana: ilman 15 minuutin mallidataa tunneittain, ilman ennustetta suoraan malliin, ilman tutkaa pelkkä malli', () => {
  const now = Date.parse('2026-10-14T17:04:00Z');
  const obs = fmiFrameTimes(now);
  const hourly = buildTimeline({ obs, nowMs: now, m15: false });
  assert.ok(hourly.steps.filter((s) => s.kind === 'model').every((s) => s.res === 60));
  assert.equal(hourly.steps[49].t, Date.parse('2026-10-14T19:00:00Z'));
  const short = buildTimeline({ obs, nowMs: now, m15Hours: 3 });
  assert.equal(short.steps.filter((s) => s.res === 15).at(-1).t, Date.parse('2026-10-14T20:00:00Z'));
  const noNc = buildTimeline({ obs, nowMs: now, nowcast: false });
  assert.deepEqual(noNc.segs.map((g) => g.kind), ['obs', 'model']);
  assert.equal(noNc.steps[25].t, Date.parse('2026-10-14T17:00:00Z'));
  const none = buildTimeline({ obs: [], nowMs: now });
  assert.deepEqual(none.segs.map((g) => g.kind), ['model']);
  const rv = buildTimeline({ obs: Array.from({ length: 13 }, (_, i) => Date.parse('2026-10-14T14:50:00Z') + i * 10 * MIN), nowMs: now });
  assert.deepEqual(rv.segs.map((g) => g.to - g.from + 1).slice(0, 2), [13, 24]);
});

test('aikajana: tekstit havainnolle, tutkaennusteelle ja malliennusteelle', () => {
  const now = Date.parse('2026-10-14T17:04:00Z'); // klo 20.04
  const L = (t, kind, extra = {}) => stepLabel({ t: Date.parse(t), kind, ...extra }, now, TZ, extra);
  assert.equal(L('2026-10-14T16:55:00Z', 'obs', { newest: true }), 'klo 19.55 · uusin havainto');
  assert.equal(L('2026-10-14T14:55:00Z', 'obs'), 'klo 17.55 · havainto');
  assert.equal(L('2026-10-14T17:00:00Z', 'nowcast', { lead: 5 }), 'klo 20.00 · tutkaennuste, nyt');
  assert.equal(L('2026-10-14T17:55:00Z', 'nowcast', { lead: 60 }), 'klo 20.55 · tutkaennuste +50 min');
  assert.equal(L('2026-10-14T18:55:00Z', 'nowcast', { lead: 120 }), 'klo 21.55 · tutkaennuste +1 t 50 min');
  assert.equal(L('2026-10-14T19:05:00Z', 'nowcast', { lead: 130 }), 'klo 22.05 · tutkaennuste +2 t');
  assert.equal(L('2026-10-14T19:00:00Z', 'model', { res: 15 }), 'klo 22 · malliennuste');
  assert.equal(L('2026-10-14T19:15:00Z', 'model', { res: 15 }), 'klo 22.15 · malliennuste');
  assert.equal(L('2026-10-15T06:00:00Z', 'model', { res: 60 }), 'to klo 09 · malliennuste');
  assert.equal(L('2026-10-16T17:00:00Z', 'model', { res: 60 }), 'pe klo 20 · malliennuste');
  assert.equal(stepLabel(null, now, TZ), '');
});

test('nodata-peite (#CCCCCC, peittävyys 0,2) poistetaan ennen ennustelaskentaa, sateen värit säilyvät', async () => {
  const { stripNoData, rainField } = await import('../js/radar.js');
  // Oikean FMI-kuvan värejä 1.12.2026: harmaa peite ja kolme sadeväriä
  const px = [[204, 204, 204, 51], [108, 235, 243, 255], [70, 164, 103, 255], [142, 224, 229, 166], [0, 0, 0, 0], [206, 202, 205, 51]];
  const rgba = new Uint8ClampedArray(px.flat());
  assert.equal(stripNoData(rgba), 2);
  assert.deepEqual([...rgba.slice(0, 4)], [0, 0, 0, 0]);
  assert.deepEqual([...rgba.slice(4, 8)], [108, 235, 243, 255]);
  assert.deepEqual([...rgba.slice(12, 16)], [142, 224, 229, 166]);
  // Pelkkä peite ei tuota sadekenttää
  const grey = new Uint8ClampedArray(Array.from({ length: 16 }, () => [204, 204, 204, 51]).flat());
  stripNoData(grey);
  assert.ok(rainField(grey, 4, 4, 2).f.every((v) => v === 0));
});

test('tutka: katutasolle zoomatessa kuvaa venytetään (ei alle 250 m:n kuvapisteitä) eikä pieni siirto hae uusia kuvia', () => {
  const v = makeView({ lon: 22.27, lat: 60.45, km: 0.5, w: 412, h: 915 });
  const b = frameBox(v);
  assert.ok(kmPerPx(b, b.w) >= 0.2, `${kmPerPx(b, b.w)} km/px`);
  assert.ok(Math.max(b.w, b.h) >= 384 && Math.max(b.w, b.h) <= 768, `${b.w}x${b.h}`);
  assert.ok(boxFits(b, v));
  assert.ok(boxFits(b, panView(v, 2000, 1500)), 'siirto muutaman korttelin päähän haki uudet kuvat');
  assert.ok(boxFits(b, zoomView(v, 1 / 3)), 'pieni loitonnus haki uudet kuvat');
  assert.ok(!boxFits(b, zoomView(v, 1 / 600)), 'kaukaa katsottuna kuva-alue ei riitä');
});

test('tutkan peittävyys: alueellisesti täysi, lähelle zoomatessa kadut näkyvät läpi', async () => {
  const { radarAlpha } = await import('../js/radar.js');
  assert.equal(radarAlpha(320), 1);
  assert.equal(radarAlpha(60), 1);
  assert.equal(radarAlpha(5), 0.75);
  assert.ok(radarAlpha(30) > 0.75 && radarAlpha(30) < 1);
});
