// observations.js: lähimmän Ilmatieteen laitoksen havaintoaseman mitattu lämpötila (avoin data, WFS-latauspalvelu, CC BY 4.0).
// Havainto on vertailukohta ennusteelle: Varmuus-sivu näyttää, kuinka lähellä SääÄlyn "nyt"-arvo on mitattua.
// Lähde on lisä. Jos palvelu ei vastaa, ei salli selaimen hakua tai lähellä ei ole asemaa, mitään ei näytetä (sources.js).

import { parseXml } from './warnings.js';
import { timedRequest } from './sources.js';
import { defaultFetch } from './util.js';

export const OBS_BASE = 'https://opendata.fmi.fi/wfs';
const MAX_TEXT = 2_000_000;
const MAX_KM = 35; // tätä kauempana oleva asema ei kuvaa paikan säätä

/**
 * Hakuosoite: viimeisen tunnin lämpötila kymmenen minuutin välein kaikilta asemilta noin 35 km:n säteellä (suorakulmio).
 * FMI:n koordinaattihaku (latlon + maxlocations) palauttaa nykyään tyhjän vastauksen, joten lähin asema valitaan itse.
 */
export function obsUrl(lat, lon, nowMs = Date.now()) {
  const start = new Date(nowMs - 70 * 60000).toISOString().slice(0, 16) + ':00Z';
  const dLat = MAX_KM / 111;
  const dLon = MAX_KM / (111 * Math.max(0.2, Math.cos((lat * Math.PI) / 180)));
  const r = (x) => Number(x).toFixed(2); // noin 1 km:n tarkkuus kuten muissa lähteissä
  const q = new URLSearchParams({
    service: 'WFS',
    version: '2.0.0',
    request: 'getFeature',
    storedquery_id: 'fmi::observations::weather::timevaluepair',
    bbox: [r(lon - dLon), r(lat - dLat), r(lon + dLon), r(lat + dLat)].join(','),
    parameters: 't2m',
    timestep: '10',
    starttime: start,
  });
  return `${OBS_BASE}?${q.toString()}`;
}

function walk(n, fn) {
  for (const k of n.kids) {
    fn(k);
    walk(k, fn);
  }
}

const km = (a, b, c, d) => {
  const R = 6371;
  const dLat = ((c - a) * Math.PI) / 180;
  const dLon = ((d - b) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a * Math.PI) / 180) * Math.cos((c * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

/** Yhden aseman tiedot WFS-jäsenestä: { name, lat, lon, t, value } viimeisimmästä kelvollisesta arvosta, tai null. */
function stationOf(member) {
  let name = '';
  let pos = null;
  const pts = [];
  walk(member, (n) => {
    if (n.name === 'name' && !name && /locationcode\/name/.test(n.attrs.codeSpace || '')) name = n.text.trim().slice(0, 60);
    if (n.name === 'pos' && !pos) {
      const p = n.text.trim().split(/\s+/).map(Number);
      if (p.length >= 2 && p.every(Number.isFinite)) pos = p;
    }
    if (n.name === 'MeasurementTVP') {
      const t = Date.parse((n.kids.find((k) => k.name === 'time')?.text || '').trim());
      const v = Number((n.kids.find((k) => k.name === 'value')?.text || '').trim());
      if (Number.isFinite(t) && Number.isFinite(v) && v > -60 && v < 50) pts.push({ t, v });
    }
  });
  if (!pts.length) return null;
  pts.sort((a, b) => a.t - b.t);
  const last = pts.at(-1);
  return { name, lat: pos ? pos[0] : null, lon: pos ? pos[1] : null, t: last.t, value: last.v };
}

/** Kaikki vastauksen asemat, joilla on arvo (NaN-arvot ohitetaan). Aineisto ei ole luotettua: arvot tarkistetaan ja rajataan. */
export function parseObsStations(xml) {
  const root = parseXml(xml);
  const members = [];
  walk(root, (n) => {
    if (n.name === 'member') members.push(n);
  });
  return (members.length ? members : [root]).map(stationOf).filter(Boolean);
}

/** Ensimmäinen asema, jolla on arvo (yhteensopivuus): { name, lat, lon, t, value } tai null. */
export function parseObs(xml) {
  return parseObsStations(xml)[0] || null;
}

/** Hakee havainnon. { ok:true, name, value, t, km, note } tai { ok:false, reason } (ei asemaa lähellä). Heittää verkko- ja muotovirheistä. */
export async function fetchObs(lat, lon, { fetchFn = defaultFetch, now = Date.now(), timeoutMs = 8000, signal = null } = {}) {
  const text = await timedRequest(fetchFn, obsUrl(lat, lon, now), {}, { timeoutMs, signal, label: 'Havainto' }, (res) => {
    if (!res.ok) throw new Error(`Havainto: HTTP ${res.status}`);
    return res.text();
  });
  if (text.length > MAX_TEXT) throw new Error('Havainto: vastaus on liian suuri');
  const all = parseObsStations(text).map((o) => ({ ...o, km: o.lat != null ? km(lat, lon, o.lat, o.lon) : null }));
  if (!all.length) return { ok: false, reason: 'ei havaintoa viimeisen tunnin ajalta' };
  const fresh = all.filter((o) => now - o.t <= 90 * 60000);
  if (!fresh.length) return { ok: false, reason: 'havainto on vanha' };
  const near = fresh.filter((o) => o.km == null || o.km <= MAX_KM).sort((a, b) => (a.km ?? MAX_KM) - (b.km ?? MAX_KM));
  if (!near.length) return { ok: false, reason: `lähin asema ${Math.round(Math.min(...fresh.map((o) => o.km)))} km päässä` };
  const o = near[0];
  const dist = o.km;
  return { ok: true, ...o, km: dist, note: `${o.name || 'asema'}${dist != null ? `, ${Math.round(dist)} km` : ''}` };
}
