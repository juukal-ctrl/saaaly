// longrange.js: pidempi ennuste parviennusteista (ensemble). Päivät 8–16 päivä kerrallaan vaihteluvälin kanssa,
// viikot 3–5 suuntana verrattuna viime vuosien tavalliseen säähän. Haetaan vain Viikko-sivulla, ja tulos pidetään
// muistissa useamman tunnin, koska parviennusteet päivittyvät harvoin ja kutsut ovat raskaita.

import { store, defaultFetch, addDays } from './util.js';
import { timedRequest } from './sources.js';

export const ENS_BASE = 'https://ensemble-api.open-meteo.com/v1/ensemble';
export const ARCHIVE_BASE = 'https://archive-api.open-meteo.com/v1/archive';

/** Parvet: ids kokeillaan järjestyksessä (seuraava vain, jos edellinen hylätään virheellisenä). */
export const ENSEMBLES = [
  { key: 'ecmwf', ids: ['ecmwf_ifs025'], label: 'ECMWF-parvi', days: 15 },
  { key: 'gfs', ids: ['gfs05', 'ncep_gefs05'], label: 'GFS-parvi', days: 35 },
];
const VARS_FULL = ['temperature_2m_max', 'temperature_2m_min', 'temperature_2m_mean', 'precipitation_sum', 'snowfall_sum'];
const VARS_MIN = ['temperature_2m_max', 'temperature_2m_min', 'precipitation_sum'];
export const LONG_DAYS = 16; // viikkolista ulottuu tähän asti
export const LONG_WEEKS = [3, 4, 5];
export const NORMAL_YEARS = 10;
const ENS_TTL = 6 * 3600e3;
const NORMAL_TTL = 30 * 86400e3;

export function ensUrl(lat, lon, id, days, vars = VARS_FULL) {
  const q = new URLSearchParams({ latitude: Number(lat).toFixed(2), longitude: Number(lon).toFixed(2), models: id, daily: vars.join(','), timezone: 'auto', forecast_days: String(days) });
  return `${ENS_BASE}?${q}`;
}

export function archiveUrl(lat, lon, start, end) {
  const q = new URLSearchParams({ latitude: Number(lat).toFixed(2), longitude: Number(lon).toFixed(2), start_date: start, end_date: end, daily: 'temperature_2m_mean,precipitation_sum', timezone: 'auto' });
  return `${ARCHIVE_BASE}?${q}`;
}

/**
 * Parviennusteen päivädata jäsenittäin: { dates, v: { tmax: [jäsen][päivä], ... } }.
 * Avaimet ovat muotoa "temperature_2m_max" (kontrolliajo) ja "temperature_2m_max_member01".
 */
export function parseEnsemble(json) {
  const d = json?.daily;
  if (!d || !Array.isArray(d.time)) return null;
  const pick = (base) => Object.keys(d).filter((k) => k === base || k.startsWith(base + '_member')).sort().map((k) => d[k]);
  const v = { tmax: pick('temperature_2m_max'), tmin: pick('temperature_2m_min'), tmean: pick('temperature_2m_mean'), precip: pick('precipitation_sum'), snow: pick('snowfall_sum') };
  if (!v.tmax.length || !v.tmin.length) return null;
  if (!v.tmean.length) v.tmean = v.tmax.map((row, m) => row.map((x, i) => (x == null || v.tmin[m]?.[i] == null ? null : (x + v.tmin[m][i]) / 2)));
  return { dates: d.time.map(String), v };
}

/** Kvantiili järjestetystä taulukosta (lineaarinen interpolointi). */
export function quantile(sorted, p) {
  if (!sorted.length) return null;
  const i = (sorted.length - 1) * p;
  const a = Math.floor(i);
  const b = Math.min(sorted.length - 1, a + 1);
  return sorted[a] + (sorted[b] - sorted[a]) * (i - a);
}

const band = (vals) => {
  const s = vals.filter((x) => x != null && Number.isFinite(x)).sort((a, b) => a - b);
  return s.length ? { lo: quantile(s, 0.1), mid: quantile(s, 0.5), hi: quantile(s, 0.9), n: s.length } : null;
};
const share = (vals, test) => {
  const ok = vals.filter((x) => x != null && Number.isFinite(x));
  return ok.length ? ok.filter(test).length / ok.length : null;
};

/** Yhden päivän jäsenarvot kaikista parvista (parvet yhdistetään: jokainen jäsen on yksi mahdollinen sää). */
function membersOn(sets, date, key) {
  const out = [];
  for (const s of sets) {
    const i = s.dates.indexOf(date);
    if (i < 0) continue;
    for (const row of s.v[key] || []) if (row[i] != null) out.push(row[i]);
  }
  return out;
}

/** Päivät from..to (mukaan lukien): ylimmän ja alimman vaihteluväli (10–90 %), sademäärän mediaani ja todennäköisyydet. */
export function longDays(sets, from, to) {
  const days = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const tmax = band(membersOn(sets, date, 'tmax'));
    const tmin = band(membersOn(sets, date, 'tmin'));
    if (!tmax || !tmin) break;
    const pr = membersOn(sets, date, 'precip');
    const sn = membersOn(sets, date, 'snow');
    days.push({
      date,
      n: Math.min(tmax.n, tmin.n),
      tmax,
      tmin,
      precip: band(pr)?.mid ?? null,
      pWet: share(pr, (x) => x >= 1),
      pSnow: sn.length ? share(sn, (x) => x >= 1) : null,
    });
  }
  return days;
}

/**
 * Viikko jäsenittäin: keskilämpötila sekä sade- ja lumisumma (seitsemään päivään skaalattuna). Parven viimeiset päivät
 * ovat usein vajaita (ajo loppuu kesken paikallisen päivän), joten mukaan otetaan päivät, joilta valtaosalla jäsenistä on
 * arvo; vähintään neljä päivää tarvitaan. Jäsen jätetään pois, jos siltä puuttuu jokin näistä päivistä.
 */
function weekMembers(set, dates, minDays = 4) {
  const rows = set.v.tmean;
  const idx = dates
    .map((d) => set.dates.indexOf(d))
    .filter((i) => i >= 0 && rows.filter((r) => r[i] != null).length >= rows.length * 0.8);
  if (idx.length < minDays) return { mem: [], days: idx.length };
  const scale = 7 / idx.length;
  const mem = rows
    .map((row, m) => {
      const t = idx.map((i) => row[i]);
      if (t.some((x) => x == null)) return null;
      const sum = (key) => {
        const r = set.v[key]?.[m];
        if (!r) return null;
        const xs = idx.map((i) => r[i]);
        return xs.some((x) => x == null) ? null : xs.reduce((a, b) => a + b, 0) * scale;
      };
      return { t: t.reduce((a, b) => a + b, 0) / t.length, precip: sum('precip'), snow: sum('snow') };
    })
    .filter(Boolean);
  return { mem, days: idx.length };
}

/** Viikot k (3 = päivät 15–21 tänään mukaan luettuna) pisimmästä parvesta, normaaliin verrattuna, kun se on tiedossa. */
export function longWeeks(sets, today, normals = null, weeks = LONG_WEEKS) {
  const set = [...sets].sort((a, b) => b.dates.length - a.dates.length)[0];
  if (!set) return [];
  const out = [];
  for (const k of weeks) {
    const from = addDays(today, 7 * (k - 1));
    const dates = Array.from({ length: 7 }, (_, i) => addDays(from, i));
    const { mem, days } = weekMembers(set, dates);
    if (mem.length < 5) continue;
    const t = band(mem.map((m) => m.t));
    const precip = band(mem.map((m) => m.precip));
    const snowVals = mem.map((m) => m.snow).filter((x) => x != null);
    const nrm = normals?.weeks?.[k] ?? null;
    out.push({
      k,
      from,
      to: dates[6],
      n: mem.length,
      days,
      t,
      precip,
      pSnow: snowVals.length ? share(snowVals, (x) => x >= 2) : null,
      normal: nrm,
      pWarm: nrm ? share(mem.map((m) => m.t), (x) => x > nrm.t) : null,
    });
  }
  return out;
}

/** Normaali viikoittain viime vuosien arkistosta: { weeks: { 3: { t, precip }, ... }, years }. */
export function normalsFrom(yearsData, weeks = LONG_WEEKS) {
  const acc = Object.fromEntries(weeks.map((k) => [k, { t: [], precip: [] }]));
  for (const y of yearsData) {
    const d = y?.daily;
    if (!d?.time?.length) continue;
    for (const k of weeks) {
      const a = (k - weeks[0]) * 7;
      const tt = d.temperature_2m_mean?.slice(a, a + 7) || [];
      const pp = d.precipitation_sum?.slice(a, a + 7) || [];
      if (tt.length === 7 && tt.every((x) => x != null)) acc[k].t.push(tt.reduce((s, x) => s + x, 0) / 7);
      if (pp.length === 7 && pp.every((x) => x != null)) acc[k].precip.push(pp.reduce((s, x) => s + x, 0));
    }
  }
  const mean = (xs) => (xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : null);
  const out = {};
  let years = 0;
  for (const k of weeks) {
    if (acc[k].t.length < 3) continue;
    out[k] = { t: mean(acc[k].t), precip: mean(acc[k].precip) };
    years = Math.max(years, acc[k].t.length);
  }
  return Object.keys(out).length ? { weeks: out, years } : null;
}

/** Arkistojaksot: viikkojen 3–5 kalenteripäivät edellisinä vuosina (karkauspäivä siirtyy 28.2.:aan). */
export function normalSpans(today, { years = NORMAL_YEARS, weeks = LONG_WEEKS } = {}) {
  const start = addDays(today, 7 * (weeks[0] - 1));
  const len = 7 * weeks.length - 1;
  const y0 = +today.slice(0, 4);
  const spans = [];
  for (let y = y0 - 1; y >= y0 - years; y--) {
    const yy = y + (+start.slice(0, 4) - y0);
    const md = start.slice(5) === '02-29' && new Date(Date.UTC(yy, 1, 29)).getUTCMonth() !== 1 ? '02-28' : start.slice(5);
    const s = `${yy}-${md}`;
    spans.push([s, addDays(s, len)]);
  }
  return spans;
}

// ---------- Haku ----------

const okJson = async (res, label) => {
  const text = await res.text();
  let body = null;
  try {
    body = JSON.parse(text);
  } catch {
    /* ei JSON */
  }
  if (!res.ok) throw Object.assign(new Error(`${label}: ${body?.reason || res.status}`), { status: res.status });
  return body;
};

/** Yksi parvi: kokeilee tunnisteita ja muuttujajoukkoja, kunnes palvelu hyväksyy pyynnön (400 = ei tuettu). */
export async function fetchEnsemble(ens, lat, lon, { fetchFn = defaultFetch, signal = null, timeoutMs = 20000 } = {}) {
  let last = null;
  for (const id of ens.ids) {
    for (const vars of [VARS_FULL, VARS_MIN]) {
      try {
        const json = await timedRequest(fetchFn, ensUrl(lat, lon, id, ens.days, vars), { headers: { Accept: 'application/json' } }, { timeoutMs, signal, label: ens.label }, (r) => okJson(r, ens.label));
        const set = parseEnsemble(json);
        if (!set) throw new Error(`${ens.label}: tyhjä vastaus`);
        return { ...set, key: ens.key, label: ens.label, members: set.v.tmax.length };
      } catch (e) {
        last = e;
        if (e.status !== 400) throw e;
      }
    }
  }
  throw last;
}

const posKey = (lat, lon, step) => `${(Math.round(lat / step) * step).toFixed(2)},${(Math.round(lon / step) * step).toFixed(2)}`;

/**
 * Hakee parvet (ja normaalit, jos niitä ei ole muistissa). Palauttaa { sets, normals, fetchedAt }.
 * Muisti: parvet 6 h (~10 km:n ruudussa), normaalit 30 vrk (~25 km:n ruudussa, sama alkupäivä).
 */
export async function fetchLongRange(lat, lon, today, { fetchFn = defaultFetch, signal = null, now = Date.now(), cache = true } = {}) {
  const eKey = `long.${posKey(lat, lon, 0.1)}`;
  const nKey = `normals.${posKey(lat, lon, 0.25)}.${today.slice(5)}`;
  const cachedE = cache ? store.get(eKey) : null;
  let sets = cachedE && now - cachedE.at < ENS_TTL && cachedE.today === today ? cachedE.sets : null;
  let fetchedAt = sets ? cachedE.at : now;
  if (!sets) {
    const got = await Promise.allSettled(ENSEMBLES.map((e) => fetchEnsemble(e, lat, lon, { fetchFn, signal })));
    sets = got.filter((g) => g.status === 'fulfilled').map((g) => g.value);
    if (!sets.length) throw got[0].reason || new Error('Pitkää ennustetta ei saatu');
    if (cache) store.set(eKey, { at: now, today, sets });
  }
  const cachedN = cache ? store.get(nKey) : null;
  let normals = cachedN && now - cachedN.at < NORMAL_TTL ? cachedN.normals : null;
  if (!normals) {
    const spans = normalSpans(today);
    const got = await Promise.allSettled(spans.map(([s, e]) => timedRequest(fetchFn, archiveUrl(lat, lon, s, e), { headers: { Accept: 'application/json' } }, { timeoutMs: 15000, signal, label: 'Normaali' }, (r) => okJson(r, 'Normaali'))));
    normals = normalsFrom(got.filter((g) => g.status === 'fulfilled').map((g) => g.value));
    if (normals && cache) store.set(nKey, { at: now, normals });
  }
  return { sets, normals, fetchedAt };
}

/** Valmis näkymädata: päivät 8–16 ja viikot 3–5. today = paikallinen päivä, lastShown = viimeinen tavallisen listan päivä. */
export function longView(data, today, lastShown) {
  if (!data?.sets?.length) return null;
  const days = longDays(data.sets, addDays(lastShown, 1), addDays(today, LONG_DAYS - 1));
  const weeks = longWeeks(data.sets, today, data.normals);
  const src = data.sets.map((s) => `${s.label} (${s.members} jäsentä, ${s.dates.length} vrk)`);
  return { days, weeks, src, normalYears: data.normals?.years || 0, fetchedAt: data.fetchedAt };
}

/** Lyhyt kuvaus viikosta normaaliin verrattuna. */
export function weekTrend(w) {
  if (!w.normal || w.pWarm == null) return null;
  const d = w.t.mid - w.normal.t;
  const pct = (p) => `${Math.round(p * 10) * 10} %`;
  if (w.pWarm >= 0.7) return { cls: 'warm', text: 'Tavallista lämpimämpää', sub: `${pct(w.pWarm)} todennäköisyydellä, noin ${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1).replace('.', ',')}°` };
  if (w.pWarm <= 0.3) return { cls: 'cold', text: 'Tavallista kylmempää', sub: `${pct(1 - w.pWarm)} todennäköisyydellä, noin ${d >= 0 ? '+' : '−'}${Math.abs(d).toFixed(1).replace('.', ',')}°` };
  return { cls: 'even', text: 'Lähellä tavallista', sub: 'ei selvää suuntaa lämpimämpään tai kylmempään' };
}
