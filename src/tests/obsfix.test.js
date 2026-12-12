import test from 'node:test';
import assert from 'node:assert/strict';
import { applyObs, obsCorrection, obsWeight, distFactor, OBS_MAX_C } from '../js/obsfix.js';
import { blendForecast, nowPosition, snapshot } from '../js/blend.js';
import { MODELS } from '../js/models.js';
import { parseModelResponse } from '../js/weather.js';
import { syntheticResponse } from '../js/demo.js';
import { certPageHtml } from '../js/views.js';

const NOW = Date.UTC(2026, 11, 12, 10, 30);
const results = MODELS.map((m) => {
  const id = m.ids[0];
  return { model: m, ok: true, id, data: parseModelResponse(syntheticResponse({ lat: 60.45, lon: 22.27, modelId: id, nowMs: NOW }), id), ms: 5 };
});
const fc = blendForecast(results, { nowMs: NOW });
const tempAt = (f, ms) => {
  const { idx, frac } = nowPosition(f, ms);
  return snapshot(f, idx, frac).temp;
};
const obs = (delta, extra = {}) => ({ value: tempAt(fc, NOW - 20 * 60000) + delta, t: NOW - 20 * 60000, km: 3, name: 'Turku Artukainen', ...extra });

test('havainto korjaa lähitunnit: täysi ero havaintohetkellä, vaimenee muutamassa tunnissa', () => {
  const o = obs(2);
  const f = applyObs(fc, o, NOW);
  assert.notEqual(f, fc);
  assert.ok(Math.abs(tempAt(f, o.t) - o.value) < 0.25, 'havaintohetkellä ennuste = havainto (lähellä oleva asema)');
  assert.ok(Math.abs(f.obsFix.d - 2 * distFactor(3)) < 1e-9);
  const later = (h) => tempAt(f, o.t + h * 3600e3) - tempAt(fc, o.t + h * 3600e3);
  assert.ok(later(3) > 0.6 && later(3) < 0.8, `3 h: ${later(3)}`);
  assert.ok(later(12) < 0.05, `12 h: ${later(12)}`);
  // menneet tunnit ja alkuperäinen ennuste ennallaan
  assert.equal(f.hours[0].temp, fc.hours[0].temp);
  assert.equal(fc.obsFix, undefined);
  // päivän ylin ja alin seuraavat korjattuja tunteja
  const today = f.days.find((d) => d.from <= nowPosition(f, NOW).idx && d.to >= nowPosition(f, NOW).idx);
  assert.equal(today.tmax, Math.max(...f.hours.slice(today.from, today.to + 1).map((h) => h.temp)));
  // vaihteluväli ja tuntuu-lämpötila siirtyvät samalla määrällä
  const i = nowPosition(f, NOW).idx;
  assert.ok(Math.abs(f.hours[i].feels - fc.hours[i].feels - f.hours[i].obsAdd) < 1e-9);
  assert.ok(Math.abs(f.hours[i].tHi - fc.hours[i].tHi - f.hours[i].obsAdd) < 1e-9);
});

test('korjaus on rajattu, pieni ero ohitetaan, vanha tai puuttuva havainto ei vaikuta', () => {
  assert.equal(applyObs(fc, obs(15), NOW).obsFix.d, OBS_MAX_C);
  const small = applyObs(fc, obs(0.2), NOW);
  assert.equal(small.obsFix.d, 0);
  assert.equal(small.hours, fc.hours, 'pieni ero: tunnit ennallaan');
  assert.equal(applyObs(fc, obs(3, { t: NOW - 2 * 3600e3 }), NOW), fc);
  assert.equal(applyObs(fc, null, NOW), fc);
  assert.equal(applyObs(fc, { value: NaN, t: NOW }, NOW), fc);
  assert.equal(obsCorrection(fc, obs(2, { t: NOW + 3600e3 }), NOW), null, 'tulevaisuuden aikaleima');
});

test('kaukainen asema vaikuttaa vähemmän', () => {
  assert.equal(distFactor(0), 1);
  assert.equal(distFactor(10), 1);
  assert.equal(distFactor(35), 0.5);
  assert.equal(distFactor(200), 0.45);
  assert.equal(distFactor(null), 0.7);
  assert.ok(applyObs(fc, obs(2, { km: 30 }), NOW).obsFix.d < applyObs(fc, obs(2, { km: 2 }), NOW).obsFix.d);
});

test('paino: menneet tunnit 0, havaintoa edeltävä tunti täysi, sitten e^(-t/3)', () => {
  assert.equal(obsWeight(NOW - 3 * 3600e3, NOW), 0);
  assert.equal(obsWeight(NOW - 3600e3, NOW), 1);
  assert.ok(Math.abs(obsWeight(NOW + 3 * 3600e3, NOW) - Math.exp(-1)) < 1e-9);
});

test('Varmuus-sivu vertaa havaintoa mallien yhdistelmään ja kertoo korjauksen', () => {
  const o = obs(2);
  const f = applyObs(fc, o, NOW);
  const html = certPageHtml({ fc: f, fcRaw: fc, results, nowMs: NOW, obs: o });
  assert.match(html, /mallit liian kylmiä|mallit lähellä/);
  assert.match(html, /ero 2,0°/);
  assert.match(html, /SääÄly korjasi lähituntien lämpötilaa \+2,0°/);
  const none = certPageHtml({ fc: applyObs(fc, obs(0.1), NOW), fcRaw: fc, results, nowMs: NOW, obs: obs(0.1) });
  assert.match(none, /Korjausta ei tarvittu/);
});
