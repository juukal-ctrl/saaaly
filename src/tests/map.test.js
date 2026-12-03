import test from 'node:test';
import assert from 'node:assert/strict';
import { merc, unmerc, makeView, project, unproject, panView, zoomView, tileZoom, tilesFor, radarTileUrl, pickFrames, makeGrid, gridCovers, gridUrl, parseGrid, sampleGrid, cloudColor, precipColor, decodeBasemap, pickBasemap, placeLabels, edgeFade, KM_MIN, KM_MAX } from '../js/geomap.js';
import { radarTimeText, forecastTimeText } from '../js/mapview.js';
import { syntheticGrid, syntheticRadarMaps, syntheticMapWx, makeDemoFetch } from '../js/demo.js';

const near = (a, b, eps = 1e-6) => Math.abs(a - b) < eps;

test('kartta: Mercator-projektio menee edestakaisin', () => {
  for (const [lon, lat] of [[22.27, 60.45], [-4.42, 36.72], [0, 0], [179, -60]]) {
    const [x, y] = merc(lon, lat);
    const [lo, la] = unmerc(x, y);
    assert.ok(near(lo, lon, 1e-9) && near(la, lat, 1e-9), `${lon},${lat}`);
  }
  assert.deepEqual(merc(0, 0), [0.5, 0.5]);
});

test('kartta: näkymä keskittyy paikkaan, ja siirto ja zoomaus pitävät pisteet paikoillaan', () => {
  const v = makeView({ lon: 22.27, lat: 60.45, km: 320, w: 412, h: 860 });
  const [x, y] = project(v, 22.27, 60.45);
  assert.ok(near(x, 206) && near(y, 430));
  assert.ok(near(v.km, 320, 1e-6));
  // Siirto: kartta seuraa sormea
  const p = panView(v, 50, -30);
  const [x2, y2] = project(p, 22.27, 60.45);
  assert.ok(near(x2, 256, 1e-6) && near(y2, 400, 1e-6));
  // Zoomaus pisteen ympäri: piste pysyy samassa kohdassa
  const [lon, lat] = unproject(v, 100, 200);
  const z = zoomView(v, 2, 100, 200);
  const [x3, y3] = project(z, lon, lat);
  assert.ok(near(x3, 100, 1e-6) && near(y3, 200, 1e-6));
  assert.ok(near(z.scale, v.scale * 2, 1e-6));
  // Rajat
  assert.ok(zoomView(v, 100).km >= KM_MIN - 1e-9);
  assert.ok(zoomView(v, 0.001).km <= KM_MAX + 1e-9);
});

test('kartta: tutkatiilet peittävät näkymän ja osoite on RainViewerin muotoa', () => {
  const v = makeView({ lon: 22.27, lat: 60.45, km: 320, w: 412, h: 860 });
  const z = tileZoom(v);
  assert.ok(z >= 2 && z <= 7);
  const ts = tilesFor(v, z);
  assert.ok(ts.length >= 2 && ts.length <= 12, `tiiliä ${ts.length}`);
  const minX = Math.min(...ts.map((t) => t.px));
  const minY = Math.min(...ts.map((t) => t.py));
  const maxX = Math.max(...ts.map((t) => t.px + t.size));
  const maxY = Math.max(...ts.map((t) => t.py + t.size));
  assert.ok(minX <= 0 && minY <= 0 && maxX >= 412 && maxY >= 860, 'tiilet eivät peitä näkymää');
  assert.equal(radarTileUrl('https://tilecache.rainviewer.com', '/v2/radar/abc', { z: 6, x: 36, y: 18 }), 'https://tilecache.rainviewer.com/v2/radar/abc/256/6/36/18/2/1_0.png');
  // Tiilitaso ei koskaan ylitä ilmaisen käytön rajaa 7
  assert.equal(tileZoom(makeView({ lon: 22, lat: 60, km: 60, w: 1200, h: 900 })), 7);
});

test('kartta: RainViewerin kaikki 10 minuutin kehykset, uusin aina mukana', () => {
  const past = Array.from({ length: 13 }, (_, i) => ({ time: 1000 + i * 600, path: `/p${i}` }));
  const f = pickFrames(past);
  assert.equal(f.length, 13);
  assert.equal(f[f.length - 1].path, '/p12');
  assert.equal(f[0].path, '/p0');
  assert.equal(pickFrames(past, 2, 7).length, 7);
  assert.deepEqual(pickFrames([{ time: 'x' }, null]), []);
});

test('kartta: ennusteruudukko kattaa näkymän ja pysyy pistemäärärajassa', () => {
  const v = makeView({ lon: 22.27, lat: 60.45, km: 480, w: 412, h: 860 });
  const g = makeGrid(v);
  assert.ok(g.rows * g.cols <= 200, `${g.rows * g.cols} pistettä (Open-Meteo laskee jokaisen pisteen kutsuksi)`);
  assert.ok(g.dLat * 111.2 < 80, `väli ${g.dLat * 111.2} km`);
  assert.ok(gridCovers(g, v));
  assert.ok(!gridCovers(g, panView(v, 2000, 0)));
  // Lähelle zoomatessa harva ruudukko ei kelpaa, vaan haetaan tiheämpi
  assert.ok(!gridCovers(g, zoomView(v, 6)));
  const url = gridUrl(g);
  assert.match(url, /^https:\/\/api\.open-meteo\.com\/v1\/forecast\?latitude=[-\d.,]+&longitude=[-\d.,]+&hourly=cloud_cover,precipitation,snowfall&forecast_hours=25&timeformat=unixtime&timezone=GMT$/);
  const v320 = makeGrid(makeView({ lon: 22.27, lat: 60.45, km: 320, w: 412, h: 860 }));
  assert.ok(v320.dLat * 111.2 < 50, `oletusnäkymän väli ${v320.dLat * 111.2} km`);
  assert.equal(new URL(url).searchParams.get('latitude').split(',').length, g.rows * g.cols);
});

test('kartta: ruudukon jäsennys ja bilineaarinen arvo', () => {
  const g = { rows: 2, cols: 2, lats: [61, 60], lons: [22, 23], n: 61, w: 22, dLat: 1, dLon: 1 };
  const mk = (c) => ({ hourly: { time: [3600, 7200], cloud_cover: [c, c], precipitation: [c / 100, 0], snowfall: [0, 0] } });
  const d = parseGrid([mk(0), mk(100), mk(0), mk(100)], g);
  assert.deepEqual(d.times, [3600000, 7200000]);
  assert.ok(near(sampleGrid(g, d.cloud[0], 22.5, 60.5), 50));
  assert.ok(near(sampleGrid(g, d.cloud[0], 22.25, 60.9), 25));
  assert.ok(Number.isNaN(sampleGrid(g, d.cloud[0], 21.9, 60.5)));
  assert.equal(edgeFade(g, 22, 60.5), 0);
  assert.equal(edgeFade(g, 22.5, 60.5) > 0.5, true);
  assert.throws(() => parseGrid([mk(0)], g), /1\/4/);
});

test('kartta: värit selkeälle, pilvelle, sateelle ja lumelle', () => {
  assert.equal(cloudColor(3, false), null);
  const c = cloudColor(100, false);
  assert.ok(c[3] > 0.5);
  assert.equal(precipColor(0.02), null);
  const snow = precipColor(0.6, 1);
  assert.notDeepEqual(snow, precipColor(0.6, 0), 'lumi erottuu sateesta');
});

test('kartta: malliennusteen sade samoin portain ja värein kuin tutka, täysin peittävä ja kova raja 0,1 mm/h:ssa', async () => {
  const { precipBand, PRECIP_STEPS, RAIN_RGB, SNOW_RGB } = await import('../js/geomap.js');
  const { FMI_COLORS } = await import('../js/radar.js');
  assert.deepEqual(PRECIP_STEPS, [0.1, 0.3, 0.7, 1.5, 3, 6, 10, 20, 40]);
  const fmi = FMI_COLORS.slice(0, 9).map((c) => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join());
  assert.deepEqual(RAIN_RGB.map((c) => c.join()), fmi);
  assert.equal(precipBand(0.0999), -1);
  assert.equal(precipColor(0.0999), null, 'ei pehmeää reunaa rajan alla');
  const cases = [[0.1, 0], [0.2, 0], [0.3, 1], [0.69, 1], [0.7, 2], [1.2, 2], [1.5, 3], [2.9, 3], [3, 4], [6, 5], [9.9, 5], [10, 6], [20, 7], [40, 8], [500, 8]];
  for (const [mm, k] of cases) {
    assert.equal(precipBand(mm), k, `${mm} mm/h`);
    assert.deepEqual(precipColor(mm), [...RAIN_RGB[k], 1], `${mm} mm/h`);
    assert.deepEqual(precipColor(mm, 1), [...SNOW_RGB[k], 1], `lumi ${mm} mm/h`);
  }
  // Tihku, heikko, kohtalainen ja runsas sade näyttävät samalta kuin tutkan vastaavat dBZ-luokat
  assert.equal(precipColor(0.15).slice(0, 3).join(), fmi[0]);
  assert.equal(precipColor(1).slice(0, 3).join(), fmi[2]);
  assert.equal(precipColor(4).slice(0, 3).join(), fmi[4]);
  // Lumi vain, kun vähintään puolet on lunta
  assert.deepEqual(precipColor(2, 0.49), precipColor(2, 0));
  assert.notDeepEqual(precipColor(2, 0.5), precipColor(2, 0));
  // Kentän piirto: vain paletin värejä, peittävyys 255 (piirrettäessä kerrotaan tutkan peittävyydellä)
  const v = makeView({ lon: 22.27, lat: 60.45, km: 80, w: 60, h: 40 });
  const img = { width: 30, height: 20, data: new Uint8ClampedArray(30 * 20 * 4) };
  const { paintField } = await import('../js/geomap.js');
  paintField(img, v, 2, (lon) => precipColor((lon - 21.8) * 12));
  const pal = new Set([...fmi, ...SNOW_RGB.map((c) => c.join())]);
  let n = 0;
  for (let i = 0; i < img.data.length; i += 4) {
    if (!img.data[i + 3]) continue;
    assert.equal(img.data[i + 3], 255);
    assert.ok(pal.has(`${img.data[i]},${img.data[i + 1]},${img.data[i + 2]}`));
    n++;
  }
  assert.ok(n > 100 && n < 600, `${n}`);
});

test('kartta: pohjakartan purku, valinta ja nimien sijoittelu', () => {
  const data = { v: 1, q: 1000, box: [4, 53, 45, 72.5], land: [[22000, 60000, 1000, 0, 0, 1000, -1000, 0]], isle: [], lake: [], border: [[24000, 60000, 0, 500]] };
  const m = decodeBasemap(data);
  assert.equal(m.land.length, 1);
  assert.equal(m.land[0].pts.length, 8);
  const [x, y] = merc(23, 60);
  assert.ok(near(m.land[0].pts[2], x) && near(m.land[0].pts[3], y));
  const boxes = [['nordic', [4, 53, 45, 72.5]], ['europe', [-32, 26, 50, 72.5]]];
  assert.equal(pickBasemap(makeView({ lon: 22.27, lat: 60.45, km: 320, w: 412, h: 860 }), boxes), 'nordic');
  assert.equal(pickBasemap(makeView({ lon: -4.42, lat: 36.72, km: 320, w: 412, h: 860 }), boxes), 'europe');
  assert.equal(pickBasemap(makeView({ lon: -74, lat: 40.7, km: 320, w: 412, h: 860 }), boxes), null);
  const v = makeView({ lon: 22.27, lat: 60.45, km: 320, w: 412, h: 860 });
  const labels = placeLabels(v, [['Turku', 60.45, 22.27], ['Kaarina', 60.41, 22.37], ['Salo', 60.38, 23.13], ['Tallinna', 59.44, 24.75]], { skip: project(v, 22.27, 60.45) });
  assert.ok(!labels.some((l) => l.name === 'Turku'), 'oman paikan päälle ei tule toista nimeä');
  assert.ok(labels.some((l) => l.name === 'Salo'));
});

test('kartta: aikatekstit', () => {
  const tz = 'Europe/Helsinki';
  const now = Date.parse('2026-10-14T10:40:00Z'); // klo 13.40
  assert.equal(radarTimeText(Date.parse('2026-10-14T10:30:00Z'), now, tz, true), 'klo 13.30 · uusin');
  assert.equal(radarTimeText(Date.parse('2026-10-14T09:50:00Z'), now, tz, false), 'klo 12.50 · 50 min sitten');
  assert.equal(radarTimeText(Date.parse('2026-10-14T08:30:00Z'), now, tz, false), 'klo 11.30 · 2 t 10 min sitten');
  assert.equal(radarTimeText(Date.parse('2026-10-14T09:40:00Z'), now, tz, false), 'klo 12.40 · 1 t sitten');
  assert.equal(forecastTimeText(Date.parse('2026-10-14T11:00:00Z'), now, tz), 'nyt');
  assert.equal(forecastTimeText(Date.parse('2026-10-14T15:00:00Z'), now, tz), 'tänään klo 18');
  assert.equal(forecastTimeText(Date.parse('2026-10-15T03:00:00Z'), now, tz), 'huomenna klo 6');
  assert.equal(forecastTimeText(Date.parse('2026-10-14T21:00:00Z'), now, tz), 'keskiyöllä');
});

test('kartta: esimerkkitila antaa ruudukon ja tutkan kehysluettelon samassa muodossa kuin palvelut', async () => {
  const now = Date.parse('2026-10-14T10:40:00Z');
  const grid = syntheticGrid({ lats: [60.4, 60.5], lons: [22.2, 22.3], nowMs: now, scenario: 'rain' });
  assert.equal(grid.length, 2);
  assert.equal(grid[0].hourly.time.length, 25);
  assert.ok(grid[0].hourly.precipitation.some((v) => v > 0), 'sadeskenaariossa sataa');
  const rv = syntheticRadarMaps(now);
  assert.equal(rv.radar.past.length, 13);
  assert.ok(rv.radar.past.every((f) => f.time <= now / 1000));
  const fetchFn = makeDemoFetch({ scenario: 'rain', nowMs: now });
  const v = makeView({ lon: 22.27, lat: 60.45, km: 320, w: 412, h: 860 });
  const g = makeGrid(v);
  const res = await fetchFn(gridUrl(g));
  const parsed = parseGrid(await res.json(), g);
  assert.equal(parsed.cloud.length, 25);
  // Sadevyöhyke kulkee esimerkkipaikan yli: sadeskenaariossa sataa nyt, sekasäässä ei vielä
  assert.ok(syntheticMapWx(22.27, 60.45, now, 'rain', now).precip > 0.1);
  assert.equal(syntheticMapWx(22.27, 60.45, now, 'mixed', now).precip, 0);
  assert.equal(syntheticMapWx(22.27, 60.45, now, 'clear', now).precip, 0);
});

test('kartta: 15 minuutin malliennuste haetaan ja jäsennetään; puuttuva tai tyhjä data -> tuntiennuste', async () => {
  const g = { rows: 1, cols: 2, lats: [60], lons: [22, 23], n: 60, w: 22, dLat: 1, dLon: 1 };
  assert.match(gridUrl(g, 25, { m15: 32 }), /&forecast_hours=25&minutely_15=precipitation,snowfall&forecast_minutely_15=32&timeformat=unixtime&timezone=GMT$/);
  const pt = (q) => ({ hourly: { time: [3600], cloud_cover: [50], precipitation: [1], snowfall: [0] }, ...(q ? { minutely_15: q } : {}) });
  const d = parseGrid([pt({ time: [3600, 4500], precipitation: [0.2, null], snowfall: [0, 0.1] }), pt({ time: [3600, 4500], precipitation: [0.4, 0.1], snowfall: [null, 0] })], g);
  assert.deepEqual(d.m15.times, [3600000, 4500000]);
  assert.ok(near(d.m15.precip[0][1], 0.4) && Number.isNaN(d.m15.precip[1][0]) && near(d.m15.snow[1][0], 0.1));
  assert.equal(parseGrid([pt(null), pt(null)], g).m15, null);
  assert.equal(parseGrid([pt({ time: [3600], precipitation: [null] }), pt({ time: [3600], precipitation: [null] })], g).m15, null);
  const now = Date.parse('2026-10-14T10:40:00Z');
  const fetchFn = makeDemoFetch({ scenario: 'rain', nowMs: now });
  const v = makeView({ lon: 22.27, lat: 60.45, km: 320, w: 412, h: 860 });
  const grid = makeGrid(v);
  const m = parseGrid(await (await fetchFn(gridUrl(grid, 25, { m15: 32 }))).json(), grid);
  assert.equal(m.m15.times.length, 32);
  assert.equal(m.m15.times[0] % 900000, 0);
});

test('kartta: esimerkkitilan tutkakuva on oikean kokoinen PNG, tulevalle ajalle WMS-virhe', async () => {
  const now = Date.parse('2026-10-14T10:40:00Z');
  const fetchFn = makeDemoFetch({ scenario: 'rain', nowMs: now });
  const base = 'https://openwms.fmi.fi/geoserver/wms?service=WMS&version=1.3.0&request=GetMap&layers=Radar:suomi_dbz_eureffin&styles=&crs=EPSG:3857&bbox=2400000,8400000,2600000,8600000&width=96&height=80&format=image/png&transparent=true&time=';
  const res = await fetchFn(base + '2026-10-14T10:30:00Z');
  assert.equal(res.headers.get('content-type'), 'image/png');
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.subarray(1, 4).toString('latin1'), 'PNG');
  assert.equal(`${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`, '96x80');
  const err = await fetchFn(base + '2026-10-14T11:00:00Z');
  assert.match(err.headers.get('content-type'), /xml/);
});

// ---------- Karttatiilet (OpenStreetMap) ----------

test('kartta: karttatiilien osoitteet (yksi palvelin) ja tiilitaso katutasolle asti', async () => {
  const { baseZoom, baseTileUrl, OSM_TILES, BASE_ZMAX } = await import('../js/geomap.js');
  assert.equal(OSM_TILES, 'https://tile.openstreetmap.org');
  assert.equal(baseTileUrl({ z: 10, x: 582, y: 296 }), 'https://tile.openstreetmap.org/10/582/296.png');
  assert.equal(baseTileUrl({ z: 3, x: 1, y: 0 }), 'https://tile.openstreetmap.org/3/1/0.png');
  assert.equal(BASE_ZMAX, 19);
  // Katutaso: puhelimessa vähintään taso 16, eikä tiiliä ole koskaan liikaa
  const street = makeView({ lon: 22.27, lat: 60.45, km: KM_MIN, w: 412, h: 915 });
  assert.ok(KM_MIN <= 0.6 && baseZoom(street) >= 16 && baseZoom(street) <= BASE_ZMAX, `${baseZoom(street)}`);
  for (const km of [KM_MIN, 2, 17, 320, KM_MAX]) {
    const v = makeView({ lon: 22.27, lat: 60.45, km, w: 412, h: 915 });
    const n = tilesFor(v, baseZoom(v)).length;
    assert.ok(n >= 2 && n <= 28, `${km} km: ${n} tiiltä`);
  }
  // Leveällä näytöllä taso ei ylitä rajaa, vaan tiiliä venytetään
  assert.equal(baseZoom(makeView({ lon: 22.27, lat: 60.45, km: KM_MIN, w: 4800, h: 2400 })), BASE_ZMAX);
});

/** Hallittava fetch: jokainen kutsu jää odottamaan, kunnes testi vastaa. */
function fakeFetch() {
  const calls = [];
  const fn = (url, opts) =>
    new Promise((resolve, reject) => {
      const c = { url, opts, ok: () => resolve({ ok: true, headers: { get: () => 'image/png' }, blob: async () => url }), fail: () => reject(new Error('verkko')) };
      opts?.signal?.addEventListener('abort', () => reject(new Error('peruttu')));
      calls.push(c);
    });
  return { fn, calls };
}
const tick = async () => {
  for (let i = 0; i < 4; i++) await new Promise((r) => setTimeout(r, 0));
};

test('karttatiilet: vain pyydetyt, enintään 6 kerrallaan, siirto perii vanhat haut, muisti rajattu', async () => {
  const { createTileStore } = await import('../js/basetiles.js');
  const { fn, calls } = fakeFetch();
  const closed = [];
  let loaded = 0;
  const st = createTileStore({ fetchFn: fn, decode: async (b) => ({ id: b, width: 512, height: 512, close: () => closed.push(b) }), onLoad: () => loaded++, keep: 10 });
  const A = Array.from({ length: 12 }, (_, i) => `a${i}`);
  assert.equal(st.want(A), true);
  await tick();
  assert.deepEqual(calls.map((c) => c.url), A.slice(0, 6), 'tärkeimmät ensin, enintään 6 kerrallaan');
  calls[0].ok();
  calls[1].ok();
  await tick();
  assert.equal(loaded, 2);
  assert.ok(st.get('a0') && st.get('a1') && !st.get('a2'));
  assert.equal(calls.length, 8, 'vapautuneet paikat täytetään jonosta');
  // Kartta siirtyi: vanhat kesken olevat haut perutaan, jonossa olevia ei haeta lainkaan
  const B = Array.from({ length: 4 }, (_, i) => `b${i}`);
  st.want(B);
  await tick();
  assert.ok(calls.slice(2, 8).every((c) => c.opts.signal.aborted), 'vanhan näkymän hakuja ei peruttu');
  assert.ok(!calls.some((c) => /^a(8|9|10|11)$/.test(c.url)), 'jonossa ollut vanha tiili haettiin');
  assert.deepEqual(calls.slice(8).map((c) => c.url), B);
  assert.equal(st.stats.aborted, 6);
  // Valmiit tiilet jäävät muistiin (paluu vanhaan näkymään ei hae uudelleen), mutta enintään keep kappaletta
  for (const c of calls.slice(8)) c.ok();
  await tick();
  st.want(['a0', 'a1', ...B]);
  await tick();
  assert.equal(calls.length, 12, 'muistissa oleva tiili haettiin uudelleen');
  for (let r = 0; r < 3; r++) {
    st.want(Array.from({ length: 6 }, (_, i) => `c${r}-${i}`));
    await tick();
    for (const c of calls.filter((x) => x.url.startsWith(`c${r}-`))) c.ok();
    await tick();
  }
  assert.ok(st.size <= 10, `muistissa ${st.size}`);
  assert.ok(closed.includes('a0') && closed.includes('b0'), 'vanhimpia kuvia ei vapautettu');
});

test('karttatiilet: jos yksikään tiili ei tule, hakeminen lopetetaan (oma pohjakartta jää)', async () => {
  const { createTileStore } = await import('../js/basetiles.js');
  const { fn, calls } = fakeFetch();
  const st = createTileStore({ fetchFn: fn, decode: async () => ({}) });
  st.want(Array.from({ length: 8 }, (_, i) => `t${i}`));
  await tick();
  for (const c of calls.slice()) c.fail();
  await tick();
  for (const c of calls.slice(6)) c.fail();
  await tick();
  assert.equal(st.down, true);
  const n = calls.length;
  assert.equal(st.want(['x1', 'x2']), false);
  await tick();
  assert.equal(calls.length, n, 'palvelun ollessa poissa haettiin silti');
  // Kuva, joka ei ole kuva (esim. virhesivu), on epäonnistuminen
  const bad = createTileStore({ fetchFn: async () => ({ ok: true, headers: { get: () => 'text/html' }, blob: async () => '' }), decode: async () => ({}) });
  bad.want(['y']);
  await tick();
  assert.equal(bad.stats.failed, 1);
});

test('kartta: esimerkkitilan karttatiilet ovat oikean kokoisia PNG-kuvia', async () => {
  const fetchFn = makeDemoFetch({ scenario: 'rain', nowMs: Date.parse('2026-10-14T10:40:00Z') });
  const size = async (url) => {
    const res = await fetchFn(url);
    assert.equal(res.headers.get('content-type'), 'image/png', url);
    const buf = Buffer.from(await res.arrayBuffer());
    assert.equal(buf.subarray(1, 4).toString('latin1'), 'PNG');
    return `${buf.readUInt32BE(16)}x${buf.readUInt32BE(20)}`;
  };
  assert.equal(await size('https://tile.openstreetmap.org/12/2329/1186.png'), '256x256');
  assert.equal(await size('https://tile.openstreetmap.org/17/74552/37968.png'), '256x256');
  assert.equal((await fetchFn('https://tile.openstreetmap.org/12/x.png')).status, 404);
});
