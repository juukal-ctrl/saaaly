// backdrop.js: syvä, liikkuva säätaivas kuution takana. Näkyy vain, kun sivukuutio kääntyy (kuutio leijuu taivaalla),
// ja on levossa pysähdyksissä (ei piirtoa). Erottuu sivujen pastellitaivaasta (sky.js): todentuntuinen väri auringon
// korkeuden mukaan, aurinko tai kuu oikeassa vaiheessa, tähdet, pehmeät kerrospilvet tuulen mukana, sade tai lumi
// lähellä ja kaukana, ukkosen välähdys ja sumu. Kerrokset liikkuvat kuution käännön mukana eri määrän (syvyys).
// Ei ulkoisia kuvia: pilvet ovat valmiiksi laskettuja, saumattomasti toistuvia kohinatekstuureja.

import { clamp, lerp } from './util.js';

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const rgba = (c, a = 1) => `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${+a.toFixed(3)})`;
const smooth = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

// Auringon korkeus (astetta) -> [lakipiste, keskitaivas, horisontti, hehku]. Oikean taivaan sävyt: yön tummansininen,
// sininen hetki, kultainen tunti ja päivän syvä sininen (ei sovelluksen pastellia).
const STOPS = [
  [-18, ['#01030a', '#040917', '#0a1428', '#0a1428']],
  [-12, ['#030819', '#08142f', '#132449', '#1b2a50']],
  [-7, ['#0a1840', '#1a3168', '#3d5288', '#5a5a8e']], // sininen hetki
  [-3, ['#14306a', '#3c5a98', '#c58a86', '#f0a070']],
  [1, ['#22488e', '#5d82bd', '#f2ac78', '#ffb060']], // kultainen tunti
  [6, ['#2a5ca8', '#6d9bd2', '#f0cfa2', '#ffd28c']],
  [15, ['#2560b4', '#5e98d8', '#bcd7ee', '#fff0cc']],
  [40, ['#1a52ac', '#4a88d4', '#a6cbec', '#ffffff']],
].map(([a, c]) => [a, c.map(hex)]);

/** Taivaan värit auringon korkeuden mukaan: { top, mid, low, glow } (RGB) ja night 0–1. */
export function backdropPalette(alt) {
  const a = Number.isFinite(alt) ? alt : 20;
  let cols = STOPS.at(-1)[1];
  if (a <= STOPS[0][0]) cols = STOPS[0][1];
  else {
    for (let i = 1; i < STOPS.length; i++) {
      if (a <= STOPS[i][0]) {
        const [a0, c0] = STOPS[i - 1];
        const [a1, c1] = STOPS[i];
        const t = (a - a0) / (a1 - a0);
        cols = c0.map((c, k) => mix(c, c1[k], t));
        break;
      }
    }
  }
  return { top: cols[0], mid: cols[1], low: cols[2], glow: cols[3], night: clamp((-a - 4) / 10, 0, 1) };
}

const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

/**
 * Kerrosten asetukset säätilasta (sama tila kuin sky.set: alt, cloud, precip, snow, wind, windDir, thunder, fog, moonPhase, moonAlt).
 * Palauttaa peittävyyden, harmauden, pilvikerrokset (kaukana pieniä ja hitaita, lähellä isoja ja nopeita), sateen ja lumen
 * pisaramäärät kahdessa syvyydessä, tähtien, auringon ja kuun näkyvyyden, sumun ja ukkosen.
 */
export function backdropLayers(st = {}) {
  const alt = Number.isFinite(st.alt) ? st.alt : 20;
  const cover = clamp(Number.isFinite(st.cloud) ? st.cloud : 0.3, 0, 1);
  const precip = Math.max(0, st.precip || 0);
  const snowShare = clamp(st.snow || 0, 0, 1);
  const wet = precip >= 0.05 ? 1 : 0;
  const thunder = st.thunder > 0.3 ? 1 : 0;
  const fog = clamp(st.fog || 0, 0, 1);
  const wind = Math.max(0, st.wind || 0);
  // Tuuli puhaltaa suunnasta windDir: pilvet liikkuvat vastakkaiseen suuntaan (lännestä puhaltaessa oikealle).
  const dirX = -Math.sin(((Number.isFinite(st.windDir) ? st.windDir : 225) * Math.PI) / 180);
  const gloom = clamp(cover * 0.45 + (precip > 0.3 ? 0.2 : 0) + thunder * 0.25 + fog * 0.3, 0, 0.85);
  const night = backdropPalette(alt).night;
  const drift = dirX * clamp(wind, 0.5, 20);
  // Pilvikerrokset: peittävyys kasvaa pilvisyyden mukana; sateella kerrokset ovat tiiviitä ja tummia.
  const density = clamp(cover * 1.05 + wet * 0.15, 0, 1);
  const clouds = [
    { depth: 0, scale: 2.2, y0: 0, y1: 0.62, alpha: 0.75 + 0.25 * density, speed: drift * 1.2 },
    { depth: 0.5, scale: 3.4, y0: -0.05, y1: 0.86, alpha: 0.7 + 0.3 * density, speed: drift * 2.6 },
    { depth: 1, scale: 5, y0: 0.1, y1: 1.08, alpha: density > 0.5 ? 0.55 + 0.35 * density : 0.25 + 0.5 * density, speed: drift * 4.5 },
  ].map((c) => ({ ...c, cover: density }));
  const rainN = wet ? clamp(40 + precip * 70, 0, 260) * (1 - snowShare) : 0;
  const snowN = wet ? clamp(50 + precip * 110, 0, 260) * snowShare : 0;
  return {
    alt,
    cover,
    gloom,
    night,
    clouds,
    rain: { far: Math.round(rainN), near: Math.round(rainN * 0.35), slant: clamp(wind / 14, 0, 1) * 0.5 * dirX },
    snow: { far: Math.round(snowN), near: Math.round(snowN * 0.3), drift: dirX * clamp(wind, 0, 15) * 3 },
    stars: night * clamp(1 - cover * 1.1, 0, 1) * (1 - fog * 0.8),
    sun: alt > -6 ? clamp(1 - cover * 0.75, 0.12, 1) : 0,
    moon: Number.isFinite(st.moonAlt) && st.moonAlt > -2 && night > 0.2 ? clamp(1 - cover * 0.85, 0, 1) * smooth(0.2, 0.6, night) : 0,
    fog,
    thunder,
  };
}

/** Kerroksen vaakasiirto (px), kun kuutio on asennossa p (sivuina): kaukainen taivas liikkuu vähän, lähikerros paljon. */
export function parallaxShift(p, w, depth) {
  return -p * w * (0.08 + 0.42 * clamp(depth, 0, 1));
}

/** Kuun valaistu osa piirtoa varten: vaihe 0 uusi, 0,5 täysi. Palauttaa { lit: valaistu osuus, right: valaistu puoli oikealla, k: varjorajan leveys −1…1 }. */
export function moonShape(phase) {
  const ph = ((phase % 1) + 1) % 1;
  return { lit: (1 - Math.cos(ph * 2 * Math.PI)) / 2, right: ph < 0.5, k: Math.cos(ph * 2 * Math.PI) };
}

function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Saumattomasti toistuva fBm-arvokohina w × h (arvot 0–1). Toistuvuus: jokainen oktaavi käyttää ruudukkoa, joka jakaa
 * tekstuurin tasan, joten vasen ja oikea (ja ylä ja ala) reuna jatkuvat toisiinsa.
 */
export function fbmTile(w, h, seed = 1, octaves = 5, cell = 32) {
  const out = new Float32Array(w * h);
  let amp = 1;
  let total = 0;
  let c = cell;
  for (let o = 0; o < octaves && c >= 1; o++) {
    const gx = Math.max(1, Math.round(w / c));
    const gy = Math.max(1, Math.round(h / c));
    const rnd = mulberry(seed * 7919 + o * 104729);
    const g = Float32Array.from({ length: gx * gy }, rnd);
    for (let y = 0; y < h; y++) {
      const fy = (y / h) * gy;
      const iy = Math.floor(fy);
      let ty = fy - iy;
      ty = ty * ty * (3 - 2 * ty);
      const r0 = (iy % gy) * gx;
      const r1 = ((iy + 1) % gy) * gx;
      for (let x = 0; x < w; x++) {
        const fx = (x / w) * gx;
        const ix = Math.floor(fx);
        let tx = fx - ix;
        tx = tx * tx * (3 - 2 * tx);
        const x0 = ix % gx;
        const x1 = (ix + 1) % gx;
        const a = g[r0 + x0] + (g[r0 + x1] - g[r0 + x0]) * tx;
        const b = g[r1 + x0] + (g[r1 + x1] - g[r1 + x0]) * tx;
        out[y * w + x] += (a + (b - a) * ty) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
    c /= 2;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

/** Monikulmio kutistettuna kohti painopistettään d px (tai null, jos se katoaisi). */
export function insetPolygon(pts, d) {
  if (!pts || pts.length < 3) return null;
  const cx = pts.reduce((a, q) => a + q[0], 0) / pts.length;
  const cy = pts.reduce((a, q) => a + q[1], 0) / pts.length;
  const out = [];
  for (const [x, y] of pts) {
    const len = Math.hypot(x - cx, y - cy);
    if (len <= d * 1.5) return null;
    out.push([x - ((x - cx) / len) * d, y - ((y - cy) / len) * d]);
  }
  return out;
}

const TEX_W = 256;
const TEX_H = 128;
const FPS_GAP = 33; // enintään noin 30 kuvaa sekunnissa

/**
 * Taustan kuvaväli (ms) näytön päivitysvälin liukuvasta keskiarvosta: jos laite ei ehdi piirtää kuution kääntöä
 * 60 kuvaa sekunnissa (väli yli 24 ms), tausta piirretään vain 15 kertaa sekunnissa, jotta kuution veto ei nyi.
 */
export function frameGap(avgMs) {
  return avgMs > 24 ? 66 : FPS_GAP;
}
const ARC = 6.2832;

/**
 * canvas: oma kangas kuution takana (aria-hidden). Kutsut: set(tila) säätilan muuttuessa, show() kun kuutio alkaa kääntyä,
 * view(p) jokaisella käännön kuvalla, hide() kun kuutio on levossa. prepare() laskee kohinatekstuurit etukäteen (joutoaikana).
 * outline(): kuution ääriviiva ikkunan pikseleinä tai null. Kuution peittämää aluetta ei piirretä (vain reunat näkyvät).
 */
export function createBackdrop(canvas, { reduceMotion = false, animate = true, outline = () => null } = {}) {
  const ctx = canvas.getContext('2d', { alpha: false });
  let st = {};
  let L = backdropLayers(st);
  let pal = backdropPalette(L.alt);
  let noise = null; // [Float32Array] kolmelle pilvikerrokselle
  let tex = null; // [canvas] väritetyt pilvikerrokset
  let texKey = '';
  let w = 0;
  let h = 0;
  let k = 1;
  let raf = 0;
  let on = false;
  let last = 0;
  let time = 0;
  let p = 0;
  let drawnP = NaN;
  let frames = 0;
  let prevTs = 0;
  let avg = 16.7; // näytön päivitysvälin liukuva keskiarvo (ms)
  let cost = 0; // piirtoon käytetty aika (ms) yhteensä: suorituskyvyn mittaukseen
  let userAnim = animate;
  let flash = { a: 0, at: Infinity, x: 0.5, bolt: null };
  const still = () => reduceMotion || !userAnim;

  const rand = mulberry(20261210);
  const stars = Array.from({ length: 260 }, () => ({ x: rand(), y: Math.pow(rand(), 1.2) * 0.88, r: rand() < 0.15 ? 2.2 : rand() < 0.5 ? 1.5 : 1, ph: rand() * ARC, f: 0.8 + rand() * 2.2, b: 0.5 + rand() * 0.5 }));
  const drops = Array.from({ length: 260 }, () => ({ x: rand(), y: rand(), v: 0.8 + rand() * 0.4, l: 0.7 + rand() * 0.6 }));
  const flakes = Array.from({ length: 260 }, () => ({ x: rand(), y: rand(), v: 0.6 + rand() * 0.8, r: 0.6 + rand(), ph: rand() * ARC }));

  function prepare() {
    if (!noise) noise = [11, 23, 37].map((seed, i) => fbmTile(TEX_W, TEX_H, seed, 5, i === 2 ? 48 : 32));
  }

  // Pilvikerrokset väritetään valmiiksi: tiheys alfaksi, ylöspäin kasvava tiheys valaistuksi (valoisat yläreunat, tummat pohjat).
  function buildTextures() {
    prepare();
    const key = `${Math.round(L.alt)}|${L.clouds[0].cover.toFixed(2)}|${L.gloom.toFixed(2)}`;
    if (key === texKey && tex) return;
    texKey = key;
    const lit0 = mix(mix([255, 255, 255], pal.glow, smooth(10, -2, L.alt) * 0.7), [90, 100, 130], pal.night * 0.85);
    const lit = mix(lit0, [168, 172, 182], L.gloom * 0.6);
    const shade = mix(mix(lit, pal.mid, 0.35), [40, 44, 58], 0.3 + L.gloom * 0.45 + pal.night * 0.3);
    tex = noise.map((n, li) => {
      const cov = L.clouds[li].cover;
      const lo = 0.62 - cov * 0.42;
      const cv = tex?.[li] || document.createElement('canvas');
      cv.width = TEX_W;
      cv.height = TEX_H;
      const c2 = cv.getContext('2d');
      const img = c2.createImageData(TEX_W, TEX_H);
      const d = img.data;
      for (let y = 0; y < TEX_H; y++) {
        // Kerroksen ylä- ja alareuna häivytetään, jotta kaista ei pääty suoraan reunaan.
        const edge = smooth(0, 0.22, y / TEX_H) * smooth(1, 0.7, y / TEX_H);
        for (let x = 0; x < TEX_W; x++) {
          const i = y * TEX_W + x;
          const v = n[i];
          const a = smooth(lo, lo + 0.28, v) * edge;
          const up = n[((y + TEX_H - 3) % TEX_H) * TEX_W + x];
          const l = clamp(0.55 + (v - up) * 7 - (v - lo) * 0.6, 0, 1);
          const c = mix(shade, lit, l);
          const o = i * 4;
          d[o] = c[0];
          d[o + 1] = c[1];
          d[o + 2] = c[2];
          d[o + 3] = a * 255;
        }
      }
      c2.putImageData(img, 0, 0);
      return cv;
    });
  }

  function resize() {
    const dpr = globalThis.devicePixelRatio || 1;
    const nk = clamp(dpr * 0.25, 0.5, 0.75); // alle puolikas tarkkuus: pehmeä taivas, murto-osa pikseleistä
    const nw = Math.max(1, Math.round(canvas.clientWidth || globalThis.innerWidth || 400));
    const nh = Math.max(1, Math.round(canvas.clientHeight || globalThis.innerHeight || 800));
    if (nw === w && nh === h && nk === k) return;
    w = nw;
    h = nh;
    k = nk;
    canvas.width = Math.round(w * k);
    canvas.height = Math.round(h * k);
  }

  function set(state) {
    st = { ...st, ...state };
    L = backdropLayers(st);
    pal = backdropPalette(L.alt);
    texKey = ''; // väritys päivitetään seuraavalla näyttökerralla
    if (on) {
      buildTextures();
      drawnP = NaN;
    }
  }

  function wrap(v, m) {
    return ((v % m) + m) % m;
  }

  function draw() {
    frames++;
    drawnP = p;
    ctx.setTransform(k, 0, 0, k, 0, 0);
    // Kuution alle jäävää aluetta ei piirretä: aukko on hieman ääriviivaa pienempi, jotta pyöristetyt kulmat ja kuution
    // liike kahden taustakuvan välissä eivät paljasta vanhaa kuvaa.
    const hole = insetPolygon(outline(), 26);
    ctx.save();
    if (hole) {
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      hole.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.closePath();
      ctx.clip('evenodd');
    }
    paint();
    ctx.restore();
  }

  function paint() {
    const { top, mid, low, glow, night } = pal;
    const g = L.gloom;
    const grey = (c) => mix(c, [lum(c) * 0.9, lum(c) * 0.95, lum(c)], g * 0.75);
    const horizon = h * 0.9;

    // Taivaan pohja
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, rgba(grey(top)));
    bg.addColorStop(0.55, rgba(grey(mid)));
    bg.addColorStop(0.9, rgba(grey(low)));
    bg.addColorStop(1, rgba(grey(mix(low, top, 0.25))));
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const far = parallaxShift(p, w, 0);

    // Tähdet (kaukaisin kerros): panoraama, joka jatkuu ympäri, ja hiljainen tuike
    if (L.stars > 0.02) {
      const pw = w * 1.6;
      ctx.fillStyle = '#fff';
      for (const s of stars) {
        const x = wrap(s.x * pw + far * 0.6, pw);
        if (x > w + 2) continue;
        const tw = still() ? 1 : 0.65 + 0.35 * Math.sin(time * s.f + s.ph);
        ctx.globalAlpha = L.stars * s.b * tw;
        ctx.fillRect(x, s.y * h, s.r, s.r);
      }
      ctx.globalAlpha = 1;
    }

    // Aurinko tai kuu: vaakapaikka suunnasta (etelä keskellä), korkeus taivaalla
    const skyX = (rel) => w / 2 + (rel / 180) * w * 0.8 + far; // rel: suunta etelästä asteina (−180…180)
    const skyY = (alt) => horizon - Math.sqrt(clamp(alt, 0, 70) / 70) * h * 0.78 + Math.min(0, alt) * h * 0.004;
    if (L.sun > 0) {
      const sx = skyX(wrap(st.bearing ?? 180, 360) - 180);
      const sy = skyY(L.alt);
      const R = w * (0.95 + 0.35 * smooth(15, -4, L.alt)); // laaja hehku näkyy kuution reunojen ohi
      const sg = ctx.createRadialGradient(sx, sy, 0, sx, sy, R);
      const gc = mix(glow, [255, 255, 255], 0.2);
      sg.addColorStop(0, rgba(gc, 0.75 * L.sun));
      sg.addColorStop(0.15, rgba(glow, 0.36 * L.sun));
      sg.addColorStop(0.5, rgba(glow, 0.12 * L.sun));
      sg.addColorStop(1, rgba(glow, 0));
      ctx.fillStyle = sg;
      ctx.fillRect(sx - R, sy - R, R * 2, R * 2);
      if (L.alt > -1 && L.sun > 0.3) {
        ctx.fillStyle = rgba(mix([255, 250, 235], glow, smooth(12, 0, L.alt) * 0.5), clamp((L.sun - 0.3) * 1.5, 0, 1));
        ctx.beginPath();
        ctx.arc(sx, sy, 11, 0, ARC);
        ctx.fill();
      }
    }
    if (L.moon > 0.02) {
      const mx = skyX(clamp((st.moonHA ?? 0) * 15, -170, 170));
      const my = skyY(Math.max(st.moonAlt ?? 10, 4));
      const r = 12;
      const mg = ctx.createRadialGradient(mx, my, 0, mx, my, r * 6);
      mg.addColorStop(0, rgba([200, 215, 255], 0.22 * L.moon));
      mg.addColorStop(1, 'rgba(200,215,255,0)');
      ctx.fillStyle = mg;
      ctx.fillRect(mx - r * 6, my - r * 6, r * 12, r * 12);
      // Varjopuoli himmeänä (maavalo), valaistu osa vaiheen mukaan
      ctx.fillStyle = rgba([60, 70, 100], 0.5 * L.moon);
      ctx.beginPath();
      ctx.arc(mx, my, r, 0, ARC);
      ctx.fill();
      const { right, k: kk } = moonShape(st.moonPhase ?? 0.5);
      ctx.save();
      ctx.translate(mx, my);
      if (!right) ctx.scale(-1, 1);
      ctx.fillStyle = rgba([244, 241, 226], L.moon);
      ctx.beginPath();
      ctx.arc(0, 0, r, -Math.PI / 2, Math.PI / 2, false);
      ctx.ellipse(0, 0, Math.max(0.01, Math.abs(kk) * r), r, 0, Math.PI / 2, -Math.PI / 2, kk > 0);
      ctx.fill();
      ctx.restore();
    }

    // Salama kaukana pilvissä (harvinainen ja pehmeä)
    if (flash.a > 0.01 && flash.bolt) {
      ctx.strokeStyle = `rgba(235,240,255,${(flash.a * 0.85).toFixed(3)})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      flash.bolt.forEach(([bx, by], i) => (i ? ctx.lineTo(bx * w + far, by * h) : ctx.moveTo(bx * w + far, by * h)));
      ctx.stroke();
    }

    // Pilvikerrokset kaukaa lähelle: tekstuuri toistuu vaakasuunnassa, siirtyy tuulen ja käännön mukana
    if (tex) {
      L.clouds.forEach((c, i) => {
        if (c.cover < 0.03) return;
        const tw = TEX_W * c.scale;
        const y0 = c.y0 * h;
        const th = (c.y1 - c.y0) * h;
        const off = wrap(c.speed * time + parallaxShift(p, w, c.depth) + i * 97, tw);
        ctx.globalAlpha = c.alpha;
        for (let x = off - tw; x < w; x += tw) ctx.drawImage(tex[i], x, y0, tw, th);
      });
      ctx.globalAlpha = 1;
    }

    // Sumu: utu alhaalta ylös
    if (L.fog > 0.03) {
      const fc = mix([205, 210, 220], low, 0.3);
      const fg = ctx.createLinearGradient(0, h * 0.2, 0, h);
      fg.addColorStop(0, rgba(fc, 0));
      fg.addColorStop(0.6, rgba(fc, 0.55 * L.fog * (night > 0.5 ? 0.5 : 1)));
      fg.addColorStop(1, rgba(fc, 0.75 * L.fog * (night > 0.5 ? 0.5 : 1)));
      ctx.fillStyle = fg;
      ctx.fillRect(0, 0, w, h);
    }

    // Sade: kaukana ohuet ja hitaat viirut, lähellä pitkät ja nopeat (siirtyvät käännössä eniten)
    const rainCol = night > 0.5 ? [160, 180, 220] : [210, 222, 240];
    const rainLayer = (n, depth, len, speed, alpha, width) => {
      if (n < 1) return;
      const sh = parallaxShift(p, w, depth);
      const sl = L.rain.slant;
      ctx.strokeStyle = rgba(rainCol, alpha);
      ctx.lineWidth = width;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const d = drops[(i * 7 + Math.round(depth * 3)) % drops.length];
        const y = wrap(d.y * h + time * speed * d.v, h + 60) - 30;
        const x = wrap(d.x * w + sh + y * sl, w + 20) - 10;
        ctx.moveTo(x, y);
        ctx.lineTo(x + sl * len * d.l, y + len * d.l);
      }
      ctx.stroke();
    };
    rainLayer(L.rain.far, 0.3, 12, 520, 0.28, 1);
    rainLayer(L.rain.near, 1, 30, 1150, 0.42, 1.6);

    // Lumi: kaukana pieniä, lähellä isoja ja nopeampia hiutaleita, jotka keinuvat
    const snowLayer = (n, depth, size, speed, alpha) => {
      if (n < 1) return;
      const sh = parallaxShift(p, w, depth);
      ctx.fillStyle = `rgba(255,255,255,${alpha})`;
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const d = flakes[(i * 5 + Math.round(depth * 11)) % flakes.length];
        const y = wrap(d.y * h + time * speed * d.v, h + 20) - 10;
        const x = wrap(d.x * w + sh + Math.sin(time * 1.1 + d.ph) * 10 * (0.5 + depth) + L.snow.drift * time * (0.4 + depth), w + 20) - 10;
        const r = d.r * size;
        ctx.moveTo(x + r, y);
        ctx.arc(x, y, r, 0, ARC);
      }
      ctx.fill();
    };
    snowLayer(L.snow.far, 0.3, 1.1, 38, 0.75);
    snowLayer(L.snow.near, 1, 2.6, 95, 0.9);

    // Välähdys valaisee koko taivaan hetkeksi
    if (flash.a > 0.01) {
      ctx.fillStyle = `rgba(225,232,255,${(flash.a * 0.22).toFixed(3)})`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  function step(dt) {
    if (still()) return;
    time += dt;
    if (L.thunder && time >= flash.at) {
      flash.a = 1;
      flash.at = time + 4 + Math.random() * 6;
      const bx = 0.15 + Math.random() * 0.7;
      flash.bolt = Array.from({ length: 7 }, (_, i) => [bx + (Math.random() - 0.5) * 0.05 * i, 0.02 + i * 0.05]);
    }
    flash.a = Math.max(0, flash.a - dt * 3);
  }

  function loop(ts) {
    raf = 0;
    if (!on) return;
    if (prevTs) avg += (Math.min(100, ts - prevTs) - avg) * 0.15;
    prevTs = ts;
    // Paikallaan oleva taivas (animaatio pois tai vähennä liikettä) piirretään vain, kun kuutio on liikkunut.
    if (ts - last >= frameGap(avg) - 2 && (!still() || p !== drawnP)) {
      const dt = last ? Math.min(0.1, (ts - last) / 1000) : 0;
      last = ts;
      step(dt);
      const t0 = performance.now();
      draw();
      cost += performance.now() - t0;
    }
    raf = requestAnimationFrame(loop);
  }

  /** Kuutio alkaa kääntyä: kangas näkyviin ja piirto käyntiin. */
  function show(np = p) {
    p = np;
    if (on) return;
    on = true;
    resize();
    buildTextures();
    // Ukkosella ensimmäinen välähdys tulee joskus kesken käännön, ei joka kerta.
    flash = { a: 0, at: L.thunder && !still() ? time + 0.4 + Math.random() * 3 : Infinity, bolt: null };
    last = 0;
    prevTs = 0;
    avg = 16.7;
    draw();
    canvas.classList.add('on');
    if (!raf) raf = requestAnimationFrame(loop);
  }

  /** Kuutio on levossa: piirto pysähtyy kokonaan. */
  function hide() {
    on = false;
    canvas.classList.remove('on');
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  }

  return {
    set,
    show,
    hide,
    prepare,
    view(np) {
      p = np;
    },
    setAnimated(v) {
      userAnim = !!v;
    },
    frames: () => frames,
    cost: () => cost,
    running: () => raf !== 0,
    layers: () => L,
  };
}
