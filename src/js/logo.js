// logo.js: SääÄlyn merkki (aurinkopallo ja punottu kromirata) ja sen värit auringon korkeuden mukaan.
// Sama merkki on aloitusnäytön kuvake (päivän värit, tools/make-icons.py), selaimen välilehden kuvake ja sovelluksen sisäinen logo.
// Aloitusnäytön kuvaketta selain ei päivitä asennuksen jälkeen, joten vain välilehden ja sovelluksen sisäinen logo elävät auringon mukana.

import { mixLch } from './sky.js';

const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const toHex = (c) => '#' + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');

/** Vuorokaudenaikojen värit: tausta (3), aurinko (3), hehku ja kromirata (4). Samat sävyt kuin taivaan väreissä (sky.js PAL). */
export const LOGO_PAL = {
  aamu: { bg: ['#ffe2c4', '#ffb7c9', '#b9d8ff'], sun: ['#fffbe6', '#ffd27a', '#ff9f6a'], glow: '#ffcf8a', rib: ['#ffffff', '#ffd9ec', '#b9b4ff', '#7f8cf0'] },
  paiva: { bg: ['#ffd2b8', '#d9c2ff', '#a9d8ff'], sun: ['#fffdf0', '#ffe08a', '#ffb14d'], glow: '#ffe3a0', rib: ['#ffffff', '#e6dcff', '#a9b8ff', '#6e7fe8'] },
  ilta: { bg: ['#f0a9c8', '#a99be8', '#6f8fe0'], sun: ['#ffe9f0', '#ffa8b8', '#f2708f'], glow: '#ff9fb8', rib: ['#ffffff', '#f3d2f0', '#a7a2f0', '#5f63c8'] },
  yo: { bg: ['#3a2a8a', '#2a2470', '#173a8f'], sun: ['#ffffff', '#e2dcff', '#a99dff'], glow: '#8f7dff', rib: ['#f4f0ff', '#c9b8ff', '#7a6ee6', '#3f3aa8'] },
};

function mixPal(a, b, t) {
  const m = (x, y) => toHex(mixLch(hex(x), hex(y), t));
  return { bg: a.bg.map((c, i) => m(c, b.bg[i])), sun: a.sun.map((c, i) => m(c, b.sun[i])), glow: m(a.glow, b.glow), rib: a.rib.map((c, i) => m(c, b.rib[i])) };
}

/**
 * Logon värit auringon korkeudesta (astetta) samoilla rajoilla kuin taivaan värikentät (sky.js blobsFor):
 * yö alle −8°, hämärä −8…−4° (aamu tai ilta sen mukaan, nouseeko aurinko), siirtymä päivään −4…14°, päivä yli 14°.
 */
export function logoPalette(alt, morning) {
  const dusk = morning ? LOGO_PAL.aamu : LOGO_PAL.ilta;
  if (!Number.isFinite(alt)) return LOGO_PAL.paiva;
  if (alt <= -8) return LOGO_PAL.yo;
  if (alt < -4) return mixPal(LOGO_PAL.yo, dusk, (alt + 8) / 4);
  if (alt < 14) return mixPal(dusk, LOGO_PAL.paiva, (alt + 4) / 18);
  return LOGO_PAL.paiva;
}

const S = 'M404 196 C 344 300, 146 222, 128 318 C 112 402, 304 362, 362 428';
const S2 = 'M410 228 C 330 322, 168 246, 150 330 C 136 392, 286 360, 330 418';

/**
 * Merkki SVG:nä (viewBox 512). rounded: pyöristetyt kulmat (kuvake), false = täysi neliö (maskable-kuvakkeen pohja).
 * id: gradienttien tunnisteiden etuliite; saman sivun useilla logoilla oltava eri id.
 */
export function logoSvg(p = LOGO_PAL.paiva, { rounded = true, id = 'sl', size = null, label = 'SääÄly' } = {}) {
  const dims = size ? ` width="${size}" height="${size}"` : '';
  const a11y = label ? ` role="img" aria-label="${label}"` : ' aria-hidden="true"';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"${dims}${a11y}><defs>` +
    `<linearGradient id="${id}b" x1="0" y1="0" x2="0.35" y2="1"><stop offset="0" stop-color="${p.bg[0]}"/><stop offset="0.55" stop-color="${p.bg[1]}"/><stop offset="1" stop-color="${p.bg[2]}"/></linearGradient>` +
    `<radialGradient id="${id}s" cx="0.38" cy="0.34" r="0.7"><stop offset="0" stop-color="${p.sun[0]}"/><stop offset="0.55" stop-color="${p.sun[1]}"/><stop offset="1" stop-color="${p.sun[2]}"/></radialGradient>` +
    `<radialGradient id="${id}g" cx="0.5" cy="0.5" r="0.5"><stop offset="0" stop-color="${p.glow}" stop-opacity="0.75"/><stop offset="1" stop-color="${p.glow}" stop-opacity="0"/></radialGradient>` +
    `<linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.rib[0]}"/><stop offset="0.35" stop-color="${p.rib[1]}"/><stop offset="0.7" stop-color="${p.rib[2]}"/><stop offset="1" stop-color="${p.rib[3]}"/></linearGradient>` +
    `<linearGradient id="${id}h" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="0.5" stop-color="#fff" stop-opacity="0.95"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>` +
    `</defs><rect width="512" height="512" rx="${rounded ? 116 : 0}" fill="url(#${id}b)"/>` +
    `<circle cx="300" cy="196" r="160" fill="url(#${id}g)"/><circle cx="300" cy="196" r="100" fill="url(#${id}s)"/>` +
    `<ellipse cx="268" cy="156" rx="34" ry="20" fill="#fff" opacity="0.55" transform="rotate(-30 268 156)"/>` +
    `<path d="${S}" fill="none" stroke="${p.rib[3]}" stroke-opacity="0.32" stroke-width="72" stroke-linecap="round" transform="translate(8 16)"/>` +
    `<path d="${S}" fill="none" stroke="url(#${id}r)" stroke-width="62" stroke-linecap="round"/>` +
    `<path d="${S}" fill="none" stroke="${p.rib[3]}" stroke-opacity="0.55" stroke-width="4" stroke-linecap="round" transform="translate(0 20)"/>` +
    `<path d="${S2}" fill="none" stroke="${p.rib[1]}" stroke-width="9" stroke-linecap="round" opacity="0.95"/>` +
    `<path d="${S}" fill="none" stroke="url(#${id}h)" stroke-width="9" stroke-linecap="round" transform="translate(-4 -14)" opacity="0.95"/></svg>`;
}

/** Selaimen välilehden kuvake data-osoitteena (CSP sallii img-src data:). */
export function logoDataUrl(p) {
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(logoSvg(p, { id: 'f', label: '' }));
}
