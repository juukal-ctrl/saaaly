import test from 'node:test';
import assert from 'node:assert/strict';
import { backdropPalette, backdropLayers, parallaxShift, moonShape, fbmTile, insetPolygon, frameGap } from '../js/backdrop.js';
import { cubeOutline } from '../js/cube.js';

const lum = (c) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

test('taustataivas: väri auringon korkeuden mukaan (yö, sininen hetki, kultainen tunti, päivä)', () => {
  const night = backdropPalette(-30);
  const blue = backdropPalette(-7);
  const golden = backdropPalette(1);
  const day = backdropPalette(35);
  assert.equal(night.night, 1);
  assert.equal(day.night, 0);
  // Kirkkaus kasvaa yöstä päivään
  assert.ok(lum(night.mid) < lum(blue.mid) && lum(blue.mid) < lum(golden.mid) && lum(golden.mid) < lum(day.mid));
  // Päivällä lakipiste on sininen, ei pastellia
  assert.ok(day.top[2] > day.top[0] * 1.5, 'päivän taivas sininen');
  // Kultaisella tunnilla horisontti on lämmin (punainen yli sinisen)
  assert.ok(golden.low[0] > golden.low[2], 'horisontti lämmin auringonlaskussa');
  // Yö on tumma sininen
  assert.ok(night.top[2] >= night.top[0] && lum(night.top) < 10);
  // Jatkuva: pieni korkeuden muutos ei hyppää
  for (let a = -25; a < 45; a += 0.5) {
    const d = Math.abs(lum(backdropPalette(a).mid) - lum(backdropPalette(a + 0.5).mid));
    assert.ok(d < 8, `hyppy ${a}°: ${d}`);
  }
  assert.deepEqual(backdropPalette(NaN), backdropPalette(20));
});

test('taustataivas: kerrokset säätilasta', () => {
  const clear = backdropLayers({ alt: 30, cloud: 0.05, precip: 0, wind: 3, windDir: 270 });
  assert.equal(clear.rain.far, 0);
  assert.equal(clear.snow.far, 0);
  assert.ok(clear.sun > 0.9, 'aurinko näkyy selkeällä');
  assert.equal(clear.stars, 0, 'päivällä ei tähtiä');
  assert.equal(clear.clouds.length, 3);
  // Länsituuli: pilvet liikkuvat oikealle, lähikerros nopeimmin
  assert.ok(clear.clouds.every((c) => c.speed > 0));
  assert.ok(clear.clouds[0].speed < clear.clouds[1].speed && clear.clouds[1].speed < clear.clouds[2].speed);
  assert.ok(backdropLayers({ alt: 30, wind: 5, windDir: 90 }).clouds[0].speed < 0, 'itätuuli vasemmalle');

  const rain = backdropLayers({ alt: 10, cloud: 1, precip: 2, snow: 0, wind: 8, windDir: 225 });
  assert.ok(rain.rain.far > 100 && rain.rain.near > 0 && rain.rain.near < rain.rain.far, 'sade kahdessa syvyydessä');
  assert.equal(rain.snow.far, 0);
  assert.ok(rain.gloom > clear.gloom);
  assert.ok(rain.sun < 0.5, 'pilvisellä aurinko himmeä');
  assert.ok(rain.clouds[0].cover > 0.9);

  const snow = backdropLayers({ alt: 2, cloud: 1, precip: 1, snow: 1 });
  assert.equal(snow.rain.far, 0);
  assert.ok(snow.snow.far > 50 && snow.snow.near > 0);

  const night = backdropLayers({ alt: -30, cloud: 0, moonAlt: 30, moonPhase: 0.5 });
  assert.ok(night.stars > 0.9, 'selkeänä yönä tähdet');
  assert.ok(night.moon > 0.9, 'kuu taivaalla');
  assert.equal(night.sun, 0);
  assert.equal(backdropLayers({ alt: -30, cloud: 0, moonAlt: -20 }).moon, 0, 'kuu laskenut');
  assert.ok(backdropLayers({ alt: -30, cloud: 1 }).stars < 0.05, 'pilvisenä yönä ei tähtiä');

  assert.equal(backdropLayers({ alt: 10, cloud: 1, precip: 3, thunder: 1 }).thunder, 1);
  assert.equal(backdropLayers({ alt: 10, cloud: 1, precip: 3, thunder: 0 }).thunder, 0);
  assert.ok(backdropLayers({ alt: 10, fog: 0.85 }).fog > 0.8);
  // Puuttuva tila ei kaada
  assert.ok(backdropLayers().clouds.length === 3);
});

test('taustataivas: parallaksi, kaukainen kerros liikkuu vähemmän kuin lähikerros', () => {
  assert.equal(parallaxShift(0, 412, 1), -0);
  const far = parallaxShift(0.5, 412, 0);
  const mid = parallaxShift(0.5, 412, 0.5);
  const near = parallaxShift(0.5, 412, 1);
  assert.ok(far < 0 && mid < far && near < mid, 'kääntö oikealle siirtää taivasta vasemmalle, lähikerrosta eniten');
  assert.ok(Math.abs(near) < 412, 'siirto alle ruudun leveyden sivua kohti');
  assert.equal(parallaxShift(-1, 412, 0.5), -parallaxShift(1, 412, 0.5));
});

test('taustataivas: kuun vaihe', () => {
  assert.ok(moonShape(0).lit < 0.01);
  assert.ok(moonShape(0.5).lit > 0.99);
  assert.ok(Math.abs(moonShape(0.25).lit - 0.5) < 1e-9);
  assert.equal(moonShape(0.2).right, true, 'kasvava kuu valaistu oikealta');
  assert.equal(moonShape(0.8).right, false);
  assert.ok(moonShape(0.1).k > 0 && moonShape(0.4).k < 0, 'sirppi ja täysikuun puoleinen');
});

test('taustataivas: pilvikohina on saumaton ja välillä 0–1', () => {
  const w = 64;
  const h = 32;
  const n = fbmTile(w, h, 3, 4, 16);
  let min = 1;
  let max = 0;
  for (const v of n) {
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  assert.ok(min >= 0 && max <= 1 && max - min > 0.2);
  // Reunat jatkuvat: oikean reunan ja vasemman reunan ero on samaa luokkaa kuin naapuripikselien ero
  let edge = 0;
  let inner = 0;
  for (let y = 0; y < h; y++) {
    edge = Math.max(edge, Math.abs(n[y * w + w - 1] - n[y * w]));
    inner = Math.max(inner, Math.abs(n[y * w + 1] - n[y * w]));
  }
  assert.ok(edge < inner * 2 + 0.02, `sauma ${edge} vs ${inner}`);
  assert.deepEqual(fbmTile(16, 8, 5), fbmTile(16, 8, 5), 'sama siemen, sama kohina');
});

test('taustataivas: piirtoalue kuution ulkopuolella, aukko kutistettu', () => {
  assert.equal(insetPolygon(null, 10), null);
  const sq = [[0, 0], [100, 0], [100, 100], [0, 100]];
  const ins = insetPolygon(sq, 10);
  assert.ok(ins.every(([x, y]) => x > 0 && x < 100 && y > 0 && y < 100));
  assert.equal(insetPolygon([[0, 0], [4, 0], [4, 4]], 10), null);
  const out = cubeOutline(0.4, { w: 412, h: 915 });
  assert.ok(out.length >= 4 && out.length <= 8);
  assert.ok(out.every(([x, y]) => x >= 8 && x <= 404 && y >= 8 && y <= 907));
  assert.equal(cubeOutline(1, { w: 412, h: 915 }).length, 4, 'levossa yksi kylki');
});

test('taustataivas: hidas laite piirtää taustan harvemmin', () => {
  assert.equal(frameGap(16.7), 33);
  assert.equal(frameGap(40), 66);
});
