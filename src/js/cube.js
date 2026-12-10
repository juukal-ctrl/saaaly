// cube.js: neljä sivua näytön kokoisen kuution kylkinä. Sormi kääntää kuutiota, irrotus kääntää lähimmälle kyljelle
// (nopea pyyhkäisy seuraavalle), ja kuutio jatkaa ympäri: Varmuudesta eteenpäin tulee Koti.
// Levossa kuutio on litteä: vain näkyvä kylki on esillä ilman 3D-muunnoksia (terävä teksti, kevyt piirto, muut kyljet inert).
// Pystyvieritys jää selaimelle (touch-action: pan-y), joten sivujen oma vieritys ja vedä-päivittääksesi toimivat kuten ennenkin.

export const FACES = 4;
export const mod = (n, m) => ((n % m) + m) % m;

/** Kyljen i paikka katsojaan nähden, kun kuution asento on p (sivuina): 0 edessä, ±1 sivulla, ±2 takana. */
export function relPos(i, p, n = FACES) {
  let r = mod(i - p, n);
  if (r > n / 2) r -= n;
  return r;
}

/** Lyhin kääntö sivulta a sivulle b (kylkinä, -1, 0, 1 tai 2). */
export function shortestStep(a, b, n = FACES) {
  let d = mod(b - a, n);
  if (d > n / 2) d -= n;
  return d;
}

// Kääntyvä kuutio leijuu sovelluksen alueella: kääntöä varten kuutio pienennetään niin, että jokaisen näkyvän kyljen
// perspektiivikuva pysyy näytön sisällä (puhelimen palkkien välissä) ja sen ympärillä näkyy taivas (js/backdrop.js).

/** Perspektiivin etäisyys kuution leveyksinä (sama kuin app.css: .pages perspective). */
export const PERSP = 2.4;
const FIT_MARGIN = 8; // px vähintään näytön reunasta kesken käännön
const FIT_RAMP = 0.12; // marginaali ja reunavaraukset kasvavat täyteen tämän kääntöosuuden aikana (levossa kylki on koko näyttö)
const FIT_DEPTH = 0.2; // kuution pienennys keskellä kääntöä (1 → 0,8), vaikka se mahtuisi isompanakin: ympärille jää tilaa

const smooth01 = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));

/**
 * Kyljen i kulmat näytöllä (px, origo kuution keskellä, y alas), kun kuution asento on p ja kuutio on w × h.
 * Sama muunnos kuin CSS:ssä: kylki rotateY(i·90°) translateZ(w/2), kuutio translateZ(−w/2) rotateY(−p·90°), perspektiivi persp.
 */
export function faceCorners(i, p, w, h, persp = PERSP * w) {
  const a = ((i - p) * Math.PI) / 2;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  const out = [];
  for (const [x, y] of [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]]) {
    const z = -x * sn + (w / 2) * c - w / 2;
    const k = persp / (persp - z);
    out.push([(x * c + (w / 2) * sn) * k, y * k]);
  }
  return out;
}

/**
 * Kääntyvän kuution pienennys s ja pystysiirto ty (px) asennossa p: kuution kuva (näkyvät kyljet) pysyy alueella
 * [m, w − m] × [top + m, h − bottom − m], kun m = 8 px. top ja bottom: järjestelmäpalkkien varaukset, jos Chrome piirtää
 * reunasta reunaan. Levossa (p kokonaisluku) s = 1 ja ty = 0, ja arvot muuttuvat jatkuvasti asennon mukana, joten
 * sormen veto ja asettuminen eivät nytkähdä. Pienennys tehdään perspektiivikuvalle (scale ennen perspektiiviä).
 */
export function cubeFit(p, { w, h, top = 0, bottom = 0, margin = FIT_MARGIN, depth = FIT_DEPTH, persp = PERSP * w } = {}) {
  const f = mod(p, 1);
  const d = Math.min(f, 1 - f);
  if (!(w > 0 && h > 0) || d < 1e-6) return { s: 1, ty: 0 };
  const r = smooth01(d / FIT_RAMP);
  const m = margin * r;
  const lo = -h / 2 + (top * r) + m;
  const hi = h / 2 - (bottom * r) - m;
  const i0 = Math.floor(p);
  let ex = 0;
  let y0 = 0;
  let y1 = 0;
  for (const i of [i0, i0 + 1]) {
    for (const [x, y] of faceCorners(i, p, w, h, persp)) {
      ex = Math.max(ex, Math.abs(x));
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    }
  }
  const s = Math.min(1, 1 - depth * Math.sin(Math.PI * f), (w / 2 - m) / ex, (hi - lo) / (y1 - y0));
  // Kuva on pystysuunnassa symmetrinen, joten keskitys varausten väliin: siirto (top − bottom) / 2.
  return { s, ty: (hi + lo) / 2 - (s * (y1 + y0)) / 2 };
}

/**
 * Kääntyvän kuution ääriviiva näytöllä (px, kuution alueen vasemmasta yläkulmasta): näkyvien kylkien kulmien kupera kuori
 * pienennyksen ja siirron jälkeen. Taustataivas piirretään vain tämän ulkopuolelle.
 */
export function cubeOutline(p, { w, h, top = 0, bottom = 0 } = {}) {
  const { s, ty } = cubeFit(p, { w, h, top, bottom });
  const pts = [];
  const i0 = Math.floor(p);
  for (const i of [i0, i0 + 1]) {
    if (Math.abs(relPos(i, p)) >= 0.999) continue;
    for (const [x, y] of faceCorners(i, p, w, h)) pts.push([w / 2 + s * x, h / 2 + ty + s * y]);
  }
  // Kupera kuori (monotone chain)
  pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list) => {
    const out = [];
    for (const q of list) {
      while (out.length >= 2 && cross(out[out.length - 2], out[out.length - 1], q) <= 0) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  return [...half(pts), ...half([...pts].reverse())];
}

const FLICK = 0.0005; // sivua millisekunnissa (412 px:n ruudulla noin 0,2 px/ms)
const NUDGE = 0.33; // hidas veto riittää, kun kuutio on kääntynyt kolmanneksen

/** Mihin kuutio asettuu irrotettaessa: liikkeessä oleva pyyhkäisy vie sen suuntaan, hidas veto kolmanneksen jälkeen. Enintään yksi kylki aloituksesta. */
export function settleTarget(p, from, v) {
  let t;
  if (v > FLICK) t = Math.floor(p + 1e-6) + 1;
  else if (v < -FLICK) t = Math.ceil(p - 1e-6) - 1;
  else t = from + (p - from > NUDGE ? 1 : p - from < -NUDGE ? -1 : 0);
  return Math.max(from - 1, Math.min(from + 1, t));
}

/** Nopeus (sivua/ms) viimeisen 100 ms:n näytteistä [aika, asento]. */
export function velocity(samples) {
  if (samples.length < 2) return 0;
  const last = samples[samples.length - 1];
  let first = samples[0];
  for (const s of samples) if (last[0] - s[0] <= 100) {
    first = s;
    break;
  }
  const dt = last[0] - first[0];
  return dt > 0 ? (last[1] - first[1]) / dt : 0;
}

/**
 * root: kuution ikkuna (#pages), jonka sisällä .cube ja sen sisällä kyljet (.face).
 * onSettle(i) kutsutaan, kun kuutio on levossa uudella tai samalla kyljellä; onStart, kun kääntö alkaa.
 * ignore: valitsin alueille, joiden vaakaveto kuuluu niille itselleen (tuntinauha, sääkaavio).
 */
export function createCube(root, { onSettle = () => {}, onStart = () => {}, onTurn = () => {}, onEnter = () => {}, onFrame = () => {}, onRest = () => {}, reduceMotion = false, ignore = '' } = {}) {
  const cube = root.querySelector('.cube');
  const faces = [...cube.children];
  const n = faces.length;
  let p = 0; // jatkuva asento sivuina
  let page = 0; // levossa näkyvä kylki
  let half = 0;
  let anim = 0;
  let drag = null;
  let suppressClick = false;
  let near = 0; // lähin kylki käännön aikana (pisteet seuraavat sitä)
  let height = 0;
  let insets = { top: 0, bottom: 0 };
  let originY = NaN;
  const vis = faces.map(() => null);

  // Järjestelmäpalkkien varaukset (reunasta reunaan piirrettäessä): kuutio ei käänny niiden alle.
  const probe = document.createElement('div');
  probe.setAttribute('aria-hidden', 'true');
  probe.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-top:var(--sat, env(safe-area-inset-top));padding-bottom:var(--sab, env(safe-area-inset-bottom))';
  root.append(probe);

  function layout() {
    half = (root.clientWidth || innerWidth) / 2;
    height = root.clientHeight || innerHeight;
    try {
      const cs = getComputedStyle(probe);
      insets = { top: parseFloat(cs.paddingTop) || 0, bottom: parseFloat(cs.paddingBottom) || 0 };
    } catch {
      insets = { top: 0, bottom: 0 };
    }
    root.style.setProperty('--cube-w', `${half * 2}px`);
    if (!root.classList.contains('cube-rest')) {
      faces.forEach((f, i) => (f.style.transform = `rotateY(${i * 90}deg) translateZ(${half}px)`));
      render();
    }
  }

  let box = { left: 0, top: 0 };
  function measureBox() {
    const r = root.getBoundingClientRect();
    box = { left: r.left, top: r.top };
  }

  function setVis(i, on) {
    if (vis[i] === on) return;
    vis[i] = on;
    faces[i].style.visibility = on ? 'visible' : 'hidden';
  }

  function render() {
    const { s, ty } = cubeFit(p, { w: half * 2, h: height, top: insets.top, bottom: insets.bottom });
    // Pystysiirto tehdään myös perspektiivin keskipisteelle, jolloin se on kuvassa pelkkä siirto.
    const oy = Math.round(ty * 10) / 10;
    if (oy !== originY) root.style.perspectiveOrigin = `50% calc(50% + ${(originY = oy)}px)`;
    cube.style.transform = `translateY(${oy}px) scale(${s.toFixed(4)}) translateZ(${-half}px) rotateY(${(-p * 90).toFixed(3)}deg)`;
    const shown = [];
    faces.forEach((f, i) => {
      const r = Math.abs(relPos(i, p, n));
      setVis(i, r < 0.999);
      if (r < 0.999) shown.push(i);
      f.style.setProperty('--turn', Math.min(1, r).toFixed(3));
    });
    onFrame(shown, p);
    const k = mod(Math.round(p), n);
    if (k !== near) onTurn((near = k));
  }

  function enter3d() {
    if (!root.classList.contains('cube-rest')) return;
    onEnter(p);
    root.classList.remove('cube-rest');
    measureBox();
    faces.forEach((f, i) => (f.style.transform = `rotateY(${i * 90}deg) translateZ(${half}px)`));
    render();
  }

  function rest() {
    if (!root.classList.contains('cube-rest')) onRest();
    root.classList.add('cube-rest');
    cube.style.transform = '';
    root.style.perspectiveOrigin = '';
    originY = NaN;
    faces.forEach((f, i) => {
      const on = i === page;
      f.style.transform = '';
      f.style.removeProperty('--turn');
      vis[i] = null;
      f.style.visibility = on ? '' : 'hidden';
      f.inert = !on;
      if (on) f.removeAttribute('aria-hidden');
      else f.setAttribute('aria-hidden', 'true');
    });
  }

  function finish() {
    anim = 0;
    const prev = page;
    page = mod(Math.round(p), n);
    p = page;
    near = page;
    rest();
    // Ilman liikettä kylki vaihtuu häivyttäen, jotta vaihdon huomaa.
    if (reduceMotion && prev !== page) faces[page].animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 160, easing: 'ease-out' });
    onSettle(page);
  }

  function animateTo(target, v = 0) {
    cancelAnimationFrame(anim);
    const from = p;
    const dist = target - from;
    if (reduceMotion || Math.abs(dist) < 0.002) {
      p = target;
      finish();
      return;
    }
    enter3d();
    const dur = Math.max(240, Math.min(560, (Math.abs(dist) / Math.max(Math.abs(v), 0.0012)) * 1.6));
    const t0 = performance.now();
    const step = (t) => {
      const k = Math.min(1, (t - t0) / dur);
      p = from + dist * (1 - Math.pow(1 - k, 3));
      render();
      if (k < 1) anim = requestAnimationFrame(step);
      else {
        p = target;
        finish();
      }
    };
    anim = requestAnimationFrame(step);
  }

  /** Kääntää kyljelle i lyhintä reittiä (animate false: heti). */
  function go(i, { animate = true } = {}) {
    if (drag) return;
    const resting = root.classList.contains('cube-rest');
    const base = resting ? page : Math.round(p);
    const d = shortestStep(mod(base, n), mod(i, n), n);
    if (resting && !d) return;
    if (!animate) {
      cancelAnimationFrame(anim);
      p = base + d;
      finish();
      return;
    }
    animateTo(base + d);
  }

  root.addEventListener('pointerdown', (e) => {
    suppressClick = false;
    if (drag || (e.pointerType === 'mouse' && e.button !== 0) || !e.isPrimary) return;
    if (ignore && e.target.closest?.(ignore)) return;
    drag = { id: e.pointerId, x0: e.clientX, y0: e.clientY, lock: null, base: p, from: Math.round(p), samples: [] };
  });

  root.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dx = e.clientX - drag.x0;
    const dy = e.clientY - drag.y0;
    if (!drag.lock) {
      if (Math.hypot(dx, dy) < 8) return;
      drag.lock = Math.abs(dx) > Math.abs(dy) * 1.15 ? 'x' : 'y';
      if (drag.lock === 'y') {
        drag = null;
        return;
      }
      cancelAnimationFrame(anim);
      anim = 0;
      drag.base = p;
      drag.from = Math.round(p);
      drag.x0 = e.clientX;
      try {
        root.setPointerCapture(e.pointerId);
      } catch {
        /* ei väliä */
      }
      if (!reduceMotion) enter3d();
      onStart();
    }
    const w = half * 2 || 1;
    const np = Math.max(drag.from - 1, Math.min(drag.from + 1, drag.base - (e.clientX - drag.x0) / w));
    drag.samples.push([e.timeStamp, np]);
    if (drag.samples.length > 12) drag.samples.shift();
    drag.dx = e.clientX - drag.x0;
    suppressClick = true;
    if (!reduceMotion) {
      p = np;
      render();
    }
  });

  const end = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    if (d.lock !== 'x') return;
    if (reduceMotion) {
      // Ilman liikettä: riittävän pitkä veto vaihtaa kyljen heti.
      const w = half * 2 || 1;
      const t = Math.abs(d.dx || 0) > w * 0.18 ? d.from + (d.dx < 0 ? 1 : -1) : d.from;
      p = t;
      finish();
      return;
    }
    // Irrotushetki on viimeinen näyte: paikallaan pidetty sormi irrotettaessa ei ole pyyhkäisy.
    d.samples.push([e.timeStamp, p]);
    const v = e.type === 'pointercancel' ? 0 : velocity(d.samples);
    animateTo(settleTarget(p, d.from, v), v);
  };
  root.addEventListener('pointerup', end);
  root.addEventListener('pointercancel', end);
  // Veto ei ole napautus: estetään vedon perään tuleva klikkaus (tunti, rivi, painike).
  root.addEventListener(
    'click',
    (e) => {
      if (suppressClick) {
        suppressClick = false;
        e.stopPropagation();
        e.preventDefault();
      }
    },
    true,
  );

  layout();
  rest();
  return {
    go,
    layout,
    get page() {
      return page;
    },
    /** Kääntyvän kuution ääriviiva ikkunan koordinaatteina (levossa null). */
    outline() {
      if (root.classList.contains('cube-rest')) return null;
      return cubeOutline(p, { w: half * 2, h: height, ...insets }).map(([x, y]) => [x + box.left, y + box.top]);
    },
    /** Testeille ja kuvakaappauksille: kuutio asentoon p ilman animaatiota (levossa takaisin kutsulla go). */
    peek(pos) {
      cancelAnimationFrame(anim);
      anim = 0;
      enter3d();
      p = pos;
      render();
    },
  };
}

/**
 * Koko näytön kuutio: käännön ajaksi jokaiselle näkyvälle kyljelle piirretään oma taivas (kopio taivaskankaasta) ja
 * kopiot yläpalkista, ilmoituksista ja alapalkista samoille paikoille. Oikeat elementit piilotetaan käännön ajaksi,
 * joten koko näyttö kääntyy yhtenä esineenä. Levossa kopiot poistetaan ja oikeat palaavat (ainoat vuorovaikutteiset).
 * app: alue, jonka kokoisia kyljet ovat; sky: taivaskangas; chrome(): kopioitavat elementit; dots: valitsin pisteille.
 */
export function createCubeChrome({ app, faces, sky, chrome, dots = '[data-page]', skyVersion = null }) {
  const layers = faces.map((f) => {
    const cv = document.createElement('canvas');
    cv.className = 'face-sky';
    cv.setAttribute('aria-hidden', 'true');
    const ch = document.createElement('div');
    ch.className = 'face-chrome';
    ch.setAttribute('aria-hidden', 'true');
    ch.inert = true;
    f.prepend(cv);
    f.append(ch);
    return { cv, ch, ctx: cv.getContext('2d'), ver: -1 };
  });
  let src = null; // taivaskankaan alue, joka vastaa kylkeä (kangaspikseleinä)

  function enter() {
    document.body.classList.add('cube-3d');
    const base = app.getBoundingClientRect();
    const items = chrome().filter((e) => e && !e.hidden && e.getClientRects().length);
    const rects = items.map((e) => e.getBoundingClientRect());
    const k = sky && sky.clientWidth ? sky.width / sky.clientWidth : 1;
    src = sky ? { x: base.left * k, y: base.top * k, w: base.width * k, h: base.height * k } : null;
    layers.forEach((L, i) => {
      L.ver = -1;
      L.ch.textContent = '';
      items.forEach((e, j) => {
        const c = e.cloneNode(true);
        c.removeAttribute('id');
        c.querySelectorAll('[id]').forEach((x) => x.removeAttribute('id'));
        const r = rects[j];
        Object.assign(c.style, { position: 'absolute', left: `${r.left - base.left}px`, top: `${r.top - base.top}px`, width: `${r.width}px`, height: `${r.height}px`, right: 'auto', bottom: 'auto', margin: '0', maxWidth: 'none' });
        c.querySelectorAll(dots).forEach((b) => (+b.dataset.page === i ? b.setAttribute('aria-current', 'true') : b.removeAttribute('aria-current')));
        L.ch.append(c);
      });
      if (src) {
        const w = Math.max(1, Math.round(src.w));
        const h = Math.max(1, Math.round(src.h));
        if (L.cv.width !== w || L.cv.height !== h) {
          L.cv.width = w;
          L.cv.height = h;
        }
      }
    });
  }

  function frame(shown) {
    if (!src) return;
    // skyVersion: taivaan piirtokerta. Kopio vain, kun taivas on piirretty uudelleen (10–20 kertaa sekunnissa), ei jokaisella käännön kuvalla.
    const v = skyVersion ? skyVersion() : NaN;
    for (const i of shown) {
      const L = layers[i];
      if (L.ver === v) continue;
      L.ver = v;
      try {
        L.ctx.drawImage(sky, src.x, src.y, src.w, src.h, 0, 0, L.cv.width, L.cv.height);
      } catch {
        /* kangas ei vielä valmis */
      }
    }
  }

  function rest() {
    document.body.classList.remove('cube-3d');
    layers.forEach((L) => (L.ch.textContent = ''));
  }

  return { enter, frame, rest };
}
