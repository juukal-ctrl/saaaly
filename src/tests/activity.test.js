// Parhaat ajat (activity.js): tuntipisteet, ikkunan valinta, syyt, varaukset, viralliset varoitukset, pimeys, determinismi ja
// kesäaikaan siirtymisen päivä. Data on rakennettu käsin Unix-aikoina, joten paikallinen aika lasketaan kuten oikeassa sovelluksessa.

import test from 'node:test';
import assert from 'node:assert/strict';
import { recommend, bestTimes, hourScores, horizon, relevantWarnings, compactTimes, VERDICT, PROFILE } from '../js/activity.js';
import { blendForecast } from '../js/blend.js';
import { MODELS } from '../js/models.js';
import { parseModelResponse, BACKWARD } from '../js/weather.js';
import { localNow, zonedToUtcMs } from '../js/util.js';
import { hoursPageHtml, bestTimesHtml } from '../js/views.js';
import { answerQuestion } from '../js/answer.js';
import { compactForecast } from '../js/ai.js';

const TZ = 'Europe/Helsinki';
const TURKU = { lat: 60.4518, lon: 22.2666 };
const at = (iso) => zonedToUtcMs(iso, TZ); // paikallinen aika -> UTC ms

/**
 * Kaikki mallit saavat saman perussään (+10°, tuuli 3 m/s, kuivaa), jota fn(date, hour, key, k) muuttaa paikallisen ajan mukaan.
 * Aikajana alkaa paikallisen päivän start keskiyöstä ja kestää days vuorokautta.
 */
function build({ fn = () => ({}), start = '2026-10-14', days = 4 } = {}) {
  const t0 = at(`${start}T00:00`);
  const results = MODELS.map((m, k) => {
    const id = m.ids[0];
    const keys = ['temperature_2m', 'relative_humidity_2m', 'precipitation', 'snowfall', 'weather_code', 'cloud_cover', 'pressure_msl', 'wind_speed_10m', 'wind_gusts_10m', 'wind_direction_10m'];
    const hourly = { time: [] };
    keys.forEach((x) => (hourly[x] = []));
    for (let i = 0; i < days * 24; i++) {
      const ms = t0 + i * 3600000;
      const l = localNow(ms, TZ);
      const v = { temp: 10, precip: 0, wind: 3, gust: 5, cloud: 50, hum: 70, code: 2, ...fn(l.date, l.hour, m.key, k) };
      hourly.time.push(ms / 1000);
      hourly.temperature_2m.push(v.temp);
      hourly.relative_humidity_2m.push(v.hum);
      hourly.precipitation.push(v.precip);
      hourly.snowfall.push(0);
      hourly.weather_code.push(v.thunder ? 95 : v.precip >= 0.1 ? 61 : v.code);
      hourly.cloud_cover.push(v.cloud);
      hourly.pressure_msl.push(1012);
      hourly.wind_speed_10m.push(v.wind);
      hourly.wind_gusts_10m.push(v.gust);
      hourly.wind_direction_10m.push(225);
    }
    // Open-Meteo antaa sateen, puuskat ja säätunnuksen edelliseltä tunnilta: testidata kirjoitetaan jakson alun mukaan ja siirretään
    for (const v of BACKWARD) if (hourly[v]) hourly[v] = [hourly[v][0], ...hourly[v].slice(0, -1)];
    const data = parseModelResponse({ latitude: TURKU.lat, longitude: TURKU.lon, timezone: TZ, elevation: 10, hourly }, id);
    return { model: m, ok: true, id, data, ms: 1 };
  });
  return { results, fc: blendForecast(results, { nowMs: t0 }) };
}

const NOW = at('2026-10-14T20:04'); // ke 14.10.2026 klo 20.04: "huomenna" on to 15.10.
const D1 = '2026-10-15';
const idxOf = (fc, iso) => fc.hours.findIndex((h) => h.t === iso);
const rec = (fc, activity, o = {}) => recommend(fc, o.now ?? NOW, { activity, day: 'tomorrow', ...o });

// ---------- Tuntipisteet ----------

test('tuntipisteet: sade, puuskat, pakkanen ja helle vähentävät lajin herkkyyden mukaan', () => {
  const { fc } = build({
    fn: (d, h) => {
      if (d !== D1) return {};
      if (h === 12) return { precip: 2 };
      if (h === 14) return { wind: 9, gust: 17 };
      if (h === 15) return { temp: -15, wind: 2, gust: 3 };
      if (h === 16) return { temp: 29, hum: 40 };
      return {};
    },
  });
  const idxs = [11, 12, 14, 15, 16].map((h) => idxOf(fc, `${D1}T${h}:00`));
  const [walk, run, bike] = ['kävely', 'lenkki', 'pyöräily'].map((a) => hourScores(fc, idxs, a));
  assert.equal(walk[0].score, 100, 'leuto, kuiva ja tyyni päivätunti on täydellinen');
  assert.ok(walk[1].score < VERDICT.ok && walk[1].pen.rain > 40, 'kova sade');
  assert.ok(bike[2].score < VERDICT.ok, 'puuskat 17 m/s: pyöräily huono');
  assert.ok(walk[2].score >= VERDICT.good, 'samat puuskat eivät estä kävelyä');
  assert.ok(run[3].pen.cold < walk[3].pen.cold, 'juoksija sietää pakkasta paremmin');
  assert.ok(run[4].pen.heat > walk[4].pen.heat, 'juoksija kärsii helteestä enemmän');
  assert.ok(bike[0].score === 100 && bike[2].pen.wind > walk[2].pen.wind, 'pyöräily on herkin tuulelle');
});

test('liukkaus: jäätävä sade vähentää pyöräilyä ja lenkkiä enemmän kuin kävelyä', () => {
  const { fc } = build({ fn: (d, h) => (d === D1 && h >= 8 && h <= 11 ? { temp: -0.5, precip: 0.4, hum: 95 } : {}) });
  const i = idxOf(fc, `${D1}T09:00`);
  const p = Object.fromEntries(['kävely', 'lenkki', 'pyöräily'].map((a) => [a, hourScores(fc, [i], a)[0].pen.slip]));
  assert.ok(p.kävely > 0 && p.lenkki > p.kävely && p.pyöräily > p.lenkki, JSON.stringify(p));
  assert.deepEqual(PROFILE.pyöräily.slip.length, 4);
});

// ---------- Ikkunan valinta ----------

test('ikkuna: paras yhtenäinen 1–3 tunnin jakso sateen ja tuulen välissä', () => {
  const { fc } = build({ fn: (d, h) => (d !== D1 ? {} : h >= 7 && h <= 11 ? { precip: 1 } : h >= 17 ? { wind: 10, gust: 16 } : {}) });
  const r = rec(fc, 'kävely');
  assert.equal(r.verdict, 'hyvä');
  assert.equal(r.headline, 'Paras aika kävelylle huomenna klo 12–15.');
  assert.equal(r.time, 'klo 12–15');
  assert.equal(r.fromT, `${D1}T12:00`);
  assert.equal(r.toT, `${D1}T15:00`);
  assert.equal(r.to - r.from + 1, 3);
  assert.ok(r.reasons.includes('kuivaa'), r.reasons.join());
  // Tarkasteluväli on huomenna klo 7–22
  const hz = horizon(fc, NOW, { day: 'tomorrow' });
  assert.equal(fc.hours[hz.idxs[0]].t, `${D1}T07:00`);
  assert.equal(fc.hours[hz.idxs.at(-1)].t, `${D1}T21:00`);
});

test('tänään: väli alkaa nykyhetkestä ja päättyy klo 22; myöhään illalla siirrytään huomiseen', () => {
  const { fc } = build();
  const r = recommend(fc, at('2026-10-14T14:40'), { activity: 'lenkki', day: 'today' });
  assert.equal(r.day, 'today');
  assert.equal(r.fromT, '2026-10-14T15:00', 'kuluvan tunnin loppupuolella aloitetaan seuraavasta tunnista');
  const late = recommend(fc, at('2026-10-14T22:30'), { activity: 'lenkki', day: 'today' });
  assert.equal(late.day, 'tomorrow');
  assert.ok(late.rolled);
  assert.match(late.headline, /^Paras aika lenkille huomenna klo/);
});

// ---------- Syyt ----------

test('syyt: pakkanen tuntuu kuin -lämpötiloineen ja tuulen heikkeneminen', () => {
  const { fc } = build({ fn: (d) => (d === D1 ? { temp: -8, wind: 5, gust: 8 } : {}) });
  const r = rec(fc, 'kävely');
  assert.ok(r.reasons.some((x) => /^pakkasta −8° \(tuntuu −1\d°\)$/.test(x)), r.reasons.join(' | '));
  assert.ok(r.reasons.includes('kuivaa'));

  const { fc: f2 } = build({ fn: (d, h) => (d === D1 && h <= 12 ? { wind: 9, gust: 16 } : {}) });
  const r2 = rec(f2, 'kävely');
  assert.ok(r2.from >= idxOf(f2, `${D1}T13:00`), r2.time);
  assert.ok(r2.reasons.includes('tuuli heikkenee'), r2.reasons.join(' | '));
});

test('ei hyvää ikkunaa: rehellinen syy koko päivältä ja vähiten huono hetki', () => {
  const { fc } = build({ fn: (d) => (d === D1 ? { wind: 9, gust: 15.5 } : {}) });
  const bike = rec(fc, 'pyöräily');
  assert.equal(bike.verdict, 'huono');
  assert.equal(bike.headline, 'Huomenna ei hyvää ikkunaa pyöräilylle: puuskat yli 15 m/s koko päivän.');
  assert.equal(bike.note, 'Vähiten huono hetki klo 8–11.'); // klo 7 on vielä hämärää
  assert.equal(rec(fc, 'kävely').verdict, 'hyvä', 'kävelyyn sama tuuli ei estä');
});

test('ukkonen mainitaan ensin, vaikka sade vähentäisi enemmän', () => {
  const { fc } = build({ fn: (d) => (d === D1 ? { precip: 3, thunder: true, temp: 20 } : {}) });
  const r = rec(fc, 'lenkki');
  assert.equal(r.verdict, 'huono');
  assert.match(r.headline, /: ukkosen mahdollisuus koko päivän\.$/);
  assert.equal(r.reasons[0], 'ukkosen mahdollisuus');
});

// ---------- Varaukset ----------

test('varaus: mallit eri mieltä sateen alkamisesta (startLo–startHi)', () => {
  // Aamupäivä tuulinen; iltapäivällä mallit aloittavat sateen klo 16, 17 tai 18
  const { fc } = build({ fn: (d, h, key, k) => (d !== D1 ? {} : h <= 12 ? { wind: 9, gust: 16 } : h >= 16 + (k % 3) ? { precip: 1 } : {}) });
  const r = rec(fc, 'kävely');
  assert.equal(r.time, 'klo 13–16');
  assert.deepEqual(r.caveats, ['sade voi alkaa jo klo 16 mallista riippuen']);
});

// ---------- Viralliset varoitukset ----------

const warn = (event, severity, from, to) => ({ id: event, event, severity, onset: at(from), expires: at(to), areas: [] });

test('virallinen varoitus näytetään ensin ja laskee arviota', () => {
  const { fc } = build();
  assert.equal(rec(fc, 'kävely').verdict, 'hyvä');
  const yellow = [warn('Tuulivaroitus maa-alueille', 'Moderate', `${D1}T00:00`, '2026-10-16T00:00')];
  const r = rec(fc, 'kävely', { warnings: yellow });
  assert.equal(r.verdict, 'kohtalainen', 'keltainen varoitus laskee yhden pykälän');
  assert.ok(r.warning.inWindow);
  assert.equal(r.warning.text, 'Tuulivaroitus maa-alueille (keltainen) koko päivän');
  const orange = [warn('Ukkosvaroitus', 'Severe', `${D1}T00:00`, '2026-10-16T00:00')];
  const r2 = rec(fc, 'lenkki', { warnings: orange });
  assert.equal(r2.verdict, 'huono');
  assert.equal(r2.headline, 'Huomenna ei hyvää ikkunaa lenkille: ukkosvaroitus voimassa.');
  // Varoitus vain osan päivää: suositus siirtyy varoituksen ulkopuolelle, mutta varoitus kerrotaan silti
  const part = rec(fc, 'kävely', { warnings: [warn('Tuulivaroitus maa-alueille', 'Moderate', `${D1}T06:00`, `${D1}T12:00`)] });
  assert.equal(part.verdict, 'hyvä');
  assert.equal(part.warning.inWindow, false);
  assert.equal(part.warning.when, 'klo 7–12');
  assert.ok(part.from >= idxOf(fc, `${D1}T12:00`));
  // Näkymässä varoitus on ennen otsikkoa, ja painikkeen nimi kertoo sen
  const html = bestTimesHtml({ fc, nowMs: NOW, day: 'tomorrow', open: 'run', warnings: orange });
  const p = html.slice(html.indexOf('id="bt-run"'));
  assert.ok(p.indexOf('Ilmatieteen laitos:') >= 0 && p.indexOf('Ilmatieteen laitos:') < p.indexOf('ei hyvää ikkunaa'), 'varoitus ensin');
  assert.match(html, /<span class="sr-only">, varoitus: Ukkosvaroitus<\/span>/);
});

test('varoitusten rajaus: merivaroitus ei koske ulkoilua, liikennesää vain pyöräilyä', () => {
  const list = [warn('Tuulivaroitus merelle', 'Moderate', `${D1}T00:00`, '2026-10-16T00:00'), warn('Liikennesää', 'Moderate', `${D1}T00:00`, '2026-10-16T00:00'), warn('Maastopalovaroitus', 'Severe', `${D1}T00:00`, '2026-10-16T00:00')];
  assert.deepEqual(relevantWarnings(list, 'kävely'), []);
  assert.deepEqual(relevantWarnings(list, 'pyöräily').map((w) => w.kind), ['traffic']);
  const { fc } = build();
  assert.equal(rec(fc, 'kävely', { warnings: list }).warning, null);
  assert.equal(rec(fc, 'pyöräily', { warnings: list }).warning.title, 'Liikennesää');
});

// ---------- Pimeys ----------

test('pimeys: joulukuussa paras aika on valoisaan aikaan, ja pyöräily kärsii pimeästä eniten', () => {
  const { fc } = build({ start: '2026-12-14', days: 3 });
  const now = at('2026-12-14T12:00');
  const r = rec(fc, 'kävely', { now });
  const a = +r.fromT.slice(11, 13);
  const b = +r.toT.slice(11, 13);
  assert.ok(a >= 9 && b <= 16, `valoisa aika, ei ${r.time}`);
  assert.ok(r.reasons.includes('valoisaa'), r.reasons.join());
  // Illalla klo 16.30 jäljellä on vain pimeitä tunteja
  const eve = at('2026-12-14T16:30');
  const w = recommend(fc, eve, { activity: 'kävely', day: 'today' });
  const bike = recommend(fc, eve, { activity: 'pyöräily', day: 'today' });
  assert.ok(w.reasons.includes('pimeää'), w.reasons.join());
  assert.ok(bike.score < w.score, 'pyöräilyn pimeysvähennys on suurin');
});

// ---------- Determinismi ----------

test('sama syöte antaa saman tuloksen', () => {
  const opts = { fn: (d, h) => (d === D1 && h >= 9 && h <= 13 ? { precip: 0.6 } : {}) };
  const a = build(opts);
  const b = build(opts);
  const one = bestTimes(a.fc, NOW, { day: 'tomorrow' });
  assert.deepEqual(bestTimes(a.fc, NOW, { day: 'tomorrow' }), one, 'sama ennuste kahdesti');
  assert.deepEqual(bestTimes(b.fc, NOW, { day: 'tomorrow' }), one, 'uudelleen rakennettu ennuste');
  assert.equal(JSON.stringify(compactTimes(one)), JSON.stringify(compactTimes(bestTimes(b.fc, NOW, { day: 'tomorrow' }))));
  assert.equal(bestTimesHtml({ fc: a.fc, nowMs: NOW, day: 'tomorrow' }), bestTimesHtml({ fc: b.fc, nowMs: NOW, day: 'tomorrow' }));
});

// ---------- Kesäaika ----------

for (const [name, start, day] of [
  ['kevät (klo 3 puuttuu)', '2027-03-27', '2027-03-28'],
  ['syksy (klo 3 kahdesti)', '2026-10-24', '2026-10-25'],
]) {
  test(`kellonsiirron päivä: ${name}`, () => {
    const { fc } = build({ start, days: 3, fn: (d, h) => (d === day && h >= 7 && h <= 10 ? { precip: 1 } : {}) });
    const now = at(`${start}T20:00`);
    const hz = horizon(fc, now, { day: 'tomorrow' });
    assert.deepEqual(hz.idxs.map((i) => +fc.hours[i].t.slice(11, 13)), Array.from({ length: 15 }, (_, k) => 7 + k));
    const r = recommend(fc, now, { activity: 'kävely', day: 'tomorrow' });
    assert.equal(r.headline, 'Paras aika kävelylle huomenna klo 11–14.');
    assert.equal(zonedToUtcMs(r.toT, TZ) - zonedToUtcMs(r.fromT, TZ), 3 * 3600000);
    // Itse siirtopäivän yöllä "tänään" alkaa klo 6
    const night = recommend(fc, at(`${day}T01:30`), { activity: 'kävely', day: 'today' });
    assert.equal(night.hours[0].t, `${day}T06:00`);
    assert.equal(night.hours.length, 16);
  });
}

// ---------- Näkymä ----------

test('Tunnit-sivu: Parhaat ajat -rivi lajeittain, avattava saavutettavasti ja seuraa päivän valintaa', () => {
  const { fc } = build({ fn: (d) => (d === D1 ? { wind: 9, gust: 15.5 } : {}) });
  const html = hoursPageHtml({ fc, nowMs: at('2026-10-14T14:04'), day: 'tomorrow', btOpen: 'bike' });
  assert.match(html, /<h3 class="bt-h" id="bt-h">Parhaat ajat <span>huomenna<\/span><\/h3>/);
  assert.equal((html.match(/data-act="bt"/g) || []).length, 3);
  assert.match(html, /data-i="bike" aria-expanded="true" aria-controls="bt-bike"/);
  assert.match(html, /data-i="walk" aria-expanded="false" aria-controls="bt-walk"/);
  assert.match(html, /id="bt-walk" role="region" aria-label="Kävely: perustelut" hidden>/);
  assert.match(html, /id="bt-bike" role="region" aria-label="Pyöräily: perustelut">/);
  assert.match(html, /<span class="bt-n">Pyöräily<\/span><span class="bt-t">ei hyvää aikaa<\/span>/);
  assert.match(html, /<span class="bt-n">Kävely<\/span><span class="bt-t">klo \d+–\d+<\/span><span class="bt-v">hyvä<\/span>/);
  assert.ok(html.indexOf('class="bt"') < html.indexOf('id="strip"'), 'tuntilistan yläpuolella');
  const today = hoursPageHtml({ fc, nowMs: at('2026-10-14T14:04'), day: 'today' });
  assert.match(today, /Parhaat ajat <span>tänään<\/span>/);
});

// ---------- Chat ja Gemini ----------

const ctx = (fc, results, now, extra = {}) => ({ place: { name: 'Turku', ...TURKU }, fc, results, nowMs: now, last: null, geocode: async () => [], forecastFor: async () => ({ fc, results }), ...extra });

test('chat: paras aika lenkille, pyöräily töihin ja kävely tänään lasketaan Parhaiden aikojen kanssa samoin', async () => {
  const { fc, results } = build({ fn: (d, h) => (d === D1 && h >= 6 && h <= 9 ? { wind: 9, gust: 16 } : d === '2026-10-14' && h >= 15 && h <= 16 ? { precip: 1.2 } : {}) });
  const now = at('2026-10-14T14:04');
  const a = (await answerQuestion('Milloin paras aika lenkille?', ctx(fc, results, now))).text;
  const same = recommend(fc, now, { activity: 'lenkki', day: 'today', dayWord: true });
  assert.ok(a.startsWith(`**${same.headline}**`), a);
  assert.match(a, /^\*\*Paras aika lenkille tänään klo 14–15\.\*\*\nKuivaa, \+10° \(tuntuu \+\d°\), heikkotuulista, valoisaa\.\nToinen hyvä vaihtoehto: klo 17–18\./);
  const b = (await answerQuestion('Kannattaako pyöräillä töihin huomenna aamulla?', ctx(fc, results, now))).text;
  assert.match(b, /^\*\*Ei kovin hyvä ajankohta\.\*\* Huomenna aamulla ei hyvää ikkunaa pyöräilylle: puuskat yli 16 m\/s koko ajan\./);
  const c = (await answerQuestion('Hyvä hetki kävelylle tänään?', ctx(fc, results, now))).text;
  assert.match(c, /^\*\*Paras aika kävelylle tänään klo \d+–\d+\.\*\*/);
  assert.match(c, /Vältä klo 15–17: silloin sataa\./);
  // Virallinen varoitus kerrotaan ensimmäisenä
  const w = [warn('Ukkosvaroitus', 'Severe', '2026-10-14T12:00', '2026-10-15T00:00')];
  const d = (await answerQuestion('Milloin paras aika lenkille?', ctx(fc, results, now, { warnings: w }))).text;
  assert.match(d, /^\*\*Ilmatieteen laitoksen varoitus:\*\* Ukkosvaroitus \(oranssi\)/);
  assert.match(d, /ei hyvää ikkunaa lenkille: ukkosvaroitus voimassa/);
});

test('Geminin konteksti sisältää samat parhaat ajat', () => {
  const { fc } = build();
  const c = compactForecast(fc, at('2026-10-14T14:04'));
  assert.ok(c.parhaat_ajat.tanaan.kävely.startsWith('hyvä klo '), JSON.stringify(c.parhaat_ajat));
  assert.ok(c.parhaat_ajat.huomenna.pyöräily);
  const late = compactForecast(fc, at('2026-10-14T23:10'));
  assert.equal(late.parhaat_ajat.tanaan, undefined, 'klo 22 jälkeen vain huominen');
});
