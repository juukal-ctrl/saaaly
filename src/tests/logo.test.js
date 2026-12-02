// Logo (js/logo.js): värit auringon korkeuden mukaan samoilla rajoilla kuin taivas, ja SVG, jota voi käyttää monta kertaa samalla sivulla.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { logoPalette, logoSvg, logoDataUrl, LOGO_PAL } from '../js/logo.js';

test('logon värit: yö, hämärä (aamu tai ilta), päivä; puuttuva korkeus = päivä', () => {
  assert.equal(logoPalette(-20, true), LOGO_PAL.yo);
  assert.equal(logoPalette(30, false), LOGO_PAL.paiva);
  assert.equal(logoPalette(NaN, true), LOGO_PAL.paiva);
  assert.deepEqual(logoPalette(-4, true), { ...LOGO_PAL.aamu, bg: logoPalette(-4, true).bg }); // hämärän rajalla aamun värit
  assert.equal(logoPalette(-4, true).bg[0], LOGO_PAL.aamu.bg[0]);
  assert.equal(logoPalette(-4, false).bg[0], LOGO_PAL.ilta.bg[0]);
  assert.notEqual(logoPalette(2, true).bg[0], logoPalette(2, false).bg[0], 'aamu ja ilta eroavat');
});

test('logon värit liukuvat tasaisesti: ei hyppyjä rajoilla', () => {
  const ch = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  for (const morning of [true, false]) {
    let prev = null;
    for (let a = -12; a <= 18; a += 0.5) {
      const c = ch(logoPalette(a, morning).bg[1]);
      // Hämärä vaihtuu 4 asteessa (kuten taivas), joten puolen asteen askel saa muuttaa sävyä selvästi, mutta ei hypätä (yö→päivä on noin 200)
      if (prev) assert.ok(Math.max(...c.map((v, i) => Math.abs(v - prev[i]))) <= 40, `hyppy ${a}° (${morning ? 'aamu' : 'ilta'})`);
      prev = c;
    }
  }
});

test('logo-SVG: omat gradienttitunnisteet, saavutettava nimi tai piilotus, kelvollinen data-osoite', () => {
  const a = logoSvg(LOGO_PAL.paiva, { id: 'a' });
  const b = logoSvg(LOGO_PAL.yo, { id: 'b', label: '' });
  assert.match(a, /role="img" aria-label="SääÄly"/);
  assert.match(b, /aria-hidden="true"/);
  for (const ref of a.match(/url\(#(\w+)\)/g)) assert.ok(a.includes(`id="${ref.slice(5, -1)}"`), ref);
  assert.ok(!/id="a/.test(b), 'kaksi logoa samalla sivulla eivät jaa tunnisteita');
  const url = logoDataUrl(LOGO_PAL.ilta);
  assert.match(url, /^data:image\/svg\+xml;charset=utf-8,%3Csvg/);
  assert.ok(decodeURIComponent(url.split(',')[1]).includes(LOGO_PAL.ilta.bg[0]));
});

test('aloitusnäytön kuvake on logon päivän versio (tools/make-icons.py)', () => {
  const svg = readFileSync(new URL('../icons/icon.svg', import.meta.url), 'utf8').trim();
  assert.equal(svg, logoSvg(LOGO_PAL.paiva, { id: 'i' }), 'aja: python3 tools/make-icons.py');
});
