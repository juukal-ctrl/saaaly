// mapview.js: koko näytön kartta, välilehdet Tutka ja Pilvet. Pohjakartta on OpenStreetMapin karttatiilet (katutasolle
// asti) sään alla; sovelluksen omat kaupunkinimet ja oma paikka piirretään sään päälle. Sovelluksen oma pohjakartta
// (Natural Earth) piirtyy heti ja jää käyttöön, jos tiilet eivät tule. Tiilistä palvelu näkee katsotun alueen (kuten
// tutkapalvelu), ei sijaintia. Tummassa teemassa tiilet tummennetaan suodattimella.
// Oma GPS-sijainti näkyy sinisenä pisteenä tarkkuusympyröineen vain, kun lupa on jo annettu (tai paikka on GPS-paikka)
// tai käyttäjä painaa "Näytä sijaintini". Sijaintia ei lähetetä minnekään, se vain piirretään.
// Tutka on yksi aikajana: havainnot 2 h (Ilmatieteen laitos 5 min välein, muualla RainViewer 10 min välein), oma
// tutkaennuste 2 h eteenpäin (laskettu tutkan liikkeestä, js/radar.js) ja sen jälkeen säämallien sade-ennuste 48 h
// (Open-Meteo: 15 min välein lähitunneille, sitten tunneittain). Pilvet näyttää pilvisyyden ja sateen seuraavan vuorokauden.
// Kartta liikkuu sormella, zoomautuu nipistämällä, kaksoisnapautuksella ja painikkeilla. Esimerkkitilassa sää on keksittyä.

import { makeView, panView, zoomView, resizeView, project, unproject, tileZoom, tilesFor, radarTileUrl, baseZoom, baseTileUrl, PRECIP_STEPS, RAIN_RGB, SNOW_RGB, pickFrames, decodeBasemap, pickBasemap, drawBasemap, placeLabels, makeGrid, gridCovers, gridUrl, parseGrid, sampleGrid, cloudColor, precipColor, paintField, edgeFade, viewFrom } from './geomap.js';
import { radarSource, probeLatest, frameBox, boxFits, fmiUrl, isImage, kmPerPx, radarAlpha, stripNoData, rainField, premultiply, crispen, motionVectors, motionField, nextDisplacement, advect, buildTimeline, nearestStep, stepLabel, NC_STEP, NC_HORIZON, M15_HOURS, MODEL_HOURS } from './radar.js';
import { partsIn, localNow, escapeHtml as esc } from './util.js';
import { createTileStore } from './basetiles.js';

export const RV_JSON = 'https://api.rainviewer.com/public/weather-maps.json';
const MAP_DIR = 'maps/'; // julkaisussa sama kansio kuin sivu (tools/build.mjs korvaa)
const BASEMAPS = [
  ['nordic', [4, 53, 45, 72.5]],
  ['europe', [-32, 26, 50, 72.5]],
];
const KM = { radar: 320, cloud: 480 };
const RV_TTL = 5 * 60000;
const FMI_TTL = 5 * 60000;
const GRID_TTL = 30 * 60000;
const MAX_LOADS = 6; // samanaikaiset tiilihaut (RainViewerin raja on 100 pyyntöä minuutissa)
const FMI_LOADS = 4; // samanaikaiset tutkakuvahaut (Ilmatieteen laitoksen WMS piirtää jokaisen kuvan erikseen)
const IMG_KEEP = 64; // muistissa pidettävät tutkakuvat (vanhimmat vapautetaan)
const CLOUD_HOURS = 25;
const M15_STEPS = (M15_HOURS + 2) * 4; // 15 minuutin askeleet haussa (8 h)
const NC_CELL = 4; // liikekentän solu kuvapisteinä
const NC_AGES = [0, 10, 20, 30]; // tutkaennusteen lähtökuvat: uusin ja 10, 20 ja 30 min vanhemmat
const TILE_FADE = 180; // ms: karttatiili häivytetään oman pohjakartan päälle
// Tummassa teemassa OpenStreetMapin vaalea kartta käännetään tummaksi ja sävytetään sovelluksen violetin mukaan.
const TILE_DARK = 'invert(1) hue-rotate(195deg) brightness(0.82) contrast(0.88) saturate(0.55)';
const GPS_KM = 2; // "Näytä sijaintini" lähentää näin leveään näkymään (kadut näkyvät)
const EARTH_M = 40075017;

const PALETTE = {
  light: { water: '#cfdff2', land: '#f6f1fa', coast: 'rgba(110, 128, 182, 0.42)', border: 'rgba(124, 98, 176, 0.5)' },
  dark: { water: '#121733', land: '#262a52', coast: 'rgba(160, 172, 236, 0.3)', border: 'rgba(196, 176, 255, 0.4)' },
};

const KIND_NAME = { obs: 'Havainto', nowcast: 'Tutkaennuste', model: 'Malliennuste' };

const rgb = (c) => `rgb(${c.join(',')})`;
const fmtMm = (v) => String(v).replace('.', ',');
/** Malliennusteen selite: sateen portaat mm/h (samat värit kuin tutkassa) ja lumen värit. */
const MODEL_LEGEND =
  `<span class="lg-bands">${PRECIP_STEPS.map((v, i) => `<b><i style="background:${rgb(RAIN_RGB[i])}"></i>${fmtMm(v)}</b>`).join('')}</span>` +
  `<span class="lg-unit">mm/h</span><span class="lg-snow"><i class="snowbar" style="background:linear-gradient(90deg,${SNOW_RGB.map(rgb).join(',')})"></i>lumi</span>`;

function withTimeout(fetchFn, url, ms) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = setTimeout(() => ctl?.abort(), ms);
  return fetchFn(url, ctl ? { signal: ctl.signal } : undefined).finally(() => clearTimeout(timer));
}

/** Tutkan aikateksti: "klo 10.40 · 20 min sitten" tai "klo 11.00 · uusin". */
export function radarTimeText(tMs, nowMs, tz, newest) {
  const p = partsIn(tMs, tz);
  const clock = `klo ${p.h}.${String(p.mi).padStart(2, '0')}`;
  const ago = Math.max(0, Math.round((nowMs - tMs) / 60000));
  const agoText = ago >= 60 ? `${Math.floor(ago / 60)} t${ago % 60 ? ` ${ago % 60} min` : ''} sitten` : `${ago} min sitten`;
  if (newest) return `${clock} · uusin${ago >= 15 ? `, ${agoText}` : ''}`;
  return `${clock} · ${agoText}`;
}

/** Ennusteen aikateksti: "nyt", "tänään klo 14", "huomenna klo 6" tai viikonpäivä. */
export function forecastTimeText(tMs, nowMs, tz) {
  if (Math.abs(tMs - nowMs) < 30 * 60000) return 'nyt';
  const a = localNow(nowMs, tz);
  const b = localNow(tMs, tz);
  const day = b.date === a.date ? 'tänään' : Date.parse(`${b.date}T00:00Z`) - Date.parse(`${a.date}T00:00Z`) === 86400000 ? 'huomenna' : ['su', 'ma', 'ti', 'ke', 'to', 'pe', 'la'][new Date(`${b.date}T12:00Z`).getUTCDay()];
  if (b.hour === 0) return day === 'huomenna' ? 'keskiyöllä' : `${day} klo 00`;
  return `${day} klo ${b.hour}`;
}

// Raskas laskenta paloina, kun selain on joutilas (kartta pysyy sujuvana).
const idle = (fn) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 200 }) : setTimeout(() => fn({ timeRemaining: () => 8 }), 16));

export function createMapView(root, { getPlace, getTz = () => 'Europe/Helsinki', nowMs = () => Date.now(), fetchFn = (...a) => fetch(...a), fetchStatic = (...a) => fetch(...a), demo = false, cities = [], onClose = () => {}, onSource = () => {} } = {}) {
  const $ = (s) => root.querySelector(s);
  const stage = $('.mv-stage');
  const baseCv = $('.mv-base');
  const wxCv = $('.mv-wx');
  const marks = $('.mv-marks');
  const statusEl = $('.mv-status');
  const timeEl = $('.mv-time');
  const range = $('.mv-range');
  const playBtn = $('.mv-play');
  const segsEl = $('.mv-segs');
  const seglEl = $('.mv-segl');
  const legend = $('.mv-legend');
  const attr = $('.mv-attr');
  const S = {
    open: false,
    tab: 'radar',
    view: null,
    dpr: 1,
    maps: {},
    mapName: null,
    // Tutka
    src: '', // 'fmi' tai 'rv'
    fmiDown: false,
    obs: [], // havaintokuvat vanhin ensin: { t, url?, path?, box?, prev? }
    obsAt: 0,
    box: null,
    host: '',
    rvJson: null,
    rvAt: 0,
    rvCors: null, // RainViewerin tiilet luettavissa (true), eivät ole (false) vai ei vielä tiedossa
    nc: { state: 'off', frames: [] },
    ncPrev: null,
    tl: null, // aikajana (radar.js buildTimeline)
    idx: 0,
    kind: '',
    // Pilvet ja malliennuste
    grid: null,
    gridData: null,
    gridAt: 0,
    gridMore: null,
    hour: 0,
    playing: false,
    timer: 0,
    rseq: 0,
    gseq: 0,
    lastFocus: null,
    fmiReq: 0,
    statusErr: false,
    // Karttatiilet
    tilesOn: false, // haetaanko tiiliä (false: palvelu poissa, käytössä oma pohjakartta)
    // GPS
    gps: null, // { lat, lon, acc (m) }
    gpsWatch: null,
    gpsCenter: false, // seuraava sijainti keskitetään ("Näytä sijaintini")
    gpsResume: false,
    gpsCalls: 0,
    gpsMsg: '', // sijaintiviesti tilarivillä
  };
  const tiles = new Map(); // RainViewerin tiilet: url -> { img, ok, cors }
  const queue = [];
  let loading = 0;
  const imgs = new Map(); // Ilmatieteen laitoksen tutkakuvat: url -> { state, bmp, p }
  const fq = [];
  let fLoading = 0;
  let wxRaf = 0;
  const off = typeof document !== 'undefined' ? document.createElement('canvas') : null; // pienoiskangas kentille
  let tileRaf = 0;
  const pnow = () => (globalThis.performance ? performance.now() : Date.now()); // ei Date.now: testien kiinteä kello ei pysäytä häivytystä

  const dark = () => !document.body.classList.contains('light');
  const place = () => getPlace() || { lat: 60.17, lon: 24.94 };
  const lite = () => (globalThis.navigator?.hardwareConcurrency || 8) <= 4 || (globalThis.navigator?.deviceMemory || 8) <= 2;
  // 256 px:n tiili vie dekoodattuna noin 0,25 Mt; näkyviä tiiliä ei poisteta rajasta riippumatta. OpenStreetMapin käyttöehtojen
  // hengessä enintään 4 hakua kerrallaan (eleen aikana ei uusia hakuja: näkymä päivittyy vasta, kun sormi irtoaa).
  const store = createTileStore({ fetchFn: (url, opts) => fetchFn(url, opts), onLoad: () => queueTiles(), onFail: () => queueTiles(), keep: lite() ? 64 : 96, maxLoads: 4, now: pnow });

  // ---------- Piirto ----------

  function sizeCanvases() {
    const w = Math.max(1, stage.clientWidth);
    const h = Math.max(1, stage.clientHeight);
    S.dpr = Math.min(globalThis.devicePixelRatio || 1, 2);
    for (const cv of [baseCv, wxCv]) {
      cv.width = Math.round(w * S.dpr);
      cv.height = Math.round(h * S.dpr);
    }
    return [w, h];
  }

  // ---------- Karttatiilet ----------

  const tileUrl = (t) => baseTileUrl(t);
  let filterOk = null;
  const tileFilterOk = () => {
    if (filterOk == null) {
      try {
        filterOk = typeof document.createElement('canvas').getContext('2d')?.filter === 'string';
      } catch {
        filterOk = false;
      }
    }
    return filterOk;
  };

  /** Näkyvät tiilet keskeltä ulospäin (keskikohta valmistuu ensin). */
  function visibleTiles() {
    const v = S.view;
    const seen = new Set();
    return tilesFor(v, baseZoom(v))
      .filter((t) => {
        const k = `${t.x},${t.y}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      })
      .map((t) => ({ ...t, d: Math.hypot(t.px + t.size / 2 - v.w / 2, t.py + t.size / 2 - v.h / 2) }))
      .sort((a, b) => a.d - b.d);
  }

  /** Haetaan vain näkymän tiilet. Vanhan näkymän haut perutaan (basetiles.js); ennakkohakuja ei tehdä. */
  function wantTilesBase() {
    if (!S.open || !S.view) return;
    const was = S.tilesOn;
    S.tilesOn = store.want(visibleTiles().map(tileUrl));
    if (was !== S.tilesOn) updateAttr();
  }

  /**
   * Piirrettävä kuva tiilestä: tummassa teemassa suodatettu kopio (tehdään kerran tiiltä kohti ja pidetään tiilen mukana),
   * jos selain tukee kankaan suodattimia; muuten tiili sellaisenaan.
   */
  function tilePic(e) {
    if (!dark() || !tileFilterOk()) return e.img;
    if (!e.dark) {
      const c = document.createElement('canvas');
      c.width = e.img.width;
      c.height = e.img.height;
      const x = c.getContext('2d');
      x.filter = TILE_DARK;
      x.drawImage(e.img, 0, 0);
      // Mustat kohdat sovelluksen tummansiniseksi (sama sävy kuin oman pohjakartan meri).
      x.filter = 'none';
      x.globalCompositeOperation = 'screen';
      x.fillStyle = 'rgba(30, 26, 84, 0.75)';
      x.fillRect(0, 0, c.width, c.height);
      e.dark = c;
    }
    return e.dark;
  }

  /** Valmis tiili (exact) tai sen lähin karkeampi taso: lähennettäessä venytetty vanha tiili, kunnes tarkka tulee. */
  function tileImage(t, exact) {
    const e = exact ? store.get(tileUrl(t)) : null;
    if (e) return { e, sx: 0, sy: 0, sw: e.img.width, sh: e.img.height };
    if (exact) return null;
    for (let k = 1; k <= 4 && t.z - k >= 1; k++) {
      const p = store.peek(tileUrl({ z: t.z - k, x: t.x >> k, y: t.y >> k }));
      if (!p) continue;
      const f = 2 ** k;
      const sw = p.img.width / f;
      const sh = p.img.height / f;
      return { e: p, sx: (t.x - ((t.x >> k) << k)) * sw, sy: (t.y - ((t.y >> k) << k)) * sh, sw, sh };
    }
    return null;
  }

  /** Piirtää tiilet; palauttaa { any, fading }: jokin tiili näkyi, häivytys on kesken. */
  function drawTiles(ctx) {
    const out = { any: false, fading: false };
    if (!S.tilesOn) return out;
    const t1 = pnow();
    for (const t of visibleTiles()) {
      const exact = tileImage(t, true);
      const a = exact ? Math.min(1, (t1 - exact.e.at) / TILE_FADE) : 0;
      if (a < 1) {
        const old = tileImage(t, false);
        if (old) {
          ctx.drawImage(tilePic(old.e), old.sx, old.sy, old.sw, old.sh, t.px, t.py, t.size, t.size);
          out.any = true;
        }
      }
      if (!exact) continue;
      out.any = true;
      if (a < 1) out.fading = true;
      ctx.globalAlpha = Math.max(0.01, a);
      ctx.drawImage(tilePic(exact.e), t.px, t.py, t.size, t.size);
      ctx.globalAlpha = 1;
    }
    return out;
  }

  /** Pohja: oma pohjakartta heti (ja varalla), tiilet sen päälle. Kun kaikki tiilet ovat valmiina, omaa ei tarvitse piirtää. */
  function drawBase() {
    const ctx = baseCv.getContext('2d');
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    ctx.imageSmoothingEnabled = true;
    const t1 = pnow();
    const full = S.tilesOn && visibleTiles().every((t) => {
      const e = store.peek(tileUrl(t));
      return e && t1 - e.at >= TILE_FADE;
    });
    if (!full) drawBasemap(ctx, S.view, S.maps[S.mapName] || null, PALETTE[dark() ? 'dark' : 'light']);
    if (drawTiles(ctx).fading) queueTiles();
  }

  function queueTiles() {
    if (tileRaf || !S.open) return;
    tileRaf = requestAnimationFrame(() => {
      tileRaf = 0;
      if (!S.open || !S.view) return;
      S.tilesOn = S.tilesOn && !store.down; // palvelu ei vastaa: oma pohjakartta
      drawBase();
      updateAttr();
    });
  }

  function drawMarks() {
    const p = place();
    const me = project(S.view, p.lon, p.lat);
    // Nimet eivät jää painikkeiden ja paneelin alle.
    const sr = stage.getBoundingClientRect();
    const avoid = ['.mv-top', '.mv-zoom', '.mv-panel']
      .map((q) => $(q)?.getBoundingClientRect())
      .filter((r) => r && r.width)
      .map((r) => ({ x0: r.left - sr.left - 4, y0: r.top - sr.top - 4, x1: r.right - sr.left + 4, y1: r.bottom - sr.top + 4 }));
    // Kaupunkinimet sään päällä: karttatiilien omat nimet jäävät tutkan alle.
    const labels = placeLabels(S.view, cities, { skip: me, skipW: p.name ? p.name.length * 7.4 + 26 : 0, avoid });
    const own = p.name ? `<span class="mv-label mv-here" style="left:${(me[0] + 12).toFixed(1)}px;top:${me[1].toFixed(1)}px">${esc(p.name)}</span>` : '';
    marks.innerHTML =
      labels.map((l) => `<span class="mv-label" style="left:${l.x.toFixed(1)}px;top:${l.y.toFixed(1)}px">${esc(l.name)}</span>`).join('') +
      own +
      `<i class="mv-me" style="left:${me[0].toFixed(1)}px;top:${me[1].toFixed(1)}px"></i>` +
      gpsHtml(); // oma sijainti päällimmäisenä, vaikka valittu paikka olisi samassa kohdassa
  }

  /** GPS-piste ja tarkkuusympyrä (säde metreinä -> näytön pikseleinä). */
  function gpsHtml() {
    const g = S.gps;
    if (!g) return '';
    const [x, y] = project(S.view, g.lon, g.lat);
    const r = g.acc / ((EARTH_M * Math.cos((g.lat * Math.PI) / 180)) / S.view.scale);
    const pos = `left:${x.toFixed(1)}px;top:${y.toFixed(1)}px`;
    const ring = r > 10 && r < 4000 ? `<i class="mv-acc" style="${pos};width:${(2 * r).toFixed(1)}px;height:${(2 * r).toFixed(1)}px"></i>` : '';
    return `${ring}<i class="mv-gps" style="${pos}"></i>`;
  }

  /**
   * Kenttä pieneen kankaaseen: arvo interpoloidaan jokaiseen kuvapisteeseen ja vasta sitten luokitellaan väriksi, joten
   * portaiden rajat ovat sileitä käyriä eivätkä ruudukon neliöitä. 2 px välein (pienellä näkymällä 1 px), piirretään ilman
   * pehmennystä, jotta rajat pysyvät terävinä.
   */
  function fieldLayer(sample) {
    const step = S.view.w * S.view.h <= 160000 ? 1 : 2;
    const W = Math.ceil(S.view.w / step);
    const H = Math.ceil(S.view.h / step);
    off.width = W;
    off.height = H;
    const octx = off.getContext('2d');
    const img = octx.createImageData(W, H);
    paintField(img, S.view, step, sample);
    octx.putImageData(img, 0, 0);
    return { cv: off, w: W * step, h: H * step };
  }

  function drawField(ctx, layer) {
    const smooth = ctx.imageSmoothingEnabled;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(layer.cv, 0, 0, layer.w, layer.h);
    ctx.imageSmoothingEnabled = smooth;
  }

  /** Lumen osuus sateesta (lumi cm -> vesi mm noin 0,7). */
  const snowShare = (mm, sn) => (mm > 0 ? Math.min(1, (sn * 0.7) / Math.max(mm, 0.01)) : 0);

  /** Kuva (tutkakuva tai laskettu ennuste), jonka alue on maailmakoordinaateissa, näkymään. */
  function drawBox(ctx, img, box) {
    const v = S.view;
    // Hyvin lähellä tutkan kuvapiste on monta näytön pikseliä: ilman pehmennystä reunat pysyvät terävinä eivätkä haalistu.
    ctx.imageSmoothingEnabled = ((box.x1 - box.x0) * v.scale) / (img.width || 1) < 4;
    ctx.drawImage(img, (box.x0 - v.cx) * v.scale + v.w / 2, (box.y0 - v.cy) * v.scale + v.h / 2, (box.x1 - box.x0) * v.scale, (box.y1 - box.y0) * v.scale);
  }

  function drawRvFrame(ctx, path) {
    for (const t of tilesFor(S.view, tileZoom(S.view))) {
      const e = tiles.get(radarTileUrl(S.host, path, t));
      if (e?.ok) ctx.drawImage(e.img, t.px, t.py, t.size, t.size);
    }
  }

  /** Mitä askeleella piirretään: { draw(ctx) } tai null, jos data ei ole vielä valmis. */
  function stepImage(step) {
    if (!step) return null;
    if (step.kind === 'obs') {
      const e = S.obs.find((o) => o.t === step.t);
      if (!e) return null;
      if (e.path != null) return { draw: (ctx) => drawRvFrame(ctx, e.path) };
      const im = imgs.get(e.url);
      if (im?.state === 'ok') return { draw: (ctx) => drawBox(ctx, im.bmp, e.box) };
      const old = e.prev && imgs.get(e.prev.url);
      if (old?.state === 'ok') return { draw: (ctx) => drawBox(ctx, old.bmp, e.prev.box) }; // vanhan alueen kuva, kunnes uusi tulee
      return null;
    }
    if (step.kind === 'nowcast') {
      const i = Math.round(step.lead / NC_STEP) - 1;
      const f = S.nc.frames[i] || (S.ncPrev && S.ncPrev.t0 === S.nc.t0 ? S.ncPrev.frames[i] : null);
      return f ? { draw: (ctx) => drawBox(ctx, f.canvas, f.box) } : null;
    }
    const fld = modelField(step);
    if (!fld) return null;
    return {
      draw: (ctx) => {
        const g = S.grid;
        // Samat portaat ja värit kuin tutkassa, täysi värisävy; peittävyys (radarAlpha) tulee piirrosta kuten tutkalla.
        // Ruudukon reunalla kova raja (ruudukko on näkymää laajempi, joten reuna on yleensä näkymän ulkopuolella).
        const layer = fieldLayer((lon, lat) => {
          if (!edgeFade(g, lon, lat, 0)) return null;
          const mm = sampleGrid(g, fld.p, lon, lat) * fld.mul;
          return precipColor(mm, snowShare(mm, sampleGrid(g, fld.s, lon, lat) * fld.mul));
        });
        drawField(ctx, layer);
      },
    };
  }

  /** Malliennusteen kenttä askeleelle: 15 minuutin data (mm/15 min -> mm/h) tai tunnin data. */
  function modelField(step) {
    const d = S.gridData;
    if (!d || !S.grid) return null;
    if (step.res === 15 && d.m15) {
      const k = d.m15.times.indexOf(step.t);
      if (k >= 0) return { p: d.m15.precip[k], s: d.m15.snow[k], mul: 4 };
    }
    const k = d.times.indexOf(step.t);
    return k >= 0 ? { p: d.precip[k], s: d.snow[k], mul: 1 } : null;
  }

  function drawWx() {
    wxRaf = 0;
    const ctx = wxCv.getContext('2d');
    ctx.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    ctx.clearRect(0, 0, S.view.w, S.view.h);
    ctx.imageSmoothingEnabled = true;
    if (S.tab === 'radar') {
      const step = S.tl?.steps[S.idx];
      const im = stepImage(step);
      hint((step && !im && pendingText(step)) || S.gpsMsg);
      if (!im) return;
      // Alueellisessa näkymässä täysi peittävyys kuten Ilmatieteen laitoksen kuvissa. Lähelle zoomatessa kadut ja vesistöt näkyvät
      // sateen läpi, jotta paikan tunnistaa myös sadealueen sisällä (paikannimet ovat joka tapauksessa päällä omana kerroksenaan).
      ctx.globalAlpha = radarAlpha(S.view.km);
      im.draw(ctx);
      ctx.globalAlpha = 1;
      return;
    }
    const d = S.gridData;
    if (!d || !S.grid) return;
    const k = S.hour;
    const g = S.grid;
    const darkMode = dark();
    const pa = radarAlpha(S.view.km);
    // Pilvet harsona (pehmeä reuna), sade päällä samoin portain ja värein kuin Tutka-välilehdellä.
    const layer = fieldLayer((lon, lat) => {
      const fade = edgeFade(g, lon, lat);
      if (!(fade > 0)) return null;
      const mm = sampleGrid(g, d.precip[k], lon, lat);
      const pr = edgeFade(g, lon, lat, 0) ? precipColor(mm, snowShare(mm, sampleGrid(g, d.snow[k], lon, lat))) : null;
      const cl = cloudColor(sampleGrid(g, d.cloud[k], lon, lat), darkMode);
      if (pr) return cl ? mix([cl[0], cl[1], cl[2], cl[3] * fade], [pr[0], pr[1], pr[2], pa]) : [pr[0], pr[1], pr[2], pa];
      return cl ? [cl[0], cl[1], cl[2], cl[3] * fade] : null;
    });
    drawField(ctx, layer);
  }

  function pendingText(step) {
    if (step.kind === 'nowcast') return S.nc.state === 'run' || S.nc.state === 'wait' ? 'Lasketaan tutkaennustetta…' : '';
    if (step.kind === 'model') {
      if (Date.now() < gridBlockedUntil) return RATE_MSG;
      if (S.gridData && step.t > S.gridData.times[S.gridData.times.length - 1]) {
        if (S.gridMore === 'failed') return 'Ennuste ei vastannut juuri nyt.';
        loadGridMore();
      }
      return 'Haetaan ennustetta…';
    }
    return 'Haetaan tutkaa…';
  }

  const mix = (under, over) => {
    const a = over[3] + under[3] * (1 - over[3]);
    const f = (i) => (over[i] * over[3] + under[i] * under[3] * (1 - over[3])) / (a || 1);
    return [f(0), f(1), f(2), a];
  };

  const queueWx = () => {
    if (!wxRaf) wxRaf = requestAnimationFrame(drawWx);
  };

  function drawAll() {
    if (!S.view) return;
    const name = pickBasemap(S.view, BASEMAPS);
    if (name && !S.maps[name]) loadBasemap(name);
    S.mapName = name;
    wantTilesBase();
    drawBase();
    drawMarks();
    drawWx();
  }

  // ---------- Pohjakartta ----------

  const mapLoads = {};
  function loadBasemap(name) {
    if (mapLoads[name]) return mapLoads[name];
    const inline = globalThis.SAAALY_MAPS?.[name];
    mapLoads[name] = (inline ? Promise.resolve(inline) : fetchStatic(`${MAP_DIR}map-${name}.json`).then((r) => (r.ok ? r.json() : Promise.reject(new Error(`pohjakartta ${r.status}`)))))
      .then((data) => {
        S.maps[name] = decodeBasemap(data);
        if (S.open && S.mapName === name) {
          drawBase();
        }
      })
      .catch(() => {
        delete mapLoads[name];
      });
    return mapLoads[name];
  }

  // ---------- Tutka: Ilmatieteen laitoksen kuvat ----------

  /** Hakee yhden tutkakuvan (jonossa, enintään FMI_LOADS kerrallaan). Lupaus täyttyy, kun kuva on valmis tai epäonnistui. */
  function fetchFrame(url) {
    let e = imgs.get(url);
    if (e) return e.p;
    e = { state: 'wait', bmp: null };
    e.p = new Promise((res) => {
      e.done = res;
    });
    imgs.set(url, e);
    fq.push([url, e]);
    pumpFmi();
    return e.p;
  }

  function pumpFmi() {
    while (fLoading < FMI_LOADS && fq.length) {
      const [url, e] = fq.shift();
      fLoading++;
      S.fmiReq++;
      withTimeout(fetchFn, url, 12000)
        .then(async (res) => {
          if (!isImage(res)) throw new Error(`tutkakuva: ${res.status} ${res.headers?.get?.('content-type') || ''}`);
          e.bmp = await createImageBitmap(await res.blob());
          e.state = 'ok';
        })
        .catch((err) => {
          e.state = 'fail';
          e.err = err;
        })
        .finally(() => {
          fLoading--;
          e.done(e);
          pumpFmi();
        });
    }
  }

  /** Jonossa odottavat vanhan alueen haut perutaan, ja vanhimmat kuvat vapautetaan muistista. */
  function dropQueued(keep) {
    for (let i = fq.length - 1; i >= 0; i--) {
      const [url, e] = fq[i];
      if (keep.has(url)) continue;
      fq.splice(i, 1);
      imgs.delete(url);
      e.state = 'skip';
      e.done(e);
    }
  }

  function trimImgs() {
    if (imgs.size <= IMG_KEEP) return;
    const used = new Set(S.obs.flatMap((o) => [o.url, o.prev?.url]));
    for (const [url, e] of imgs) {
      if (imgs.size <= IMG_KEEP) break;
      if (used.has(url) || e.state === 'wait') continue;
      e.bmp?.close?.();
      imgs.delete(url);
    }
  }

  async function loadFmi(seq, now) {
    const fresh = S.src === 'fmi' && S.obs.length && now - S.obsAt < FMI_TTL;
    if (fresh && boxFits(S.box, S.view)) {
      afterFrames();
      maybeNowcast(seq);
      return;
    }
    const box = fresh && boxFits(S.box, S.view) ? S.box : frameBox(S.view);
    if (!box) return loadRv(seq, now);
    const prev = S.src === 'fmi' ? S.obs : [];
    dropQueued(new Set());
    if (!prev.length) status('Haetaan tutkaa…');
    const probe = await probeLatest(now, async (t) => (await fetchFrame(fmiUrl(box, t))).state === 'ok');
    if (seq !== S.rseq) return;
    if (!probe.ok) {
      const e = imgs.get(fmiUrl(box, probe.times[probe.times.length - 1]));
      onSource('radarmap', false, e?.err || new Error('Ilmatieteen laitoksen tutkakuva puuttuu'));
      S.fmiDown = true; // tällä avauskerralla RainViewer (Yritä uudelleen kokeilee taas)
      return loadRv(seq, now);
    }
    onSource('radarmap', true, `Ilmatieteen laitos, ${probe.times.length} kuvaa`);
    S.src = 'fmi';
    S.kind = null; // selite vaihtuu lähteen mukaan
    S.box = box;
    S.obsAt = now;
    S.obs = probe.times.map((t) => ({ t, url: fmiUrl(box, t), box, prev: prev.find((p) => p.t === t && p.url !== fmiUrl(box, t)) || null }));
    resetNowcast();
    status('');
    rebuild();
    afterFrames();
    // Ensin ennusteen lähtökuvat, sitten loput uusimmasta vanhimpaan.
    const t0 = S.obs[S.obs.length - 1].t;
    const first = S.obs.filter((o) => NC_AGES.includes((t0 - o.t) / 60000));
    const order = [...first, ...S.obs.filter((o) => !first.includes(o)).reverse()];
    let left = order.length;
    for (const o of order) {
      fetchFrame(o.url).then(() => {
        if (seq !== S.rseq) return;
        left--;
        if (S.tl?.steps[S.idx]?.t === o.t) queueWx();
        maybeNowcast(seq);
        if (!left) {
          // Puuttuvat kuvat pois aikajanalta.
          const before = S.obs.length;
          S.obs = S.obs.filter((x) => imgs.get(x.url)?.state === 'ok');
          if (S.obs.length !== before) rebuild();
          trimImgs();
        }
      });
    }
  }

  // ---------- Tutka: RainViewer (Suomen ulkopuolella ja varalla) ----------

  function newTile(url) {
    const img = new Image();
    img.decoding = 'async';
    const cors = S.rvCors !== false;
    if (cors) img.crossOrigin = 'anonymous'; // luettava kuva tutkaennustetta varten, jos palvelu sallii
    return { img, ok: false, cors, url };
  }

  function pump() {
    while (loading < MAX_LOADS && queue.length) {
      const url = queue.shift();
      const e = tiles.get(url);
      if (!e || e.started) continue;
      e.started = true;
      loading++;
      e.img.onload = () => {
        loading--;
        e.ok = true;
        if (e.cors) S.rvCors = true;
        else if (e.retried) S.rvCors = false; // kuva latautuu vain ilman CORSia: tutkaennustetta ei voi laskea
        if (S.open && S.tab === 'radar') queueWx();
        maybeNowcast(S.rseq);
        pump();
      };
      e.img.onerror = () => {
        loading--;
        if (e.cors && S.rvCors !== true) {
          // Ehkä palvelu ei salli CORSia: sama tiili uudelleen tavallisena kuvana.
          const n = newTile(url);
          n.cors = false;
          n.img.removeAttribute('crossorigin');
          n.retried = true;
          tiles.set(url, n);
          queue.unshift(url);
        } else e.failed = true;
        maybeNowcast(S.rseq);
        pump();
      };
      e.img.src = url;
    }
  }

  function wantTiles() {
    if (S.src !== 'rv' || !S.obs.length) return;
    const ts = tilesFor(S.view, tileZoom(S.view));
    const n = S.obs.length;
    const order = [n - 1, n - 2, n - 3, n - 4, ...S.obs.map((_, i) => i).filter((i) => i < n - 4).reverse()].filter((i) => i >= 0);
    queue.length = 0;
    for (const i of order) {
      for (const t of ts) {
        const url = radarTileUrl(S.host, S.obs[i].path, t);
        if (!tiles.has(url)) tiles.set(url, newTile(url));
        const e = tiles.get(url);
        if (!e.started) queue.push(url);
      }
    }
    pump();
  }

  async function loadRv(seq, now) {
    if (!S.rvJson || now - S.rvAt > RV_TTL) {
      status('Haetaan tutkaa…');
      try {
        const res = await withTimeout(fetchFn, RV_JSON, 9000);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = await res.json();
        S.rvJson = json;
        S.rvAt = now;
        onSource('radarmap', true, `RainViewer, ${(json?.radar?.past || []).length} kehystä`);
      } catch (err) {
        onSource('radarmap', false, err);
        if (seq === S.rseq) {
          S.src = 'rv';
          S.kind = null;
          S.obs = [];
          resetNowcast('off');
          rebuild();
          afterFrames();
          status('Tutka ei vastannut juuri nyt.', true);
          ensureGrid();
        }
        return;
      }
    }
    if (seq !== S.rseq) return;
    S.host = String(S.rvJson.host || 'https://tilecache.rainviewer.com');
    const frames = pickFrames(S.rvJson?.radar?.past).map((f) => ({ t: f.time * 1000, path: f.path }));
    const same = S.src === 'rv' && frames.length === S.obs.length && frames.every((f, i) => f.path === S.obs[i].path);
    S.src = 'rv';
    S.box = null;
    S.obs = frames;
    if (!frames.length) {
      resetNowcast('off');
      rebuild();
      afterFrames();
      status('Tutkakuvia ei ole juuri nyt saatavilla.', true);
      return;
    }
    // Tutkaennuste lasketaan näkymän alueelle, joten se tehdään uudelleen myös, kun näkymä muuttuu.
    resetNowcast(S.rvCors === false ? 'off' : 'wait');
    status('');
    if (!same || !S.tl) rebuild();
    else rebuild(S.tl.steps[S.idx]?.t);
    afterFrames();
    wantTiles();
    maybeNowcast(seq);
  }

  // ---------- Tutkaennuste ----------

  function resetNowcast(state = 'wait') {
    if (S.nc.frames.length) S.ncPrev = S.nc;
    S.nc = { state, frames: [], ready: 0, t0: S.obs.length ? S.obs[S.obs.length - 1].t : 0, motion: null, ms: 0 };
  }

  /** Ennusteen lähtökuvat, kun ne ovat valmiit: [{ t, draw(ctx, w, h) }] vanhin ensin ja alue; null = vielä kesken. */
  function ncInputs() {
    if (!S.obs.length) return null;
    const t0 = S.obs[S.obs.length - 1].t;
    const picks = NC_AGES.map((a) => S.obs.find((o) => o.t === t0 - a * 60000)).filter(Boolean).reverse();
    if (S.src === 'fmi') {
      const es = picks.map((o) => [o, imgs.get(o.url)]);
      if (es.some(([, e]) => !e || e.state === 'wait')) return null;
      const ok = es.filter(([, e]) => e.state === 'ok');
      if (ok.length < 2 || ok[ok.length - 1][0].t !== t0) return { fail: true };
      return { box: S.box, size: [S.box.w, S.box.h], list: ok.map(([o, e]) => ({ t: o.t, draw: (ctx, w, h) => ctx.drawImage(e.bmp, 0, 0, w, h) })) };
    }
    const v = S.view;
    const ts = tilesFor(v, tileZoom(v));
    const settled = (o) => ts.every((t) => {
      const e = tiles.get(radarTileUrl(S.host, o.path, t));
      return e && (e.ok || e.failed);
    });
    if (!picks.every(settled)) return null;
    if (S.rvCors === false) return { fail: true };
    const box = { x0: v.cx - v.w / 2 / v.scale, x1: v.cx + v.w / 2 / v.scale, y0: v.cy - v.h / 2 / v.scale, y1: v.cy + v.h / 2 / v.scale };
    return {
      box,
      size: [v.w, v.h],
      list: picks.map((o) => ({
        t: o.t,
        draw: (ctx, w, h) => {
          const k = w / v.w;
          for (const t of ts) {
            const e = tiles.get(radarTileUrl(S.host, o.path, t));
            if (e?.ok) ctx.drawImage(e.img, t.px * k, t.py * k, t.size * k, t.size * k);
          }
        },
      })),
    };
  }

  function maybeNowcast(seq) {
    if (seq !== S.rseq || S.nc.state !== 'wait' || !S.open) return;
    const inp = ncInputs();
    if (!inp) return;
    if (inp.fail) return nowcastOff();
    runNowcast(seq, inp);
  }

  function nowcastOff() {
    S.nc.state = 'off';
    S.ncPrev = null;
    rebuild(S.tl?.steps[S.idx]?.t);
    afterFrames();
  }

  /**
   * Tutkaennuste paloina: lähtökuvat pikseleiksi, liikevektorit jokaisesta kuvaparista, liikekenttä ja sitten
   * jokainen ennusteaskel omana palanaan. Liike lasketaan pienemmästä kuvasta (heikoilla laitteilla vielä pienemmästä),
   * mutta uusin kuva siirretään omalla tarkkuudellaan, joten ennuste on yhtä terävä kuin havainto.
   */
  function runNowcast(seq, { box, size, list }) {
    const job = S.nc;
    job.state = 'run';
    job.frames = [];
    job.ready = 0;
    const started = performance.now();
    const long = lite() ? 288 : 384;
    const bw = box.x1 - box.x0;
    const bh = box.y1 - box.y0;
    const k = long / Math.max(bw, bh);
    const nw = Math.max(16, Math.round(bw * k));
    const nh = Math.max(16, Math.round(bh * k));
    const cv = document.createElement('canvas');
    cv.width = nw;
    cv.height = nh;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const kf = Math.min(1, (lite() ? 512 : 768) / Math.max(size[0], size[1]));
    const fw = Math.max(16, Math.round(size[0] * kf));
    const fh = Math.max(16, Math.round(size[1] * kf));
    const cell = [(NC_CELL * fw) / nw, (NC_CELL * fh) / nh]; // liikekentän solu täyden tarkkuuden kuvapisteinä
    let buf = null;
    const fields = [];
    const vecs = [];
    let base = null;
    let field = null;
    let disp = null;
    const pxKm = kmPerPx(box, nw);
    const tasks = [];
    list.forEach((inp, i) =>
      tasks.push(() => {
        cx.clearRect(0, 0, nw, nh);
        inp.draw(cx, nw, nh);
        const d = cx.getImageData(0, 0, nw, nh).data; // heittää SecurityErrorin, jos kuva ei ole luettava
        stripNoData(d); // tutkan ulkopuolinen harmaa peite ei ole sadetta
        fields.push({ t: inp.t, ...rainField(d, nw, nh, NC_CELL) });
        if (i === list.length - 1) {
          // Uusin kuva omalla tarkkuudellaan (Ilmatieteen laitoksen kuva 1:1). Heikoilla laitteilla pienennetään lähimmän
          // pisteen menetelmällä, jotta värit pysyvät selitteen väreinä (pehmennys sekoittaisi naapurivärejä).
          const full = document.createElement('canvas');
          full.width = fw;
          full.height = fh;
          const fx = full.getContext('2d', { willReadFrequently: true });
          fx.imageSmoothingEnabled = false;
          inp.draw(fx, fw, fh);
          const fd = fx.getImageData(0, 0, fw, fh).data;
          stripNoData(fd);
          base = premultiply(fd);
          buf = new Float32Array(base.length);
        }
      }),
    );
    for (let i = 0; i < list.length - 1; i++) {
      tasks.push(() => {
        const a = fields[i];
        const b = fields[fields.length - 1];
        vecs.push(...motionVectors(a.f, b.f, b.w, b.h, (b.t - a.t) / 60000));
      });
    }
    tasks.push(() => {
      const g = fields[fields.length - 1];
      field = motionField(vecs, g.w, g.h);
      const kmh = pxKm * NC_CELL * 60;
      job.motion = [field.median[0] * kmh, field.median[1] * kmh, field.n];
    });
    for (let lead = NC_STEP; lead <= NC_HORIZON; lead += NC_STEP) {
      const i = lead / NC_STEP - 1;
      tasks.push(() => {
        const g = fields[fields.length - 1];
        disp = nextDisplacement(disp, field.u, field.v, g.w, g.h, NC_STEP);
        advect(base, fw, fh, disp, g.w, g.h, cell, buf);
        const out = new ImageData(fw, fh);
        const { cover } = crispen(buf, out.data); // ei himmennystä eikä sumennusta: epävarmuus kerrotaan aikajanan tekstissä
        const c = document.createElement('canvas');
        c.width = fw;
        c.height = fh;
        c.getContext('2d').putImageData(out, 0, 0);
        job.frames[i] = { canvas: c, box, cover };
        job.ready++;
        const st = S.tl?.steps[S.idx];
        if (st?.kind === 'nowcast' && st.lead === lead) queueWx();
      });
    }
    const run = (deadline) => {
      if (seq !== S.rseq || S.nc !== job || !S.open) return;
      try {
        do tasks.shift()();
        while (tasks.length && deadline.timeRemaining() > 6);
      } catch (err) {
        onSource('radarmap', true, `tutkaennuste ei käytettävissä: ${err?.name || err}`);
        nowcastOff();
        return;
      }
      if (tasks.length) idle(run);
      else {
        job.state = 'done';
        job.ms = Math.round(performance.now() - started);
        S.ncPrev = null;
      }
    };
    idle(run);
  }

  // ---------- Säämallien ruudukko (Pilvet ja Tutkan malliennuste) ----------

  let gridRetry = 0;
  let gridBlockedUntil = 0; // kutsuraja täynnä (429): ei uusia hakuja ennen tätä (ms, Date.now)
  const RATE_MSG = 'Sääpalvelun kutsuraja täyttyi hetkeksi. Yritetään uudelleen minuutin kuluttua.';
  async function loadGrid(force = false) {
    if (Date.now() < gridBlockedUntil) {
      if (S.tab === 'cloud') status(RATE_MSG, false);
      return; // uudelleenyritys on jo ajastettu
    }
    clearTimeout(gridRetry);
    const seq = ++S.gseq;
    const now = nowMs();
    if (!force && S.gridData && now - S.gridAt < GRID_TTL && gridCovers(S.grid, S.view)) {
      gridReady();
      return;
    }
    const grid = makeGrid(S.view);
    if (S.tab === 'cloud') status('Haetaan ennustetta…');
    try {
      // Yksi haku kaikille tunneille (48 h) ja 15 minuutin sateelle: erillinen jatkohaku kuluttaisi kutsurajaa toiseen kertaan
      const res = await withTimeout(fetchFn, gridUrl(grid, MODEL_HOURS + 1, { m15: M15_STEPS }), 15000);
      if (!res.ok) throw Object.assign(new Error(`HTTP ${res.status}`), { status: res.status });
      const data = parseGrid(await res.json(), grid);
      if (seq !== S.gseq) return;
      S.grid = grid;
      S.gridData = data;
      S.gridAt = now;
      S.gridMore = null;
      onSource('cloudmap', true, `${grid.rows * grid.cols} pistettä${data.m15 ? ', 15 min' : ''}`);
    } catch (err) {
      onSource('cloudmap', false, err);
      if (seq !== S.gseq) return;
      if (err?.status === 429) {
        // Kutsuraja täynnä (minuuttiraja): kerrotaan syy ja yritetään itse uudelleen minuutin kuluttua
        if (S.tab === 'cloud') status(RATE_MSG, false);
        gridBlockedUntil = Date.now() + 65000;
        clearTimeout(gridRetry);
        gridRetry = setTimeout(() => S.open && loadGrid(true), 65500);
      } else if (S.tab === 'cloud') status('Ennuste ei vastannut juuri nyt.', true);
      return;
    }
    if (S.tab === 'cloud') {
      status('');
      const t0 = now - 30 * 60000;
      const i = S.gridData.times.findIndex((t) => t >= t0);
      S.hour = Math.max(0, i);
    }
    gridReady();
  }

  function gridReady() {
    if (S.tab === 'radar') {
      rebuild(S.tl?.steps[S.idx]?.t);
      updateAttr(true);
      queueWx();
    } else afterFrames();
  }

  function ensureGrid() {
    if (!(S.gridData && nowMs() - S.gridAt < GRID_TTL && gridCovers(S.grid, S.view))) loadGrid(true);
  }

  /** Tunnit 25–48 haetaan vasta, kun aikajanaa vedetään niihin (pienempi ensimmäinen haku). */
  function loadGridMore() {
    if (S.gridMore || !S.grid || S.gridData.times.length >= MODEL_HOURS + 1) return;
    const grid = S.grid;
    const data = S.gridData;
    S.gridMore = withTimeout(fetchFn, gridUrl(grid, MODEL_HOURS + 1), 15000)
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
      .then((json) => {
        const more = parseGrid(json, grid);
        if (S.gridData !== data) return;
        S.gridData = { ...more, m15: data.m15 };
        queueWx();
      })
      .catch((err) => {
        onSource('cloudmap', false, err);
        S.gridMore = 'failed';
        if (S.open && S.tab === 'radar') queueWx();
      });
  }

  // ---------- Aikajana ----------

  /** Rakentaa Tutkan aikajanan uudelleen; keepT säilyttää valitun ajan (muuten uusin havainto). */
  function rebuild(keepT) {
    const now = nowMs();
    const d = S.gridData;
    const m15End = d?.m15 ? d.m15.times[d.m15.times.length - 1] : null;
    const m15 = !d || Boolean(d.m15);
    const m15Hours = m15End ? Math.max(0, Math.min(M15_HOURS, (m15End - now) / 3600000)) : M15_HOURS;
    S.tl = buildTimeline({ obs: S.obs.map((o) => o.t), nowcast: S.nc.state !== 'off' && S.obs.length > 0, nowMs: now, m15, m15Hours });
    const st = S.tl.steps;
    const lastObs = S.tl.segs.find((g) => g.kind === 'obs')?.to;
    S.idx = keepT != null ? nearestStep(st, keepT) : (lastObs ?? nearestStep(st, now));
    renderSegs();
    if (S.tab === 'radar') {
      range.max = String(Math.max(0, st.length - 1));
      range.value = String(S.idx);
      updateTime();
    }
  }

  function renderSegs() {
    const show = S.tab === 'radar' && S.tl && S.tl.steps.length > 1;
    segsEl.hidden = !show;
    seglEl.hidden = !show;
    if (!show) return;
    const n = S.tl.steps.length;
    const pos = (i) => Math.min(1, Math.max(0, i / (n - 1)));
    const pct = (x) => `${(x * 100).toFixed(2)}%`;
    segsEl.innerHTML =
      S.tl.segs.map((g) => `<i class="sg sg-${g.kind}" style="left:${pct(pos(g.from - 0.5))};right:${pct(1 - pos(g.to + 0.5))}"></i>`).join('') +
      `<b class="sg-now" style="left:${pct(pos(S.tl.nowAt))}"><span>nyt</span></b>`;
    seglEl.innerHTML = S.tl.segs.map((g) => `<span class="sl sl-${g.kind}" data-kind="${g.kind}"><i></i>${KIND_NAME[g.kind]}</span>`).join('');
    S.kind = '';
    updateKind();
  }

  function steps() {
    return S.tab === 'radar' ? S.tl?.steps.length || 0 : S.gridData ? Math.min(CLOUD_HOURS, S.gridData.times.length) : 0;
  }

  function current() {
    return S.tab === 'radar' ? S.idx : S.hour;
  }

  function label() {
    const tz = getTz();
    if (S.tab === 'radar') {
      const st = S.tl?.steps[S.idx];
      if (!st) return '';
      const lastObs = S.tl.segs.find((g) => g.kind === 'obs')?.to;
      return stepLabel(st, nowMs(), tz, { newest: S.idx === lastObs });
    }
    const t = S.gridData?.times[S.hour];
    return t ? forecastTimeText(t, nowMs(), tz) : '';
  }

  /** Toistettava väli: havainnot ja tutkaennuste, tai malliennuste, jos käyttäjä on siellä. */
  function loopRange() {
    const n = steps();
    if (S.tab !== 'radar' || !S.tl) return [0, n - 1];
    const m = S.tl.segs.find((g) => g.kind === 'model');
    if (!m || m.from === 0) return [0, n - 1];
    return S.idx >= m.from ? [m.from, n - 1] : [0, m.from - 1];
  }

  function afterFrames() {
    const n = steps();
    range.max = String(Math.max(0, n - 1));
    range.value = String(current());
    range.disabled = n < 2;
    playBtn.disabled = n < 2;
    updateTime();
    drawWx();
    if (S.tab === 'radar' && n > 1 && !S.playing && !S.userPaused && !reduce()) play(true);
  }

  function updateTime() {
    const t = label();
    timeEl.textContent = t;
    range.setAttribute('aria-valuetext', t);
    updateKind();
  }

  /** Selite ja lähdemaininta vaihtuvat sen mukaan, onko valittuna havainto, tutkaennuste vai malliennuste. */
  function updateKind() {
    const kind = S.tab === 'radar' ? S.tl?.steps[S.idx]?.kind || 'obs' : 'cloud';
    if (kind === S.kind) return;
    S.kind = kind;
    seglEl.querySelectorAll('.sl').forEach((el) => el.classList.toggle('on', el.dataset.kind === kind));
    legend.innerHTML =
      kind === 'cloud'
        ? '<span class="lg-bar lg-cloud"></span><span class="lg-l">selkeä</span><span class="lg-r">pilvinen</span><span class="lg-snow"><i class="rain"></i>sade</span><span class="lg-snow"><i></i>lumi</span>'
        : kind === 'model'
          ? MODEL_LEGEND
          : S.src === 'fmi'
            ? '<span class="lg-bar lg-fmi"></span><span class="lg-l">heikko</span><span class="lg-r">rankka sade tai lumi</span><span class="lg-snow"><i class="nodata"></i>ei tutkaa</span>'
            : '<span class="lg-bar lg-rain"></span><span class="lg-l">heikko</span><span class="lg-r">rankka sade tai lumi</span>';
    updateAttr();
  }

  function updateAttr() {
    const kind = S.kind;
    // Karttatiilet: OpenStreetMap-aineisto (ODbL, käyttöehdot vaativat näkyvän maininnan); ilman tiiliä oma pohjakartta.
    const base = S.tilesOn ? '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">©&nbsp;OpenStreetMap-tekijät</a>' : 'pohjakartta: Natural Earth';
    const km = S.grid ? Math.max(5, Math.round((S.grid.dLat * 111.2) / 5) * 5) : 0;
    const om = `<a href="https://open-meteo.com" target="_blank" rel="noopener">Open-Meteo</a>`;
    const fmi = '<a href="https://www.ilmatieteenlaitos.fi" target="_blank" rel="noopener">Ilmatieteen laitos</a> (CC BY 4.0)';
    const rv = '<a href="https://www.rainviewer.com" target="_blank" rel="noopener">RainViewer</a>';
    const radar = S.src === 'rv' ? rv : fmi;
    if (demo) {
      const what = kind === 'nowcast' ? ' Tutkaennuste (laskettu tutkan liikkeestä).' : kind === 'model' ? ' Malliennuste.' : '';
      setAttr(`Esimerkkitila: kartan sää on keksittyä.${what} ${S.tilesOn ? `Kartta: ${base}` : 'Pohjakartta: Natural Earth.'}`);
      return;
    }
    setAttr(
      kind === 'cloud'
        ? `Ennuste: ${om} (säämallit${km ? `, noin ${km} km:n ruudukko` : ''}) · ${base}`
        : kind === 'model'
          ? `Malliennuste (${om}${km ? `, noin ${km} km:n ruudukko` : ''}) · ${base}`
          : kind === 'nowcast'
            ? `Tutkaennuste (laskettu tutkan liikkeestä) · tutka: ${radar} · ${base}`
            : `Tutka: ${radar} · havainnot ${S.src === 'rv' ? 10 : 5} min välein · ${base}`,
    );
  }

  function setAttr(html) {
    if (attr.innerHTML !== html) attr.innerHTML = html;
  }

  function setStep(i) {
    const n = steps();
    if (!n) return;
    const k = ((i % n) + n) % n;
    if (S.tab === 'radar') S.idx = k;
    else S.hour = k;
    range.value = String(k);
    updateTime();
    queueWx();
  }

  const reduce = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  /** Onko askeleen kuva valmis (toisto ohittaa keskeneräiset). */
  function ready(i) {
    if (S.tab !== 'radar') return true;
    return Boolean(stepImage(S.tl?.steps[i]));
  }

  function play(on) {
    clearTimeout(S.timer);
    S.playing = on;
    playBtn.classList.toggle('on', on);
    playBtn.setAttribute('aria-label', on ? 'Pysäytä' : 'Toista');
    playBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    if (!on) return;
    const delay = (i) => {
      if (S.tab !== 'radar') return 520;
      const st = S.tl?.steps[i];
      return st?.kind === 'model' ? (st.res === 15 ? 320 : 480) : 230;
    };
    const tick = () => {
      if (!S.playing || !S.open) return;
      if (globalThis.document?.hidden) {
        S.timer = setTimeout(tick, 1000); // taustalla ei vaihdeta kehyksiä (ei piirtoa eikä hakuja)
        return;
      }
      const [lo, hi] = loopRange();
      let next = current();
      for (let tries = 0; tries <= hi - lo; tries++) {
        next = next + 1 > hi || next < lo ? lo : next + 1;
        if (ready(next)) break;
      }
      setStep(next);
      S.timer = setTimeout(tick, next === hi ? 1500 : delay(next));
    };
    S.timer = setTimeout(tick, current() === loopRange()[1] ? 900 : 650);
  }

  // ---------- Tila ja välilehdet ----------

  function status(text, retry = false) {
    S.statusErr = Boolean(text && retry);
    statusEl.hidden = !text;
    statusEl.innerHTML = text ? `<span>${esc(text)}</span>${retry ? '<button type="button" data-mv="retry">Yritä uudelleen</button>' : ''}` : '';
  }

  /** Lyhyt tilateksti (esim. "Lasketaan tutkaennustetta…"), joka ei peitä virheilmoitusta. */
  function hint(text) {
    if (S.statusErr) return;
    if ((statusEl.textContent || '') === text) return;
    statusEl.hidden = !text;
    statusEl.innerHTML = text ? `<span>${esc(text)}</span>` : '';
  }

  function chrome() {
    root.querySelectorAll('[data-mv="tab"]').forEach((b) => {
      const on = b.dataset.tab === S.tab;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
    root.classList.toggle('mv-radar', S.tab === 'radar');
    S.kind = '';
    renderSegs();
    updateKind();
  }

  function setTab(tab) {
    play(false);
    S.userPaused = false;
    S.tab = tab === 'cloud' ? 'cloud' : 'radar';
    chrome();
    timeEl.textContent = '';
    status('');
    const want = KM[S.tab];
    if (S.view && Math.abs(S.view.km - want) / want > 0.02 && !S.moved) {
      const p = place();
      S.view = makeView({ lon: p.lon, lat: p.lat, km: want, w: S.view.w, h: S.view.h });
      drawAll();
    } else drawWx();
    if (S.tab === 'radar') loadRadar();
    else loadGrid();
  }

  function loadRadar() {
    const seq = ++S.rseq;
    const now = nowMs();
    const [lon, lat] = unproject(S.view, S.view.w / 2, S.view.h / 2);
    const src = radarSource({ lon, lat, demo, fmiDown: S.fmiDown, canDecode: typeof createImageBitmap === 'function' });
    if (src !== S.src) {
      S.obs = [];
      S.box = null;
      resetNowcast('off');
      S.ncPrev = null;
    }
    ensureGrid();
    return src === 'fmi' ? loadFmi(seq, now) : loadRv(seq, now);
  }

  /** Keskitä: oma GPS-sijainti, jos se on tiedossa, muuten valittu paikka. */
  function recenter() {
    const p = S.gps || place();
    S.moved = Boolean(S.gps);
    S.view = makeView({ lon: p.lon, lat: p.lat, km: KM[S.tab], w: S.view.w, h: S.view.h });
    viewChanged();
  }

  // ---------- Oma sijainti (GPS) ----------

  async function geoState() {
    try {
      return (await globalThis.navigator.permissions.query({ name: 'geolocation' })).state;
    } catch {
      return 'unknown';
    }
  }

  /** Seuranta kartan auki ollessa vain, jos lupa on jo annettu tai paikka on GPS-paikka: kartan avaaminen ei kysy lupaa. */
  async function gpsAuto() {
    if (!globalThis.navigator?.geolocation || S.gpsWatch != null) return;
    const gpsPlace = getPlace()?.mode === 'gps';
    const st = await geoState();
    if (!S.open || st === 'denied' || (st !== 'granted' && !gpsPlace)) return;
    gpsStart();
  }

  function gpsStart() {
    const g = globalThis.navigator?.geolocation;
    if (!g || S.gpsWatch != null) return Boolean(g);
    S.gpsCalls++;
    S.gpsWatch = g.watchPosition(gpsFix, gpsError, { enableHighAccuracy: true, maximumAge: 15000, timeout: 30000 });
    return true;
  }

  function gpsStop() {
    if (S.gpsWatch != null) globalThis.navigator?.geolocation?.clearWatch(S.gpsWatch);
    S.gpsWatch = null;
  }

  function gpsFix(pos) {
    if (!S.open) return;
    const c = pos?.coords;
    if (!c || !Number.isFinite(c.latitude) || !Number.isFinite(c.longitude)) return;
    S.gps = { lat: c.latitude, lon: c.longitude, acc: Number.isFinite(c.accuracy) ? c.accuracy : 0 };
    if (S.gpsCenter) {
      S.gpsCenter = false;
      gpsNote('');
      S.moved = true;
      S.view = makeView({ lon: S.gps.lon, lat: S.gps.lat, km: Math.min(S.view.km, GPS_KM), w: S.view.w, h: S.view.h });
      viewChanged();
    } else drawMarks();
  }

  function gpsError(err) {
    const asked = S.gpsCenter;
    S.gpsCenter = false;
    if (err?.code === 1) {
      gpsStop(); // lupa evätty: ei kysytä uudelleen itsestään
      S.gps = null;
      drawMarks();
    }
    if (asked && S.open) {
      gpsNote(err?.code === 1 ? 'Sijainnin käyttö on estetty. Salli se selaimen asetuksista.' : 'Sijaintia ei saatu juuri nyt.');
      clearTimeout(gpsHintTimer);
      gpsHintTimer = setTimeout(() => gpsNote(''), 6000);
    }
  }
  let gpsHintTimer = 0;

  /** Sijaintiviesti pysyy näkyvissä, vaikka aikajanan toisto vaihtaa kuvaa (drawWx näyttää sen, kun muuta kerrottavaa ei ole). */
  function gpsNote(text) {
    S.gpsMsg = text;
    if (S.open) hint(text);
  }

  /** "Näytä sijaintini": kysyy luvan tarvittaessa (vain tästä painikkeesta) ja keskittää kartan sijaintiin. */
  function locateMe() {
    if (S.gps) {
      S.moved = true;
      S.view = makeView({ lon: S.gps.lon, lat: S.gps.lat, km: Math.min(S.view.km, GPS_KM), w: S.view.w, h: S.view.h });
      viewChanged();
      gpsStart();
      return;
    }
    if (!globalThis.navigator?.geolocation) {
      gpsNote('Tämä selain ei kerro sijaintia.');
      return;
    }
    S.gpsCenter = true;
    clearTimeout(gpsHintTimer);
    gpsNote('Haetaan sijaintia…');
    if (S.gpsWatch != null) gpsStop(); // uusi seuranta, jotta lupaa voi kysyä uudelleen
    gpsStart();
  }

  // Taustalla sijaintia ei seurata (akku); palataan seurantaan, kun sivu tulee taas näkyviin.
  globalThis.document?.addEventListener?.('visibilitychange', () => {
    if (document.hidden) {
      if (S.gpsWatch != null) {
        gpsStop();
        S.gpsResume = true;
      }
    } else if (S.gpsResume) {
      S.gpsResume = false;
      if (S.open) gpsStart();
    }
  });

  function viewChanged() {
    drawAll();
    if (S.tab === 'radar') {
      wantTiles();
      radarSoon();
    } else if (!gridCovers(S.grid, S.view)) loadGridSoon();
  }

  let gridTimer = 0;
  function loadGridSoon() {
    clearTimeout(gridTimer);
    gridTimer = setTimeout(() => loadGrid(true), 500);
  }

  // Siirron tai zoomauksen jälkeen: uudet tutkakuvat (jos alue ei enää riitä), ennuste uudelle alueelle ja ruudukko.
  let radarTimer = 0;
  function radarSoon() {
    clearTimeout(radarTimer);
    radarTimer = setTimeout(() => {
      if (!S.open || S.tab !== 'radar') return;
      const [lon, lat] = unproject(S.view, S.view.w / 2, S.view.h / 2);
      const src = radarSource({ lon, lat, demo, fmiDown: S.fmiDown, canDecode: typeof createImageBitmap === 'function' });
      if (src === 'fmi' && S.src === 'fmi' && boxFits(S.box, S.view)) {
        ensureGrid();
        return;
      }
      loadRadar();
    }, 600);
  }

  // ---------- Eleet ----------

  const pts = new Map();
  let g0 = null; // eleen alku: { view, m0, d0 }
  let lastTap = 0;
  const layers = [baseCv, wxCv, marks];

  function mid() {
    const a = [...pts.values()];
    const m = a.reduce((s, p) => [s[0] + p.x, s[1] + p.y], [0, 0]).map((v) => v / a.length);
    const d = a.length > 1 ? Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y) : 0;
    return { m, d };
  }

  function local(e) {
    const r = stage.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  function begin() {
    const { m, d } = mid();
    g0 = { view: S.view, m0: m, d0: d, f: 1, m1: m, moved: false };
  }

  function preview() {
    const { m0, m1, f } = g0;
    for (const el of layers) {
      el.style.transformOrigin = `${m0[0]}px ${m0[1]}px`;
      el.style.transform = `translate(${m1[0] - m0[0]}px, ${m1[1] - m0[1]}px) scale(${f})`;
    }
  }

  function commit() {
    for (const el of layers) el.style.transform = '';
    if (!g0?.moved) return;
    const { view, m0, m1, f } = g0;
    const z = zoomView(view, f, m0[0], m0[1]);
    S.view = panView(z, m1[0] - m0[0], m1[1] - m0[1]);
    S.moved = true;
    viewChanged();
  }

  stage.addEventListener('pointerdown', (e) => {
    stage.setPointerCapture?.(e.pointerId);
    pts.set(e.pointerId, local(e));
    if (pts.size <= 2) begin();
  });
  stage.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId) || !g0) return;
    pts.set(e.pointerId, local(e));
    const { m, d } = mid();
    g0.m1 = m;
    g0.f = pts.size > 1 && g0.d0 > 0 ? Math.max(0.2, Math.min(5, d / g0.d0)) : 1;
    if (Math.hypot(m[0] - g0.m0[0], m[1] - g0.m0[1]) > 4 || Math.abs(g0.f - 1) > 0.02) g0.moved = true;
    if (g0.moved) preview();
  });
  const up = (e) => {
    if (!pts.has(e.pointerId)) return;
    const wasMoved = g0?.moved;
    const p = pts.get(e.pointerId);
    commit();
    pts.delete(e.pointerId);
    if (pts.size) begin();
    else {
      g0 = null;
      if (!wasMoved && e.type === 'pointerup') {
        const now = Date.now();
        if (now - lastTap < 320) {
          S.view = zoomView(S.view, 2, p.x, p.y);
          S.moved = true;
          viewChanged();
          lastTap = 0;
        } else lastTap = now;
      }
    }
  };
  stage.addEventListener('pointerup', up);
  stage.addEventListener('pointercancel', up);
  stage.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const p = local(e);
      S.view = zoomView(S.view, Math.pow(1.0018, -e.deltaY), p.x, p.y);
      S.moved = true;
      viewChanged();
    },
    { passive: false },
  );

  // ---------- Ohjaimet ----------

  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-mv]');
    if (!b) return;
    const act = b.dataset.mv;
    if (act === 'close') close();
    else if (act === 'tab') setTab(b.dataset.tab);
    else if (act === 'zoom-in' || act === 'zoom-out') {
      S.view = zoomView(S.view, act === 'zoom-in' ? 1.6 : 1 / 1.6);
      S.moved = true;
      viewChanged();
    } else if (act === 'recenter') recenter();
    else if (act === 'locate') locateMe();
    else if (act === 'play') {
      S.userPaused = S.playing;
      play(!S.playing);
    } else if (act === 'retry') {
      status('');
      S.rvJson = null;
      S.fmiDown = false;
      S.obsAt = 0;
      for (const [url, im] of imgs) if (im.state === 'fail') imgs.delete(url);
      if (S.tab === 'radar') loadRadar();
      else loadGrid(true);
    }
  });
  range.addEventListener('input', () => {
    S.userPaused = true;
    play(false);
    setStep(Number(range.value));
  });
  root.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    } else if (e.key === 'Tab') {
      const items = [...root.querySelectorAll('button:not([disabled]), input:not([disabled]), a[href]')].filter((n) => n.offsetParent !== null);
      if (!items.length) return;
      const i = items.indexOf(document.activeElement);
      if (e.shiftKey && i <= 0) {
        e.preventDefault();
        items[items.length - 1].focus();
      } else if (!e.shiftKey && i === items.length - 1) {
        e.preventDefault();
        items[0].focus();
      }
    }
  });

  function onResize() {
    if (!S.open || !S.view) return;
    const [w, h] = sizeCanvases();
    S.view = resizeView(S.view, w, h);
    viewChanged();
  }
  globalThis.addEventListener?.('resize', onResize);

  // ---------- Avaus ja sulkeminen ----------

  function open(tab = 'radar') {
    S.lastFocus = document.activeElement;
    S.open = true;
    root.hidden = false;
    root.classList.toggle('demo', demo);
    document.body.classList.add('map-open');
    const [w, h] = sizeCanvases();
    const p = place();
    S.tab = tab === 'cloud' ? 'cloud' : 'radar';
    S.moved = false;
    S.userPaused = false;
    S.fmiDown = false;
    S.view = makeView({ lon: p.lon, lat: p.lat, km: KM[S.tab], w, h });
    chrome();
    drawAll();
    if (S.tab === 'radar') loadRadar();
    else loadGrid();
    gpsAuto();
    requestAnimationFrame(() => root.classList.add('open'));
    setTimeout(() => $('[data-mv="close"]')?.focus({ preventScroll: true }), 60);
  }

  function close() {
    if (!S.open) return;
    S.open = false;
    S.rseq++;
    S.gseq++;
    play(false);
    clearTimeout(radarTimer);
    clearTimeout(gridTimer);
    root.classList.remove('open');
    document.body.classList.remove('map-open');
    queue.length = 0;
    dropQueued(new Set());
    store.stop(); // kesken olevat karttatiilet perutaan
    gpsStop();
    S.gps = null;
    S.gpsCenter = false;
    S.gpsResume = false;
    S.gpsMsg = '';
    if (S.nc.state === 'run') S.nc.state = 'wait'; // kesken jäänyt ennuste lasketaan uudelleen seuraavalla avauksella
    setTimeout(() => {
      if (!S.open) root.hidden = true;
    }, 200);
    onClose();
    if (S.lastFocus?.isConnected) S.lastFocus.focus({ preventScroll: true });
  }

  return {
    open,
    close,
    get isOpen() {
      return S.open;
    },
    /** Testeille: tila ja näkymä. */
    debug: () => {
      const st = S.tl?.steps || [];
      const nc = S.nc.frames.filter(Boolean);
      return {
        tab: S.tab,
        src: S.src,
        steps: st.length,
        first: st[0]?.t ?? null,
        last: st[st.length - 1]?.t ?? null,
        segs: (S.tl?.segs || []).map((g) => `${g.kind}:${g.to - g.from + 1}`),
        idx: S.idx,
        kind: st[S.idx]?.kind || '',
        obs: S.obs.length,
        obsOk: S.src === 'rv' ? S.obs.length : S.obs.filter((o) => imgs.get(o.url)?.state === 'ok').length,
        nc: S.nc.ready || 0,
        ncState: S.nc.state,
        ncCover: nc.length ? Math.max(...nc.map((f) => f.cover)) : 0,
        ncMs: S.nc.ms,
        motion: S.nc.motion,
        fmiReq: S.fmiReq,
        frames: S.obs.length,
        hour: S.hour,
        hours: S.gridData ? Math.min(CLOUD_HOURS, S.gridData.times.length) : 0,
        modelHours: S.gridData?.times.length || 0,
        m15: S.gridData?.m15?.times.length || 0,
        km: S.view?.km,
        lat: S.view?.lat,
        lon: S.view?.lon,
        map: S.mapName,
        base: Boolean(S.maps[S.mapName]),
        tilesOk: [...tiles.values()].filter((e) => e.ok).length,
        grid: S.grid ? S.grid.rows * S.grid.cols : 0,
        playing: S.playing,
        ready: S.tab === 'radar' ? ready(S.idx) : true,
        z: S.view ? baseZoom(S.view) : 0,
        tiles: S.view ? visibleTiles().map((t) => `${t.z}/${t.x}/${t.y}`) : [],
        tilesOn: S.tilesOn,
        tilesDown: store.down,
        tileReq: store.stats.requested,
        tileOk: store.stats.ok,
        tileLoading: store.loading,
        tileAborted: store.stats.aborted,
        tileDark: S.tilesOn && dark() && tileFilterOk(),
        gps: S.gps ? { ...S.gps } : null,
        gpsWatch: S.gpsWatch != null,
        gpsCalls: S.gpsCalls,
      };
    },
    /** Testeille: tutkaennusteen kuvan i värit (peittävyydet ja erilaiset värit). */
    ncPixels: (i) => {
      const f = S.nc.frames[i];
      if (!f) return null;
      const d = f.canvas.getContext('2d').getImageData(0, 0, f.canvas.width, f.canvas.height).data;
      const colors = new Map();
      let opaque = 0;
      let partial = 0;
      for (let k = 0; k < d.length; k += 4) {
        if (d[k + 3] === 0) continue;
        if (d[k + 3] === 255) opaque++;
        else partial++;
        const key = `${d[k]},${d[k + 1]},${d[k + 2]}`;
        colors.set(key, (colors.get(key) || 0) + 1);
      }
      return { w: f.canvas.width, h: f.canvas.height, opaque, partial, colors: Object.fromEntries(colors) };
    },
    setStep,
    unproject: (x, y) => unproject(S.view, x, y),
    viewFrom,
  };
}
