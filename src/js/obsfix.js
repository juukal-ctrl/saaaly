// obsfix.js: lähituntien lämpötilan korjaus lähimmän sääaseman havainnolla.
// Kun asema mittaa eri lämpötilan kuin mallien yhdistelmä samalla hetkellä, ero lisätään ennusteeseen ja se
// vaimenee eksponentiaalisesti (aikavakio 3 h, käytännössä poissa noin 10 tunnissa). Mallit pysyvät pohjana:
// korjaus on rajattu ±4 °C:een, ja kaukana olevan aseman havainto vaikuttaa vähemmän.

import { nowPosition, snapshot } from './blend.js';
import { zonedToUtcMs, clamp } from './util.js';

export const OBS_TAU_H = 3; // vaimenemisen aikavakio
export const OBS_MAX_C = 4; // suurin sallittu korjaus
export const OBS_MIN_C = 0.3; // pienempi ero on mittaus- ja interpolointikohinaa
export const OBS_MAX_AGE_MS = 90 * 60000;
const W_MIN = 0.03; // tätä pienempi paino ei muuta lukuja näkyvästi

/** Aseman etäisyyden vaikutus: 10 km:iin asti täysi, 35 km:n päässä puolet. Tuntematon etäisyys = varovainen. */
export function distFactor(km) {
  if (km == null || !Number.isFinite(km)) return 0.7;
  return clamp(1 - Math.max(0, km - 10) / 50, 0.45, 1);
}

/**
 * Korjauksen suuruus havaintohetkellä: { d, raw, model, t, km } tai null, jos havaintoa ei voi käyttää.
 * d = lisäys ennusteeseen havaintohetkellä (°C), raw = havainto − malli ennen rajausta.
 */
export function obsCorrection(fc, obs, nowMs) {
  if (!fc?.hours?.length || !obs || !Number.isFinite(obs.value) || !Number.isFinite(obs.t)) return null;
  if (nowMs - obs.t > OBS_MAX_AGE_MS || obs.t - nowMs > 15 * 60000) return null;
  const { idx, frac } = nowPosition(fc, obs.t);
  const model = snapshot(fc, idx, frac).temp;
  if (!Number.isFinite(model)) return null;
  const raw = obs.value - model;
  let d = clamp(raw * distFactor(obs.km), -OBS_MAX_C, OBS_MAX_C);
  if (Math.abs(d) < OBS_MIN_C) d = 0;
  return { d, raw, model, t: obs.t, km: obs.km ?? null, name: obs.name || '' };
}

/** Korjauksen paino tunnille, joka alkaa hetkellä hourMs: täysi havaintohetkeen asti, sitten vaimeneva. */
export function obsWeight(hourMs, obsMs) {
  const dt = (hourMs - obsMs) / 3600e3;
  if (dt < -2) return 0; // menneet tunnit pysyvät mallien mukaisina
  return Math.exp(-Math.max(0, dt) / OBS_TAU_H);
}

/**
 * Palauttaa korjatun ennusteen (uusi olio, alkuperäinen ennallaan) ja tiedon korjauksesta kentässä obsFix.
 * Lämpötila, tuntuu-lämpötila ja vaihteluväli siirtyvät samalla määrällä; päivien ylin ja alin lasketaan uudelleen.
 * Sateen olomuotoon ja sääsymboliin ei kosketa: ne tulevat malleista, joilla on koko ilmakehän tila.
 */
export function applyObs(fc, obs, nowMs) {
  const c = obsCorrection(fc, obs, nowMs);
  if (!c || c.d === 0) return c ? { ...fc, obsFix: { ...c, hours: 0 } } : fc;
  let changed = 0;
  const hours = fc.hours.map((h) => {
    const w = obsWeight(zonedToUtcMs(h.t, fc.tz), c.t);
    if (w < W_MIN) return h;
    const add = c.d * w;
    changed++;
    const sh = (x) => (x == null ? x : x + add);
    return { ...h, temp: h.temp + add, tLo: sh(h.tLo), tHi: sh(h.tHi), feels: sh(h.feels), obsAdd: add };
  });
  const days = fc.days.map((d) => {
    const hs = hours.slice(d.from, d.to + 1);
    if (!hs.some((h) => h.obsAdd)) return d;
    return { ...d, tmin: Math.min(...hs.map((h) => h.temp)), tmax: Math.max(...hs.map((h) => h.temp)) };
  });
  return { ...fc, hours, days, obsFix: { ...c, hours: changed } };
}
