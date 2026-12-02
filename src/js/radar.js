// radar.js: Tutka-välilehden aikajana ilman DOMia. Havainnot tulevat Ilmatieteen laitoksen avoimesta WMS-palvelusta
// (Suomen tutkayhdistelmä 5 minuutin välein, muualla RainViewer 10 minuutin välein). Kumpikaan ei anna ennustetta, joten
// tutkaennuste lasketaan itse: sateen liike arvioidaan viimeisistä kuvista lohkovertailulla ja uusinta kuvaa siirretään
// eteenpäin (semi-Lagrange). Ennustekuva pidetään yhtä terävänä ja täysvärisenä kuin havainto (tutkan omat värit, ei
// himmennystä); epävarmuus kerrotaan aikajanan tekstissä ("tutkaennuste +45 min"). Sen jälkeen aikajana jatkuu säämallien
// sade-ennusteena (Open-Meteo, 15 minuutin ja tunnin välein). Raskas laskenta on pieninä puhtaina funktioina typed arrayilla,
// jotta ne voi testata nodessa ja ajaa paloina kartan ollessa auki.

import { partsIn, localNow, weekday } from './util.js';

export const FMI_WMS = 'https://openwms.fmi.fi/geoserver/wms';
export const FMI_LAYER = 'Radar:suomi_dbz_eureffin'; // tutkaheijastuvuus (dBZ), Suomen yhdistelmä
export const FMI_STEP = 5 * 60000;
/** Tutkan väriasteikko heikosta rankkaan (WMS-selite, Radar:suomi_dbz_eureffin). */
export const FMI_COLORS = ['#6CEBF3', '#58C797', '#409857', '#F1F35A', '#DFC40A', '#EB951A', '#E85616', '#CE0202', '#830A46', '#FA51A5'];
export const OBS_COUNT = 25; // 2 h havaintoja 5 minuutin välein (molemmat päät mukana)
export const NC_STEP = 5; // tutkaennusteen askel (min)
export const NC_HORIZON = 120; // tutkaennusteen pituus (min)
export const M15_HOURS = 6; // malliennuste 15 minuutin välein näin pitkälle, sitten tunneittain
export const MODEL_HOURS = 48;
const MIN = 60000;
const HOUR = 3600000;
const MERC_M = 40075016.686; // Web Mercatorin maailman leveys metreinä (EPSG:3857)
const EARTH_KM = 40075.017;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// ---------- Lähde ja kuvien ajat ----------

/** Suomen tutkayhdistelmän peittoalue karkeasti (Suomi, Itämeren pohjoisosa ja lähialueet). */
export function fmiCovers(lon, lat) {
  return lon >= 19 && lon <= 32 && lat >= 59.4 && lat <= 70.2;
}

/** Kumpi tutka: Ilmatieteen laitos Suomessa (ja esimerkkitilassa), muualla tai sen ollessa poissa RainViewer. */
export function radarSource({ lon, lat, demo = false, fmiDown = false, canDecode = true }) {
  if (!canDecode) return 'rv';
  if (demo) return 'fmi';
  return !fmiDown && fmiCovers(lon, lat) ? 'fmi' : 'rv';
}

/**
 * Havaintokuvien ajat (UTC ms, vanhin ensin): uusin on floor((nyt − 5 min) / 5 min), ja siitä taaksepäin 5 minuutin välein.
 * back siirtää koko sarjaa askelen taaksepäin (uusin kuva puuttui). UTC:nä kellonsiirrot eivät vaikuta.
 */
export function fmiFrameTimes(nowMs, { count = OBS_COUNT, step = FMI_STEP, lag = 5 * MIN, back = 0 } = {}) {
  const last = Math.floor((nowMs - lag) / step) * step - back * step;
  return Array.from({ length: count }, (_, i) => last - (count - 1 - i) * step);
}

/**
 * Hakee uusimman kuvan; jos sitä ei vielä ole, sarja siirtyy yhden askelen taaksepäin ja uusin haetaan uudelleen.
 * load(t) palauttaa totuusarvon (tai lupauksen). Palauttaa { times, ok }.
 */
export async function probeLatest(nowMs, load, opts = {}) {
  for (let back = 0; back <= 1; back++) {
    const times = fmiFrameTimes(nowMs, { ...opts, back });
    if (await load(times[times.length - 1])) return { times, ok: true };
  }
  return { times: fmiFrameTimes(nowMs, { ...opts, back: 1 }), ok: false };
}

export const wmsTime = (t) => new Date(t).toISOString().replace(/\.\d{3}Z$/, 'Z');

/**
 * Tavoitetarkkuus (maailmayksikköä kuvapistettä kohti): noin näytön tarkkuus, mutta ei tarkempi kuin minKm maassa.
 * Tutkan oma ruutu on noin 0,5 km, joten katutasolle zoomatessa kuvaa venytetään eikä haeta yhä pienempiä alueita.
 */
function wantRes(view, density, minKm) {
  return Math.max(1 / (view.scale * density), minKm / (EARTH_KM * Math.cos(clamp(view.lat, -85, 85) * (Math.PI / 180))));
}

/**
 * Tutkakuvan alue näkymälle (maailmakoordinaatit 0..1): näkymä + reunus, kohdistettuna 64 kuvapisteen ruudukkoon ja
 * tarkkuus √2-portain, jotta pienet siirrot käyttävät samoja kuvia (sama osoite = välimuisti). Enintään maxPx kuvapistettä,
 * vähintään minPx (lähellä zoomattuna alue on näkymää laajempi, joten siirto ei heti vaadi uusia kuvia).
 */
export function frameBox(view, { pad = 0.15, maxPx = 768, minPx = 384, density = 0.8, minKm = 0.25 } = {}) {
  const vw = view.w / view.scale;
  const vh = view.h / view.scale;
  let res = 2 ** (Math.ceil(Math.log2(wantRes(view, density, minKm)) * 2) / 2);
  for (let i = 0; i < 30; i++) {
    const B = 64 * res;
    const hw = Math.max(vw * (0.5 + pad), (minPx / 2) * res);
    const hh = Math.max(vh * (0.5 + pad), (minPx / 2) * res);
    const x0 = Math.floor((view.cx - hw) / B) * B;
    const x1 = Math.ceil((view.cx + hw) / B) * B;
    const y0 = Math.max(0, Math.floor((view.cy - hh) / B) * B);
    const y1 = Math.min(1, Math.ceil((view.cy + hh) / B) * B);
    const w = Math.round((x1 - x0) / res);
    const h = Math.round((y1 - y0) / res);
    if (Math.max(w, h) <= maxPx) return { x0, y0, x1, y1, w, h, res, key: `${x0.toFixed(9)},${y0.toFixed(9)},${w}x${h}` };
    res *= Math.SQRT2;
  }
  return null;
}

/** Kelpaako vanha kuva-alue yhä: peittää näkymän ja tarkkuus on lähellä tavoitetta (ei uusia hakuja pienestä zoomista). */
export function boxFits(box, view, { lo = 0.6, hi = 1.7, density = 0.8, minKm = 0.25 } = {}) {
  if (!box) return false;
  const vw = view.w / view.scale;
  const vh = view.h / view.scale;
  const r = box.res / wantRes(view, density, minKm);
  const inside = view.cx - vw / 2 >= box.x0 && view.cx + vw / 2 <= box.x1 && Math.max(0, view.cy - vh / 2) >= box.y0 - 1e-12 && Math.min(1, view.cy + vh / 2) <= box.y1 + 1e-12;
  return inside && r >= lo && r <= hi;
}

/** WMS GetMap -osoite (EPSG:3857, x ensin): läpinäkyvä PNG kuva-alueelle ajalle t. */
export function fmiUrl(box, t, layer = FMI_LAYER) {
  const mx = (x) => Math.round((x - 0.5) * MERC_M);
  const my = (y) => Math.round((0.5 - y) * MERC_M);
  return `${FMI_WMS}?service=WMS&version=1.3.0&request=GetMap&layers=${layer}&styles=&crs=EPSG:3857&bbox=${mx(box.x0)},${my(box.y1)},${mx(box.x1)},${my(box.y0)}&width=${box.w}&height=${box.h}&format=image/png&transparent=true&time=${wmsTime(t)}`;
}

/** Onko vastaus kuva (WMS palauttaa virheen XML:nä tilalla 200). */
export const isImage = (res) => Boolean(res?.ok) && /^image\//i.test(res.headers?.get?.('content-type') || '');

/** Montako km yksi kuva-alueen kuvapiste on (leveyspiirin kohdalla keskellä aluetta). */
export function kmPerPx(box, px) {
  const lat = Math.atan(Math.sinh(Math.PI * (1 - (box.y0 + box.y1)))) * (180 / Math.PI);
  return (((box.x1 - box.x0) / px) * EARTH_KM * Math.cos((lat * Math.PI) / 180));
}

// ---------- Kuvat laskentaan ----------

/** RGBA (0..255) -> esikerrottu Float32 RGBA (0..1), jotta läpinäkyvät reunat eivät tummu interpoloitaessa. */
export function premultiply(rgba) {
  const out = new Float32Array(rgba.length);
  for (let i = 0; i < rgba.length; i += 4) {
    const a = rgba[i + 3] / 255;
    out[i] = (rgba[i] / 255) * a;
    out[i + 1] = (rgba[i + 1] / 255) * a;
    out[i + 2] = (rgba[i + 2] / 255) * a;
    out[i + 3] = a;
  }
  return out;
}

/** Esikerrottu Float32 RGBA -> tavallinen RGBA (ImageData). Palauttaa myös peittävyyden (osuus kuvapisteistä, joissa on sadetta). */
export function unpremultiply(buf, out = new Uint8ClampedArray(buf.length)) {
  let wet = 0;
  for (let i = 0; i < buf.length; i += 4) {
    const a = buf[i + 3];
    if (a < 0.004) {
      out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 0;
      continue;
    }
    out[i] = (buf[i] / a) * 255;
    out[i + 1] = (buf[i + 1] / a) * 255;
    out[i + 2] = (buf[i + 2] / a) * 255;
    out[i + 3] = a * 255;
    if (a > 0.05) wet++;
  }
  return { data: out, cover: wet / Math.max(1, buf.length / 4) };
}

/**
 * Poistaa Ilmatieteen laitoksen tutkakuvan "nodata"-peitteen (#CCCCCC, peittävyys 0,2: tutkan ulkopuolinen alue) paikallaan.
 * Muuten ennustelaskenta pitäisi sitä heikkona sateena: liike vääristyisi kohti nollaa ja peite liikkuisi ennustekuvissa.
 * Sateen värit (selite: #6CEBF3 … #FA51A5) eivät ole harmaita, joten ne säilyvät.
 */
export function stripNoData(rgba) {
  let n = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const r = rgba[i];
    if (rgba[i + 3] && Math.abs(r - 204) <= 8 && Math.abs(rgba[i + 1] - r) <= 4 && Math.abs(rgba[i + 2] - r) <= 4) {
      rgba[i] = rgba[i + 1] = rgba[i + 2] = rgba[i + 3] = 0;
      n++;
    }
  }
  return n;
}

/** Karkea sadekenttä (0..1) RGBA-kuvasta: jokainen solu (cell × cell kuvapistettä) on peittävyyden keskiarvo. */
export function rainField(rgba, w, h, cell) {
  const gw = Math.ceil(w / cell);
  const gh = Math.ceil(h / cell);
  const f = new Float32Array(gw * gh);
  const n = new Float32Array(gw * gh);
  for (let y = 0; y < h; y++) {
    const row = ((y / cell) | 0) * gw;
    for (let x = 0; x < w; x++) {
      const k = row + ((x / cell) | 0);
      f[k] += rgba[(y * w + x) * 4 + 3] / 255;
      n[k]++;
    }
  }
  for (let k = 0; k < f.length; k++) f[k] /= n[k] || 1;
  return { f, w: gw, h: gh };
}

// ---------- Liikkeen arviointi ----------

/**
 * Lohkon siirtymä kuvasta A kuvaan B (soluina): B(x) ≈ A(x − d). Haetaan pienin keskimääräinen itseisarvoero
 * säteellä R ja tarkennetaan alle solun paraabelilla. conf = 1 − pienin / keskiarvo (0 = ei selvää osumaa).
 */
export function blockShift(A, B, w, h, x0, y0, bs, R) {
  const side = 2 * R + 1;
  const sad = new Float32Array(side * side).fill(Infinity);
  let best = Infinity;
  let bi = -1;
  let sum = 0;
  let cnt = 0;
  const need = bs * bs * 0.5;
  for (let dy = -R; dy <= R; dy++) {
    for (let dx = -R; dx <= R; dx++) {
      let s = 0;
      let c = 0;
      for (let y = y0; y < y0 + bs; y++) {
        const ay = y - dy;
        if (ay < 0 || ay >= h) continue;
        const rb = y * w;
        const ra = ay * w;
        for (let x = x0; x < x0 + bs; x++) {
          const ax = x - dx;
          if (ax < 0 || ax >= w) continue;
          s += Math.abs(B[rb + x] - A[ra + ax]);
          c++;
        }
      }
      if (c < need) continue;
      const v = s / c;
      const k = (dy + R) * side + dx + R;
      sad[k] = v;
      sum += v;
      cnt++;
      if (v < best) {
        best = v;
        bi = k;
      }
    }
  }
  if (bi < 0) return null;
  const bx = (bi % side) - R;
  const by = Math.floor(bi / side) - R;
  const at = (dx, dy) => (Math.abs(dx) <= R && Math.abs(dy) <= R ? sad[(dy + R) * side + dx + R] : Infinity);
  const refine = (l, m, r) => {
    if (!Number.isFinite(l) || !Number.isFinite(r)) return 0;
    const d = l - 2 * m + r;
    return d > 1e-9 ? clamp((l - r) / (2 * d), -0.5, 0.5) : 0;
  };
  const mean = sum / cnt;
  return {
    dx: bx + refine(at(bx - 1, by), best, at(bx + 1, by)),
    dy: by + refine(at(bx, by - 1), best, at(bx, by + 1)),
    conf: mean > 1e-9 ? 1 - best / mean : 0,
    edge: Math.abs(bx) >= R || Math.abs(by) >= R,
  };
}

/**
 * Liikevektorit kuvaparista (A vanhempi, B uusin, dt minuuttia): lohkot, joissa on tarpeeksi sadetta ja vaihtelua.
 * Palauttaa [{ x, y, u, v, wt }] (keskipiste soluina, nopeus solua/min).
 */
export function motionVectors(A, B, w, h, dt, { bs = 12, stride = 6, maxPerMin = 0.6, maxR = 12, minRain = 0.03, minConf = 0.12 } = {}) {
  const R = clamp(Math.ceil(maxPerMin * dt), 1, maxR);
  const out = [];
  if (!(dt > 0)) return out;
  for (let y0 = 0; y0 + bs <= h; y0 += stride) {
    for (let x0 = 0; x0 + bs <= w; x0 += stride) {
      let s = 0;
      let s2 = 0;
      for (let y = y0; y < y0 + bs; y++) for (let x = x0; x < x0 + bs; x++) {
        const v = B[y * w + x];
        s += v;
        s2 += v * v;
      }
      const n = bs * bs;
      const mean = s / n;
      const sd = Math.sqrt(Math.max(0, s2 / n - mean * mean));
      if (mean < minRain || sd < 0.04) continue; // tyhjä tai tasainen lohko: liikettä ei voi päätellä
      const r = blockShift(A, B, w, h, x0, y0, bs, R);
      if (!r || r.edge || r.conf < minConf) continue;
      out.push({ x: x0 + bs / 2, y: y0 + bs / 2, u: r.dx / dt, v: r.dy / dt, wt: dt * r.conf });
    }
  }
  return out;
}

function wmedian(list, key) {
  const a = list.map((o) => [o[key], o.wt]).sort((p, q) => p[0] - q[0]);
  const half = a.reduce((s, p) => s + p[1], 0) / 2;
  let acc = 0;
  for (const [v, wt] of a) {
    acc += wt;
    if (acc >= half) return v;
  }
  return a.length ? a[a.length - 1][0] : 0;
}

/**
 * Liikekenttä vektoreista: poikkeavat karsitaan (etäisyys mediaanista yli 2,5 × MAD), ja jokaisen solun nopeus on
 * vektorien Gaussin painotettu keskiarvo, jota vedetään kohti koko alueen mediaania siellä, missä vektoreita on vähän.
 * Palauttaa { u, v (solua/min, w×h), median: [u, v], n }.
 */
export function motionField(vecs, w, h, { sigma = 14, prior = 0.6, node = 6 } = {}) {
  const u = new Float32Array(w * h);
  const v = new Float32Array(w * h);
  if (!vecs.length) return { u, v, median: [0, 0], n: 0 };
  const mu = wmedian(vecs, 'u');
  const mv = wmedian(vecs, 'v');
  const dev = vecs.map((o) => Math.hypot(o.u - mu, o.v - mv)).sort((a, b) => a - b);
  const mad = dev[Math.floor(dev.length / 2)];
  const thr = Math.max(0.04, 2.5 * mad);
  const keep = vecs.filter((o) => Math.hypot(o.u - mu, o.v - mv) <= thr);
  // Kenttä lasketaan harvoihin solmuihin ja interpoloidaan soluihin (sileä ja nopea).
  const nx = Math.ceil(w / node) + 1;
  const ny = Math.ceil(h / node) + 1;
  const nu = new Float32Array(nx * ny);
  const nv = new Float32Array(nx * ny);
  const s2 = 2 * sigma * sigma;
  const w0 = prior * Math.max(1, keep.reduce((s, o) => s + o.wt, 0) / Math.max(1, keep.length));
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = i * node;
      const y = j * node;
      let su = w0 * mu;
      let sv = w0 * mv;
      let sw = w0;
      for (const o of keep) {
        const g = o.wt * Math.exp(-((o.x - x) ** 2 + (o.y - y) ** 2) / s2);
        su += g * o.u;
        sv += g * o.v;
        sw += g;
      }
      nu[j * nx + i] = su / sw;
      nv[j * nx + i] = sv / sw;
    }
  }
  for (let y = 0; y < h; y++) {
    const fy = Math.min(ny - 1.001, y / node);
    const j = Math.floor(fy);
    const ty = fy - j;
    for (let x = 0; x < w; x++) {
      const fx = Math.min(nx - 1.001, x / node);
      const i = Math.floor(fx);
      const tx = fx - i;
      const k = j * nx + i;
      const lerp = (a) => (a[k] * (1 - tx) + a[k + 1] * tx) * (1 - ty) + (a[k + nx] * (1 - tx) + a[k + nx + 1] * tx) * ty;
      u[y * w + x] = lerp(nu);
      v[y * w + x] = lerp(nv);
    }
  }
  return { u, v, median: [mu, mv], n: keep.length };
}

/** Liike viimeisistä kuvista: frames [{ f, t }] vanhin ensin, samalla ruudukolla. Uusin kuva verrataan jokaiseen aiempaan. */
export function estimateMotion(frames, w, h, opts = {}) {
  const last = frames[frames.length - 1];
  const vecs = [];
  for (let i = 0; i < frames.length - 1; i++) vecs.push(...motionVectors(frames[i].f, last.f, w, h, (last.t - frames[i].t) / MIN, opts));
  return motionField(vecs, w, h, opts);
}

// ---------- Siirto eteenpäin ----------

function bilerp(a, w, h, x, y) {
  const fx = clamp(x, 0, w - 1);
  const fy = clamp(y, 0, h - 1);
  const x0 = Math.min(w - 2, Math.floor(fx));
  const y0 = Math.min(h - 2, Math.floor(fy));
  if (x0 < 0 || y0 < 0) return a[0];
  const tx = fx - x0;
  const ty = fy - y0;
  const k = y0 * w + x0;
  return (a[k] * (1 - tx) + a[k + 1] * tx) * (1 - ty) + (a[k + w] * (1 - tx) + a[k + w + 1] * tx) * ty;
}

/**
 * Seuraavan ennusteaskeleen taaksepäin kulkeva siirtymä (soluina): D_n(x) = v(x)·dt + D_{n−1}(x − v(x)·dt).
 * Näin sade kulkee kaarevaakin liikekenttää pitkin. prev = null ensimmäisellä askeleella.
 */
export function nextDisplacement(prev, u, v, w, h, dt) {
  const dx = new Float32Array(w * h);
  const dy = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const k = y * w + x;
      const sx = u[k] * dt;
      const sy = v[k] * dt;
      dx[k] = sx + (prev ? bilerp(prev.dx, w, h, x - sx, y - sy) : 0);
      dy[k] = sy + (prev ? bilerp(prev.dy, w, h, x - sx, y - sy) : 0);
    }
  }
  return { dx, dy };
}

/**
 * Siirtää esikerrottua RGBA-kuvaa (w×h) siirtymäkentän (gw×gh solua, solu = cell kuvapistettä tai [vaaka, pysty], saa olla
 * murtoluku) mukaan.
 * Jokainen kuvapiste otetaan lähimmästä lähtökuvan pisteestä: värit pysyvät tutkan väriasteikon väreinä eivätkä sekoitu
 * (bilineaarinen sekoitus teki reunoista läpikuultavia ja väreistä haaleita). Kuvan ulkopuolelta tuleva alue on tyhjä
 * (sitä ei tiedetä).
 */
export function advect(src, w, h, disp, gw, gh, cell, out = new Float32Array(src.length)) {
  const [cx, cy] = Array.isArray(cell) ? cell : [cell, cell]; // solun koko vaaka- ja pystysuunnassa
  for (let y = 0; y < h; y++) {
    const gy = (y + 0.5) / cy - 0.5;
    for (let x = 0; x < w; x++) {
      const gx = (x + 0.5) / cx - 0.5;
      const sx = Math.round(x - bilerp(disp.dx, gw, gh, gx, gy) * cx);
      const sy = Math.round(y - bilerp(disp.dy, gw, gh, gx, gy) * cy);
      const o = (y * w + x) * 4;
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) {
        out[o] = out[o + 1] = out[o + 2] = out[o + 3] = 0;
        continue;
      }
      const i = (sy * w + sx) * 4;
      out[o] = src[i];
      out[o + 1] = src[i + 1];
      out[o + 2] = src[i + 2];
      out[o + 3] = src[i + 3];
    }
  }
  return out;
}

/**
 * Esikerrottu Float32 RGBA -> tavallinen RGBA terävin reunoin: alle cut peittävät kuvapisteet (reunojen haamut) pois,
 * muut täysin peittäviksi omalla värillään. Näin ennustekuva näyttää samalta kuin havainto eikä ole läpikuultava.
 * Palauttaa myös peittävyyden (osuus kuvapisteistä, joissa on sadetta).
 */
export function crispen(buf, out = new Uint8ClampedArray(buf.length), cut = 0.3) {
  let wet = 0;
  for (let i = 0; i < buf.length; i += 4) {
    const a = buf[i + 3];
    if (!(a >= cut)) {
      out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 0;
      continue;
    }
    out[i] = (buf[i] / a) * 255;
    out[i + 1] = (buf[i + 1] / a) * 255;
    out[i + 2] = (buf[i + 2] / a) * 255;
    out[i + 3] = 255;
    wet++;
  }
  return { data: out, cover: wet / Math.max(1, buf.length / 4) };
}

// ---------- Aikajana ----------

/**
 * Aikajana: havainnot (vanhin ensin), tutkaennuste uusimmasta havainnosta NC_HORIZON minuuttiin ja malliennuste
 * (15 min välein M15_HOURS tuntiin asti, jos 15 minuutin dataa on, sitten tunneittain MODEL_HOURS tuntiin).
 * Palauttaa { steps: [{ t, kind: 'obs'|'nowcast'|'model', lead?, res? }], segs: [{ kind, from, to }], nowAt }.
 */
export function buildTimeline({ obs = [], nowcast = true, nowMs, m15 = true, ncStep = NC_STEP, ncHorizon = NC_HORIZON, m15Hours = M15_HOURS, hours = MODEL_HOURS }) {
  const steps = obs.map((t) => ({ t, kind: 'obs' }));
  const t0 = obs.length ? obs[obs.length - 1] : null;
  if (nowcast && t0 != null) for (let lead = ncStep; lead <= ncHorizon; lead += ncStep) steps.push({ t: t0 + lead * MIN, kind: 'nowcast', lead });
  const end = steps.length ? steps[steps.length - 1].t : nowMs;
  const Q = 15 * MIN;
  if (m15) for (let t = Math.floor(end / Q) * Q + Q; t <= nowMs + m15Hours * HOUR; t += Q) steps.push({ t, kind: 'model', res: 15 });
  const last = steps.length ? steps[steps.length - 1].t : nowMs;
  for (let t = Math.floor(last / HOUR) * HOUR + HOUR; t <= nowMs + hours * HOUR; t += HOUR) steps.push({ t, kind: 'model', res: 60 });
  const segs = [];
  steps.forEach((s, i) => {
    const g = segs[segs.length - 1];
    if (g && g.kind === s.kind) g.to = i;
    else segs.push({ kind: s.kind, from: i, to: i });
  });
  let nowAt = 0;
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].t <= nowMs) nowAt = i;
    if (steps[i].t > nowMs && i > 0) {
      nowAt = i - 1 + (nowMs - steps[i - 1].t) / (steps[i].t - steps[i - 1].t);
      break;
    }
  }
  return { steps, segs, nowAt: clamp(nowAt, 0, Math.max(0, steps.length - 1)) };
}

/** Askel, joka on lähimpänä aikaa t (aikajanan uudelleen rakentuessa valinta säilyy). */
export function nearestStep(steps, t) {
  let best = 0;
  for (let i = 1; i < steps.length; i++) if (Math.abs(steps[i].t - t) < Math.abs(steps[best].t - t)) best = i;
  return best;
}

/** Aikajanan teksti: "klo 14.35 · havainto", "klo 15.20 · tutkaennuste +45 min", "ti klo 09 · malliennuste". */
export function stepLabel(step, nowMs, tz, { newest = false } = {}) {
  if (!step) return '';
  const p = partsIn(step.t, tz);
  const mm = String(p.mi).padStart(2, '0');
  const clock = `klo ${p.h}.${mm}`;
  if (step.kind === 'obs') return `${clock} · ${newest ? 'uusin havainto' : 'havainto'}`;
  if (step.kind === 'nowcast') {
    const d = Math.round((step.t - nowMs) / (5 * MIN)) * 5; // viiden minuutin tarkkuudella
    if (d <= 0) return `${clock} · tutkaennuste, nyt`;
    const rel = d >= 60 ? `${Math.floor(d / 60)} t${d % 60 ? ` ${d % 60} min` : ''}` : `${d} min`;
    return `${clock} · tutkaennuste +${rel}`;
  }
  const a = localNow(nowMs, tz);
  const b = localNow(step.t, tz);
  const hm = p.mi ? `.${mm}` : '';
  if (b.date === a.date) return `klo ${p.h}${hm} · malliennuste`;
  return `${weekday(b.date)} klo ${String(p.h).padStart(2, '0')}${hm} · malliennuste`;
}

/** Tutkakerroksen peittävyys näkymän leveyden (km) mukaan: yli 60 km täysi, alle 15 km 0,75 (kadut näkyvät läpi), välillä liukuen. */
export function radarAlpha(km) {
  if (!(km < 60)) return 1;
  if (km <= 15) return 0.75;
  return 0.75 + ((km - 15) / 45) * 0.25;
}
