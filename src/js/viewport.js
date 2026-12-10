// viewport.js: vakaa näyttöalue koko näytön tilassa (manifest display: fullscreen).
// Kun käyttäjä vetää näytön reunasta, Android näyttää puhelimen palkit hetkeksi: ikkuna voi lyhentyä navigointipalkin verran ja
// safe-area-varaukset kasvaa. Jos sovellus seuraisi niitä, koko näkymä aseteltaisiin uudelleen ja hyppäisi edestakaisin.
// Tässä pidetään kirjaa suurimmasta korkeudesta ja pienimmistä varauksista samassa asennossa, ja pienet hetkelliset muutokset
// ohitetaan. Näppäimistö lyhentää ikkunaa paljon enemmän, joten sitä seurataan (chatin kirjoituskenttä ei jää näppäimistön alle).

/** Tätä pienempi lyhennys on järjestelmäpalkki (Androidin navigointipalkki on noin 48 px), suurempi esim. näppäimistö. */
export const BAR_MAX_PX = 140;

// Yläreuna: Android ei kerro etukameran aluetta, kun palkit ovat piilossa (varaus 0), joten kamera peittäisi yläpalkin.
// Siksi yläreunaan varataan vähintään minTop ja käytetään suurinta havaittua varausta (tilapalkin korkeus, kun palkit käyvät
// näkyvissä): arvo voi kasvaa kerran, mutta ei heilu edestakaisin.
export const MIN_TOP_PX = 32;

/**
 * Seuraava tila mittauksesta. prev: edellinen tila tai null. m: { h, top, bottom, orient } (ikkunan korkeus, safe-area-varaukset
 * ja asento). Palauttaa { orient, maxH, sat, sab, h, shrink }: h = sovelluksen korkeus, shrink = kuinka paljon ikkuna on nyt sitä
 * lyhyempi (kiinteät elementit siirretään sen verran alas, jotta ne pysyvät paikallaan).
 */
export function nextViewport(prev, { h, top = 0, bottom = 0, orient = 'portrait', minTop = 0 }) {
  const same = prev && prev.orient === orient;
  const maxH = same ? Math.max(prev.maxH, h) : h;
  const sat = same ? Math.max(prev.sat, top) : Math.max(top, minTop);
  const sab = same ? Math.min(prev.sab, bottom) : bottom;
  const transient = maxH - h <= BAR_MAX_PX; // palkki: pidetään täysi korkeus
  const appH = transient ? maxH : h;
  return { orient, maxH, sat, sab, h: appH, shrink: Math.max(0, appH - h) };
}
