// Validoinnin keräin (tools/validate-collect.mjs) päästä päähän korvatulla verkolla: säämallit esimerkkidatasta (js/demo.js, Open-Meteon muoto)
// ja havainnot WFS-muotoisena (Ilmatieteen laitoksen timevaluepair). Oikeaan verkkoon ei oteta yhteyttä.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gunzipSync } from 'node:zlib';
import { collect, prune, OBS_HOURS } from '../tools/validate-collect.mjs';
import { makeDemoFetch, syntheticObsSeries } from '../js/demo.js';
import { fetchAll } from '../js/weather.js';
import { blendForecast } from '../js/blend.js';
import { STATIONS, epochHour, parseSummary, accuracyInfo, HOUR_MS } from '../js/validation.js';

const TOOL = join(dirname(fileURLToPath(import.meta.url)), '..', 'tools', 'validate-collect.mjs');
const NOW = Date.parse('2026-11-29T07:23:00Z');
const tmp = () => mkdtempSync(join(tmpdir(), 'saaaly-val-'));
const gz = (p) => JSON.parse(gunzipSync(readFileSync(p)).toString('utf8'));
const json = (p) => JSON.parse(readFileSync(p, 'utf8'));
const snapshotDir = (dir) => {
  const out = {};
  const walk = (d, pre = '') => {
    for (const f of readdirSync(d, { withFileTypes: true })) {
      if (f.isDirectory()) walk(join(d, f.name), pre + f.name + '/');
      else out[pre + f.name] = readFileSync(join(d, f.name)).toString('base64');
    }
  };
  walk(dir);
  return out;
};

/** Esimerkkiverkko; fail(url) voi palauttaa vastauksen tai heittää (palvelu alhaalla). */
function net(nowMs, fail = null) {
  const demo = makeDemoFetch({ scenario: 'mixed', nowMs });
  const calls = [];
  const fn = async (input, init) => {
    const url = String(input);
    calls.push(url);
    const f = fail?.(new URL(url));
    if (f instanceof Error) throw f;
    if (f) return f;
    return demo(url, init);
  };
  fn.calls = calls;
  return fn;
}

const NORTH = new Set(STATIONS.filter((s) => s.lat > 65.5).map((s) => s.fmisid));

test('kaksi ajoa: ennusteet päivätiedostoon, havainnot UTC-päivittäin ja tiivistelmä, jonka sovellus lukee', async () => {
  const dir = tmp();
  const a = await collect({ retrySleep: async () => {}, dir, fetchFn: net(NOW), nowMs: NOW });
  assert.equal(a.wrote, true);
  assert.deepEqual(a.warnings, []);
  assert.equal(a.stats.stations, 10);
  assert.equal(a.stats.obsStations, 10);
  const later = NOW + 6 * HOUR_MS;
  const fetchFn = net(later);
  const b = await collect({ retrySleep: async () => {}, dir, fetchFn, nowMs: later });
  assert.equal(b.wrote, true);
  // Havainnot yhdellä usean aseman kyselyllä, 30 tuntia taaksepäin
  const obsCalls = fetchFn.calls.filter((u) => u.includes('opendata.fmi.fi'));
  assert.equal(obsCalls.length, 1);
  const q = new URL(obsCalls[0]).searchParams;
  assert.equal(q.getAll('fmisid').length, 10);
  assert.equal(Date.parse(q.get('endtime')) - Date.parse(q.get('starttime')), OBS_HOURS * HOUR_MS);
  // Mallit haetaan kuten sovellus: Unix-ajat, sama osoite
  assert.ok(fetchFn.calls.filter((u) => u.includes('api.open-meteo.com')).every((u) => new URL(u).searchParams.get('timeformat') === 'unixtime'));

  const day = gz(join(dir, 'forecasts', '2026-11-29.json.gz'));
  assert.deepEqual(Object.keys(day.runs).map(Number), [epochHour(NOW), epochHour(later)]);
  const run = day.runs[epochHour(NOW)];
  assert.equal(run.issuedAt, '2026-11-29T07:23:00.000Z');
  assert.equal(Object.keys(run.stations).length, 10);
  for (const [id, st] of Object.entries(run.stations)) {
    const keys = Object.keys(st.s);
    assert.equal(keys.length, NORTH.has(Number(id)) ? 9 : 10, `${id}: ${keys}`); // DMI ei kata Lappia
    assert.ok(keys.includes('blend'));
    for (const sr of Object.values(st.s)) {
      assert.equal(sr.t.length, 73);
      assert.ok(sr.t.every((v) => v == null || Math.round(v * 10) === Math.round(v * 10 * 1e6) / 1e6), 'pyöristys 0,1');
    }
  }
  // Yhdistelmä on sovelluksen oma (sama haku ja blendForecast)
  const hk = STATIONS[0];
  const fc = blendForecast(await fetchAll(hk.lat, hk.lon, { fetchFn: net(NOW), now: NOW }), { nowMs: NOW });
  const i = fc.hours.findIndex((h) => h.t === '2026-11-29T12:00'); // 10.00 UTC
  assert.equal(run.stations[hk.fmisid].s.blend.t[3], Math.round(fc.hours[i].temp * 10) / 10);

  const obsFiles = readdirSync(join(dir, 'obs')).sort();
  assert.deepEqual(obsFiles, ['2026-11-28.json', '2026-11-29.json']);
  const o = json(join(dir, 'obs', '2026-11-29.json'));
  assert.equal(o.stations[hk.fmisid].name, 'Helsinki Kaisaniemi');
  assert.ok(Object.values(o.stations[hk.fmisid].h).every((r) => Array.isArray(r) && r.length === 3));

  const raw = readFileSync(join(dir, 'summary.json'), 'utf8');
  assert.ok(raw.length < 200_000);
  const s = JSON.parse(raw);
  assert.equal(s.since, new Date(epochHour(NOW) * HOUR_MS).toISOString());
  assert.equal(s.runs, 2);
  assert.ok(s.buckets['0-6'].blend.temp.n > 0, 'ensimmäisen ajon tunnit on jo verrattu');
  const p = parseSummary(s);
  assert.equal(accuracyInfo(p).state, 'early');
  rmSync(dir, { recursive: true });
});

test('epäonnistunut malli ja asema eivät kaada ajoa; vika kirjataan', async () => {
  const dir = tmp();
  const bad = STATIONS[3];
  const fetchFn = net(NOW, (u) => {
    if (u.hostname === 'api.open-meteo.com' && u.searchParams.get('models') === 'gfs_seamless') return new Response('{"error":true,"reason":"Palvelinvirhe"}', { status: 500 });
    if (u.hostname === 'api.open-meteo.com' && u.searchParams.get('latitude') === bad.lat.toFixed(2)) return new Error('fetch failed');
  });
  const r = await collect({ retrySleep: async () => {}, dir, fetchFn, nowMs: NOW });
  assert.equal(r.wrote, true);
  assert.equal(r.stats.stations, 9);
  const run = gz(join(dir, 'forecasts', '2026-11-29.json.gz')).runs[epochHour(NOW)];
  assert.equal(run.stations[bad.fmisid], undefined);
  const hk = run.stations[STATIONS[0].fmisid];
  assert.equal(hk.s.gfs, undefined);
  assert.equal(hk.fail.gfs, 'Palvelinvirhe');
  assert.ok(hk.s.blend && hk.s.ecmwf);
  assert.ok(r.warnings.some((w) => w.startsWith('Helsinki Kaisaniemi: gfs (Palvelinvirhe)')));
  assert.ok(r.warnings.some((w) => w.startsWith(`${bad.name}:`)));
  rmSync(dir, { recursive: true });
});

test('havaintopalvelu alhaalla: ennusteet tallentuvat, havaintoja ei kosketa; yhteishaun vika kokeilee asema kerrallaan', async () => {
  const dir = tmp();
  await collect({ retrySleep: async () => {}, dir, fetchFn: net(NOW), nowMs: NOW });
  const before = readFileSync(join(dir, 'obs', '2026-11-29.json'));
  const later = NOW + 6 * HOUR_MS;
  const down = net(later, (u) => (u.hostname === 'opendata.fmi.fi' ? new Error('fetch failed') : null));
  const r = await collect({ retrySleep: async () => {}, dir, fetchFn: down, nowMs: later });
  assert.equal(r.wrote, true);
  assert.equal(r.stats.obsStations, 0);
  assert.equal(down.calls.filter((u) => u.includes('opendata.fmi.fi')).length, 11, 'yhteishaku + 10 yksittäistä');
  assert.ok(r.warnings.some((w) => /havainnot: havaintoja ei saatu/.test(w)));
  assert.ok(readFileSync(join(dir, 'obs', '2026-11-29.json')).equals(before));
  assert.equal(Object.keys(gz(join(dir, 'forecasts', '2026-11-29.json.gz')).runs).length, 2);
  // Yhteishaku hylätään (esim. liian pitkä kysely), yksittäiset onnistuvat
  const multiFails = net(later + HOUR_MS, (u) => (u.hostname === 'opendata.fmi.fi' && u.searchParams.getAll('fmisid').length > 1 ? new Response('<ExceptionReport/>', { status: 400 }) : null));
  const r2 = await collect({ retrySleep: async () => {}, dir, fetchFn: multiFails, nowMs: later + HOUR_MS });
  assert.equal(r2.stats.obsStations, 10);
  assert.ok(r2.warnings.some((w) => /yhteishaku epäonnistui \(HTTP 400\)/.test(w)));
  rmSync(dir, { recursive: true });
});

test('kaikki palvelut alhaalla: mitään ei kirjoiteta, aiempi data säilyy tavulleen', async () => {
  const dir = tmp();
  await collect({ retrySleep: async () => {}, dir, fetchFn: net(NOW), nowMs: NOW });
  const before = snapshotDir(dir);
  const r = await collect({ retrySleep: async () => {}, dir, fetchFn: net(NOW + 6 * HOUR_MS, () => new Error('fetch failed')), nowMs: NOW + 6 * HOUR_MS });
  assert.equal(r.wrote, false);
  assert.deepEqual(snapshotDir(dir), before);
  // Tyhjä kansio pysyy tyhjänä
  const empty = tmp();
  assert.equal((await collect({ retrySleep: async () => {}, dir: empty, fetchFn: net(NOW, () => new Response('', { status: 503 })), nowMs: NOW })).wrote, false);
  assert.deepEqual(readdirSync(empty), []);
  rmSync(dir, { recursive: true });
  rmSync(empty, { recursive: true });
});

test('lukukelvoton päivätiedosto siirretään sivuun eikä sitä kirjoiteta yli', async () => {
  const dir = tmp();
  mkdirSync(join(dir, 'forecasts'), { recursive: true });
  mkdirSync(join(dir, 'obs'), { recursive: true });
  writeFileSync(join(dir, 'forecasts', '2026-11-29.json.gz'), 'ei gzip');
  writeFileSync(join(dir, 'obs', '2026-11-29.json'), '{rikki');
  writeFileSync(join(dir, 'summary.json'), 'rikki');
  const r = await collect({ retrySleep: async () => {}, dir, fetchFn: net(NOW), nowMs: NOW });
  assert.equal(r.wrote, true);
  const h = epochHour(NOW);
  assert.equal(readFileSync(join(dir, 'forecasts', `2026-11-29.json.gz.rikki-${h}`), 'utf8'), 'ei gzip');
  assert.equal(readFileSync(join(dir, 'obs', `2026-11-29.json.rikki-${h}`), 'utf8'), '{rikki');
  assert.equal(Object.keys(gz(join(dir, 'forecasts', '2026-11-29.json.gz')).runs).length, 1);
  assert.equal(json(join(dir, 'summary.json')).v, 1);
  assert.equal(r.warnings.filter((w) => /lukukelvoton/.test(w)).length, 2);
  rmSync(dir, { recursive: true });
});

test('yli 45 päivää vanha raakadata poistetaan', () => {
  const dir = tmp();
  mkdirSync(join(dir, 'forecasts'), { recursive: true });
  mkdirSync(join(dir, 'obs'), { recursive: true });
  for (const f of ['2026-10-14.json.gz', '2026-10-15.json.gz', '2026-10-14.json.gz.rikki-1', '2026-11-28.json.gz']) writeFileSync(join(dir, 'forecasts', f), 'x');
  for (const f of ['2026-10-13.json', '2026-10-15.json']) writeFileSync(join(dir, 'obs', f), '{}');
  const removed = prune(dir, NOW).sort();
  assert.deepEqual(removed, ['forecasts/2026-10-14.json.gz', 'forecasts/2026-10-14.json.gz.rikki-1', 'obs/2026-10-13.json']);
  assert.deepEqual(readdirSync(join(dir, 'forecasts')).sort(), ['2026-10-15.json.gz', '2026-11-28.json.gz']);
  rmSync(dir, { recursive: true });
});

test('kahden viikon ajot: sovellus näyttää tulokset, ja haaran koko pysyy pienenä', async () => {
  const dir = tmp();
  const start = Date.parse('2026-11-14T07:23:00Z');
  for (let k = 0; k < 15 * 2; k++) {
    const now = start + k * 12 * HOUR_MS;
    const r = await collect({ retrySleep: async () => {}, dir, fetchFn: net(now), nowMs: now });
    assert.equal(r.wrote, true);
  }
  const s = json(join(dir, 'summary.json'));
  assert.ok(s.days >= 14, `päiviä ${s.days}`);
  assert.equal(s.since, '2026-11-14T07:00:00.000Z');
  const a = accuracyInfo(parseSummary(s));
  assert.equal(a.state, 'ready');
  assert.match(a.lines[0], /^Viimeisen 1\d päivän aikana lämpötila osui keskimäärin ±\d,\d°/);
  // Kaksi ajoa päivässä: 4 ajoa päivässä olisi tuplat. 45 päivää oltava selvästi alle 20 Mt.
  const perDay = readdirSync(join(dir, 'forecasts')).map((f) => readFileSync(join(dir, 'forecasts', f)).length);
  const avg = perDay.reduce((x, y) => x + y, 0) / perDay.length;
  assert.ok(avg * 2 * 45 < 5_000_000, `päivätiedosto ${Math.round(avg / 1024)} kt`);
  rmSync(dir, { recursive: true });
});

test('komentorivi: --dry-run kirjoittaa kansioon ilman verkkoa (--demo), väärä käyttö kertoo ohjeen', () => {
  const dir = join(tmp(), 'uusi');
  const r = spawnSync(process.execPath, [TOOL, '--dry-run', dir, '--demo', '--now', '2026-11-29T07:23:00Z'], { encoding: 'utf8', env: { ...process.env, GITHUB_ACTIONS: '' } });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Tallennettu: 10\/10 asemaa/);
  assert.match(r.stdout, /0-6 h yhdistelmä: lämpötila MAE/);
  assert.ok(existsSync(join(dir, 'summary.json')));
  const u = spawnSync(process.execPath, [TOOL], { encoding: 'utf8' });
  assert.equal(u.status, 2);
  assert.match(u.stderr, /Käyttö/);
  const t = spawnSync(process.execPath, [TOOL, dir, '--now', 'eilen'], { encoding: 'utf8' });
  assert.equal(t.status, 2);
  rmSync(dirname(dir), { recursive: true });
});

test('ohimenevä verkkovirhe: epäonnistuneet mallit haetaan uudelleen, eikä asema jää pois', async () => {
  const dir = tmp();
  const seen = new Set();
  const waits = [];
  // Jokainen säämallihaku kaatuu ensimmäisellä kerralla verkkovirheeseen (kuten runnerin alussa) ja onnistuu uusinnassa
  const fetchFn = net(NOW, (u) => {
    if (u.hostname !== 'api.open-meteo.com' || seen.has(u.href)) return null;
    seen.add(u.href);
    return new Error('fetch failed');
  });
  const r = await collect({ dir, fetchFn, nowMs: NOW, stations: STATIONS, retrySleep: async (ms) => waits.push(ms) });
  assert.equal(r.stats.stations, STATIONS.length);
  assert.equal(r.stats.modelsFailed, 0);
  assert.ok(waits.length >= 1 && waits.every((ms) => ms > 0));
});

test('asematunniste ei palauta havaintoja: lähin asema haetaan koordinaateista ja tunniste kerrotaan', async () => {
  const dir = tmp();
  const bad = STATIONS[3].fmisid;
  const st = STATIONS.find((s) => s.fmisid === bad);
  const fetchFn = net(NOW, (u) => {
    if (u.hostname !== 'opendata.fmi.fi') return null;
    const start = Date.parse(u.searchParams.get('starttime'));
    const end = Date.parse(u.searchParams.get('endtime'));
    if (u.searchParams.get('latlon')) {
      const xml = syntheticObsSeries({ fmisids: [String(bad)], startMs: start, endMs: end, nowMs: NOW }).replaceAll(`>${bad}<`, '>999001<');
      return new Response(xml, { headers: { 'content-type': 'text/xml' } });
    }
    const ids = u.searchParams.getAll('fmisid').filter((id) => Number(id) !== bad);
    return new Response(syntheticObsSeries({ fmisids: ids, startMs: start, endMs: end, nowMs: NOW }), { headers: { 'content-type': 'text/xml' } });
  });
  const r = await collect({ dir, fetchFn, nowMs: NOW, retrySleep: async () => {} });
  assert.equal(r.stats.obsStations, STATIONS.length);
  assert.ok(r.warnings.some((w) => w.includes(st.name) && w.includes('999001')), r.warnings.join('\n'));
  assert.ok(fetchFn.calls.some((c) => c.includes('latlon=')));
});

test('asema, jonka kaikki mallit kaatuvat verkkovirheeseen, haetaan vielä kerran ajon lopussa', async () => {
  const dir = tmp();
  const first = STATIONS[0];
  let phase = 'alku';
  const waits = [];
  // Ensimmäisen aseman haut kaatuvat, kunnes muut asemat on käyty läpi (runnerin alun verkkovika)
  const fetchFn = net(NOW, (u) => {
    if (u.hostname !== 'api.open-meteo.com') return null;
    const lat = Number(u.searchParams.get('latitude'));
    if (Math.abs(lat - first.lat) > 0.01) {
      phase = 'muut';
      return null;
    }
    return phase === 'alku' ? new Error('fetch failed') : null;
  });
  const r = await collect({ dir, fetchFn, nowMs: NOW, retrySleep: async (ms) => waits.push(ms) });
  assert.equal(r.stats.stations, STATIONS.length);
  assert.ok(!r.warnings.some((w) => w.startsWith(first.name + ':')), r.warnings.join('\n'));
});
