# SääÄly – AI Weather (versio 1.9.3)

Sääsovellus, joka hakee ennusteen usealta säämallilta (ECMWF, MET Norway, DMI, DWD ICON, Météo-France, UK Met Office, NOAA GFS, Kanadan GEM ja ECMWF:n tekoälymalli AIFS), yhdistää ne **koodilla** yhdeksi tunti- ja päiväennusteeksi, korjaa lähituntien lämpötilaa lähimmän sääaseman havainnolla ja kertoo suoraan, mitä se tarkoittaa: mitä pukea, tarvitaanko sateenvarjoa ja milloin sade alkaa tai loppuu. Mukana on chat, jolta voi kysyä säästä suomeksi, myös toisen paikkakunnan säästä.

**Osoite:** https://juukal-ctrl.github.io/saaaly/ (Androidin Chromessa: kolmen pisteen valikko → **Lisää aloitusnäytölle**).

**Chat vastaa sovelluksen omalla datalla.** Se toimii ilman Gemini-avainta: sovelluksen oma vastausmoottori laskee vastauksen siitä datasta, jonka sovellus on kerännyt säämalleilta (yhdistelmäennuste ja jokaisen mallin omat luvut). Gemini on valinnainen lisä. Jokaisen vastauksen alla lukee, mistä se tuli.

Tekoäly ei laske lämpötiloja. Luvut tulevat mallien yhdistelmästä (poikkeavat mallit karsitaan pois), joten ne ovat samat kaikilla sivuilla ja tarkistettavissa Varmuus-sivun mallivertailusta.

Mitä kussakin versiossa muuttui: `CHANGELOG.md`.

## Näin sovellus toimii

Sovelluksen neljä sivua ovat näytön kokoisen kuution kyljet. Kuutiota käännetään pyyhkäisemällä sivuttain tai alapalkin sivunimistä (Koti, Tunnit, Viikko, Varmuus), ja se jatkaa ympäri: Varmuudesta eteenpäin tulee Koti. Kääntyessä koko näyttö (taivas, yläpalkki ja alapalkki) kääntyy kylkien mukana, kuutio pienenee hieman ja sen takana näkyy nykyisen sään mukainen liikkuva taivas. Androidin takaisin-ele palaa kotisivulle.

| Sivu | Mitä siinä on |
|---|---|
| **Koti** | Lämpötila, tuntuu kuin, sää, tuuli ja päivän alin ja ylin. Iso otsikko kertoo olennaisen: takki ja mihin asti on kuivaa, tai sateenvarjo ja milloin sade alkaa tai loppuu. Kromiradalla seuraavat 10 tuntia, kellonaika lappuna radan pinnalla, joten tunnit luetaan radan suuntaan; tunnin napautus näyttää sen tiedot ylhäällä. Varoitukset ja huomiot ovat alapalkin kolmiossa (määrä ja vakavimman väri); napautus avaa listan. Siitepöly, ilmanlaatu ja UV näkyvät pieninä pillereinä otsikon alla vain silloin, kun niillä on merkitystä. |
| **Tunnit** | **Parhaat ajat** kävelylle, lenkille ja pyöräilylle (napautus kertoo perustelut ja varaukset; viralliset varoitukset ensin). Tuntilista (13 tuntia, "Näytä 48 tuntia"). Rivin napautus avaa tuulen, puuskat, sateen, pilvisyyden, mallien eron, ilmanlaadun, UV:n ja siitepölyn (nyt-rivillä myös lähimmän sääaseman mittauksen). Kaavio-näkymässä sääkaavio 24 h / 48 h / 7 vrk. Kun sade on lähellä, tutkan sadekäyrä näyttää seuraavat 2 tuntia. |
| **Viikko** | Seitsemän päivää, viikon suunta ja sadepäivät otsikossa, viikonlopun yhteenveto. Päivän napautus avaa sen tunnit ja kertoo tarvittaessa siitepölyn ja UV:n. Alla päivät 8–16 parviennusteista vaihteluvälin ja sateen todennäköisyyden kanssa sekä pitkä ennuste viikoille 3–5: tavallista lämpimämpää vai kylmempää, sademäärä ja lumen mahdollisuus. |
| **Varmuus** | Ovatko säämallit samaa mieltä tänään ja huomenna. Jokainen helmi on yksi säämalli: vasemmalla kylmempi, oikealla lämpimämpi kuin SääÄlyn ennuste. **SääÄlyn osuvuus**: kuinka hyvin ennusteet ovat osuneet sääasemien havaintoihin (näkyy, kun vertailudataa on kaksi viikkoa). Lisäksi mallivertailu ja lähimmän sääaseman havainto. |

Yläpalkin **paikkapilleri** avaa paikkapaneelin: haku, oma sijainti ja enintään kahdeksan **suosikkipaikkaa** (tähti tallentaa, talo merkitsee kodin), joista jokaisesta näkyy nykyinen lämpötila. Äsken katsottu paikka avautuu heti. **Tänään / Huomenna** vaihtaa kotisivun ja Tunnit-sivun huomiseen. **Kysy SääÄlyltä** avaa chatin, ja sen vieressä oleva **karttapainike** avaa koko näytön kartan: **Tutka** (yksi aikajana: havaittu sade 5 minuutin välein viimeiset 2 tuntia, tutkaennuste 5 minuutin välein 2 tuntia eteenpäin ja sen jälkeen säämallien sade-ennuste 48 tuntiin asti) ja **Pilvet** (pilvisyys seuraavan vuorokauden ajan). Kartta liikkuu sormella ja zoomautuu nipistämällä katutasolle asti; pohjana on OpenStreetMap-kartta, jossa näkyvät tiet, taajamat ja kadut (yöllä tummennettuna). Oma GPS-sijainti näkyy sinisenä pisteenä, jos olet sallinut sijainnin (tai painamalla **Näytä sijaintini**); sijaintia ei lähetetä minnekään. Valikosta (☰) löytyvät päivitys, sijainti, pukeutumisen kylmänsietokyky, päivitysväli, taustan animaatio, tiedot ja lisäasetukset.

## Chatin vastausten lähde (Gemini-avain on valinnainen)

Valinta on kohdassa **Valikko → Lisäasetukset → Vastausten lähde** (chatista pääsee sinne linkistä "vaihda").

| Tila | Mitä tapahtuu | Tarvitsee avaimen |
|---|---|---|
| **Oma laskenta** | Ei tekoälyä. Sovelluksen oma vastausmoottori vastaa sovelluksen keräämästä säädatasta: sade, lumi, ukkonen, liukkaus, lämpö, tuuli, pukeutuminen, ulkoilu ja lenkki, aurinko, pilvisyys, mallien omat luvut ja niiden yhtäpitävyys, toisen paikkakunnan sää ja kahden paikan vertailu. Jatkokysymykset toimivat ("Entä Rovaniemellä?" tarkoittaa samaa ajankohtaa). Ymmärtää myös kuukaudet, juhlapyhät ja vuodenajat. | ei |
| **Gemini + data** (oletus avaimen kanssa) | Gemini kirjoittaa vastauksen, mutta saa tietää vain sovelluksen säädatan, myös jokaisen mallin omat luvut. | kyllä |
| **Gemini vapaa** | Luvut tulevat aina sovelluksen datasta, mutta Gemini saa lisäksi käyttää yleistietoa ilmiöiden selittämiseen ja neuvoihin. | kyllä |

Jos Gemini ei vastaa (kiintiö täynnä, ei verkkoa, virhe), sovellus vastaa itse ja kertoo sen vastauksen alla.

Gemini-avaimen lisääminen: hae ilmainen avain osoitteesta aistudio.google.com/apikey, avaa **Valikko → Lisäasetukset**, liitä avain ja paina **Tallenna** ja sitten **Testaa yhteys**. Jos mallin nimi ei kelpaa, **Hae mallit** ehdottaa uusinta Flash-mallia. Avain tallentuu vain tämän puhelimen selaimeen, ei koskaan tiedostoihin.

## Mitä kannattaa testata puhelimella

| Testaa | Odotettu tulos |
|---|---|
| Avaa sovellus ja salli sijainti | Yläpalkissa oikea paikkakunta ja sen alla maakunta |
| Katso kotisivun otsikkoa kuivana ja sateisena päivänä | Kuivana: takki ja "Kuivaa klo X asti" tai "koko päivän". Sateella: sateenvarjo ja sateen alkamis- tai loppumisaika. Sama aika näkyy Tunnit-sivulla |
| Napauta radan tuntia | Tunnin tiedot näkyvät ylhäällä merkinnällä "Tänään klo 17"; "×" palaa nykyhetkeen |
| Napauta **Huomenna** | Otsikko, lämpötila ja rata kertovat huomisesta |
| Käännä kuutiota sormella sivuttain | Kuutio kääntyy sormen mukana ja asettuu seuraavalle kyljelle; Varmuudesta eteenpäin tulee Koti. Pystysuunnassa sivu vierii kuten ennenkin |
| Käännä Tunnit-sivulle ja napauta riviä | Rivi avautuu paikallaan. "Näytä 48 tuntia" jatkaa listaa |
| Valitse Tunnit-sivulla **Kaavio** ja vedä sormella kaavion päällä | Kaavio näyttää valitun hetken lämpötilan, sateen ja tuulen |
| Avaa Varmuus-sivu | Yhdeksän helmeä tänään ja huomenna; teksti kertoo, ovatko mallit samaa mieltä |
| Napauta alapalkin karttapainiketta | Tutka näyttää sateen viimeiset 2 tuntia ja toistuu itsestään; Pilvet näyttää ennusteen tunneittain. Kartta liikkuu sormella, ja takaisin-ele sulkee sen |
| Odota varoituspäivää | Ilmatieteen laitoksen varoitus näkyy värirenkaalla, oma huomio katkoviivalla. Napautus avaa tekstin |
| Kysy chatissa: *Milloin sataa seuraavan kerran?*, *Mitä pukisin huomenna?*, *Entä Rovaniemellä?* | Vastaus tulee heti omalla laskennalla, ja ajat täsmäävät sivujen kanssa |
| Paina Androidin takaisin-elettä toisella sivulla | Sovellus palaa kotisivulle eikä sulkeudu |

Jos jokin ei toimi: **Valikko → Lisäasetukset → Aja diagnostiikka → Kopioi raportti** ja liitä raportti Claudelle. Raportin ensimmäisellä rivillä on versio, ja lopussa osio **Valinnaiset lähteet** kertoo, vastaavatko tutkaennuste, varoituspeili ja havaintoasema juuri sinun puhelimessasi ja miksi eivät.

## Mitä tässä versiossa ei vielä ole

- **Virallinen tutkaennuste.** Tutkaennuste lasketaan sovelluksessa tutkakuvien liikkeestä (sadealueet siirtyvät samaan suuntaan kuin viimeisen puolen tunnin aikana). Se ei huomaa uusien sadekuurojen syntymistä, joten se haalenee ajan myötä ja vaihtuu kahden tunnin jälkeen säämallien ennusteeseen.
- **Oikea Android-sovellus ja widget** (Play-kauppa). Nykyinen verkkosovellus toimii aloitusnäytöltä kuin sovellus, mutta se ei voi tarjota widgetiä.
- **Chatin oma vastausmoottori ei ole tekoäly.** Se tunnistaa kysymyksen aiheen, ajankohdan ja paikan säännöillä. Epätavallisesti muotoiltu kysymys voi jäädä ymmärtämättä, jolloin se kertoo, mitä osaa vastata. Gemini-tilat ymmärtävät vapaamuotoisemmin.
- Ilmatieteen laitoksen oma malli ei ole Open-Meteon mallien joukossa, joten sovellus ei käytä sitä. Virallinen ennuste ja varoitukset löytyvät ilmatieteenlaitos.fi:stä.

## Tietolähteet ja yksityisyys

Sovellus ei käytä omaa palvelinta, mainoksia, analytiikkaa eikä seurantaa. Selain saa ottaa yhteyttä vain alla oleviin osoitteisiin (tietoturvapolitiikka `Content-Security-Policy`), ja `tests/deploy.test.js` varmistaa, että lista vastaa koodia.

| Osoite | Mihin | Mitä lähtee |
|---|---|---|
| `api.open-meteo.com` | Sääennusteet (yhdeksän mallia) | Sijainti pyöristettynä kahteen desimaaliin (noin 1 km) |
| `geocoding-api.open-meteo.com` | Paikkahaku | Hakusana |
| `api.bigdatacloud.net`, `nominatim.openstreetmap.org` | Paikan nimi sijainnista (jälkimmäinen varalla) | Koordinaatit |
| `api.met.no` | Tutkaennuste (valinnainen) | Sijainti pyöristettynä kahteen desimaaliin |
| `opendata.fmi.fi` | Lähimmän sääaseman havainto (valinnainen) | Sijainti pyöristettynä kahteen desimaaliin |
| `raw.githubusercontent.com` | Viralliset varoitukset (valinnainen): repon haarassa `warnings-data` oleva peili Ilmatieteen laitoksen syötteestä. Ennusteiden osuvuus (valinnainen): haaran `validation-data` yhteenveto | Ei sijaintia: koko maan varoitukset ladataan ja oma alue valitaan laitteella |
| `openwms.fmi.fi` | Tutkakartta Suomessa: Ilmatieteen laitoksen tutka 5 minuutin välein (vain kun avaat kartan) | Kartan näkyvä alue, ei tarkkaa sijaintia |
| `tile.openstreetmap.org` | Karttapohja: tiet, taajamat ja kadut (vain kun avaat kartan) | Kartan näkyvä alue tiilinä, ei tarkkaa sijaintia |
| `api.rainviewer.com`, `tilecache.rainviewer.com` | Tutkakartta Suomen ulkopuolella tai varalla (vain kun avaat kartan) | Kartan alue tiilinä (noin 150 km:n ruutuina), ei tarkkaa sijaintia |
| `api.open-meteo.com` (monta pistettä) | Pilvi- ja sade-ennuste kartalla (vain kun avaat kartan) | Kartan alueen ruudukon pisteet |
| `air-quality-api.open-meteo.com` | Ilmanlaatu, siitepöly ja UV (valinnainen) | Sijainti pyöristettynä kahteen desimaaliin |
| `ensemble-api.open-meteo.com` | Parviennusteet päiville 8–16 ja viikoille 3–5 (vain Viikko-sivulla) | Sijainti pyöristettynä kahteen desimaaliin |
| `archive-api.open-meteo.com` | Viime vuosien sää pitkän ennusteen vertailuun (kerran kuukaudessa) | Sijainti pyöristettynä kahteen desimaaliin |
| `generativelanguage.googleapis.com` | Gemini (valinnainen, vain jos lisäät avaimen) | Kysymys ja sovelluksen säädata |

Paikka, asetukset ja välimuisti tallentuvat vain tämän laitteen selaimeen. Fontti (Inter Display, SIL Open Font License, `inter-OFL.txt`) ja kartan varapohja (Natural Earth, julkista aineistoa) tulevat sovelluksen mukana. Tarkka karttapohja haetaan kartan avautuessa OpenStreetMapista (vain näkyvän alueen tiilet). Kartalla näkyvä oma GPS-sijainti piirretään vain laitteella eikä sitä lähetetä minnekään.

Sääennusteet sekä ilmanlaatu ja siitepöly: Open-Meteo.com (CC BY 4.0; ilmanlaatu CAMS / Copernicus). Havainnot ja varoitukset: Ilmatieteen laitos (CC BY 4.0). Tutkaennuste: MET Norway. Tutkakartta: Ilmatieteen laitos (CC BY 4.0) ja RainViewer (henkilökohtainen käyttö, lähdemaininta kartalla). Pohjakartta: © OpenStreetMap-tekijät (ODbL); varalla Natural Earth. Paikkahaku: Open-Meteo / GeoNames. Paikannimet: BigDataCloud ja © OpenStreetMap-tekijät.

## Käyttöehdot ja lisenssit

SääÄly on maksuton, mainokseton henkilökohtainen sovellus, ja nykyiset lähteet sopivat siihen. **Kaupallinen käyttö** (maksullinen sovellus, mainokset, yrityskäyttö) vaatii muutoksia. Alla on tiivistelmä; ehdot muuttuvat, joten tarkista ne palvelun omalta sivulta ennen kuin käyttötarkoitus muuttuu.

| Lähde | Ehdot lyhyesti | Vaaditaan nyt | Kaupallisessa käytössä |
|---|---|---|---|
| Open-Meteo (ennusteet, kartan pilvet, paikkahaku, ilmanlaatu) | Ilmainen rajapinta vain ei-kaupalliseen käyttöön ja kohtuullisilla kutsumäärillä; data CC BY 4.0 | Maininta "Open-Meteo.com" (Tiedot-paneeli, README) | Maksullinen tilaus tai oma Open-Meteo-palvelin |
| CAMS / Copernicus (ilmanlaatu ja siitepöly Open-Meteon kautta) | Copernicus-lisenssi, vapaa käyttö lähdemaininnalla | Maininta | Sama |
| Ilmatieteen laitos (varoitukset, havainnot) | CC BY 4.0 | Maininta "Ilmatieteen laitos" | Sama |
| MET Norway (tutkaennuste) | CC BY 4.0 / NLOD; palvelu edellyttää tunnistettavaa sovellusta ja kohtuullisia kutsumääriä | Maininta | Sama; suuret kutsumäärät oman välimuistipalvelimen kautta |
| RainViewer (tutkakartta) | Ilmainen rajapinta henkilökohtaiseen ja ei-kaupalliseen käyttöön | Maininta kartalla | Ei käy: vaihdettava esimerkiksi Ilmatieteen laitoksen tai MET Norwayn tutkakuviin |
| BigDataCloud (paikan nimi sijainnista) | Ilmainen selainrajapinta laitteen omalle sijainnille | – | Tarkistettava tai vaihdettava |
| Nominatim / OpenStreetMap (varalla) | Kohtuullinen käyttö (enintään 1 kutsu/s), ODbL | Maininta "© OpenStreetMap-tekijät" | Oma palvelin tai kaupallinen palvelu |
| Gemini (valinnainen) | Käyttäjän oma avain ja Googlen ehdot | – | Sovelluksen oma sopimus Googlen kanssa |
| OpenStreetMap (karttapohjan tiilet, tile.openstreetmap.org) | Tiilipalvelun käyttöehdot: kevyt käyttö, lähdemaininta, ei massalatausta tai ennakkoon hakemista; aineisto ODbL | Maininta "© OpenStreetMap-tekijät" kartalla | Oma tiilipalvelin tai kaupallinen tiilipalvelu |
| Natural Earth (varapohjakartta), Inter (fontti) | Public domain; SIL Open Font License | Fontin lisenssi mukana (`inter-OFL.txt`) | Sama |

## Ennusteiden osuvuuden mittaus (GitHub Actions)

Mallien yksimielisyys ei kerro, osuuko ennuste. Siksi ajo `.github/workflows/validate-forecasts.yml` tallentaa kuuden tunnin välein kymmenen Ilmatieteen laitoksen sääaseman paikalle (Helsinki Kaisaniemi, Turku, Tampere, Jyväskylä, Kuopio, Vaasa, Joensuu, Oulu, Rovaniemi, Utsjoki Kevo) jokaisen mallin ja SääÄlyn yhdistelmän ennusteen 72 tunniksi, ennen kuin sää on toteutunut. Ajo hakee myös asemien havainnot ja laskee osuvuuden (`src/js/validation.js`, keruu `src/tools/validate-collect.mjs`).

- **Mittarit:** lämpötilalle ja tuulelle keskimääräinen virhe (MAE), harha (bias) ja RMSE; sateelle osumat, ohitukset ja väärät hälytykset (raja 0,1 mm/h) sekä todennäköisyyden Brier-pistemäärä. Kaikki ennusteen iän mukaan (0–6 h, 6–24 h, 24–48 h, 48–72 h) ja malleittain. Puuttuvat havainnot jätetään pois ja lasketaan erikseen.
- **Tallennus:** haara `validation-data` (yksi commit, tehdään joka kerta uudelleen). Raakadata 45 päivältä, `summary.json` säilyttää yhteenvedon.
- **Sovelluksessa:** Varmuus-sivun kortti näyttää tulokset, kun dataa on vähintään kaksi viikkoa. Prosenttilukuja luotettavuudesta ei näytetä.
- **Mallien painot** (`src/js/models.js`) ovat yhä arvioita. Niitä kannattaa säätää vasta, kun vertailudataa on kertynyt useita viikkoja.

## Varoituspeili (GitHub Actions)

Ilmatieteen laitoksen varoitussyöte (`alerts.fmi.fi`) ei salli selaimen suoraa hakua (CORS), joten repossa on ajo `.github/workflows/mirror-warnings.yml`: se hakee syötteen, `src/tools/mirror-warnings.mjs` tiivistää sen ja tulos tallentuu haaraan `warnings-data` tiedostoksi `warnings.json`. Sovellus lukee sen ja valitsee omaa paikkaa koskevat varoitukset laitteella. Haara tehdään joka kerta yhdeksi commitiksi, joten historia ei kasva.

- **Ajastus:** GitHubin oma ajastin on epäluotettava (ajot viivästyvät tunteja), joten ajo kannattaa käynnistää ulkoisella ajastimella (esimerkiksi cron-job.org) neljännestunnin välein GitHubin rajapinnan kautta. Ohje on alla. GitHubin oma ajastus jää varalle.
- **Jos varoitukset eivät näy:** diagnostiikan kohta *Valinnaiset lähteet* kertoo syyn. Ajon voi käynnistää käsin: repon **Actions** → *Peilaa säävaroitukset* → **Run workflow**. Yli kuusi tuntia vanhaa peiliä sovellus ei käytä, ja yli 90 minuuttia vanhasta tiedosta kotisivu näyttää merkin "tarkista Ilmatieteen laitokselta".
- Ajo ei epäonnistu, vaikka Ilmatieteen laitoksen palvelu olisi alhaalla; edellinen peili jää voimaan.

### Ulkoinen ajastin (cron-job.org)

1. GitHubissa: **Settings → Developer settings → Personal access tokens → Fine-grained tokens → Generate new token**. Repository access: *Only select repositories* → `saaaly`. Permissions: **Actions: Read and write**. Kopioi tunnus talteen (se näytetään vain kerran).
2. cron-job.org:ssa luo uusi ajo:
   - URL: `https://api.github.com/repos/juukal-ctrl/saaaly/actions/workflows/mirror-warnings.yml/dispatches`
   - Aikataulu: 15 minuutin välein
   - Lisäasetuksista: metodi **POST**, otsakkeet `Authorization: Bearer <tunnus>`, `Accept: application/vnd.github+json`, `X-GitHub-Api-Version: 2022-11-28`, runko `{"ref":"main"}`
3. Onnistunut kutsu palauttaa tilan 204, ja repon Actions-välilehdelle ilmestyy ajo.

Tunnus antaa oikeuden vain tämän repon ajoihin. Älä laita sitä repoon tai sovellukseen.

### Ennusteiden keruu samalla ajastimella

Myös osuvuuden mittaus (`validate-forecasts.yml`) kärsii GitHubin epäluotettavasta ajastimesta: ensimmäisinä päivinä kuudesta tunnista tuli ajo vain noin joka toinen päivä. Käytä samaa tunnusta ja luo cron-job.org:ssa **toinen** ajo:

- URL: `https://api.github.com/repos/juukal-ctrl/saaaly/actions/workflows/validate-forecasts.yml/dispatches`
- Aikataulu: kuuden tunnin välein, minuutilla 23, tunneilla 1, 7, 13 ja 19 UTC (Suomen aikaa talvella 3.23, 9.23, 15.23 ja 21.23; kesällä tuntia myöhemmin). Mallit päivittyvät noin tunnin kuluttua 00/06/12/18 UTC:n ajoista, joten ajankohta on valittu niiden mukaan.
- Metodi, otsakkeet ja runko kuten yllä.

GitHubin oma ajastus jää varalle. Jos molemmat käynnistävät ajon samaan aikaan, jälkimmäinen odottaa jonossa ja tallentaa saman julkaisutunnin uudelleen, joten dataa ei tule kahdesti.

## Kehittäjälle

Repon juuressa ovat julkaistut tiedostot (GitHub Pages tarjoilee ne). Lähdekoodi, testit ja työkalut ovat kansiossa `src/`. Juuren tiedostot ovat generoituja: muuta `src/`-kansiota ja julkaise näin:

```
cd src
node tools/build.mjs                   # kokoaa js/-moduulit tiedostoksi saaaly.js, esikatselun ja julkaise/-kansion (ensin: osa testeistä tarkistaa julkaise/-kansion)
node --test tests/*.test.js            # yksikkötestit (410 kpl)
node tools/publish.mjs                 # kopioi julkaise/-kansion tiedostot repon juureen
python3 tools/e2e.py                   # selaintestit (68 kpl) julkaise/-kansiolle samasta alipolusta kuin GitHub Pages
python3 tools/shot.py kuva.png "?demo=rain&at=2026-10-14T14:04:00%2B03:00"   # kuvakaappaus esimerkkitilasta
cd .. && git add -A && git commit && git push
```

GitHub Actions (`.github/workflows/ci.yml`, "Testit") ajaa saman jokaisessa pushissa ja pull requestissa: build, yksikkötestit kolmessa aikavyöhykkeessä, tarkistus että juuren tiedostot vastaavat `src/`-kansiota, ja selaintestit. Jotta rikkinäinen muutos ei pääse julkaisuun, ota käyttöön haarasuojaus: **Settings → Branches → main → Require status checks to pass** ja valitse *Testit*.

Esikatselu esimerkkidatalla: `node tools/build.mjs` tekee tiedoston `src/esikatselu.html`, joka toimii ilman verkkoa. Osoitteen perään voi lisätä `?demo=rain`, `snow`, `thunder`, `fog` tai `clear` ja ajan, esimerkiksi `&at=2026-10-14T23:30:00%2B03:00`.

Rakenne: `js/headline.js` (etusivun, Tunnit-, Viikko- ja Varmuus-sivujen otsikot), `js/views.js` (sivujen HTML), `js/app.js` (tila, sivut ja päivitys), `js/cube.js` (sivukuutio ja sen kääntö), `js/mapview.js` ja `js/geomap.js` (kartta: Tutka ja Pilvet), `js/blend.js` (mallien yhdistäminen ja sadejaksot), `js/advice.js` (takki, sateenvarjo, liukkaus), `js/meteogram.js` (sääkaavio), `js/sky.js` (animoitu taivas). Chatin oma vastausmoottori: `js/nlu.js`, `js/answer.js` ja `js/gazetteer.js`. Valinnaiset lähteet: `js/sources.js` (varmistus ja odotusajat), `js/nowcast.js` (tutkaennuste), `js/warnings.js` (varoitukset) ja `js/observations.js` (havainnot). Pidempi ennuste: `js/longrange.js`. Havaintokorjaus: `js/obsfix.js`.

Logo on `js/logo.js`: sama merkki on sovelluksen sisällä ja selaimen välilehdessä (värit auringon mukaan) sekä aloitusnäytön kuvakkeena (päivän värit). Kuvakkeet tehdään komennolla `python3 tools/make-icons.py`.

Kartan pohja on kansiossa `maps/`; se tehdään Natural Earthin aineistosta skriptillä `tools/basemap.py` (ohje skriptin alussa).

Jokainen versio on oma commitinsa. Jos uusi versio ei toimi, edelliseen palaa `git revert`illä (tai pyydä Claudea tekemään paluu).
