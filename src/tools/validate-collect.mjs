// tools/validate-collect.mjs: ennusteiden historiallinen validointi, keräysajo. Ajetaan GitHub Actionsissa kuuden tunnin välein
// (.github/workflows/validate-forecasts.yml), ja tulos julkaistaan repon haaraan validation-data.
//
// Joka ajolla:
//   1. Jokaiselle vertailuasemalle (js/validation.js: STATIONS) haetaan kaikki säämallit täsmälleen kuten sovellus hakee ne (weather.js: fetchAll)
//      ja lasketaan sovelluksen yhdistelmäennuste (blend.js: blendForecast). Talteen menee tilannekuva: jokaisen mallin ja yhdistelmän
//      tunnit 0…72 h julkaisuhetkestä (lämpötila, sade mm/h, tuuli m/s ja sateen todennäköisyys, kun se on saatavilla).
//   2. Ilmatieteen laitoksen avoimesta datasta haetaan samojen asemien tuntihavainnot viimeisen 30 tunnin ajalta (t2m, r_1h, ws_10min).
//   3. Yli 45 päivää vanha raakadata poistetaan, ja kaikesta jäljellä olevasta lasketaan summary.json, jonka sovellus lukee.
//
// Tiedostot datakansiossa (= haaran validation-data sisältö):
//   forecasts/VVVV-KK-PP.json.gz  julkaisupäivän (UTC) ajot: { v, day, runs: { [julkaisutunti]: { issuedAt, stations: { [fmisid]: { ids, s, fail? } } } } }
//                                 s: { [sarja]: { t, p, w, pop? } }, jossa taulukon indeksi i = UTC-epoch-tunti julkaisutunti + i (ennusteen ikä i tuntia).
//                                 Pakattu (gzip), koska raakadata on toisteista: noin 20 kt ajoa kohden pakattuna.
//   obs/VVVV-KK-PP.json           havainnot UTC-päivittäin: { v, day, stations: { [fmisid]: { name, h: { [epoch-tunti]: [t2m, r_1h, ws_10min] } } } }
//                                 r_1h aikaleimalla h on sade väliltä [h−1, h) kuten Ilmatieteen laitoksella; vertailu siirtää sen (validation.js).
//   summary.json                  tunnusluvut sovellukselle (validation.js: buildSummary), alle 200 kt.
//
// Kestävyys: yksi epäonnistunut malli, asema tai havaintohaku ei kaada ajoa eikä koske olemassa olevaan dataan. Tiedostot kirjoitetaan
// ensin väliaikaisina ja vaihdetaan paikalleen vasta valmiina. Lukukelvoton vanha tiedosto siirretään sivuun (nimeen .rikki-…) eikä sitä
// kirjoiteta yli. Jos mitään uutta ei saatu, mitään ei kirjoiteta.
//
// Käyttö: node tools/validate-collect.mjs <datakansio> [--soft] [--now <ISO-aika>] [--demo]
//         node tools/validate-collect.mjs --dry-run <kansio> [--now <ISO-aika>] [--demo]
//   --soft     ulkoisen palvelun vika kirjataan varoituksena (GitHub Actions: ::warning), eikä prosessi epäonnistu
//   --dry-run  paikallinen kokeilu ilman gitiä: kirjoittaa annettuun kansioon (luodaan tarvittaessa) ja tulostaa tiivistelmän
//   --now      ajon hetki (oletus: nyt); kokeiluun
//   --demo     verkkoa ei käytetä: säämallit ja havainnot tulevat esimerkkidatasta (js/demo.js)

import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { fetchAll } from '../js/weather.js';
import { blendForecast } from '../js/blend.js';
import { MODELS } from '../js/models.js';
import { makeDemoFetch } from '../js/demo.js';
import { STATIONS, HOUR_MS, KEEP_DAYS, epochHour, utcDay, snapshotStation, obsSeriesUrl, obsNearestUrl, obsPlaceUrl, parseObsSeries, mergeObs, buildSummary } from '../js/validation.js';

export const OBS_HOURS = 30;
const MAX_XML = 15_000_000;
const MAX_SUMMARY = 200_000;
const UA = 'SaaAly-validointi (+https://github.com/juukal-ctrl/saaaly)';

const km = (a, b, c, d) => {
  const R = 6371;
  const dLat = ((c - a) * Math.PI) / 180;
  const dLon = ((d - b) * Math.PI) / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos((a * Math.PI) / 180) * Math.cos((c * Math.PI) / 180) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};

/** Kirjoittaa tiedoston ensin väliaikaisena ja vaihtaa sen paikalleen: keskeytynyt ajo ei jätä puolikasta tiedostoa. */
function writeAtomic(path, data) {
  const tmp = `${path}.tmp-${process.pid}`;
  writeFileSync(tmp, data);
  renameSync(tmp, path);
}

/** Lukee JSON-tiedoston (gzip, jos nimi päättyy .gz). Palauttaa { data } tai { error }; puuttuva tiedosto on { data: null }. */
function readJson(path) {
  if (!existsSync(path)) return { data: null };
  try {
    const buf = readFileSync(path);
    const text = path.endsWith('.gz') ? gunzipSync(buf).toString('utf8') : buf.toString('utf8');
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object') throw new Error('ei objekti');
    return { data };
  } catch (e) {
    return { error: e };
  }
}

/** Lukukelvoton tiedosto siirretään sivuun, jotta sitä ei kirjoiteta yli (sen voi tutkia myöhemmin; poistuu aikanaan vanhana). */
function setAside(path, issueHour, warn) {
  const to = `${path}.rikki-${issueHour}`;
  renameSync(path, to);
  warn(`${path.split('/').slice(-2).join('/')} oli lukukelvoton, siirretty nimelle ${to.split('/').pop()}`);
}

async function getText(fetchFn, url, timeoutMs = 30000) {
  const res = await fetchFn(url, { headers: { 'user-agent': UA }, signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_XML) throw new Error('vastaus on liian suuri');
  return text;
}

/** Hakee havainnot kaikilta asemilta yhdellä kyselyllä; jos se ei onnistu, asema kerrallaan. */
export async function fetchObservations(fetchFn, stations, startMs, endMs, warn) {
  const ids = stations.map((s) => s.fmisid);
  try {
    return { obs: parseObsSeries(await getText(fetchFn, obsSeriesUrl(ids, startMs, endMs))), mode: 'multi' };
  } catch (e) {
    warn(`havaintojen yhteishaku epäonnistui (${e?.message || e}), haetaan asema kerrallaan`);
  }
  const obs = {};
  let ok = 0;
  for (const id of ids) {
    try {
      Object.assign(obs, parseObsSeries(await getText(fetchFn, obsSeriesUrl([id], startMs, endMs))));
      ok++;
    } catch (e) {
      warn(`havainnot ${id}: ${e?.message || e}`);
    }
  }
  if (!ok) throw new Error('havaintoja ei saatu yhdeltäkään asemalta');
  return { obs, mode: 'single' };
}

/**
 * Asemat, joilta ei tullut havaintoja (väärä tai poistunut asematunniste): haetaan lähin asema koordinaateista ja tallennetaan sen havainnot
 * vertailuaseman avaimella, jotta parit ennusteisiin säilyvät. Löydetty tunniste kerrotaan varoituksena, jotta STATIONS voidaan korjata.
 */
export async function fillNearest(fetchFn, stations, obs, startMs, endMs, warn) {
  const has = (o) => o && Object.values(o.h || {}).some((row) => row.some((v) => v != null));
  for (const st of stations) {
    if (has(obs[st.fmisid])) continue;
    try {
      let xml = await getText(fetchFn, obsNearestUrl(st.lat, st.lon, startMs, endMs));
      let got = parseObsSeries(xml);
      // Koordinaattihaku voi palauttaa tyhjän tuloksen; silloin paikkakunnan nimellä (ensimmäinen sana: "Rovaniemi lentoasema" -> Rovaniemi)
      if (!Object.values(got).some(has)) {
        xml = await getText(fetchFn, obsPlaceUrl(st.name.split(' ')[0], startMs, endMs));
        got = parseObsSeries(xml);
      }
      // Lähin asema, jolla on dataa (ei sama tyhjä tunniste), enintään NEAREST_KM päässä
      const cands = Object.entries(got)
        .filter(([id, v]) => Number(id) !== st.fmisid && has(v))
        .map(([id, v]) => ({ id, o: v, d: v.lat != null ? km(st.lat, st.lon, v.lat, v.lon) : Infinity }))
        .sort((a, b) => a.d - b.d);
      const best = cands[0];
      if (!best || best.d > NEAREST_KM) {
        const list = Object.entries(got).map(([id, v]) => `${v.name || '?'} ${id}${v.lat != null ? ` ${Math.round(km(st.lat, st.lon, v.lat, v.lon))} km` : ''}${has(v) ? '' : ' (tyhjä)'}`).join(', ');
        warn(`${st.name} (${st.fmisid}): ei korvaavaa havaintoasemaa ${NEAREST_KM} km sisällä; lähimmät: ${list || `ei yhtään (vastauksen alku: ${xml.replace(/\s+/g, ' ').slice(0, 220)})`}`);
        continue;
      }
      obs[st.fmisid] = best.o;
      warn(`${st.name}: tunnisteella ${st.fmisid} ei havaintoja, käytetään asemaa ${best.o.name || best.id} (fmisid ${best.id}, ${Math.round(best.d)} km, ${best.o.lat}, ${best.o.lon}); päivitä STATIONS`);
    } catch (e) {
      warn(`${st.name}: lähimmän aseman haku epäonnistui (${e?.message || e})`);
    }
  }
}

function listFiles(dir, rx) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => rx.test(f))
    .sort();
}

/** Poistaa raakadatan, jonka päivä on yli keepDays päivää vanha (myös sivuun siirretyt rikkinäiset tiedostot). */
export function prune(dir, nowMs, keepDays = KEEP_DAYS) {
  const cutoff = utcDay(epochHour(nowMs - keepDays * 86400000));
  const removed = [];
  for (const sub of ['forecasts', 'obs']) {
    for (const f of listFiles(join(dir, sub), /^\d{4}-\d{2}-\d{2}\./)) {
      if (f.slice(0, 10) < cutoff) {
        rmSync(join(dir, sub, f), { force: true });
        removed.push(`${sub}/${f}`);
      }
    }
  }
  return removed;
}

/** Lukee kaikki tallessa olevat ajot ja havainnot tiivistelmää varten. Lukukelvottomat tiedostot ohitetaan. */
export function loadAll(dir, warn = () => {}) {
  const runs = [];
  for (const f of listFiles(join(dir, 'forecasts'), /^\d{4}-\d{2}-\d{2}\.json\.gz$/)) {
    const r = readJson(join(dir, 'forecasts', f));
    if (r.error || !r.data?.runs) {
      warn(`forecasts/${f} ohitettiin tiivistelmästä (lukukelvoton)`);
      continue;
    }
    for (const [h, run] of Object.entries(r.data.runs)) runs.push({ issued: Number(h), stations: run?.stations || {} });
  }
  const obsFiles = [];
  for (const f of listFiles(join(dir, 'obs'), /^\d{4}-\d{2}-\d{2}\.json$/)) {
    const r = readJson(join(dir, 'obs', f));
    if (r.error || !r.data?.stations) warn(`obs/${f} ohitettiin tiivistelmästä (lukukelvoton)`);
    else obsFiles.push(r.data);
  }
  return { runs: runs.sort((a, b) => a.issued - b.issued), obsFiles };
}

/** Kansion koko tavuina (tiedostot suoraan alikansioineen). */
export function dirBytes(dir) {
  let n = 0;
  for (const f of readdirSync(dir)) {
    const p = join(dir, f);
    const st = statSync(p);
    n += st.isDirectory() ? dirBytes(p) : st.size;
  }
  return n;
}

/**
 * Yksi keräysajo. fetchFn korvattavissa (testit ja --demo). Palauttaa { wrote, stats, warnings }.
 * wrote = false: mitään uutta ei saatu, eikä kansioon koskettu.
 */
const NEAREST_KM = 25; // korvaava havaintoasema enintään näin kaukana ennustepisteestä
const RETRY_PASSES = 2; // uusintakierrokset epäonnistuneille malleille
const RETRY_WAIT_MS = 15000; // tauko ennen uusintaa (kasvaa kierroksittain)

/** fetch, joka kertoo verkkovirheen syyn ("fetch failed (ETIMEDOUT)"); peruutus (AbortError) välitetään sellaisenaan. */
async function fetchWithCause(...a) {
  try {
    return await globalThis.fetch(...a);
  } catch (e) {
    if (e?.name === 'AbortError' || e?.name === 'TimeoutError') throw e;
    const c = e?.cause;
    const why = c ? c.code || c.message || String(c) : '';
    throw new Error(why ? `${e?.message || 'fetch failed'} (${String(why).slice(0, 60)})` : e?.message || 'fetch failed');
  }
}

export async function collect({ dir, fetchFn = fetchWithCause, nowMs = Date.now(), stations = STATIONS, models = MODELS, fetchOpts = {}, retrySleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  const warnings = [];
  const warn = (m) => warnings.push(String(m).slice(0, 300));
  const issueHour = epochHour(nowMs);
  const stats = { stations: 0, models: 0, modelsFailed: 0, obsStations: 0, obsHours: 0, pruned: 0 };

  // 1. Ennusteet
  const runStations = {};
  // Ohimenevä verkkovirhe ("fetch failed", aikakatkaisu) ei saa hukata asemaa: epäonnistuneet mallit haetaan uudelleen tauon jälkeen.
  // Mallin oma virhe (HTTP 4xx, ei kattavuutta) ei parane uusinnalla, joten niitä ei yritetä uudelleen.
  const retryable = (r) => !r.ok && !r.coverage && !r.skipped && (r.kind === 'network' || r.kind === 'timeout');
  const fetchStation = async (st) => {
    const opts = { fetchFn, now: nowMs, timeoutMs: 20000, deadlineMs: 60000, concurrency: 3, ...fetchOpts };
    let results = await fetchAll(st.lat, st.lon, { ...opts, models });
    for (let pass = 0; pass < RETRY_PASSES && results.some(retryable); pass++) {
      await retrySleep(RETRY_WAIT_MS * (pass + 1));
      const again = await fetchAll(st.lat, st.lon, { ...opts, models: results.filter(retryable).map((r) => r.model) });
      const byKey = new Map(again.map((r) => [r.model.key, r]));
      results = results.map((r) => (retryable(r) && byKey.get(r.model.key)?.ok ? byKey.get(r.model.key) : r));
    }
    return results;
  };
  // Asema, jonka kaikki mallit kaatuivat verkkovirheeseen (tyypillisesti runnerin ensimmäiset minuutit), haetaan vielä kerran lopuksi.
  const deferred = [];
  const handleStation = async (st, last) => {
    try {
      const results = await fetchStation(st);
      if (!last && results.every((r) => r.ok === false && (r.coverage || r.skipped || retryable(r))) && results.some(retryable)) {
        deferred.push(st);
        return;
      }
      const fail = {};
      for (const r of results) if (!r.ok && !r.coverage && !r.skipped) fail[r.model.key] = String(r.error || 'virhe').slice(0, 60);
      const nFail = Object.keys(fail).length;
      stats.modelsFailed += nFail;
      if (nFail) warn(`${st.name}: ${Object.entries(fail).map(([k, e]) => `${k} (${e})`).join(', ')}`);
      if (!results.some((r) => r.ok)) return;
      let fc = null;
      try {
        fc = blendForecast(results, { nowMs });
      } catch (e) {
        warn(`${st.name}: yhdistelmää ei voitu laskea (${e?.message || e})`);
      }
      const snap = snapshotStation(results, fc, issueHour);
      if (!Object.keys(snap.s).length) return;
      runStations[st.fmisid] = { ...snap, ...(nFail ? { fail } : {}) };
      stats.stations++;
      stats.models += Object.keys(snap.ids).length;
    } catch (e) {
      warn(`${st.name}: ${e?.message || e}`);
    }
  };
  for (const st of stations) await handleStation(st, false);
  if (deferred.length) {
    await retrySleep(RETRY_WAIT_MS * 2);
    for (const st of deferred) await handleStation(st, true);
  }

  // 2. Havainnot
  let fresh = null;
  try {
    const startMs = (issueHour - OBS_HOURS) * HOUR_MS;
    const { obs } = await fetchObservations(fetchFn, stations, startMs, issueHour * HOUR_MS, warn);
    await fillNearest(fetchFn, stations, obs, startMs, issueHour * HOUR_MS, warn);
    fresh = {};
    for (const st of stations) {
      const o = obs[st.fmisid];
      const n = o ? Object.values(o.h).filter((row) => row.some((v) => v != null)).length : 0;
      if (!n) {
        warn(`${st.name} (${st.fmisid}): ei havaintoja`);
        continue;
      }
      if (o.lat != null && km(st.lat, st.lon, o.lat, o.lon) > 5) warn(`${st.name} (${st.fmisid}): aseman sijainti ${o.lat}, ${o.lon} on ${Math.round(km(st.lat, st.lon, o.lat, o.lon))} km ennustepisteestä (tarkista STATIONS)`);
      fresh[st.fmisid] = o;
      stats.obsStations++;
      stats.obsHours += n;
    }
  } catch (e) {
    warn(`havainnot: ${e?.message || e}`);
  }

  if (!stats.stations && !stats.obsStations) return { wrote: false, stats, warnings };

  // 3. Kirjoitus: ensin ennusteet, sitten havainnot, lopuksi tiivistelmä
  mkdirSync(join(dir, 'forecasts'), { recursive: true });
  mkdirSync(join(dir, 'obs'), { recursive: true });
  if (stats.stations) {
    const day = utcDay(issueHour);
    const path = join(dir, 'forecasts', `${day}.json.gz`);
    let file = readJson(path);
    if (file.error || (file.data && (typeof file.data.runs !== 'object' || !file.data.runs))) {
      setAside(path, issueHour, warn);
      file = { data: null };
    }
    const data = file.data || { v: 1, day, runs: {} };
    data.runs[issueHour] = { issuedAt: new Date(nowMs).toISOString(), stations: runStations };
    writeAtomic(path, gzipSync(JSON.stringify(data), { level: 9 }));
  }
  if (fresh && stats.obsStations) {
    const byDay = {};
    const days = new Set(Object.values(fresh).flatMap((o) => Object.keys(o.h).map((h) => utcDay(Number(h)))));
    for (const day of days) {
      const path = join(dir, 'obs', `${day}.json`);
      const r = readJson(path);
      if (r.error || (r.data && (typeof r.data.stations !== 'object' || !r.data.stations))) setAside(path, issueHour, warn);
      else if (r.data) byDay[day] = r.data;
    }
    for (const day of mergeObs(byDay, fresh)) writeAtomic(join(dir, 'obs', `${day}.json`), JSON.stringify(byDay[day]));
  }
  stats.pruned = prune(dir, nowMs).length;

  const prev = readJson(join(dir, 'summary.json')).data;
  const { runs, obsFiles } = loadAll(dir, warn);
  const summary = buildSummary({ runs, obsFiles, nowMs, prev });
  const json = JSON.stringify(summary);
  if (json.length > MAX_SUMMARY) warn(`summary.json on ${json.length} merkkiä (raja ${MAX_SUMMARY})`);
  writeAtomic(join(dir, 'summary.json'), json);
  stats.runs = runs.length;
  stats.days = summary.days;
  stats.summaryBytes = json.length;
  stats.totalBytes = dirBytes(dir);
  return { wrote: true, stats, warnings, summary };
}

async function main(argv) {
  const args = argv.slice(2);
  const flag = (n) => args.includes(n);
  const opt = (n) => (args.indexOf(n) >= 0 ? args[args.indexOf(n) + 1] : undefined);
  const soft = flag('--soft');
  const dry = opt('--dry-run');
  const nowArg = opt('--now');
  const dir = dry || args.find((a, i) => !a.startsWith('--') && !['--now', '--dry-run'].includes(args[i - 1]));
  if (!dir) {
    console.error('Käyttö: node tools/validate-collect.mjs <datakansio> [--soft] [--now <ISO>] [--demo] | --dry-run <kansio> [--now <ISO>] [--demo]');
    process.exit(2);
  }
  const nowMs = nowArg ? Date.parse(nowArg) : Date.now();
  if (!Number.isFinite(nowMs)) {
    console.error(`--now: aika ei kelpaa: ${nowArg}`);
    process.exit(2);
  }
  const gh = Boolean(process.env.GITHUB_ACTIONS) && !dry;
  const note = (m) => console.log(gh ? `::warning title=Ennusteiden validointi::${m}` : `Huom: ${m}`);
  try {
    if (dry) mkdirSync(dry, { recursive: true });
    const fetchFn = flag('--demo') ? makeDemoFetch({ scenario: 'mixed', nowMs }) : undefined;
    const out = await collect({ dir, nowMs, ...(fetchFn ? { fetchFn } : {}) });
    for (const w of out.warnings) note(w);
    const s = out.stats;
    if (!out.wrote) {
      note('Uutta dataa ei saatu (säämallit ja havainnot eivät vastanneet). Aiempi data jää ennalleen.');
      process.exitCode = soft ? 0 : 1;
      return;
    }
    console.log(`Tallennettu: ${s.stations}/${STATIONS.length} asemaa, ${s.models} mallisarjaa (${s.modelsFailed} epäonnistui), havainnot ${s.obsStations} asemalta (${s.obsHours} tuntia).`);
    console.log(`Tallessa ${s.runs} ajoa, ${s.days} päivää vertailudataa; poistettu ${s.pruned} vanhaa tiedostoa. summary.json ${(s.summaryBytes / 1024).toFixed(1)} kt, kansio yhteensä ${(s.totalBytes / 1024).toFixed(0)} kt.`);
    if (dry) {
      const b = out.summary.last30.buckets;
      for (const lead of Object.keys(b)) {
        const r = b[lead].blend;
        if (r) console.log(`  ${lead} h yhdistelmä: lämpötila MAE ${r.temp.mae ?? '–'} (n ${r.temp.n}), tuuli MAE ${r.wind.mae ?? '–'}, sade POD ${r.precip.pod ?? '–'} FAR ${r.precip.far ?? '–'} (n ${r.precip.n})`);
      }
    }
  } catch (e) {
    note(`Validointiajo epäonnistui: ${e?.stack || e?.message || e}`);
    process.exitCode = soft ? 0 : 1;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv);
