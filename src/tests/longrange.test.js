import test from 'node:test';
import assert from 'node:assert/strict';
import { parseEnsemble, quantile, longDays, longWeeks, normalsFrom, normalSpans, weekTrend, fetchEnsemble, fetchLongRange, longView, ENSEMBLES, ensUrl } from '../js/longrange.js';
import { syntheticEnsemble, syntheticArchive, makeDemoFetch } from '../js/demo.js';

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
test.beforeEach(() => mem.clear());

const NOW = Date.UTC(2026, 11, 12, 10);
const TODAY = '2026-12-12';
const VARS = ['temperature_2m_max', 'temperature_2m_min', 'temperature_2m_mean', 'precipitation_sum', 'snowfall_sum'];
const json = (b, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });

test('parseEnsemble: kontrolliajo ja jäsenet, keskilämpötila lasketaan tarvittaessa', () => {
  const s = parseEnsemble(syntheticEnsemble({ lat: 60.45, lon: 22.27, modelId: 'gfs05', nowMs: NOW, days: 35, vars: VARS }));
  assert.equal(s.dates.length, 35);
  assert.equal(s.dates[0], TODAY);
  assert.equal(s.v.tmax.length, 31);
  const noMean = parseEnsemble({ daily: { time: ['2026-12-12'], temperature_2m_max: [4], temperature_2m_min: [0], temperature_2m_max_member01: [6], temperature_2m_min_member01: [2] } });
  assert.deepEqual(noMean.v.tmean, [[2], [4]]);
  assert.equal(parseEnsemble({ daily: { time: [] } }), null);
  assert.equal(parseEnsemble(null), null);
});

test('quantile interpoloi', () => {
  assert.equal(quantile([1, 2, 3, 4, 5], 0.5), 3);
  assert.equal(quantile([0, 10], 0.1), 1);
  assert.equal(quantile([], 0.5), null);
});

const sets = () => [
  { ...parseEnsemble(syntheticEnsemble({ lat: 60.45, lon: 22.27, modelId: 'ecmwf_ifs025', nowMs: NOW, days: 15, vars: VARS })), label: 'ECMWF-parvi', members: 51 },
  { ...parseEnsemble(syntheticEnsemble({ lat: 60.45, lon: 22.27, modelId: 'gfs05', nowMs: NOW, days: 35, vars: VARS })), label: 'GFS-parvi', members: 31 },
];

test('longDays: päivät 8–16, vaihteluväli järjestyksessä, parvet yhdistetään', () => {
  const days = longDays(sets(), '2026-12-19', '2026-12-27');
  assert.equal(days.length, 9);
  assert.equal(days[0].n, 82); // ECMWF 51 + GFS 31
  assert.equal(days.at(-1).n, 31); // ECMWF loppuu 15 vrk:n jälkeen
  for (const d of days) {
    assert.ok(d.tmax.lo <= d.tmax.mid && d.tmax.mid <= d.tmax.hi);
    assert.ok(d.pWet >= 0 && d.pWet <= 1);
  }
  assert.equal(longDays(sets(), '2027-02-01', '2027-02-03').length, 0);
});

test('longWeeks: viikot 3–5 ja suunta normaaliin verrattuna', () => {
  const w = longWeeks(sets(), TODAY, { weeks: { 3: { t: 20, precip: 5 }, 4: { t: -30, precip: 5 } }, years: 10 });
  assert.deepEqual(w.map((x) => x.k), [3, 4, 5]);
  assert.equal(w[0].from, '2026-12-26');
  assert.equal(w[0].to, '2027-01-01');
  assert.equal(w[0].n, 31);
  assert.equal(w[0].pWarm, 0);
  assert.equal(weekTrend(w[0]).text, 'Tavallista kylmempää');
  assert.equal(w[1].pWarm, 1);
  assert.equal(weekTrend(w[1]).text, 'Tavallista lämpimämpää');
  assert.equal(w[2].normal, null);
  assert.equal(weekTrend(w[2]), null);
  assert.equal(weekTrend({ ...w[0], pWarm: 0.5 }).cls, 'even');
});

test('normalSpans: samat kalenteripäivät edellisinä vuosina, vuodenvaihde ja karkauspäivä', () => {
  const s = normalSpans(TODAY);
  assert.equal(s.length, 10);
  assert.deepEqual(s[0], ['2025-12-26', '2026-01-15']);
  assert.deepEqual(normalSpans('2026-12-25')[0], ['2026-01-08', '2026-01-28']);
  assert.equal(normalSpans('2028-02-15')[0][0], '2027-02-28');
});

test('normalsFrom: viikkokeskiarvot, liian vähän vuosia = ei normaalia', () => {
  const ys = normalSpans(TODAY).map(([s, e]) => syntheticArchive({ lat: 60.45, lon: 22.27, start: s, end: e }));
  const n = normalsFrom(ys);
  assert.equal(n.years, 10);
  assert.ok(Number.isFinite(n.weeks[3].t) && Number.isFinite(n.weeks[5].precip));
  assert.equal(normalsFrom(ys.slice(0, 2)), null);
});

test('fetchEnsemble: tuntematon malli tai muuttuja (400) -> seuraava vaihtoehto; muu virhe heti', async () => {
  const asked = [];
  const demo = makeDemoFetch({ nowMs: NOW });
  const fetchFn = async (url) => {
    const u = new URL(url);
    asked.push(`${u.searchParams.get('models')}:${u.searchParams.get('daily').split(',').length}`);
    if (u.searchParams.get('models') === 'gfs05') return json({ error: true, reason: 'Invalid model' }, 400);
    if (u.searchParams.get('daily').includes('snowfall_sum')) return json({ error: true, reason: 'Invalid variable' }, 400);
    return demo(url);
  };
  const s = await fetchEnsemble(ENSEMBLES[1], 60.45, 22.27, { fetchFn });
  assert.deepEqual(asked, ['gfs05:5', 'gfs05:3', 'ncep_gefs05:5', 'ncep_gefs05:3']);
  assert.equal(s.members, 31);
  await assert.rejects(fetchEnsemble(ENSEMBLES[0], 60.45, 22.27, { fetchFn: async () => json({ reason: 'x' }, 503) }), /503|x/);
});

test('fetchLongRange: muistaa tuloksen, toimii ilman normaaleja ja yhdellä parvella', async () => {
  let n = 0;
  const demo = makeDemoFetch({ nowMs: NOW });
  const fetchFn = async (url) => {
    n++;
    if (url.includes('archive-api')) return json({ reason: 'down' }, 500);
    if (url.includes('ecmwf')) return json({ reason: 'down' }, 503);
    return demo(url);
  };
  const d = await fetchLongRange(60.45, 22.27, TODAY, { fetchFn, now: NOW });
  assert.equal(d.sets.length, 1);
  assert.equal(d.normals, null);
  const v = longView(d, TODAY, '2026-12-18');
  assert.equal(v.days.length, 9);
  assert.equal(v.weeks.length, 3);
  assert.equal(v.weeks[0].normal, null);
  const before = n;
  await fetchLongRange(60.45, 22.27, TODAY, { fetchFn, now: NOW + 3600e3 });
  assert.equal(n - before, 10, 'parvet tulevat muistista, normaaleja yritetään uudelleen');
  await assert.rejects(fetchLongRange(61, 25, TODAY, { fetchFn: async () => json({ reason: 'x' }, 503), now: NOW }));
});

test('ensUrl: päiväarvot, paikallinen aikavyöhyke ja pyöristetty sijainti', () => {
  const u = new URL(ensUrl(60.4518, 22.2666, 'gfs05', 35));
  assert.equal(u.searchParams.get('latitude'), '60.45');
  assert.equal(u.searchParams.get('forecast_days'), '35');
  assert.equal(u.searchParams.get('timezone'), 'auto');
  assert.ok(u.searchParams.get('daily').includes('temperature_2m_mean'));
});

test('longWeeks: vajaa viimeinen viikko lasketaan saatavilla olevista päivistä (vähintään 4)', () => {
  const g = sets()[1];
  const cut = (n) => ({ ...g, v: Object.fromEntries(Object.entries(g.v).map(([k, rows]) => [k, rows.map((r) => r.map((x, i) => (i >= n ? null : x)))])) });
  // 33 päivää dataa: viikko 5 (päivät 28–34) kattaa 5 päivää
  const w = longWeeks([cut(33)], TODAY);
  assert.deepEqual(w.map((x) => [x.k, x.days]), [[3, 7], [4, 7], [5, 5]]);
  // ajo loppuu kesken päivän: viimeinen päivä puuttuu osalta jäsenistä, se jätetään pois mutta jäsenet säilyvät
  const half = { ...g, v: Object.fromEntries(Object.entries(g.v).map(([k, rows]) => [k, rows.map((r, m) => r.map((x, i) => (i === 34 && m % 2 ? null : x)))])) };
  const w5 = longWeeks([half], TODAY).find((x) => x.k === 5);
  assert.equal(w5.days, 6);
  assert.equal(w5.n, 31);
  // vain 3 päivää: ei viikkoa
  assert.deepEqual(longWeeks([cut(31)], TODAY).map((x) => x.k), [3, 4]);
});
