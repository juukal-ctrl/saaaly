// Ennusteiden historiallinen validointi (js/validation.js): tilannekuva, havaintojen jäsennys, parit, tunnusluvut ja tiivistelmä.
// Synteettinen data: virheet tiedetään etukäteen, joten tunnusluvut voi tarkistaa tarkasti. Mukana kesäaikapäivät ja puuttuvat havainnot.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  hourKeys,
  snapshotStation,
  parseObsSeries,
  mergeObs,
  obsIndex,
  accumulate,
  finalize,
  leadBucket,
  buildSummary,
  parseSummary,
  mergeLeads,
  accuracyInfo,
  obsSeriesUrl,
  epochHour,
  STATIONS,
  HOUR_MS,
  VALIDATION_URL,
} from '../js/validation.js';
import { parseModelResponse } from '../js/weather.js';
import { blendForecast } from '../js/blend.js';
import { MODELS } from '../js/models.js';
import { syntheticResponse, syntheticValidation } from '../js/demo.js';

const FIX = join(dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fmi-wfs-timevaluepair.xml');
const TZ = 'Europe/Helsinki';
const H = (iso) => Date.parse(iso) / HOUR_MS;

test('tiivistelmä haetaan validation-data-haarasta', () => {
  assert.equal(VALIDATION_URL, 'https://raw.githubusercontent.com/juukal-ctrl/saaaly/validation-data/summary.json');
  assert.equal(STATIONS.length, 10);
  assert.equal(new Set(STATIONS.map((s) => s.fmisid)).size, 10);
  for (const s of STATIONS) assert.ok(s.lat > 59.5 && s.lat < 70.1 && s.lon > 19 && s.lon < 31.6 && Number.isInteger(s.fmisid), s.name);
});

test('hourKeys: tavallinen päivä, syksyn toistuva tunti (ensimmäinen esiintymä) ja kevään puuttuva tunti', () => {
  assert.deepEqual(hourKeys(['2026-11-29T00:00', '2026-11-29T01:00'], TZ), [H('2026-11-28T22:00Z'), H('2026-11-28T23:00Z')]);
  // 25.10.2026: 03:00 EEST = 00:00 UTC; toistuva 03:00 EET (01:00 UTC) puuttuu sovelluksen aikajanalta
  const fall = hourKeys(['2026-10-25T02:00', '2026-10-25T03:00', '2026-10-25T04:00'], TZ);
  assert.deepEqual(fall, [H('2026-10-24T23:00Z'), H('2026-10-25T00:00Z'), H('2026-10-25T02:00Z')]);
  // 29.3.2026: klo 3 → 4; 02:00 EET = 00:00 UTC, 04:00 EEST = 01:00 UTC
  const spring = hourKeys(['2026-03-29T02:00', '2026-03-29T04:00'], TZ);
  assert.deepEqual(spring, [H('2026-03-29T00:00Z'), H('2026-03-29T01:00Z')]);
  assert.deepEqual(hourKeys(['2026-11-29T00:00'], 'UTC'), [H('2026-11-29T00:00Z')]);
  assert.deepEqual(hourKeys([], TZ), []);
});

/** Mallivastaukset synteettisestä datasta Unix-ajoin, kuten oikea haku (timeformat=unixtime). */
function results(nowMs, { lat = 60.45, lon = 22.27, only = null } = {}) {
  return MODELS.filter((m) => !only || only.includes(m.key)).map((m) => {
    const id = m.ids[0];
    const raw = syntheticResponse({ lat, lon, modelId: id, nowMs, unixtime: true });
    return { model: m, ok: true, id, data: parseModelResponse(structuredClone(raw), id), raw, ms: 1 };
  });
}

test('tilannekuva syksyn kellonsiirtopäivänä: arvot oikeilla UTC-tunneilla, sade välin alkuun, toistuva tunti puuttuu', () => {
  const now = Date.parse('2026-10-24T19:23:00Z'); // 22.23 EEST, seuraava yö siirtyy talviaikaan
  const res = results(now);
  const fc = blendForecast(res, { nowMs: now });
  const h0 = epochHour(now);
  const snap = snapshotStation(res, fc, h0);
  assert.deepEqual(Object.keys(snap.s).sort(), [...MODELS.map((m) => m.key), 'blend'].sort());
  assert.equal(snap.ids.ecmwf, 'ecmwf_ifs');
  for (const sr of Object.values(snap.s)) assert.equal(sr.t.length, 73);
  // Mallin oma sarja: lämpötila UTC-tunnilla h on raakavastauksen arvo samalla Unix-ajalla, myös toistuvalla tunnilla
  const ec = res.find((r) => r.model.key === 'ecmwf');
  const rawAt = (key, h) => ec.raw.hourly[key][ec.raw.hourly.time.indexOf(h * 3600)];
  const at00 = H('2026-10-25T00:00Z') - h0; // ensimmäinen klo 3 (EEST)
  const at01 = H('2026-10-25T01:00Z') - h0; // toistuva klo 3 (EET): sovellus pudottaa sen
  const at02 = H('2026-10-25T02:00Z') - h0;
  assert.equal(snap.s.ecmwf.t[at00], Math.round(rawAt('temperature_2m', h0 + at00) * 10) / 10);
  assert.equal(snap.s.ecmwf.t[at01], null);
  assert.equal(snap.s.ecmwf.t[at02], Math.round(rawAt('temperature_2m', h0 + at02) * 10) / 10);
  assert.equal(snap.s.blend.t[at01], null);
  assert.ok(Number.isFinite(snap.s.blend.t[at02]));
  // Sade: tilannekuvan väli [h, h+1) = rajapinnan arvo aikaleimalla h+1 (tunnin loppu)
  for (const L of [3, 10, 30, 60]) assert.equal(snap.s.ecmwf.p[L], Math.round(rawAt('precipitation', h0 + L + 1) * 10) / 10, `L=${L}`);
  // Todennäköisyys vain malleilla, joilla se on (esimerkissä ECMWF, ICON, UKMO, GFS, GEM) ja yhdistelmällä
  assert.ok(snap.s.ecmwf.pop && snap.s.blend.pop);
  assert.equal(snap.s.metno.pop, undefined);
  assert.ok(snap.s.blend.pop.every((v) => v == null || (Number.isInteger(v) && v >= 0 && v <= 100)));
  // Yhdistelmä on sama kuin sovelluksen tunti
  const hb = fc.hours.find((h) => h.t === '2026-10-25T05:00');
  assert.equal(snap.s.blend.t[H('2026-10-25T03:00Z') - h0], Math.round(hb.temp * 10) / 10);
});

test('tilannekuva kevään kellonsiirtopäivänä: jokainen UTC-tunti on mukana kerran', () => {
  const now = Date.parse('2026-03-28T19:23:00Z');
  const res = results(now, { only: ['ecmwf'] });
  const fc = blendForecast(res, { nowMs: now });
  const snap = snapshotStation(res, fc, epochHour(now));
  assert.equal(snap.s.ecmwf.t.filter((v) => v != null).length, 73);
  assert.equal(snap.s.blend.t.filter((v) => v != null).length, 73);
});

test('epäonnistunut malli ja puuttuva yhdistelmä eivät kaada tilannekuvaa', () => {
  const now = Date.parse('2026-11-29T07:23:00Z');
  const res = results(now, { only: ['ecmwf', 'icon'] });
  res[1] = { model: res[1].model, ok: false, id: 'icon_seamless', error: 'HTTP 500' };
  const snap = snapshotStation(res, null, epochHour(now));
  assert.deepEqual(Object.keys(snap.s), ['ecmwf']);
  assert.deepEqual(snapshotStation([], null, epochHour(now)), { ids: {}, s: {} });
});

test('havaintojen hakuosoite: useita asemia yhdellä kyselyllä, tasatunnit', () => {
  const u = new URL(obsSeriesUrl([100971, 102035], Date.parse('2026-11-28T01:00Z'), Date.parse('2026-11-29T07:00Z')));
  assert.equal(u.hostname, 'opendata.fmi.fi');
  assert.deepEqual(u.searchParams.getAll('fmisid'), ['100971', '102035']);
  assert.equal(u.searchParams.get('storedquery_id'), 'fmi::observations::weather::timevaluepair');
  assert.equal(u.searchParams.get('parameters'), 't2m,r_1h,ws_10min');
  assert.equal(u.searchParams.get('timestep'), '60');
  assert.equal(u.searchParams.get('starttime'), '2026-11-28T01:00:00Z');
  assert.equal(u.searchParams.get('endtime'), '2026-11-29T07:00:00Z');
});

test('WFS-vastaus: asemat tunnisteesta, NaN ja mahdottomat arvot puuttuvina, −1 mm poutana, vain tasatunnit', () => {
  const o = parseObsSeries(readFileSync(FIX, 'utf8'));
  assert.deepEqual(Object.keys(o).sort(), ['100971', '102035']);
  const hk = o[100971];
  assert.equal(hk.name, 'Helsinki Kaisaniemi');
  assert.equal(hk.lat, 60.17523);
  const h = (iso) => String(H(iso));
  assert.deepEqual(hk.h[h('2026-11-29T04:00Z')], [-1.2, 0, 3.4]);
  assert.deepEqual(hk.h[h('2026-11-29T06:00Z')], [null, 1.2, 3.9]);
  assert.deepEqual(hk.h[h('2026-11-29T07:00Z')], [-0.8, 0, null]); // r_1h = −1 -> 0 mm
  const kevo = o[102035];
  assert.deepEqual(kevo.h[h('2026-11-29T04:00Z')], [-14.3, null, 1.2]);
  assert.deepEqual(kevo.h[h('2026-11-29T07:00Z')], [-16.1, 0, null]); // 99 m/s hylätään
  assert.equal(Object.keys(kevo.h).length, 4, 'klo 7.30 ei ole tasatunti');
  assert.throws(() => parseObsSeries('<ExceptionReport><Exception>Invalid</Exception></ExceptionReport>'), /virheen/);
  assert.throws(() => parseObsSeries('<ei-xml'));
  assert.deepEqual(parseObsSeries('<wfs:FeatureCollection xmlns:wfs="x"></wfs:FeatureCollection>'), {});
});

test('havaintojen yhdistäminen: uusi arvo korvaa, puuttuva ei pyyhi, päivät UTC:n mukaan', () => {
  const h1 = H('2026-11-28T23:00Z');
  const h2 = H('2026-11-29T00:00Z');
  const byDay = { '2026-11-28': { v: 1, day: '2026-11-28', stations: { 100971: { name: 'Helsinki Kaisaniemi', h: { [h1]: [1.0, 0.2, 3.0] } } } } };
  const touched = mergeObs(byDay, { 100971: { name: 'Helsinki Kaisaniemi', h: { [h1]: [1.1, null, null], [h2]: [0.9, 0, 2.5] } }, 101004: { name: '', h: { [h2]: [null, null, null] } } });
  assert.deepEqual([...touched].sort(), ['2026-11-28', '2026-11-29']);
  assert.deepEqual(byDay['2026-11-28'].stations[100971].h[h1], [1.1, 0.2, 3.0]);
  assert.deepEqual(byDay['2026-11-29'].stations[100971].h[h2], [0.9, 0, 2.5]);
  assert.equal(byDay['2026-11-29'].stations[101004], undefined, 'pelkkiä puuttuvia arvoja ei tallenneta');
});

test('ikäluokat: 0–6, 6–24, 24–48 ja 48–72 h (72 h mukana)', () => {
  assert.equal(leadBucket(0), '0-6');
  assert.equal(leadBucket(5), '0-6');
  assert.equal(leadBucket(6), '6-24');
  assert.equal(leadBucket(23), '6-24');
  assert.equal(leadBucket(24), '24-48');
  assert.equal(leadBucket(48), '48-72');
  assert.equal(leadBucket(72), '48-72');
  assert.equal(leadBucket(73), null);
});

// Synteettinen ajo: ennuste tiedetään, havainnot tiedetään -> tunnusluvut lasketaan käsin
const H0 = H('2026-11-20T07:00Z');
const STA = '100971';
const fill = (n, f) => Array.from({ length: n }, (_, i) => f(i));
function run(h0, s) {
  return { issued: h0, stations: { [STA]: { s } } };
}
function obsFiles(map) {
  const files = {};
  for (const [h, row] of Object.entries(map)) {
    const day = new Date(Number(h) * HOUR_MS).toISOString().slice(0, 10);
    ((files[day] ||= { v: 1, day, stations: {} }).stations[STA] ||= { name: 'Helsinki Kaisaniemi', h: {} }).h[h] = row;
  }
  return Object.values(files);
}

test('lämpötila ja tuuli: MAE, bias ja RMSE ikäluokittain; puuttuva havainto ohitetaan ja lasketaan', () => {
  // Malli on 2° liian lämmin tunneilla 0–5 ja 1° liian kylmä 6–23; yhdistelmä osuu tasan
  const t = fill(73, (L) => 10 + (L < 6 ? 2 : -1));
  const obs = {};
  for (let L = 0; L < 73; L++) obs[H0 + L] = [10, 0, 5];
  delete obs[H0 + 3]; // puuttuva havainto
  obs[H0 + 4] = [null, 0, 5]; // lämpötila puuttuu, tuuli on
  const runs = [run(H0, { ecmwf: { t, p: fill(73, () => 0), w: fill(73, () => 6) }, blend: { t: fill(73, () => 10), p: fill(73, () => 0), w: fill(73, () => 5) } })];
  const { acc, missing, days } = accumulate(runs, obsIndex(obsFiles(obs)), { nowHour: H0 + 100 });
  const near = finalize(acc['0-6'].ecmwf);
  assert.deepEqual(near.temp, { mae: 2, bias: 2, rmse: 2, n: 4, blendMae: 0 });
  assert.equal(near.wind.n, 5);
  assert.equal(near.wind.bias, 1);
  const mid = finalize(acc['6-24'].ecmwf);
  assert.deepEqual(mid.temp, { mae: 1, bias: -1, rmse: 1, n: 18, blendMae: 0 });
  assert.equal(finalize(acc['48-72'].ecmwf).temp.n, 25);
  assert.equal(finalize(acc['0-6'].blend).temp.mae, 0);
  assert.equal(finalize(acc['0-6'].blend, true).temp.blendMae, undefined, 'yhdistelmällä ei ole vertailua itseensä');
  assert.equal(missing.temp, 4, 'kaksi puuttuvaa tuntia kahdessa sarjassa');
  assert.equal(missing.wind, 2);
  assert.deepEqual([...days], ['2026-11-20']);
});

test('RMSE painottaa suuria virheitä: virheet 0, 0, 0 ja 4', () => {
  const t = [10, 10, 10, 14];
  const obs = { [H0]: [10, 0, 1], [H0 + 1]: [10, 0, 1], [H0 + 2]: [10, 0, 1], [H0 + 3]: [10, 0, 1] };
  const { acc } = accumulate([run(H0, { gfs: { t, p: [], w: [] } })], obsIndex(obsFiles(obs)), { nowHour: H0 + 10 });
  const m = finalize(acc['0-6'].gfs).temp;
  assert.equal(m.mae, 1);
  assert.equal(m.rmse, 2);
  assert.equal(m.bias, 1);
});

test('sade: osumat, ohitukset ja väärät hälytykset (≥ 0,1 mm/h), havainto seuraavan tunnin r_1h:sta, Brier', () => {
  // Ennuste väleille [h, h+1); havainto r_1h aikaleimalla h+1
  const p = [0.5, 0.5, 0, 0, 0.1, 0.05];
  const pop = [80, 60, 10, 40, 50, null];
  const r1h = [0.3, 0, 0.2, 0, 0.0, 0.1]; // välin L sade
  const obs = {};
  r1h.forEach((v, L) => (obs[H0 + L + 1] = [1, v, 1]));
  const { acc } = accumulate([run(H0, { blend: { t: [], w: [], p, pop } })], obsIndex(obsFiles(obs)), { nowHour: H0 + 10 });
  const m = finalize(acc['0-6'].blend).precip;
  // L0 osuma, L1 väärä hälytys, L2 ohitus, L3 oikea pouta, L4 väärä hälytys (0,1 mm ennuste), L5 ohitus (0,05 < 0,1)
  assert.equal(m.hits, 1);
  assert.equal(m.falseAlarms, 2);
  assert.equal(m.misses, 2);
  assert.equal(m.correctNegatives, 1);
  assert.equal(m.n, 6);
  assert.equal(m.pod, 0.333);
  assert.equal(m.far, 0.667);
  assert.equal(m.precision, 0.333);
  // Brier: ((0.8-1)² + 0.6² + (0.1-1)² + 0.4² + 0.5²) / 5
  assert.equal(m.nBrier, 5);
  assert.equal(m.brier, Math.round(((0.04 + 0.36 + 0.81 + 0.16 + 0.25) / 5) * 1000) / 1000);
});

test('tulevia tunteja ei verrata eikä lasketa puuttuviksi; sade vaatii seuraavan tunnin havainnon', () => {
  const obs = { [H0]: [1, 0, 1], [H0 + 1]: [1, 0.5, 1] };
  const { acc, missing } = accumulate([run(H0, { blend: { t: [1, 1, 1], w: [1, 1, 1], p: [1, 1, 1] } })], obsIndex(obsFiles(obs)), { nowHour: H0 + 1 });
  const m = finalize(acc['0-6'].blend);
  assert.equal(m.temp.n, 2);
  assert.equal(m.precip.n, 1, 'vain väli [h0, h0+1) on jo havaittu');
  assert.equal(missing.temp, 0);
  assert.equal(missing.precip, 0);
});

test('kesäaikapäivä: tilannekuva ja havainnot pariutuvat UTC-tunnin mukaan (toistuva tunti ei tuplaannu)', () => {
  const now = Date.parse('2026-10-24T19:23:00Z');
  const res = results(now, { only: ['ecmwf'] });
  const fc = blendForecast(res, { nowMs: now });
  const h0 = epochHour(now);
  const snap = snapshotStation(res, fc, h0);
  // Havainto = mallin raaka-arvo UTC-ajalla: virhe 0 kaikilla tunneilla, jotka sovellus säilytti
  const raw = res[0].raw.hourly;
  const obs = {};
  for (let L = 0; L <= 73; L++) {
    const i = raw.time.indexOf((h0 + L) * 3600);
    obs[h0 + L] = [raw.temperature_2m[i], Math.round(raw.precipitation[i] * 10) / 10, raw.wind_speed_10m[i]]; // havaintoasema mittaa 0,1 mm:n tarkkuudella
  }
  const runs = [{ issued: h0, stations: { [STA]: snap } }];
  const { acc } = accumulate(runs, obsIndex(obsFiles(obs)), { nowHour: h0 + 200 });
  const all = mergeLeads({ ...Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, { ecmwf: finalize(v.ecmwf) }])) }, ['0-6', '6-24', '24-48', '48-72'], 'ecmwf');
  assert.equal(all.temp.n, 72, '73 tuntia, joista yksi (toistuva klo 3) puuttuu sovelluksen aikajanalta');
  assert.ok(all.temp.mae < 0.051, `virhe ${all.temp.mae}`); // vain pyöristys 0,1 asteeseen
  assert.equal(all.precip.hits + all.precip.misses + all.precip.falseAlarms + all.precip.correctNegatives, 72);
  assert.equal(all.precip.misses + all.precip.falseAlarms, 0, 'sade on samalla välillä kuin havainto');
});

test('mergeLeads yhdistää ikäluokat tarkasti (sama tulos kuin yhteisestä aineistosta)', () => {
  const b = {
    '0-6': { blend: { temp: { mae: 1, bias: 1, rmse: 1, n: 10 }, wind: { mae: 1, bias: 0, rmse: 1, n: 10 }, precip: { hits: 2, misses: 1, falseAlarms: 1, n: 10, brier: 0.1, nBrier: 10 } } },
    '6-24': { blend: { temp: { mae: 2, bias: -2, rmse: 3, n: 30 }, wind: { mae: 1, bias: 0, rmse: 1, n: 0 }, precip: { hits: 4, misses: 3, falseAlarms: 0, n: 30, brier: 0.2, nBrier: 30 } } },
  };
  const m = mergeLeads(b, ['0-6', '6-24'], 'blend');
  assert.equal(m.temp.n, 40);
  assert.equal(m.temp.mae, 1.75);
  assert.equal(m.temp.bias, -1.25);
  assert.equal(m.temp.rmse, Math.sqrt((1 * 10 + 9 * 30) / 40));
  assert.equal(m.wind.n, 10);
  assert.equal(m.precip.pod, 0.6);
  assert.equal(m.precip.precision, 6 / 7);
  assert.equal(m.precip.brier, 0.175);
  assert.equal(mergeLeads(b, ['24-48'], 'blend').temp.n, 0);
});

test('tiivistelmä: alkuhetki säilyy edellisestä, 30 päivän ikkuna, päivät, koko ja sovelluksen tarkistus', () => {
  const now = Date.parse('2026-12-31T07:30:00Z');
  const nowH = epochHour(now);
  const runs = [];
  const obs = {};
  for (let d = 40; d >= 1; d--) {
    const h0 = nowH - d * 24;
    runs.push(run(h0, { ecmwf: { t: fill(73, () => (d > 30 ? 13 : 11)), p: fill(73, () => 0), w: fill(73, () => 3) }, blend: { t: fill(73, () => (d > 30 ? 12 : 10.5)), p: fill(73, () => 0), w: fill(73, () => 3) } }));
  }
  for (let h = nowH - 41 * 24; h <= nowH; h++) obs[h] = [10, 0, 3];
  const prev = { since: '2026-11-15T07:00:00.000Z' };
  const s = buildSummary({ runs, obsFiles: obsFiles(obs), nowMs: now, prev });
  assert.equal(s.v, 1);
  assert.equal(s.since, '2026-11-15T07:00:00.000Z', 'mittauksen alku säilyy, vaikka vanhin raakadata on poistettu');
  assert.equal(s.days, 40);
  assert.equal(s.last30.days, 30);
  assert.deepEqual(s.series, ['ecmwf', 'blend']);
  assert.equal(s.last30.buckets['6-24'].blend.temp.mae, 0.5);
  assert.equal(s.last30.buckets['6-24'].ecmwf.temp.mae, 1);
  assert.equal(s.last30.buckets['6-24'].ecmwf.temp.blendMae, 0.5);
  assert.ok(s.buckets['6-24'].blend.temp.mae > 0.5, 'koko aineistossa mukana vanhempi, huonompi jakso');
  assert.equal(s.stations.length, 10);
  assert.ok(JSON.stringify(s).length < 200_000);
  const p = parseSummary(JSON.parse(JSON.stringify(s)));
  assert.equal(p.days, 40);
  assert.equal(p.last30.buckets['6-24'].blend.temp.mae, 0.5);
  assert.equal(p.since, Date.parse('2026-11-15T07:00:00Z'));
  // Ilman edellistä tiivistelmää alku on vanhin ajo
  assert.equal(buildSummary({ runs, obsFiles: [], nowMs: now }).since, new Date(runs[0].issued * HOUR_MS).toISOString());
  assert.equal(buildSummary({ runs: [], obsFiles: [], nowMs: now }).since, null);
});

test('parseSummary hylkää väärän muodon ja siivoaa kentät', () => {
  assert.throws(() => parseSummary(null), /muoto/);
  assert.throws(() => parseSummary({ v: 2, buckets: {} }), /muoto/);
  assert.throws(() => parseSummary({ v: 1, buckets: {} }), /aikaleima/);
  const p = parseSummary({
    v: 1,
    generatedAt: '2026-11-29T07:30:00Z',
    since: 'ei aika',
    days: -3,
    buckets: { '0-6': { blend: { temp: { mae: 'x', n: 5.5 }, precip: { pod: NaN } }, '<script>': {} }, '99-100': {} },
    last30: 'rikki',
  });
  assert.equal(p.since, null);
  assert.equal(p.days, 0);
  assert.deepEqual(Object.keys(p.buckets), ['0-6']);
  assert.deepEqual(Object.keys(p.buckets['0-6']), ['blend']);
  assert.equal(p.buckets['0-6'].blend.temp.mae, null);
  assert.equal(p.buckets['0-6'].blend.temp.n, 0);
  assert.equal(p.last30.days, 0);
});

test('tulkinta: ennen kahta viikkoa kerrotaan vain mittauksen alku', () => {
  const now = Date.parse('2026-12-02T12:00:00Z');
  const s = parseSummary({ ...syntheticValidation({ nowMs: now, days: 3 }), since: '2026-11-29T01:00:00Z' });
  const a = accuracyInfo(s);
  assert.equal(a.state, 'early');
  assert.equal(a.text, 'Osuvuuden mittaus alkoi 29.11. Tulokset näkyvät, kun vertailudataa on kertynyt kaksi viikkoa.');
  assert.equal(accuracyInfo(null), null);
});

test('tulkinta: tavallista suomea, ei prosentteja, ja vertailu parhaaseen yksittäiseen malliin', () => {
  const s = parseSummary(syntheticValidation({ nowMs: Date.parse('2026-12-31T12:00:00Z'), days: 40 }));
  const a = accuracyInfo(s);
  assert.equal(a.state, 'ready');
  assert.match(a.lines[0], /^Viimeisen 30 päivän aikana lämpötila osui keskimäärin ±\d,\d° \(huomisen ennuste ±\d,\d°\)\.$/);
  assert.match(a.lines[1], /^Kun satoi, sade oli ennusteessa \d+ kertaa 10:stä\. Kun ennuste lupasi sadetta, sitä tuli \d+ kertaa 10:stä\.$/);
  assert.match(a.lines[2], /^Yhdistelmä osui paremmin kuin yksikään yksittäinen malli: paras malli [\w-]+ ±\d,\d°\.$/);
  assert.doesNotMatch(a.lines.join(' ') + a.foot, /%|prosent/);
  // Malli parempi kuin yhdistelmä samoilla tunneilla
  const worse = structuredClone(s);
  for (const lb of ['0-6', '6-24']) worse.last30.buckets[lb].ecmwf.temp = { ...worse.last30.buckets[lb].ecmwf.temp, mae: 0.5 };
  assert.match(accuracyInfo(worse).lines[2], /^Paras yksittäinen malli ECMWF osui hieman paremmin: ±0,5°, yhdistelmä samoilla tunneilla ±\d,\d°\.$/);
  // 14–29 päivää: jakso kerrotaan oikein
  const mid = parseSummary(syntheticValidation({ nowMs: Date.parse('2026-12-31T12:00:00Z'), days: 18 }));
  assert.match(accuracyInfo(mid).lines[0], /^Viimeisen 18 päivän aikana/);
  // Vähän sadetunteja: sateesta ei kerrota
  const dry = structuredClone(s);
  for (const lb of ['0-6', '6-24']) dry.last30.buckets[lb].blend.precip = { ...dry.last30.buckets[lb].blend.precip, hits: 3, misses: 2 };
  assert.equal(accuracyInfo(dry).lines.some((l) => /satoi/.test(l)), false);
});
