// Mitattu osuvuus sovelluksessa: Varmuus-sivun kortti, chatin oma vastaus ja Geminin konteksti (tiivistelmä: js/validation.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseSummary } from '../js/validation.js';
import { certPageHtml, accuracyCardHtml } from '../js/views.js';
import { answerQuestion } from '../js/answer.js';
import { compactForecast, systemPrompt } from '../js/ai.js';
import { parseModelResponse } from '../js/weather.js';
import { blendForecast } from '../js/blend.js';
import { MODELS } from '../js/models.js';
import { syntheticResponse, syntheticValidation } from '../js/demo.js';

const NOW = Date.UTC(2026, 11, 31, 10, 4);
const res = MODELS.map((m) => {
  const id = m.ids[0];
  return { model: m, ok: true, id, data: parseModelResponse(syntheticResponse({ lat: 60.45, lon: 22.27, modelId: id, nowMs: NOW, unixtime: true }), id), ms: 1 };
});
const fc = blendForecast(res, { nowMs: NOW });
const ready = parseSummary(syntheticValidation({ nowMs: NOW, days: 40 }));
const early = parseSummary({ ...syntheticValidation({ nowMs: NOW, days: 3 }), since: '2026-11-29T01:00:00Z' });
const place = { name: 'Turku', region: 'Varsinais-Suomi', lat: 60.45, lon: 22.27 };

test('Varmuus-sivu: osuvuuskortti tuloksineen, huomautus ennen kahta viikkoa, ei mitään ilman tiivistelmää', () => {
  const html = certPageHtml({ fc, results: res, nowMs: NOW, acc: ready });
  assert.match(html, /<div class="glass cert-c acc"><b>SääÄlyn osuvuus<\/b><span>Viimeisen 30 päivän aikana lämpötila osui keskimäärin ±\d,\d° \(huomisen ennuste ±\d,\d°\)\.<\/span>/);
  assert.match(html, /Kun satoi, sade oli ennusteessa \d+ kertaa 10:stä/);
  assert.match(html, /<small>Mitattu 10 Ilmatieteen laitoksen sääasemalla/);
  assert.doesNotMatch(accuracyCardHtml(ready), /%/);
  assert.equal(accuracyCardHtml(early), '<div class="glass cert-c acc"><b>SääÄlyn osuvuus</b><span>Osuvuuden mittaus alkoi 29.11. Tulokset näkyvät, kun vertailudataa on kertynyt kaksi viikkoa.</span></div>');
  assert.doesNotMatch(certPageHtml({ fc, results: res, nowMs: NOW }), /cert-c acc/);
  assert.equal(accuracyCardHtml({ rikki: true }), '');
});

const question = (accuracy) =>
  answerQuestion('Kuinka luotettava ennuste on?', {
    place,
    fc,
    results: res,
    nowMs: NOW,
    last: null,
    geocode: async () => [],
    forecastFor: async () => {
      throw new Error('ei');
    },
    accuracy,
  });

test('chat (oma laskenta): varmuuskysymys kertoo mitatun osuvuuden, kun se on saatavilla', async () => {
  const a = await question(ready);
  assert.ok(a.intents.includes('confidence'), a.intents);
  assert.match(a.text, /\*\*Mitattu osuvuus\*\* \(Suomen sääasemat\): Viimeisen 30 päivän aikana lämpötila osui keskimäärin ±\d,\d°/);
  assert.doesNotMatch(a.text, /ei siitä, kuinka hyvin ennusteet ovat aiemmin osuneet/);
  const b = await question(early);
  assert.match(b.text, /ei siitä, kuinka hyvin ennusteet ovat aiemmin osuneet/);
  assert.match(b.text, /Osuvuuden mittaus alkoi 29\.11\./);
  const c = await question(null);
  assert.match(c.text, /ei siitä, kuinka hyvin ennusteet ovat aiemmin osuneet/);
  assert.doesNotMatch(c.text, /Osuvuuden mittaus|Mitattu osuvuus/);
});

test('Gemini: mitattu osuvuus kontekstissa ja sääntö, ettei varmuutta esitetä prosentteina', () => {
  const c = compactForecast(fc, NOW, { accuracy: ready });
  assert.equal(c.mitattu_osuvuus.jakso_paivaa, 30);
  assert.ok(c.mitattu_osuvuus.lampotila_keskiero_C_0_24h > 0);
  assert.match(c.mitattu_osuvuus.sateisista_tunneista_ennustettiin, /^\d+\/10$/);
  assert.match(c.mitattu_osuvuus.kuvaus, /koko Suomea/);
  assert.equal(c.mitattu_osuvuus.paras_yksittainen_malli.malli, 'ICON');
  assert.equal(compactForecast(fc, NOW).mitattu_osuvuus, undefined);
  assert.match(compactForecast(fc, NOW, { accuracy: early }).mitattu_osuvuus.tila, /tuloksia ei vielä/);
  const s = systemPrompt({ place, fc, nowMs: NOW, accuracy: ready });
  assert.match(s, /"mitattu_osuvuus"/);
  assert.match(s, /Älä esitä varmuutta prosentteina/);
  assert.match(systemPrompt({ place, fc, nowMs: NOW, accuracy: ready, mode: 'free' }), /"mitattu_osuvuus"/);
  assert.doesNotMatch(systemPrompt({ place, fc, nowMs: NOW }), /"mitattu_osuvuus"/);
});
