import test from 'node:test';
import assert from 'node:assert/strict';
import { relPos, shortestStep, settleTarget, velocity, mod, cubeFit, faceCorners, PERSP } from '../js/cube.js';

// Riippumaton 3D-laskenta: CSS-muunnokset 4×4-matriiseina (sarakevektorit), perspektiivi ja jako w:llä.
const mul = (A, B) => A.map((row, i) => row.map((_, j) => row.reduce((acc, _x, k) => acc + A[i][k] * B[k][j], 0)));
const ident = () => [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
const tr = (x, y, z) => [[1, 0, 0, x], [0, 1, 0, y], [0, 0, 1, z], [0, 0, 0, 1]];
const sc = (s) => [[s, 0, 0, 0], [0, s, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
const rotY = (deg) => {
  const a = (deg * Math.PI) / 180;
  return [[Math.cos(a), 0, Math.sin(a), 0], [0, 1, 0, 0], [-Math.sin(a), 0, Math.cos(a), 0], [0, 0, 0, 1]];
};
const persp = (d) => [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, -1 / d, 1]];

/** Näkyvien kylkien kulmat näytön pikseleinä (vasen yläkulma 0,0) kuten selain ne piirtää: .pages-perspektiivi, .cube ja .face. */
function screenCorners(p, w, h, { s, ty }) {
  const P = PERSP * w;
  const ox = w / 2;
  const oy = h / 2 + ty; // perspective-origin: 50% calc(50% + ty)
  const view = mul(mul(tr(ox, oy, 0), persp(P)), tr(-ox, -oy, 0));
  // .cube: transform-origin keskellä
  const cubeM = mul(mul(tr(w / 2, h / 2, 0), [tr(0, ty, 0), sc(s), tr(0, 0, -w / 2), rotY(-p * 90)].reduce(mul, ident())), tr(-w / 2, -h / 2, 0));
  const pts = [];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(relPos(i, p)) >= 0.999) continue;
    const faceM = mul(mul(tr(w / 2, h / 2, 0), mul(rotY(i * 90), tr(0, 0, w / 2))), tr(-w / 2, -h / 2, 0));
    const M = mul(view, mul(cubeM, faceM));
    for (const [x, y] of [[0, 0], [w, 0], [w, h], [0, h]]) {
      const v = M.map((row) => row[0] * x + row[1] * y + row[3]);
      pts.push([v[0] / v[3], v[1] / v[3]]);
    }
  }
  return pts;
}

test('kuutio: kyljen paikka katsojaan nähden kiertää ympäri', () => {
  assert.equal(relPos(0, 0), 0);
  assert.equal(relPos(1, 0), 1); // Tunnit oikealla
  assert.equal(relPos(3, 0), -1); // Varmuus vasemmalla (kuutio jatkaa ympäri)
  assert.equal(relPos(2, 0), 2); // Viikko takana
  assert.equal(relPos(0, 3.5), 0.5); // Varmuudesta Kotiin kääntyessä Koti tulee oikealta
  assert.equal(relPos(3, 3.5), -0.5);
  assert.equal(mod(-1, 4), 3);
});

test('kuutio: pisteistä käännetään lyhintä reittiä', () => {
  assert.equal(shortestStep(0, 1), 1);
  assert.equal(shortestStep(3, 0), 1); // Varmuus -> Koti eteenpäin, ei kolmea kylkeä taaksepäin
  assert.equal(shortestStep(0, 3), -1);
  assert.equal(shortestStep(1, 1), 0);
  assert.equal(Math.abs(shortestStep(0, 2)), 2);
});

test('kuutio: irrotus asettuu pyyhkäisyn suuntaan tai lähimmälle kyljelle', () => {
  // Liikkeessä oleva pyyhkäisy vie seuraavalle, vaikka kääntö olisi alle puolen
  assert.equal(settleTarget(0.2, 0, 0.002), 1);
  assert.equal(settleTarget(-0.2, 0, -0.002), -1);
  // Hidas veto: kolmannes riittää, vähempi palaa takaisin
  assert.equal(settleTarget(0.4, 0, 0), 1);
  assert.equal(settleTarget(0.25, 0, 0), 0);
  assert.equal(settleTarget(1.8, 2, 0), 2); // pieni veto taaksepäin ei vaihda
  // Pyyhkäisy takaisin kohti alkua palauttaa
  assert.equal(settleTarget(0.6, 0, -0.002), 0);
  // Enintään yksi kylki yhdellä vedolla
  assert.equal(settleTarget(1.4, 0, 0.003), 1);
});

test('kuutio: nopeus lasketaan viimeisen 100 ms:n liikkeestä', () => {
  assert.equal(velocity([]), 0);
  assert.equal(velocity([[0, 0], [50, 0.1], [100, 0.2]]), 0.002);
  // Vanhat näytteet eivät laimenna irrotushetken nopeutta
  assert.equal(velocity([[0, 0], [400, 0], [450, 0.05], [500, 0.1]]), 0.001);
});

test('kuutio: kääntyvän kuution kuva pysyy näytön sisällä (8 px marginaali kesken käännön), levossa koko näyttö', () => {
  for (const [w, h, top, bottom] of [[412, 915, 0, 0], [360, 800, 0, 0], [412, 915, 24, 48], [600, 900, 0, 0], [800, 600, 0, 0]]) {
    for (const base of [0, 1, 3, -1]) {
      let prev = null;
      for (let k = 0; k <= 200; k++) {
        const p = base + k / 200;
        const fit = cubeFit(p, { w, h, top, bottom });
        const pts = screenCorners(p, w, h, fit);
        const d = Math.min(k, 200 - k) / 200;
        const m = d >= 0.12 ? 8 : 0;
        const t = d >= 0.12 ? top : 0;
        const b = d >= 0.12 ? bottom : 0;
        for (const [x, y] of pts) {
          assert.ok(x >= m - 1e-6 && x <= w - m + 1e-6, `x ${x.toFixed(1)} ulkona (${w}×${h}, p ${p})`);
          assert.ok(y >= t + m - 1e-6 && y <= h - b - m + 1e-6, `y ${y.toFixed(1)} ulkona (${w}×${h}, p ${p})`);
        }
        if (k === 0 || k === 200) {
          assert.equal(fit.s, 1);
          assert.equal(fit.ty, 0);
        }
        if (k === 100) assert.ok(fit.s >= 0.75 && fit.s <= 0.86, `keskellä kääntöä s ${fit.s}`);
        // Jatkuva: pieni asennon muutos ei hyppäytä kokoa
        if (prev) assert.ok(Math.abs(fit.s - prev.s) < 0.02 && Math.abs(fit.ty - prev.ty) < 2, `hyppy p ${p}: ${prev.s} -> ${fit.s}`);
        prev = fit;
      }
    }
  }
});

test('kuutio: kulmien laskenta vastaa CSS-muunnosta', () => {
  const [w, h, p] = [412, 915, 0.37];
  const css = screenCorners(p, w, h, { s: 1, ty: 0 });
  const own = [0, 1].flatMap((i) => faceCorners(i, p, w, h).map(([x, y]) => [x + w / 2, y + h / 2]));
  own.forEach(([x, y], j) => {
    assert.ok(Math.abs(x - css[j][0]) < 1e-6 && Math.abs(y - css[j][1]) < 1e-6, `kulma ${j}`);
  });
});
