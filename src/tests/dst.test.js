// Kesä- ja talviajan regressiotestit: pääennuste haetaan Unix-aikoina (timeformat=unixtime), ja paikallinen aika lasketaan
// aikavyöhyketietokannasta jokaiselle tunnille erikseen. Syksyllä Suomessa klo 4 (EEST) -> klo 3 (EET), keväällä klo 3 -> klo 4.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildUrl, parseModelResponse, localTimeline } from '../js/weather.js';
import { blendForecast, nowPosition } from '../js/blend.js';
import { MODELS } from '../js/models.js';
import { syntheticResponse } from '../js/demo.js';
import { localNow, zonedToUtcMs } from '../js/util.js';

const TZ = 'Europe/Helsinki';
const TURKU = { lat: 60.4518, lon: 22.2666 };
const sec = (iso) => Date.parse(iso) / 1000;

test('pääennuste pyydetään Unix-aikoina', () => {
  const u = new URL(buildUrl(60.45, 22.27, 'icon_seamless'));
  assert.equal(u.searchParams.get('timeformat'), 'unixtime');
  assert.equal(u.searchParams.get('timezone'), 'auto');
});

test('syksy: toistuva paikallinen tunti pidetään kerran, ja muuttujat pysyvät samassa tahdissa', () => {
  // 25.10.2026: klo 00:00 UTC = 03:00 EEST, 01:00 UTC = 03:00 EET (toistuu)
  const raw = ['2026-10-24T22:00Z', '2026-10-24T23:00Z', '2026-10-25T00:00Z', '2026-10-25T01:00Z', '2026-10-25T02:00Z'].map(sec);
  const vars = { temperature_2m: [1, 2, 3, 4, 5], precipitation: [0, 0, 0.3, 0.4, 0] };
  const time = localTimeline(raw, TZ, vars);
  assert.deepEqual(time, ['2026-10-25T01:00', '2026-10-25T02:00', '2026-10-25T03:00', '2026-10-25T04:00']);
  assert.deepEqual(vars.temperature_2m, [1, 2, 3, 5]);
  assert.deepEqual(vars.precipitation, [0, 0, 0.3, 0]);
  assert.equal(new Set(time).size, time.length);
});

test('kevät: paikallinen klo 3 puuttuu, muut tunnit oikeassa kohdassa', () => {
  // 28.3.2027: 00:00 UTC = 02:00 EET, 01:00 UTC = 04:00 EEST
  const raw = ['2027-03-27T23:00Z', '2027-03-28T00:00Z', '2027-03-28T01:00Z', '2027-03-28T02:00Z'].map(sec);
  assert.deepEqual(localTimeline(raw, TZ), ['2027-03-28T01:00', '2027-03-28T02:00', '2027-03-28T04:00', '2027-03-28T05:00']);
});

test('merkkijonoina tulevat ajat käytetään sellaisenaan', () => {
  const t = ['2026-10-14T00:00', '2026-10-14T01:00'];
  assert.equal(localTimeline(t, TZ), t);
});

function synth(nowMs, unixtime) {
  return MODELS.map((m) => {
    const id = m.ids[0];
    return { model: m, ok: true, id, data: parseModelResponse(syntheticResponse({ ...TURKU, modelId: id, nowMs, unixtime, scenario: 'clear' }), id), ms: 1 };
  });
}

for (const [name, nowIso] of [['syksyn', '2026-10-24T09:00:00Z'], ['kevään', '2027-03-27T09:00:00Z']]) {
  test(`${name} kellonsiirron yli: aikajana on yksikäsitteinen ja "nyt" osuu oikeaan paikalliseen tuntiin`, () => {
    const start = Date.parse(nowIso);
    const fc = blendForecast(synth(start, true), { nowMs: start });
    assert.equal(new Set(fc.time).size, fc.time.length, 'sama paikallinen tunti kahdesti');
    // Jokainen tunti vastaa täsmälleen yhtä UTC-hetkeä, ja peräkkäiset tunnit ovat tunnin päässä toisistaan (paitsi poistettu toistunut tunti)
    const ms = fc.time.map((t) => zonedToUtcMs(t, TZ));
    for (let i = 1; i < ms.length; i++) assert.ok(ms[i] - ms[i - 1] === 3600000 || ms[i] - ms[i - 1] === 7200000, `${fc.time[i - 1]} -> ${fc.time[i]}`);
    // Joka tunti seuraavan kahden vuorokauden ajan: nykyinen tunti on se, jonka paikallinen kellonaika näyttää
    for (let h = 0; h < 48; h++) {
      const now = start + h * 3600000 + 20 * 60000;
      const { idx } = nowPosition(fc, now);
      assert.equal(fc.time[idx], localNow(now, TZ).iso.slice(0, 13) + ':00', `klo ${new Date(now).toISOString()}`);
    }
  });
}

test('keväällä Unix-ajat ja merkkijonot tuottavat saman ennusteen', () => {
  const now = Date.parse('2027-03-27T09:00:00Z');
  const a = blendForecast(synth(now, true), { nowMs: now });
  const b = blendForecast(synth(now, false), { nowMs: now });
  assert.deepEqual(a.time, b.time);
  assert.deepEqual(a.hours.map((h) => h.temp), b.hours.map((h) => h.temp));
});
