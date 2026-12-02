// basetiles.js: karttatiilien haku ja muisti ilman DOMia (testattavissa nodessa). Haetaan vain näkyvät tiilet, enintään
// muutama kerrallaan; kun kartta siirtyy, vanhan näkymän jonossa olevat ja kesken olevat haut perutaan. Puretut kuvat
// pidetään muistissa rajattu määrä (vähiten äskettäin käytetyt vapautetaan ensin). Jos tiilet eivät tule lainkaan
// (ei verkkoa, palvelu poissa), haut lopetetaan ja kartta jää sovelluksen omaan pohjakarttaan.

const RETRY_MS = 60000; // epäonnistunut tiili yritetään uudelleen aikaisintaan minuutin päästä
const DOWN_AFTER = 6; // näin monta epäonnistumista ilman yhtään onnistumista = palvelu poissa tällä avauskerralla

/**
 * Tiilivarasto. fetchFn(url, { signal }) hakee, decode(blob) purkaa kuvaksi (selaimessa createImageBitmap) ja onLoad(url)
 * kutsutaan, kun tiili on valmis piirrettäväksi (onFail, kun haku epäonnistui). keep = muistissa pidettävät puretut tiilet, maxLoads = samanaikaiset haut.
 */
export function createTileStore({ fetchFn, decode = (blob) => createImageBitmap(blob), onLoad = () => {}, onFail = () => {}, keep = 72, maxLoads = 6, timeoutMs = 12000, now = () => Date.now() } = {}) {
  const map = new Map(); // url -> { state: 'queue'|'load'|'ok'|'fail', img, ctl, at }; järjestys = käyttöjärjestys (LRU)
  let queue = [];
  let wanted = new Set();
  let loading = 0;
  const stats = { requested: 0, ok: 0, failed: 0, aborted: 0 };

  const isDown = () => stats.failed >= DOWN_AFTER && stats.ok === 0;

  function release(url, e) {
    e.img?.close?.();
    e.img = null;
    map.delete(url);
  }

  function trim() {
    if (map.size <= keep) return;
    for (const [url, e] of map) {
      if (map.size <= keep) break;
      if (wanted.has(url) || e.state === 'load') continue;
      release(url, e);
    }
  }

  function pump() {
    while (loading < maxLoads && queue.length && !isDown()) {
      const url = queue.shift();
      const e = map.get(url);
      if (!e || e.state !== 'queue') continue;
      e.state = 'load';
      e.ctl = typeof AbortController === 'function' ? new AbortController() : null;
      loading++;
      stats.requested++;
      const timer = setTimeout(() => e.ctl?.abort(), timeoutMs);
      Promise.resolve()
        .then(() => fetchFn(url, e.ctl ? { signal: e.ctl.signal } : undefined))
        .then(async (res) => {
          if (!res?.ok || !/^image\//i.test(res.headers?.get?.('content-type') || '')) throw new Error(`tiili ${res?.status}`);
          const img = await decode(await res.blob());
          if (map.get(url) !== e) {
            img?.close?.(); // haku peruttiin purkamisen aikana
            return;
          }
          e.img = img;
          e.state = 'ok';
          e.at = now();
          stats.ok++;
          onLoad(url);
        })
        .catch(() => {
          if (map.get(url) !== e) {
            stats.aborted++;
            return;
          }
          e.state = 'fail';
          e.at = now();
          stats.failed++;
          onFail(url);
        })
        .finally(() => {
          clearTimeout(timer);
          e.ctl = null;
          loading--;
          trim();
          pump();
        });
    }
  }

  /**
   * Näkymän tiilet tärkeysjärjestyksessä. Puuttuvat lisätään jonoon, ja kaikki muut jonossa olevat ja kesken olevat haut
   * perutaan (kartta siirtyi). Palauttaa false, jos palvelu on todettu olevan poissa (ei hakuja).
   */
  function want(urls) {
    wanted = new Set(urls);
    for (const [url, e] of map) {
      if (wanted.has(url)) continue;
      if (e.state === 'queue') map.delete(url);
      else if (e.state === 'load') {
        map.delete(url); // tulos hylätään (ks. pump)
        e.ctl?.abort();
      }
    }
    if (isDown()) {
      queue = [];
      return false;
    }
    queue = [];
    for (const url of urls) {
      const e = map.get(url);
      if (e && !(e.state === 'fail' && now() - e.at > RETRY_MS)) continue;
      map.set(url, { state: 'queue', img: null, ctl: null, at: 0 });
      queue.push(url);
    }
    pump();
    trim();
    return true;
  }

  /** Valmis tiili (ja merkitään äskettäin käytetyksi) tai null. */
  function get(url) {
    const e = map.get(url);
    if (!e || e.state !== 'ok') return null;
    map.delete(url);
    map.set(url, e);
    return e;
  }

  /** Valmis tiili koskematta käyttöjärjestykseen (esim. varakuvan etsintä). */
  const peek = (url) => {
    const e = map.get(url);
    return e && e.state === 'ok' ? e : null;
  };

  /** Kaikki pois (kartta suljettiin): kesken olevat haut perutaan, puretut kuvat jäävät muistiin. */
  function stop() {
    want([]);
  }

  return {
    want,
    get,
    peek,
    stop,
    get down() {
      return isDown();
    },
    get loading() {
      return loading;
    },
    get size() {
      return map.size;
    },
    stats,
  };
}
