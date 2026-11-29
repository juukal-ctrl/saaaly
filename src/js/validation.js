// validation.js: ennusteiden historiallinen validointi. Ennusteet tallennetaan ennen kuin tulos tiedetään (tools/validate-collect.mjs,
// GitHub Actions kuuden tunnin välein), ja niitä verrataan myöhemmin Ilmatieteen laitoksen havaintoihin samalla asemalla ja samalla
// UTC-tunnilla. Tulos tiivistetään tiedostoon summary.json (haara validation-data), jonka sovellus lukee Varmuus-sivulle ja chatille.
//
// Tässä ovat puhtaat funktiot: ennusteen tilannekuva, havaintojen jäsennys, parien muodostus, tunnusluvut ja tiivistelmän tarkistus.
// Keräin käyttää samoja funktioita kuin sovellus, joten yhdistelmäennuste on täsmälleen se, minkä sovellus olisi näyttänyt.
//
// Ajat ovat UTC-tunteja (epoch-tunti = Unix-millisekunnit / 3 600 000), joten kesä- ja talviaika eivät sekoita vertailua.
// Suureiden merkitys (sama kuin sovelluksessa):
//   lämpötila ja tuuli: hetkellinen arvo tunnilla h (FMI: t2m ja ws_10min aikaleimalla h)
//   sade ja sateen todennäköisyys: väli [h, h+1) (Open-Meteon arvo on siirretty jo weather.js:ssä; FMI:n r_1h aikaleimalla h+1 koskee samaa väliä)

import { localNow, zonedToUtcMs, fmtNum, defaultFetch } from './util.js';
import { timedRequest } from './sources.js';
import { parseXml } from './warnings.js';
import { MODELS } from './models.js';

export const VALIDATION_URL = 'https://raw.githubusercontent.com/juukal-ctrl/saaaly/validation-data/summary.json';
export const SUMMARY_VERSION = 1;
export const HOUR_MS = 3600000;
export const HORIZON_H = 72; // tallennetaan ennusteen tunnit 0…72 h julkaisuhetkestä
export const WET_MM = 0.1; // sadetunti: vähintään 0,1 mm tunnissa (ennuste ja havainto)
export const KEEP_DAYS = 45; // raakadata poistetaan tämän jälkeen
export const WINDOW_DAYS = 30; // liukuva ikkuna, jonka tulokset sovellus näyttää
export const MIN_DAYS = 14; // tätä lyhyemmän ajan tuloksia ei näytetä
/** Ennusteen ikäluokat tunteina [alku, loppu); viimeinen sisältää 72 h. */
export const LEADS = [
  ['0-6', 0, 6],
  ['6-24', 6, 24],
  ['24-48', 24, 48],
  ['48-72', 48, HORIZON_H + 1],
];

/**
 * Vertailuasemat: Ilmatieteen laitoksen synoptiset asemat eri puolilla Suomea. Ennuste haetaan aseman koordinaateille,
 * ja havainto haetaan aseman tunnisteella (fmisid). Keräin vertaa havaintovastauksen sijaintia näihin ja varoittaa, jos ne eroavat.
 */
export const STATIONS = [
  { fmisid: 100971, name: 'Helsinki Kaisaniemi', lat: 60.1752, lon: 24.9446 },
  { fmisid: 100949, name: 'Turku Artukainen', lat: 60.4544, lon: 22.1789 },
  { fmisid: 101124, name: 'Tampere Härmälä', lat: 61.4656, lon: 23.7457 },
  { fmisid: 137208, name: 'Jyväskylä lentoasema', lat: 62.3933, lon: 25.6886 }, // tunniste ja sijainti FMI:n vastauksesta 29.11.2026 (101339 ei palauta havaintoja)
  { fmisid: 101586, name: 'Kuopio Savilahti', lat: 62.8922, lon: 27.634 },
  { fmisid: 101462, name: 'Vaasa lentoasema', lat: 63.0444, lon: 21.7627 },
  { fmisid: 101608, name: 'Joensuu Linnunlahti', lat: 62.657, lon: 29.6361 }, // sijainti FMI:n vastauksesta 29.11.2026
  { fmisid: 101786, name: 'Oulu lentoasema', lat: 64.9302, lon: 25.3546 },
  { fmisid: 137190, name: 'Rovaniemi lentoasema', lat: 66.5728, lon: 25.8485 }, // tunniste ja sijainti FMI:n vastauksesta 29.11.2026 (101920 ei palauta havaintoja)
  { fmisid: 102035, name: 'Utsjoki Kevo', lat: 69.7568, lon: 27.0123 },
];

export const epochHour = (ms) => Math.floor(ms / HOUR_MS);
export const hourIso = (h) => new Date(h * HOUR_MS).toISOString().slice(0, 13) + ':00Z';
export const utcDay = (h) => new Date(h * HOUR_MS).toISOString().slice(0, 10);
const r1 = (x) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10) / 10);
const fin = (x) => typeof x === 'number' && Number.isFinite(x);

// ---------- Ennusteen tilannekuva ----------

/**
 * Paikalliset tuntiajat ("2026-10-25T03:00") takaisin UTC-epoch-tunneiksi. Sama sääntö kuin weather.js:n localTimeline:
 * syksyn toistuvasta tunnista säilyy ensimmäinen esiintymä (kesäaika), joten se on se UTC-tunti, jonka arvot jäivät dataan.
 */
export function hourKeys(times, tz) {
  if (!times?.length) return [];
  const first = zonedToUtcMs(times[0], tz);
  const last = zonedToUtcMs(times[times.length - 1], tz);
  if (!Number.isFinite(first) || !Number.isFinite(last)) return times.map(() => null);
  const map = new Map();
  for (let h = epochHour(first) - 3; h <= epochHour(last) + 3; h++) {
    const iso = localNow(h * HOUR_MS, tz).iso.slice(0, 13) + ':00';
    if (!map.has(iso)) map.set(iso, h);
  }
  return times.map((t) => map.get(t) ?? null);
}

/** Taulukko arvoista tunneille h0…h0+horizon; puuttuva = null. keys[i] on arvon values[i] UTC-tunti. */
function series(keys, values, h0, horizon, round = r1) {
  const out = new Array(horizon + 1).fill(null);
  if (!values) return out;
  keys.forEach((h, i) => {
    if (h == null) return;
    const L = h - h0;
    if (L < 0 || L > horizon) return;
    const v = values[i];
    if (fin(v)) out[L] = round(v);
  });
  return out;
}

const allNull = (a) => a.every((v) => v == null);

/**
 * Yhden aseman ennuste talteen: jokainen onnistunut malli omana sarjanaan ja sovelluksen yhdistelmä (blend).
 * results: fetchAll-tulos, fc: blendForecast-tulos (tai null, jos yhdistelmää ei saatu), issueHour: julkaisuhetken UTC-tunti.
 * Palauttaa { ids, s: { [sarja]: { t, p, w, pop? } } }, jossa taulukon indeksi i on UTC-tunti issueHour + i.
 * pop (sateen todennäköisyys, %) tallennetaan vain, jos sarjassa on yksikin arvo.
 */
export function snapshotStation(results, fc, issueHour, horizon = HORIZON_H) {
  const s = {};
  const ids = {};
  const put = (key, keys, t, p, w, pop) => {
    const row = { t: series(keys, t, issueHour, horizon), p: series(keys, p, issueHour, horizon), w: series(keys, w, issueHour, horizon) };
    if (allNull(row.t) && allNull(row.p) && allNull(row.w)) return;
    const pp = series(keys, pop, issueHour, horizon, Math.round);
    if (!allNull(pp)) row.pop = pp;
    s[key] = row;
  };
  for (const r of results || []) {
    if (!r?.ok || !r.data) continue;
    const v = r.data.vars;
    put(r.model.key, hourKeys(r.data.time, r.data.tz || 'UTC'), v.temperature_2m, v.precipitation, v.wind_speed_10m, v.precipitation_probability);
    if (s[r.model.key]) ids[r.model.key] = r.id;
  }
  if (fc?.hours?.length) {
    const hs = fc.hours;
    put(
      'blend',
      hourKeys(hs.map((h) => h.t), fc.tz),
      hs.map((h) => h.temp),
      hs.map((h) => h.precip),
      hs.map((h) => h.wind),
      hs.map((h) => (fin(h.pop) ? h.pop * 100 : null)),
    );
  }
  return { ids, s };
}

// ---------- Havainnot (Ilmatieteen laitoksen WFS) ----------

export const OBS_WFS = 'https://opendata.fmi.fi/wfs';
export const OBS_PARAMS = ['t2m', 'r_1h', 'ws_10min']; // tallennusjärjestys: [lämpötila, sade edeltävä tunti, tuuli]

const isoMin = (ms) => new Date(ms).toISOString().slice(0, 16) + ':00Z';

/** Usean aseman tuntihavainnot (timevaluepair). fmisid voi toistua; timestep=60 antaa arvot tasatunneilta. */
/** Lähimpien asemien havainnot koordinaateista (latlon + maxlocations): varahaku, jos asematunniste ei palauta mitään. */
/** Paikkakunnan asemat nimellä (place=Rovaniemi): toinen varahaku, jos koordinaattihaku ei löydä mitään. */
export function obsPlaceUrl(place, startMs, endMs, maxLocations = 5) {
  const q = new URLSearchParams({ service: 'WFS', version: '2.0.0', request: 'getFeature', storedquery_id: 'fmi::observations::weather::timevaluepair' });
  q.set('place', place);
  q.set('maxlocations', String(maxLocations));
  q.set('parameters', OBS_PARAMS.join(','));
  q.set('timestep', '60');
  q.set('starttime', isoMin(startMs));
  q.set('endtime', isoMin(endMs));
  return `${OBS_WFS}?${q.toString()}`;
}

export function obsNearestUrl(lat, lon, startMs, endMs, maxLocations = 5) {
  const q = new URLSearchParams({ service: 'WFS', version: '2.0.0', request: 'getFeature', storedquery_id: 'fmi::observations::weather::timevaluepair' });
  q.set('latlon', `${Number(lat).toFixed(4)},${Number(lon).toFixed(4)}`);
  q.set('maxlocations', String(maxLocations));
  q.set('parameters', OBS_PARAMS.join(','));
  q.set('timestep', '60');
  q.set('starttime', isoMin(startMs));
  q.set('endtime', isoMin(endMs));
  return `${OBS_WFS}?${q.toString()}`;
}

export function obsSeriesUrl(fmisids, startMs, endMs) {
  const q = new URLSearchParams({ service: 'WFS', version: '2.0.0', request: 'getFeature', storedquery_id: 'fmi::observations::weather::timevaluepair' });
  for (const id of fmisids) q.append('fmisid', String(id));
  q.set('parameters', OBS_PARAMS.join(','));
  q.set('timestep', '60');
  q.set('starttime', isoMin(startMs));
  q.set('endtime', isoMin(endMs));
  return `${OBS_WFS}?${q.toString()}`;
}

function findAll(n, name, out = []) {
  for (const k of n.kids) {
    if (k.name === name) out.push(k);
    findAll(k, name, out);
  }
  return out;
}

const OBS_RANGE = {
  t2m: (v) => (v > -60 && v < 50 ? v : null),
  ws_10min: (v) => (v >= 0 && v < 75 ? v : null),
  // Sademäärä: Ilmatieteen laitos voi merkitä poutatunnin arvolla −1 (ei sadetta); muut negatiiviset ovat virheitä.
  r_1h: (v) => (v >= 0 && v < 200 ? v : v >= -1 && v < 0 ? 0 : null),
};

/** Parametrin nimi jäsenestä: observedProperty-linkin param= tai aikasarjan tunnisteen pääte (obs-obs-1-1-t2m). */
function paramOf(member) {
  const prop = findAll(member, 'observedProperty')[0];
  const href = prop ? prop.attrs.href || '' : '';
  const m = /[?&]param=([^&]+)/.exec(href);
  if (m) return decodeURIComponent(m[1]).toLowerCase();
  const ts = findAll(member, 'MeasurementTimeseries')[0];
  const id = ts?.attrs.id || '';
  const p = OBS_PARAMS.find((x) => id.toLowerCase().endsWith('-' + x));
  return p || '';
}

/**
 * Jäsentää WFS-vastauksen (timevaluepair, yksi tai useampi asema). Palauttaa
 * { [fmisid]: { name, lat, lon, h: { [epoch-tunti]: [t2m, r_1h, ws_10min] } } }. NaN ja mahdottomat arvot ovat null.
 * Vain tasatuntien arvot otetaan. Aineisto ei ole luotettua: arvot tarkistetaan.
 */
export function parseObsSeries(xml) {
  const root = parseXml(xml);
  if (findAll(root, 'ExceptionReport').length) throw new Error('Havainnot: palvelu palautti virheen');
  const out = {};
  for (const member of findAll(root, 'member').filter((m) => findAll(m, 'MeasurementTimeseries').length)) {
    const idNode = findAll(member, 'identifier').find((n) => /stationcode\/fmisid/.test(n.attrs.codeSpace || ''));
    const fmisid = idNode ? Number(idNode.text.trim()) : NaN;
    const param = paramOf(member);
    const col = OBS_PARAMS.indexOf(param);
    if (!Number.isInteger(fmisid) || col < 0) continue;
    const st = (out[fmisid] ||= { name: '', lat: null, lon: null, h: {} });
    if (!st.name) {
      const nm = findAll(member, 'name').find((n) => /locationcode\/name/.test(n.attrs.codeSpace || ''));
      if (nm) st.name = nm.text.trim().slice(0, 60);
    }
    if (st.lat == null) {
      const pos = findAll(member, 'pos')[0];
      const p = pos ? pos.text.trim().split(/\s+/).map(Number) : [];
      if (p.length >= 2 && p.every(Number.isFinite)) [st.lat, st.lon] = [p[0], p[1]];
    }
    for (const tvp of findAll(member, 'MeasurementTVP')) {
      const t = Date.parse((tvp.kids.find((k) => k.name === 'time')?.text || '').trim());
      if (!Number.isFinite(t) || t % HOUR_MS !== 0) continue;
      const raw = Number((tvp.kids.find((k) => k.name === 'value')?.text || '').trim());
      const v = Number.isFinite(raw) ? OBS_RANGE[param](raw) : null;
      const h = String(t / HOUR_MS);
      const row = (st.h[h] ||= [null, null, null]);
      row[col] = v == null ? null : Math.round(v * 10) / 10;
    }
  }
  return out;
}

/**
 * Yhdistää uudet havainnot vanhoihin (tiedosto per UTC-päivä). Uusi arvo korvaa vanhan (Ilmatieteen laitos voi korjata havaintoja),
 * mutta puuttuva uusi arvo ei pyyhi vanhaa. Palauttaa { [päivä]: { [fmisid]: { name, h } } } vain niille päiville, joille tuli jotain.
 */
export function mergeObs(byDay, fresh) {
  const touched = new Set();
  for (const [id, st] of Object.entries(fresh)) {
    for (const [h, row] of Object.entries(st.h)) {
      if (row.every((v) => v == null)) continue;
      const day = utcDay(Number(h));
      const file = (byDay[day] ||= { v: 1, day, stations: {} });
      const s = (file.stations[id] ||= { name: st.name || '', h: {} });
      if (st.name) s.name = st.name;
      const old = s.h[h] || [null, null, null];
      s.h[h] = old.map((v, i) => (row[i] != null ? row[i] : v));
      touched.add(day);
    }
  }
  return touched;
}

// ---------- Vertailu ja tunnusluvut ----------

/** Havaintojen haku: get(fmisid, tunti) -> [t2m, r_1h, ws] tai undefined. obsFiles: päivätiedostot. */
export function obsIndex(obsFiles) {
  const m = new Map();
  for (const f of obsFiles || []) {
    for (const [id, st] of Object.entries(f?.stations || {})) {
      let s = m.get(id);
      if (!s) m.set(id, (s = new Map()));
      for (const [h, row] of Object.entries(st?.h || {})) if (Array.isArray(row)) s.set(Number(h), row);
    }
  }
  return (id, h) => m.get(String(id))?.get(h);
}

export const leadBucket = (L) => LEADS.find(([, a, b]) => L >= a && L < b)?.[0] ?? null;

const newAcc = () => ({
  temp: { n: 0, abs: 0, sum: 0, sq: 0, bAbs: 0, bN: 0 },
  wind: { n: 0, abs: 0, sum: 0, sq: 0, bAbs: 0, bN: 0 },
  precip: { a: 0, b: 0, c: 0, d: 0, nb: 0, brier: 0 },
});

function addErr(acc, f, o, blend) {
  const e = f - o;
  acc.n++;
  acc.abs += Math.abs(e);
  acc.sum += e;
  acc.sq += e * e;
  if (blend != null) {
    acc.bAbs += Math.abs(blend - o);
    acc.bN++;
  }
}

/**
 * Laskee vertailuparit. runs: [{ issued (epoch-tunti), stations: { [fmisid]: { s } } }], obs: obsIndex-funktion palauttama haku.
 * Pari syntyy vain, kun sekä ennuste että havainto ovat olemassa; puuttuvat havainnot ohitetaan ja lasketaan (missing).
 * Palauttaa { acc: { [ikäluokka]: { [sarja]: kertymä } }, missing: { temp, wind, precip }, days: Set(UTC-päivä), first, last }.
 * nowHour: tätä myöhempiä tunteja ei vielä voi verrata (ei lasketa puuttuviksi). fromHour: vain tätä myöhemmin julkaistut ajot.
 */
export function accumulate(runs, obs, { nowHour = Infinity, fromHour = -Infinity } = {}) {
  const acc = {};
  const missing = { temp: 0, wind: 0, precip: 0 };
  const days = new Set();
  let first = null;
  let last = null;
  for (const run of runs) {
    const h0 = run.issued;
    if (!Number.isInteger(h0) || h0 < fromHour) continue;
    let used = false;
    for (const [id, st] of Object.entries(run.stations || {})) {
      const blend = st?.s?.blend;
      for (const [key, sr] of Object.entries(st?.s || {})) {
        if (!sr || !Array.isArray(sr.t)) continue; // jokaisessa sarjassa on lämpötila (voi olla tyhjä)
        const isBlend = key === 'blend';
        const len = Math.min(HORIZON_H + 1, Math.max(sr.t.length, sr.p?.length || 0, sr.w?.length || 0));
        for (let L = 0; L < len; L++) {
          const h = h0 + L;
          const lb = leadBucket(L);
          if (!lb) continue;
          const a = ((acc[lb] ||= {})[key] ||= newAcc());
          const o = h <= nowHour ? obs(id, h) : undefined;
          const ft = sr.t[L];
          if (fin(ft) && h <= nowHour) {
            if (o && fin(o[0])) {
              addErr(a.temp, ft, o[0], isBlend ? null : (blend?.t?.[L] ?? null));
              used = true;
            } else missing.temp++;
          }
          const fw = sr.w?.[L];
          if (fin(fw) && h <= nowHour) {
            if (o && fin(o[2])) addErr(a.wind, fw, o[2], isBlend ? null : (blend?.w?.[L] ?? null));
            else missing.wind++;
          }
          // Sade väliltä [h, h+1): havainto r_1h aikaleimalla h+1
          const fp = sr.p?.[L];
          if (fin(fp) && h + 1 <= nowHour) {
            const op = obs(id, h + 1)?.[1];
            if (fin(op)) {
              const fy = fp >= WET_MM;
              const oy = op >= WET_MM;
              const p = a.precip;
              if (fy && oy) p.a++;
              else if (fy) p.b++;
              else if (oy) p.c++;
              else p.d++;
              const pop = sr.pop?.[L];
              if (fin(pop)) {
                const q = Math.min(1, Math.max(0, pop / 100));
                p.nb++;
                p.brier += (q - (oy ? 1 : 0)) ** 2;
              }
            } else missing.precip++;
          }
        }
      }
    }
    if (used) {
      days.add(utcDay(h0));
      if (first == null || h0 < first) first = h0;
      if (last == null || h0 > last) last = h0;
    }
  }
  return { acc, missing, days, first, last };
}

const rd = (x, k = 2) => (Number.isFinite(x) ? Math.round(x * 10 ** k) / 10 ** k : null);

/** Kertymä -> tunnusluvut. temp/wind: mae, bias (ennuste − havainto), rmse, n; mallisarjalle myös yhdistelmän mae samoilla pareilla. */
export function finalize(a, isBlend = false) {
  const err = (e) => ({ mae: e.n ? rd(e.abs / e.n) : null, bias: e.n ? rd(e.sum / e.n) : null, rmse: e.n ? rd(Math.sqrt(e.sq / e.n)) : null, n: e.n, ...(isBlend ? {} : { blendMae: e.bN ? rd(e.bAbs / e.bN) : null }) });
  const p = a.precip;
  const n = p.a + p.b + p.c + p.d;
  return {
    temp: err(a.temp),
    wind: err(a.wind),
    precip: {
      pod: p.a + p.c ? rd(p.a / (p.a + p.c), 3) : null, // osuma-aste: sadetunneista ennustettiin
      far: p.a + p.b ? rd(p.b / (p.a + p.b), 3) : null, // väärien hälytysten osuus ennustetuista sadetunneista
      precision: p.a + p.b ? rd(p.a / (p.a + p.b), 3) : null, // ennustetuista sadetunneista satoi
      brier: p.nb ? rd(p.brier / p.nb, 3) : null,
      n,
      hits: p.a,
      misses: p.c,
      falseAlarms: p.b,
      correctNegatives: p.d,
      nBrier: p.nb,
    },
  };
}

function bucketsOf(acc) {
  const out = {};
  for (const [lb] of LEADS) {
    out[lb] = {};
    for (const [key, a] of Object.entries(acc[lb] || {})) out[lb][key] = finalize(a, key === 'blend');
  }
  return out;
}

/**
 * Tiivistelmä sovellukselle. runs: kaikki tallessa olevat ajot, obsFiles: havaintojen päivätiedostot.
 * prev: edellinen summary.json (mittauksen alkuhetki säilyy, vaikka vanhin raakadata poistuu). stations: asemien tiedot.
 */
export function buildSummary({ runs, obsFiles, nowMs, prev = null, stations = STATIONS }) {
  const nowHour = epochHour(nowMs);
  const obs = obsIndex(obsFiles);
  const all = accumulate(runs, obs, { nowHour });
  const recent = accumulate(runs, obs, { nowHour, fromHour: nowHour - WINDOW_DAYS * 24 });
  const firstRun = runs.reduce((m, r) => (Number.isInteger(r.issued) && (m == null || r.issued < m) ? r.issued : m), null);
  const prevSince = Date.parse(prev?.since || '');
  const sinceMs = [Number.isFinite(prevSince) ? prevSince : null, firstRun != null ? firstRun * HOUR_MS : null].filter((x) => x != null);
  const series = [...new Set(runs.flatMap((r) => Object.values(r.stations || {}).flatMap((s) => Object.keys(s?.s || {}))))].sort((a, b) => (a === 'blend' ? 1 : b === 'blend' ? -1 : a.localeCompare(b)));
  return {
    v: SUMMARY_VERSION,
    generatedAt: new Date(nowMs).toISOString(),
    since: sinceMs.length ? new Date(Math.min(...sinceMs)).toISOString() : null,
    days: all.days.size,
    runs: runs.length,
    wetMm: WET_MM,
    leads: LEADS.map(([k]) => k),
    series,
    stations: stations.map((s) => ({ fmisid: s.fmisid, name: s.name, lat: s.lat, lon: s.lon })),
    missing: all.missing,
    buckets: bucketsOf(all.acc),
    last30: {
      from: recent.first != null ? hourIso(recent.first) : null,
      days: recent.days.size,
      missing: recent.missing,
      buckets: bucketsOf(recent.acc),
    },
  };
}

// ---------- Sovellus: tiivistelmän luku ja tulkinta ----------

const MAX_JSON = 400_000;
const LEAD_KEYS = new Set(LEADS.map(([k]) => k));
const KEY_RX = /^[a-z][a-z0-9_]{0,23}$/;
const num = (x) => (fin(x) ? x : null);
const cnt = (x) => (Number.isInteger(x) && x >= 0 ? x : 0);

function cleanErr(e) {
  return { mae: num(e?.mae), bias: num(e?.bias), rmse: num(e?.rmse), n: cnt(e?.n), blendMae: num(e?.blendMae) };
}

function cleanBuckets(b) {
  const out = {};
  for (const [lb, row] of Object.entries(b && typeof b === 'object' ? b : {})) {
    if (!LEAD_KEYS.has(lb) || !row || typeof row !== 'object') continue;
    out[lb] = {};
    for (const [key, m] of Object.entries(row)) {
      if (!KEY_RX.test(key) || !m || typeof m !== 'object') continue;
      const p = m.precip || {};
      out[lb][key] = {
        temp: cleanErr(m.temp),
        wind: cleanErr(m.wind),
        precip: { pod: num(p.pod), far: num(p.far), precision: num(p.precision), brier: num(p.brier), n: cnt(p.n), hits: cnt(p.hits), misses: cnt(p.misses), falseAlarms: cnt(p.falseAlarms), correctNegatives: cnt(p.correctNegatives), nBrier: cnt(p.nBrier) },
      };
    }
  }
  return out;
}

/** Tarkistaa tiivistelmän (aineisto ei ole luotettua). Heittää, jos muoto ei täsmää. */
export function parseSummary(data) {
  if (!data || typeof data !== 'object' || data.v !== SUMMARY_VERSION || !data.buckets || typeof data.buckets !== 'object') throw new Error('Osuvuus: tiivistelmän muoto ei täsmää');
  const gen = Date.parse(data.generatedAt);
  if (!Number.isFinite(gen)) throw new Error('Osuvuus: aikaleima puuttuu');
  const since = Date.parse(data.since || '');
  const l30 = data.last30 && typeof data.last30 === 'object' ? data.last30 : {};
  return {
    generatedAt: gen,
    since: Number.isFinite(since) ? since : null,
    days: cnt(data.days),
    stations: Array.isArray(data.stations) ? Math.min(data.stations.length, 50) : 0,
    buckets: cleanBuckets(data.buckets),
    last30: { days: cnt(l30.days), buckets: cleanBuckets(l30.buckets) },
    note: `${cnt(data.days)} päivää vertailudataa`,
  };
}

/** Hakee tiivistelmän. Heittää verkko-, HTTP- ja muotovirheistä (kutsuja suojaa ne sources.js:llä). */
export async function fetchAccuracy({ fetchFn = defaultFetch, timeoutMs = 8000, signal = null } = {}) {
  const body = await timedRequest(fetchFn, VALIDATION_URL, {}, { timeoutMs, signal, label: 'Osuvuus' }, (res) => {
    if (!res.ok) throw new Error(res.status === 404 ? 'Osuvuus: tiivistelmää ei vielä ole (mittausajo ei ole luonut sitä)' : `Osuvuus: HTTP ${res.status}`);
    return res.text();
  });
  if (body.length > MAX_JSON) throw new Error('Osuvuus: tiivistelmä on liian suuri');
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    throw new Error('Osuvuus: tiivistelmä ei ole luettavaa JSONia');
  }
  return parseSummary(data);
}

/** Yhdistää ikäluokat yhdeksi (esim. 0–6 ja 6–24 -> 0–24 h) lukumäärillä painottaen. Tulos on tarkka, koska jokainen luku on keskiarvo n parista. */
export function mergeLeads(buckets, leads, key) {
  const rows = leads.map((lb) => buckets?.[lb]?.[key]).filter(Boolean);
  const err = (k) => {
    const xs = rows.map((r) => r[k]).filter((e) => e && e.n > 0 && e.mae != null);
    const n = xs.reduce((s, e) => s + e.n, 0);
    if (!n) return { mae: null, bias: null, rmse: null, n: 0, blendMae: null };
    const w = (f) => xs.reduce((s, e) => s + (e[f] ?? 0) * e.n, 0) / n;
    const bx = xs.filter((e) => e.blendMae != null);
    const bn = bx.reduce((s, e) => s + e.n, 0);
    return { mae: w('mae'), bias: w('bias'), rmse: Math.sqrt(xs.reduce((s, e) => s + (e.rmse ?? 0) ** 2 * e.n, 0) / n), n, blendMae: bn ? bx.reduce((s, e) => s + e.blendMae * e.n, 0) / bn : null };
  };
  const ps = rows.map((r) => r.precip).filter(Boolean);
  const sum = (f) => ps.reduce((s, p) => s + (p[f] || 0), 0);
  const hits = sum('hits');
  const misses = sum('misses');
  const fa = sum('falseAlarms');
  const nb = sum('nBrier');
  const brier = nb ? ps.reduce((s, p) => s + (p.brier ?? 0) * (p.nBrier || 0), 0) / nb : null;
  return {
    temp: err('temp'),
    wind: err('wind'),
    precip: { pod: hits + misses ? hits / (hits + misses) : null, far: hits + fa ? fa / (hits + fa) : null, precision: hits + fa ? hits / (hits + fa) : null, brier, n: sum('n'), hits, misses, falseAlarms: fa, correctNegatives: sum('correctNegatives'), nBrier: nb },
  };
}

const NEAR = ['0-6', '6-24'];
const MIN_PAIRS = 100; // lämpötilapareja vähintään (noin 10 asemaa × 10 tuntia): muuten tulosta ei kerrota
const MIN_WET = 20; // sadetunteja vähintään, ennen kuin sateen osumista kerrotaan
const fmtDayMonth = (ms) => {
  const d = localNow(ms, 'Europe/Helsinki').date;
  return `${+d.slice(8, 10)}.${+d.slice(5, 7)}.`;
};
const MODEL_NAMES = Object.fromEntries(MODELS.map((m) => [m.key, m.short]));
const tenths = (x) => Math.max(0, Math.min(10, Math.round(x * 10)));

/**
 * Tulkinta tavallisella suomella. null = ei mitään näytettävää (ei tiivistelmää).
 * { state:'early', text } ennen kuin dataa on kertynyt kaksi viikkoa; { state:'ready', lines, foot, data } muuten.
 * Numeerista varmuusprosenttia ei koskaan anneta: luvut ovat mitattuja virheitä ja osumia.
 */
export function accuracyInfo(sum, { names = MODEL_NAMES } = {}) {
  if (!sum) return null;
  const start = sum.since != null ? fmtDayMonth(sum.since) : null;
  const near = mergeLeads(sum.last30.buckets, NEAR, 'blend');
  if (sum.days < MIN_DAYS || near.temp.n < MIN_PAIRS) {
    return { state: 'early', text: `Osuvuuden mittaus alkoi ${start || 'äskettäin.'} Tulokset näkyvät, kun vertailudataa on kertynyt kaksi viikkoa.`, start };
  }
  const days = Math.min(WINDOW_DAYS, sum.last30.days || sum.days);
  const tomorrow = mergeLeads(sum.last30.buckets, ['24-48'], 'blend');
  const lines = [];
  const period = days >= WINDOW_DAYS ? 'Viimeisen 30 päivän aikana' : `Viimeisen ${days} päivän aikana`;
  lines.push(`${period} lämpötila osui keskimäärin ±${fmtNum(near.temp.mae, 1)}°${tomorrow.temp.n >= MIN_PAIRS ? ` (huomisen ennuste ±${fmtNum(tomorrow.temp.mae, 1)}°)` : ''}.`);
  const p = near.precip;
  if (p.hits + p.misses >= MIN_WET && p.precision != null) {
    lines.push(`Kun satoi, sade oli ennusteessa ${tenths(p.pod)} kertaa 10:stä. Kun ennuste lupasi sadetta, sitä tuli ${tenths(p.precision)} kertaa 10:stä.`);
  }
  // Paras yksittäinen malli samoilla tunneilla (malli ei aina kata kaikkia asemia, joten verrataan samoihin pareihin)
  const keys = Object.keys(sum.last30.buckets['6-24'] || {}).filter((k) => k !== 'blend');
  let best = null;
  for (const k of keys) {
    const m = mergeLeads(sum.last30.buckets, NEAR, k).temp;
    if (m.n < Math.max(MIN_PAIRS, near.temp.n * 0.5) || m.mae == null || m.blendMae == null) continue;
    if (!best || m.mae < best.mae) best = { key: k, ...m };
  }
  let vs = null;
  if (best) {
    const name = names[best.key] || best.key;
    const d = best.mae - best.blendMae;
    if (d >= 0.05) {
      lines.push(`Yhdistelmä osui paremmin kuin yksikään yksittäinen malli: paras malli ${name} ±${fmtNum(best.mae, 1)}°.`);
      vs = 'better';
    } else if (d > -0.05) {
      lines.push(`Yhdistelmä osui yhtä hyvin kuin paras yksittäinen malli (${name} ±${fmtNum(best.mae, 1)}°).`);
      vs = 'same';
    } else {
      lines.push(`Paras yksittäinen malli ${name} osui hieman paremmin: ±${fmtNum(best.mae, 1)}°, yhdistelmä samoilla tunneilla ±${fmtNum(best.blendMae, 1)}°.`);
      vs = 'worse';
    }
  }
  const foot = `Mitattu ${sum.stations || 'usealla'} Ilmatieteen laitoksen sääasemalla: ennuste tallennetaan ennen kuin sää toteutuu, ja sitä verrataan myöhemmin havaintoon. ± on keskimääräinen ero havaintoon.`;
  return {
    state: 'ready',
    lines,
    foot,
    start,
    data: { days, near: near.temp.mae, tomorrow: tomorrow.temp.n >= MIN_PAIRS ? tomorrow.temp.mae : null, pod: p.hits + p.misses >= MIN_WET ? p.pod : null, precision: p.hits + p.misses >= MIN_WET ? p.precision : null, best: best ? { key: best.key, name: names[best.key] || best.key, mae: best.mae, blendMae: best.blendMae } : null, vs },
  };
}
