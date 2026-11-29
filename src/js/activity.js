// activity.js: parhaat ajat ulkoiluun (kävely, lenkki, pyöräily). "Koodi laskee": jokaiselle tunnille lasketaan mukavuuspisteet
// 0–100 sateesta, tuulesta, tuntuu kuin -lämpötilasta, liukkaudesta, pimeydestä, ukkosesta ja ilmanlaadusta, ja niistä valitaan
// paras yhtenäinen 1–3 tunnin jakso. Sama syöte antaa aina saman tuloksen: ei satunnaisuutta, ei kelloa, ei DOMia eikä verkkoa.
// Tunnit-sivun "Parhaat ajat", chat ja Geminin konteksti käyttävät samaa tulosta.
//
// Viralliset varoitukset (warnings.js) menevät aina omien arvioiden edelle: osuva varoitus näytetään ensin ja se laskee arviota.
// Kynnysarvot ovat arvioita, joita viritetään käytön myötä; ne on koottu tähän yhteen paikkaan.

import { nowPosition, wetSpans } from './blend.js';
import { slipperyHours } from './advice.js';
import { hourAir } from './airquality.js';
import { sunPosition } from './sun.js';
import { dayEss } from './headline.js';
import { fmtTemp, fmtNum, fmtMm, addDays, zonedToUtcMs, clamp, cap } from './util.js';

// ---------- Kynnysarvot ----------

/** Lajit järjestyksessä, jossa ne näytetään. */
export const ACTIVITIES = ['kävely', 'lenkki', 'pyöräily'];

/**
 * Lajikohtaiset herkkyydet. Pisteet alkavat sadasta, ja jokainen tekijä vähentää niitä.
 * feel: mukava "tuntuu kuin" -väli (°C); cold/heat: vähennys asteelta välin ulkopuolella.
 * windOk/gustOk: keskituuli ja puuska (m/s), joihin asti tuuli ei haittaa; windPer/gustPer: vähennys m/s ylittäviltä osin.
 * gustMax: puuska, jonka jälkeen tunti on huono (pyöräily on herkin: sivupuuska heilauttaa pyörää).
 * rain/snow/sleet: sateen vähennyksen kerroin olomuodon mukaan. slip: vähennys liukkaustasoille 0–3 (advice.js).
 * dark: vähennys pimeältä tunnilta. aqi: vähennys ilmanlaatuluokille 0–6 (airquality.js), pollen: siitepölytasoille 0–4.
 */
export const PROFILE = {
  kävely: {
    key: 'walk', label: 'Kävely', to: 'kävelylle', icon: 'walk',
    feel: [-8, 24], cold: 2, heat: 3,
    windOk: 8, gustOk: 14, windPer: 3, gustPer: 2, gustMax: 22,
    rain: 1, snow: 0.7, sleet: 1.3,
    slip: [0, 3, 18, 40], dark: 8,
    aqi: [0, 0, 0, 0, 5, 15, 30], pollen: [0, 0, 0, 4, 8],
  },
  // Juoksija tuottaa lämpöä: kylmä haittaa vähemmän, kuumuus enemmän. Huono ilma ja liukkaus haittaavat enemmän kuin kävelyssä.
  lenkki: {
    key: 'run', label: 'Lenkki', to: 'lenkille', icon: 'run',
    feel: [-12, 18], cold: 1.5, heat: 5,
    windOk: 7, gustOk: 13, windPer: 3, gustPer: 2, gustMax: 22,
    rain: 0.8, snow: 0.8, sleet: 1.3,
    slip: [0, 6, 28, 55], dark: 10,
    aqi: [0, 0, 0, 8, 25, 45, 60], pollen: [0, 0, 0, 8, 15],
  },
  // Pyöräilijä kohtaa ajoviiman: tuuli, kylmä, sade, liukkaus ja pimeys haittaavat eniten.
  pyöräily: {
    key: 'bike', label: 'Pyöräily', to: 'pyöräilylle', icon: 'bike',
    feel: [-4, 26], cold: 2.5, heat: 3,
    windOk: 5, gustOk: 10, windPer: 4, gustPer: 3, gustMax: 15,
    rain: 1.3, snow: 1.6, sleet: 1.8,
    slip: [0, 10, 40, 70], dark: 15,
    aqi: [0, 0, 0, 5, 15, 30, 45], pollen: [0, 0, 0, 5, 10],
  },
};

/** Sade: vähennys millimetriä kohden (enintään capMm), ja todennäköisyydestä popFrom ylittävältä osalta enintään popPen. */
export const RAIN = { perMm: 22, capMm: 3, popFrom: 0.2, popPen: 25, dryMm: 0.1, snowShare: 0.6, sleetShare: 0.25 };
/** Tuuli: puuska yli lajin gustMax-rajan vähentää lisäksi näin paljon (tunti muuttuu huonoksi). */
export const GUST_HARD = 50;
/** Ääripakkanen ("tuntuu kuin" alle rajan): tunti on huono kaikille lajeille. */
export const EXTREME_COLD = { feel: -30, pen: 50 };
/** Ukkonen: mallien osuus, joka ennustaa ukkosta, ja vähennys. Ukkosella ei ulkoilla. */
export const THUNDER = { share: 0.2, pen: 50, strong: 0.5, strongPen: 80 };
/** Pimeys: auringon korkeus tunnin puolivälissä. Alle −6° (porvarillinen hämärä) on pimeää, −6…−0,8° hämärää (puolet vähennyksestä). */
export const DARK = { night: -6, day: -0.833 };
/** Viralliset varoitukset: vähennys tunneilta, joille varoitus osuu (keltainen, oranssi, punainen). */
export const WARN_PEN = { Moderate: 30, Severe: 60, Extreme: 100 };
/** Arviot: ikkunan pisteet vähintään good = hyvä, vähintään ok = kohtalainen, muuten huono. */
export const VERDICT = { good: 70, ok: 45 };
/** Ikkuna: 1–3 tuntia. Pidempi ikkuna voittaa, jos sen pisteet ovat enintään lenBonus pistettä lisätuntia kohden heikommat
 * (1–3 tunnin ikkuna on käytännöllisempi kuin yksittäinen huipputunti). */
export const WINDOW = { minLen: 1, maxLen: 3, lenBonus: 4, worstWeight: 0.7, altGap: 2 };
/** Järkevät tunnit (alkutunti mukaan, lopputunti ei): tänään 6–22, huomenna 7–22. */
export const HOURS = { today: [6, 22], tomorrow: [7, 22], any: [6, 22] };
/** Kuluvan tunnin minuutti, josta alkaen tämän päivän ikkuna alkaa vasta seuraavasta tunnista. */
export const LATE_MIN = 30;
/** Tekijä "kattaa" tunnin, kun sen vähennys on vähintään tämä (käytetään "koko päivän" -sanamuotoon). */
export const COVER = { pen: 15, share: 0.8 };
/** Syy mainitaan, kun tekijän keskimääräinen vähennys ikkunassa on vähintään tämä. Enintään max syytä. */
export const REASON = { pen: 5, max: 4 };

// ---------- Viralliset varoitukset ----------

const SEV_RANK = { Moderate: 1, Severe: 2, Extreme: 3 };
const SEV_WORD = { Moderate: 'keltainen', Severe: 'oranssi', Extreme: 'punainen' };

/** Mitkä varoitukset koskevat ulkoilua. Merivaroitukset, maastopalo ja tulvat eivät. Liikennesää koskee vain pyöräilijää. */
export const WARNING_KINDS = [
  { kind: 'wind', re: /tuuli|myrsky/i, not: /merelle|meri/i },
  { kind: 'thunder', re: /ukko/i },
  { kind: 'heat', re: /helle|kuum/i },
  { kind: 'cold', re: /pakka|kylm/i },
  { kind: 'slippery', re: /jalankulku|liuk/i },
  { kind: 'traffic', re: /liikennesää/i, only: ['pyöräily'] },
];

/** Lajia koskevat viralliset varoitukset (warnings.js:n rivit, joissa event, severity, onset, expires). */
export function relevantWarnings(list, activity) {
  const out = [];
  for (const w of Array.isArray(list) ? list : []) {
    if (!w || !SEV_RANK[w.severity] || !Number.isFinite(w.expires)) continue;
    const name = `${w.event || ''} ${w.headline || ''}`;
    const k = WARNING_KINDS.find((x) => x.re.test(name) && !(x.not && x.not.test(name)) && (!x.only || x.only.includes(activity)));
    if (k) out.push({ ...w, kind: k.kind });
  }
  return out;
}

// ---------- Apuja ----------

const H = (iso) => +iso.slice(11, 13);
const hourMs = (fc, i) => zonedToUtcMs(fc.hours[i].t, fc.tz);
/** "klo 15–17": alkutunti ja viimeisen tunnin loppu (klo 23 alkava tunti päättyy klo 24). */
export function clockRange(fc, from, to) {
  const a = H(fc.hours[from].t);
  const b = H(fc.hours[to].t) + 1;
  return `klo ${a}–${b}`;
}
const lcFirst = (s) => (s ? s.charAt(0).toLowerCase() + s.slice(1) : s);
const mps = (v) => `${fmtNum(v)} m/s`;

/** Lajin nimi tai avain (walk, run, bike, outside) profiiliksi. */
export function activityOf(x) {
  if (PROFILE[x]) return x;
  return { walk: 'kävely', outside: 'kävely', run: 'lenkki', bike: 'pyöräily' }[x] || null;
}

// ---------- Tuntipisteet ----------

/**
 * Jokaisen tunnin pisteet (0–100) ja vähennykset tekijöittäin. idxs: fc.hours-indeksit nousevassa järjestyksessä.
 * opts: { air (airquality.js parseAir), warnings (relevantWarnings) }.
 */
export function hourScores(fc, idxs, activity, { air = null, warnings = [] } = {}) {
  const P = PROFILE[activity];
  if (!idxs.length) return [];
  const slip = new Map(slipperyHours(fc, idxs[0], idxs.at(-1)).map((s) => [s.i, s]));
  return idxs.map((i) => {
    const h = fc.hours[i];
    const pen = { rain: 0, wind: 0, cold: 0, heat: 0, slip: 0, dark: 0, thunder: 0, aqi: 0, pollen: 0, warn: 0 };
    const info = {};
    // Sade: määrä ja todennäköisyys, olomuodon mukaan painotettuna
    const kind = h.snowShare >= RAIN.snowShare ? 'snow' : h.snowShare >= RAIN.sleetShare ? 'sleet' : 'rain';
    const pop = h.pop ?? 0;
    const mul = kind === 'snow' ? P.snow : kind === 'sleet' ? P.sleet : P.rain;
    if (h.precip >= 0.05 || pop > RAIN.popFrom) pen.rain = mul * (RAIN.perMm * Math.min(h.precip, RAIN.capMm) + (RAIN.popPen * Math.max(0, pop - RAIN.popFrom)) / (1 - RAIN.popFrom));
    // Tuuli ja puuskat
    const gust = Math.max(h.gust ?? 0, h.wind ?? 0);
    pen.wind = P.windPer * Math.max(0, h.wind - P.windOk) + P.gustPer * Math.max(0, gust - P.gustOk) + (gust >= P.gustMax ? GUST_HARD : 0);
    // Tuntuu kuin -lämpötila
    if (h.feels < P.feel[0]) pen.cold = P.cold * (P.feel[0] - h.feels) + (h.feels <= EXTREME_COLD.feel ? EXTREME_COLD.pen : 0);
    if (h.feels > P.feel[1]) pen.heat = P.heat * (h.feels - P.feel[1]);
    // Liukkaus (advice.js)
    const sl = slip.get(i);
    if (sl) pen.slip = P.slip[sl.level] ?? 0;
    // Pimeys tunnin puolivälissä
    const alt = sunPosition(hourMs(fc, i) + 1800000, fc.lat, fc.lon).altitudeDeg;
    const dark = alt < DARK.night ? 1 : alt < DARK.day ? 0.5 : 0;
    pen.dark = P.dark * dark;
    // Ukkonen
    const th = h.thunderShare ?? 0;
    if (th >= THUNDER.strong) pen.thunder = THUNDER.strongPen;
    else if (th >= THUNDER.share) pen.thunder = THUNDER.pen;
    // Ilmanlaatu ja siitepöly (airquality.js), jos saatavilla
    const a = air ? hourAir(fc, air, i) : null;
    const aqiLevel = a?.aqiInfo?.level ?? 0;
    pen.aqi = P.aqi[Math.min(6, aqiLevel)] ?? 0;
    const pol = a?.pollen?.length ? a.pollen.reduce((m, p) => (p.level > m.level ? p : m), { level: 0 }) : { level: 0 };
    pen.pollen = P.pollen[Math.min(4, pol.level)] ?? 0;
    // Viralliset varoitukset
    const t0 = hourMs(fc, i);
    const ws = warnings.filter((w) => (w.onset || 0) < t0 + 3600000 && w.expires > t0);
    const wTop = ws.reduce((m, w) => (!m || SEV_RANK[w.severity] > SEV_RANK[m.severity] ? w : m), null);
    if (wTop) pen.warn = WARN_PEN[wTop.severity];
    Object.assign(info, { kind, precip: h.precip, pop, wind: h.wind, gust, temp: h.temp, feels: h.feels, slip: sl || null, dark, thunder: th, aqiLevel, aqiWord: a?.aqiInfo?.word || '', pollen: pol.level ? pol : null, warn: wTop });
    const total = Object.values(pen).reduce((s, v) => s + v, 0);
    // raw voi olla negatiivinen: huonoistakin tunneista valitaan vähiten huono (esim. varoituksen ulkopuolelta)
    return { i, t: h.t, hour: H(h.t), score: clamp(100 - total, 0, 100), raw: 100 - total, pen, info };
  });
}

/** Pisteet arvioksi. */
export const verdictOf = (score) => (score >= VERDICT.good ? 'hyvä' : score >= VERDICT.ok ? 'kohtalainen' : 'huono');

/** Ikkunan pisteet: painotettu huonoimman tunnin ja keskiarvon yhdistelmä (yksi huono tunti pilaa ikkunan). */
function windowScore(rows) {
  const min = Math.min(...rows.map((r) => r.raw));
  const avg = rows.reduce((s, r) => s + r.raw, 0) / rows.length;
  return WINDOW.worstWeight * min + (1 - WINDOW.worstWeight) * avg;
}

/** Peräkkäiset tunnit: indeksi ja kellonaika kasvavat yhdellä (kesäajan hyppy tai puuttuva tunti katkaisee jakson). */
const adjacent = (a, b) => b.i === a.i + 1 && b.hour === (a.hour + 1) % 24;

/**
 * Paras yhtenäinen 1–3 tunnin ikkuna. Tasapelissä aikaisempi ja sitten pidempi. Palauttaa { a, b (rows-indeksit), score } tai null.
 * skip(a, b): ikkunat, joita ei saa valita (vaihtoehtoisen ikkunan haku).
 */
export function bestWindow(rows, skip = null) {
  let best = null;
  for (let a = 0; a < rows.length; a++) {
    for (let len = WINDOW.maxLen; len >= WINDOW.minLen; len--) {
      const b = a + len - 1;
      if (b >= rows.length) continue;
      let ok = true;
      for (let k = a; k < b; k++) if (!adjacent(rows[k], rows[k + 1])) ok = false;
      if (!ok || (skip && skip(a, b))) continue;
      const score = windowScore(rows.slice(a, b + 1));
      const sel = score + WINDOW.lenBonus * (len - 1);
      if (!best || sel > best.sel + 1e-9) best = { a, b, score, sel };
    }
  }
  return best;
}

// ---------- Tarkasteluväli ----------

/**
 * Tunnit, joista paras aika etsitään. day 'today': nykyhetkestä klo 22:een (kuluvan tunnin loppupuolella seuraavasta tunnista);
 * jos tänään ei ole enää tunteja, siirrytään huomiseen (rolled). day 'tomorrow': huomenna klo 7–22.
 * range { from, to, label }: chatin oma aikaväli (fc.hours-indeksit), josta käytetään järkevät tunnit (6–22) tai kaikki, jos niitä ei ole.
 */
export function horizon(fc, nowMs, { day = 'today', range = null } = {}) {
  const { idx, local } = nowPosition(fc, nowMs);
  const last = fc.hours.length - 1;
  const pick = (date, [lo, hi], start = 0) => {
    const out = [];
    for (let i = start; i <= last; i++) {
      const t = fc.hours[i].t;
      if (t.slice(0, 10) > date) break;
      if (t.slice(0, 10) === date && H(t) >= lo && H(t) < hi) out.push(i);
    }
    return out;
  };
  if (range) {
    const all = [];
    for (let i = Math.max(0, range.from); i <= Math.min(last, range.to); i++) all.push(i);
    const sensible = all.filter((i) => H(fc.hours[i].t) >= HOURS.any[0] && H(fc.hours[i].t) < HOURS.any[1]);
    const idxs = sensible.length ? sensible : all;
    const date = idxs.length ? fc.hours[idxs[0]].t.slice(0, 10) : local.date;
    // "koko päivän" vain, kun väli on päivän mittainen; tämän päivän iltapäivästä alkaen "koko loppupäivän"
    const h0 = idxs.length ? H(fc.hours[idxs[0]].t) : 0;
    const toEvening = idxs.length >= 4 && H(fc.hours[idxs.at(-1)].t) >= HOURS.any[1] - 1;
    const span = date === local.date && toEvening && h0 >= 9 ? 'koko loppupäivän' : idxs.length >= 12 ? 'koko päivän' : 'koko ajan';
    return { idxs, date, today: local.date, day: 'range', label: range.label || '', rolled: false, span };
  }
  if (day === 'today') {
    const start = local.minute >= LATE_MIN ? idx + 1 : idx;
    const idxs = pick(local.date, HOURS.today, start);
    if (idxs.length) return { idxs, date: local.date, today: local.date, day: 'today', label: 'tänään', rolled: false, span: local.hour < 9 ? 'koko päivän' : 'koko loppupäivän' };
  }
  const date = addDays(local.date, 1);
  return { idxs: pick(date, HOURS.tomorrow, idx), date, today: local.date, day: 'tomorrow', label: 'huomenna', rolled: day === 'today', span: 'koko päivän' };
}

// ---------- Tekstit ----------

const RAIN_NOUN = { rain: 'sade', snow: 'lumisade', sleet: 'räntäsade' };

function stats(rows) {
  const s = { n: rows.length, precip: 0, snowW: 0, pop: 0, wind: 0, gust: 0, gustMin: Infinity, iGust: 0, tmin: Infinity, tmax: -Infinity, tsum: 0, fmin: Infinity, fmax: -Infinity, fsum: 0, dark: 0, slip: null, thunder: 0, aqi: null, pollen: null };
  rows.forEach((r, k) => {
    const x = r.info;
    s.precip += x.precip;
    s.snowW += x.precip * (x.kind === 'snow' ? 1 : x.kind === 'sleet' ? 0.5 : 0);
    s.pop = Math.max(s.pop, x.pop);
    s.wind = Math.max(s.wind, x.wind);
    if (x.gust > s.gust) [s.gust, s.iGust] = [x.gust, k];
    s.gustMin = Math.min(s.gustMin, x.gust);
    s.tmin = Math.min(s.tmin, x.temp);
    s.tmax = Math.max(s.tmax, x.temp);
    s.tsum += x.temp;
    s.fmin = Math.min(s.fmin, x.feels);
    s.fmax = Math.max(s.fmax, x.feels);
    s.fsum += x.feels;
    s.dark += x.dark > 0 ? 1 : 0;
    if (x.slip && (!s.slip || x.slip.level > s.slip.level)) s.slip = x.slip;
    s.thunder = Math.max(s.thunder, x.thunder);
    if (x.aqiLevel && (!s.aqi || x.aqiLevel > s.aqi.level)) s.aqi = { level: x.aqiLevel, word: x.aqiWord };
    if (x.pollen && (!s.pollen || x.pollen.level > s.pollen.level)) s.pollen = x.pollen;
  });
  s.tavg = s.tsum / Math.max(1, s.n);
  s.favg = s.fsum / Math.max(1, s.n);
  s.kind = s.precip > 0 ? (s.snowW / s.precip >= 0.6 ? 'snow' : s.snowW / s.precip >= 0.25 ? 'sleet' : 'rain') : 'rain';
  return s;
}

const avgPen = (rows, k) => rows.reduce((s, r) => s + r.pen[k], 0) / Math.max(1, rows.length);

/** "+12°" tai "+12° (tuntuu +9°)"; pakkasella "pakkasta −8° (tuntuu −14°)". */
function tempText(s) {
  const t = s.tmin < 0 ? s.tmin : Math.round(s.tavg);
  const f = s.tmin < 0 ? s.fmin : Math.round(s.favg);
  const feel = Math.abs(f - t) >= 2 ? ` (tuntuu ${fmtTemp(f)})` : '';
  return s.tmin < 0 ? `pakkasta ${fmtTemp(t)}${feel}` : `${fmtTemp(t)}${feel}`;
}

const pollenText = (p) => `${p.gen} siitepölyä ${p.level >= 4 ? 'erittäin runsaasti' : 'runsaasti'}`;

/** Ikkunan syyt: ensin haittaavat tekijät suurimmasta alkaen, sitten hyvät puolet. Lyhyitä, pieniä alkukirjaimia. */
function reasonsFor(P, win, all) {
  const s = stats(win);
  const A = stats(all);
  const neg = [];
  const add = (k, text) => {
    const p = avgPen(win, k);
    if (p >= REASON.pen && text) neg.push({ p, text });
  };
  add('thunder', 'ukkosen mahdollisuus');
  add('rain', s.kind === 'snow' ? (s.precip >= 0.3 ? 'lumisadetta' : 'lumikuurojen mahdollisuus') : s.kind === 'sleet' ? 'räntää' : s.precip >= 0.3 ? `sadetta ${fmtMm(s.precip)}` : 'sadekuurojen mahdollisuus');
  add('wind', s.gust >= P.gustOk ? `tuulista, puuskat ${mps(s.gust)}` : `tuulta ${mps(s.wind)}`);
  add('cold', s.tmin < 0 ? tempText(s) : `kylmää, tuntuu ${fmtTemp(Math.round(s.fmin))}`);
  add('heat', `${s.tmax >= 27 ? 'helle' : 'lämmintä'} ${fmtTemp(Math.round(s.tmax))}${Math.round(s.fmax) !== Math.round(s.tmax) ? ` (tuntuu ${fmtTemp(Math.round(s.fmax))})` : ''}`);
  add('slip', s.slip ? `${s.slip.level >= 3 ? 'erittäin liukasta' : s.slip.level === 2 ? 'liukasta' : 'kuuraa'} (${s.slip.why})` : '');
  add('dark', s.dark >= s.n ? 'pimeää' : 'osin pimeää');
  add('aqi', s.aqi ? `ilmanlaatu ${s.aqi.word}` : '');
  add('pollen', s.pollen ? pollenText(s.pollen) : '');
  neg.sort((x, y) => (y.text === 'ukkosen mahdollisuus') - (x.text === 'ukkosen mahdollisuus') || y.p - x.p); // ukkonen aina ensin
  const pos = [];
  if (avgPen(win, 'rain') < 2 && s.precip < RAIN.dryMm) pos.push('kuivaa');
  else if (avgPen(win, 'rain') < REASON.pen && s.precip < 0.3) pos.push('enimmäkseen kuivaa');
  if (!neg.some((n) => /pakkasta|kylmää|helle|lämmintä/.test(n.text))) pos.push(tempText(s));
  if (avgPen(win, 'wind') < REASON.pen) {
    const peak = all.reduce((m, r) => (r.info.gust > m.info.gust ? r : m), all[0]);
    if (A.gust >= P.gustOk && A.gust - s.gust >= 4) pos.push(peak.i < win[0].i ? 'tuuli heikkenee' : 'ennen tuulen voimistumista');
    else if (s.wind < 3.5) pos.push('heikkotuulista');
  }
  if (!s.dark && A.dark) pos.push('valoisaa');
  return [...neg.map((n) => n.text), ...pos].slice(0, REASON.max);
}

/** Sade, joka alkaa enintään näin monta tuntia ikkunan jälkeen, mainitaan varauksena. */
export const CAVEAT_AHEAD_H = 3;

/**
 * Varaukset: ikkunan jälkeen alkava sade, jonka alkamisajasta mallit ovat eri mieltä (wetSpans: startLo…startHi),
 * tai sade heti ikkunan perään. Ikkunaan osuvasta sateesta kerrotaan, jos sen ajoitus on epävarma.
 */
function caveatsFor(fc, from, to) {
  const last = fc.hours.length - 1;
  const out = [];
  for (const sp of wetSpans(fc, Math.max(0, from - 3), Math.min(last, to + CAVEAT_AHEAD_H + 1))) {
    const noun = RAIN_NOUN[sp.kind];
    const soon = sp.start > to && sp.start - to <= CAVEAT_AHEAD_H;
    if (soon && sp.startLo < sp.startHi) out.push(`${noun} voi alkaa jo klo ${H(fc.hours[clamp(sp.startLo, from, sp.start)].t)} mallista riippuen`);
    else if (sp.start === to + 1) out.push(`${noun} alkaa heti perään, noin klo ${H(fc.hours[sp.start].t)}`);
    else if (sp.start <= to && sp.end >= from && sp.timingUncertain) out.push(`${noun}n ajoitus on epävarma: mallit ovat eri mieltä`);
  }
  return [...new Set(out)].slice(0, 2);
}

/** Miksi hyvää ikkunaa ei ole: tarkasteluvälin hallitseva tekijä. */
function blockerText(P, rows, hz) {
  const A = stats(rows);
  const span = hz.span;
  // Varoitus ja ukkonen ovat turvallisuusasioita: ne mainitaan ensin, vaikka sade vähentäisi pisteitä enemmän
  const first = ['warn', 'thunder'].find((k) => avgPen(rows, k) >= COVER.pen);
  const keys = ['wind', 'rain', 'slip', 'cold', 'heat', 'aqi', 'dark', 'pollen'];
  const top = first ? { k: first } : keys.map((k) => ({ k, p: avgPen(rows, k) })).reduce((m, x) => (x.p > m.p + 1e-9 ? x : m), { k: null, p: 0 });
  if (!top.k) return '';
  const cover = rows.filter((r) => r.pen[top.k] >= COVER.pen).length / rows.length >= COVER.share;
  const sp = cover ? ` ${span}` : '';
  switch (top.k) {
    case 'warn': {
      const w = rows.map((r) => r.info.warn).find(Boolean);
      return `${lcFirst(w.event || 'säävaroitus')} voimassa`;
    }
    case 'thunder':
      return `ukkosen mahdollisuus${sp}`;
    case 'wind':
      if (A.gustMin >= P.gustOk && cover) return `puuskat yli ${fmtNum(Math.floor(A.gustMin))} m/s${sp}`;
      return A.gust >= P.gustOk ? `puuskat jopa ${mps(A.gust)}` : `tuulta jopa ${mps(A.wind)}`;
    case 'rain':
      return cover ? `${A.kind === 'snow' ? 'lumisadetta' : A.kind === 'sleet' ? 'räntää' : 'sadetta'}${sp}` : A.kind === 'snow' ? 'lumikuuroja' : 'sadekuuroja';
    case 'slip':
      return `liukasta${sp}`;
    case 'cold':
      return A.tmin < 0 ? `pakkasta jopa ${fmtTemp(Math.round(A.tmin))} (tuntuu ${fmtTemp(Math.round(A.fmin))})` : `kylmää, tuntuu jopa ${fmtTemp(Math.round(A.fmin))}`;
    case 'heat':
      return A.tmax >= 27 ? `helle jopa ${fmtTemp(Math.round(A.tmax))}` : `kuumaa, tuntuu jopa ${fmtTemp(Math.round(A.fmax))}`;
    case 'aqi':
      return `ilmanlaatu ${A.aqi?.word || 'huono'}${sp}`;
    case 'dark':
      return `pimeää${sp}`;
    default:
      return A.pollen ? pollenText(A.pollen) : '';
  }
}

/** Varoitus, joka osuu tarkasteluväliin (vakavin; ikkunaan osuva ensin). */
function warningFor(fc, rows, from, to, span) {
  let best = null;
  for (const r of rows) {
    const w = r.info.warn;
    if (!w) continue;
    const inWindow = r.i >= from && r.i <= to;
    const rank = SEV_RANK[w.severity] * 2 + (inWindow ? 1 : 0);
    if (!best || rank > best.rank) best = { w, rank };
  }
  if (!best) return null;
  const w = best.w;
  const hit = rows.filter((r) => r.info.warn === w);
  const inWindow = hit.some((r) => r.i >= from && r.i <= to);
  const whole = hit.length === rows.length;
  const when = whole ? span : clockRange(fc, hit[0].i, hit.at(-1).i);
  const color = SEV_WORD[w.severity];
  return { title: w.event || 'Säävaroitus', kind: w.kind, severity: w.severity, color, level: SEV_RANK[w.severity], when, inWindow, text: `${w.event || 'Säävaroitus'} (${color}) ${when}` };
}

const DOWN = { hyvä: 'kohtalainen', kohtalainen: 'huono', huono: 'huono' };

/**
 * Suositus yhdelle lajille. opts: { day: 'today'|'tomorrow', range: { from, to, label }, air, warnings (kaikki paikan varoitukset),
 * to: lajin nimi allatiivissa (oletus profiilista), dayWord: true = "tänään" näkyy otsikossa }.
 * Palauttaa { activity, key, label, verdict, score, day, date, rolled, from, to, fromT, toT, time, headline, reasons, caveats, warning, alt, note, hours }.
 * from/to: fc.hours-indeksit (to mukaan lukien); fromT/toT: paikallinen alku- ja loppuhetki.
 */
export function recommend(fc, nowMs, opts = {}) {
  const activity = activityOf(opts.activity) || 'kävely';
  const P = PROFILE[activity];
  const to = opts.to || P.to;
  const hz = horizon(fc, nowMs, { day: opts.day || 'today', range: opts.range || null });
  const base = { activity, key: P.key, label: P.label, day: hz.day === 'range' ? 'range' : hz.day, date: hz.date, rolled: hz.rolled };
  const dayLabel = hz.day === 'range' ? hz.label : hz.date === hz.today ? 'tänään' : dayEss(hz.date, hz.today);
  if (!hz.idxs.length) {
    return { ...base, verdict: 'huono', score: 0, from: -1, to: -1, fromT: null, toT: null, time: '', headline: `Ennuste ei kata aikaa ${dayLabel}.`, reasons: [], caveats: [], warning: null, alt: null, note: '', hours: [] };
  }
  const warnings = relevantWarnings(opts.warnings, activity);
  const rows = hourScores(fc, hz.idxs, activity, { air: opts.air || null, warnings });
  const w = bestWindow(rows);
  const win = rows.slice(w.a, w.b + 1);
  const from = win[0].i;
  const last = win.at(-1).i;
  const score = clamp(Math.round(w.score), 0, 100);
  let verdict = verdictOf(score);
  const warning = warningFor(fc, rows, from, last, hz.span);
  if (warning?.inWindow) verdict = warning.level >= 2 ? 'huono' : DOWN[verdict];
  const time = clockRange(fc, from, last);
  const prefix = hz.day === 'range' ? (hz.label ? `${hz.label} ` : '') : hz.date === hz.today ? (opts.dayWord ? 'tänään ' : '') : `${dayEss(hz.date, hz.today)} `;
  let headline;
  let note = '';
  if (verdict === 'hyvä') headline = `Paras aika ${to} ${prefix}${time}.`;
  else if (verdict === 'kohtalainen') headline = `Paras aika ${to} ${prefix}${time}, keli kohtalainen.`;
  else {
    const why = warning?.inWindow && warning.level >= 2 ? `${lcFirst(warning.title)} voimassa` : blockerText(P, rows, hz);
    headline = `${cap(dayLabel || 'tänään')} ei hyvää ikkunaa ${to}${why ? `: ${why}` : ''}.`;
    note = `Vähiten huono hetki ${time}.`;
  }
  // Toinen hyvä ikkuna vähintään altGap tunnin päässä parhaasta
  let alt = null;
  if (verdict === 'hyvä') {
    const w2 = bestWindow(rows, (a, b) => b >= w.a - WINDOW.altGap && a <= w.b + WINDOW.altGap);
    const w2rows = w2 ? rows.slice(w2.a, w2.b + 1) : [];
    // Pimeä vaihtoehto valoisan parhaan ajan rinnalla ei ole "yhtä hyvä", vaikka pisteet riittäisivät
    const darker = w2rows.some((r) => r.info.dark) && !win.some((r) => r.info.dark);
    if (w2 && verdictOf(w2.score) === 'hyvä' && !darker && !w2rows.some((r) => r.info.warn)) alt = { from: rows[w2.a].i, to: rows[w2.b].i, time: clockRange(fc, rows[w2.a].i, rows[w2.b].i), score: clamp(Math.round(w2.score), 0, 100) };
  }
  const endT = fc.hours[last + 1]?.t ?? `${fc.hours[last].t.slice(0, 11)}${String(H(fc.hours[last].t) + 1).padStart(2, '0')}:00`;
  return {
    ...base,
    verdict,
    score,
    from,
    to: last,
    fromT: fc.hours[from].t,
    toT: endT,
    time,
    headline,
    reasons: reasonsFor(P, win, rows),
    caveats: caveatsFor(fc, from, last),
    warning,
    alt,
    note,
    hours: rows.map((r) => ({ i: r.i, t: r.t, score: Math.round(r.score) })),
  };
}

/** Kaikkien lajien suositukset samalle päivälle (Tunnit-sivun "Parhaat ajat" ja Geminin konteksti). */
export function bestTimes(fc, nowMs, { day = 'today', air = null, warnings = [] } = {}) {
  const recs = ACTIVITIES.map((activity) => recommend(fc, nowMs, { activity, day, air, warnings }));
  const r0 = recs[0];
  return { day: r0.day, date: r0.date, rolled: r0.rolled, recs };
}

/** Tiivis muoto tekoälyn kontekstiin: { kävely: 'hyvä klo 15–17: kuivaa, +12°', … }. */
export function compactTimes(bt) {
  return Object.fromEntries(
    bt.recs.map((r) => {
      const parts = [`${r.verdict}${r.time ? ` ${r.time}` : ''}`, r.reasons.join(', ')];
      if (r.warning) parts.push(`varoitus: ${r.warning.text}`);
      if (r.caveats.length) parts.push(r.caveats.join('; '));
      if (r.verdict === 'huono') parts.unshift(r.headline);
      return [r.activity, parts.filter(Boolean).join(' · ')];
    }),
  );
}
