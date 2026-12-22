# Muutosloki

## 1.9.5 – Kaikki sääilmiöt omilla kuvakkeillaan

- Sumu tunnistetaan nyt myös näkyvyydestä. Ennen sumu näkyi vain, jos puolet malleista antoi sumukoodin, ja useimmat mallit eivät anna sitä koskaan. Nyt sovellus hakee malleilta näkyvyyden: alle 1 km on sumua, 1–3 km kostealla säällä utua.
- Uudet sääilmiöt omilla kuvakkeillaan (päivä ja yö):
  - **Utu:** aurinko tai kuu pilvessä ja usvaraidat.
  - **Sadekuurot ja lumikuurot:** kun mallit ennustavat kuuroja ja aurinko paistaa välillä.
  - **Jäätävä tihku ja jäätävä sade:** jäiset pisarat ja jääriite. Tunnistetaan mallien koodeista tai vesisateesta pakkasella.
  - **Ukkosta ja rakeita:** ukkospilvi, salama ja rakeet.
  - **Lumipyry:** lumisade, kun tuuli on vähintään 10 m/s tai puuskat vähintään 15 m/s.
- Suosikkien sää näyttää samat ilmiöt. Ennen jäätävä sade näkyi räntänä ja kuurot tavallisena sateena.

## 1.9.4 – Tihku näyttää tihkulta

- Korjaus: sääkuvake näytti kolme isoa sadepisaraa aina kun satoi, vaikka teksti sanoi "tihkua". Nyt tihkulla on oma kuvake pienillä pisaroilla ja heikolla vesisateella kahden pisaran kuvake. Kolme isoa pisaraa jää vesisateelle, ja kova sade näkyy kuten ennenkin.

## 1.9.3 – Tuntiradan kellonajat radalla

- **Kotisivun tuntiradalla kellonaika on nyt lappuna radan pinnalla** (15, 16, 17…). Tunnit luetaan radan suuntaan, eikä keskirivi enää näytä väärinpäin luettuna "19, 18, 17". Tunnin kohdalla näkyvät kuvake ja lämpötila; ruudunlukija kertoo kellonajan kuten ennenkin.

## 1.9.2 – Sivujen nimet näkyvät alapalkissa

- **Alapalkin pisteet vaihtuivat sivujen nimiksi.** Neljän nimettömän pisteen tilalla on pilleri, jossa lukee Koti · Tunnit · Viikko · Varmuus, ja valittu sivu on korostettu. Napautusalue on isompi, ja pillerillä on oma huurrettu tausta, joten se erottuu myös sisällön päältä.
- Korjaus: päivien 8–16 alin ja ylin lämpötila menivät haalean vaihteluvälinauhan päälle. Nyt luvut ovat nauhan ulkopuolella.
- Yläpalkin paikkapilleriin mahtuu maakunnan nimi kokonaan: suomalaisista paikoista jätetään ", Suomi" pois (paikkapaneelissa se näkyy edelleen).

## 1.9.1 – Sääaseman havainto toimii taas

- Korjaus: lähimmän sääaseman havainto ei löytynyt, koska Ilmatieteen laitoksen koordinaattihaku palauttaa nykyään tyhjän vastauksen. Siksi Varmuus-sivun havaintokortti ei näkynyt eikä versiossa 1.9.0 tullut havaintokorjaus toiminut. Nyt asemat haetaan noin 35 km:n alueelta ja niistä valitaan lähin, jolla on tuore mittaus. Tarkistettu oikealla datalla: Turku (Artukainen 5 km), Helsinki (Kaisaniemi), Rovaniemi, Kuusamo ja Utsjoki (Kevo 17 km).

## 1.9.0 – Tekoälymalli mukaan ja havainto korjaa lähitunnit

- **ECMWF:n tekoälymalli AIFS yhdeksänneksi malliksi.** AIFS on koneoppimalla opittu ennustemalli, joka lähtee samasta ilmakehän tilasta kuin ECMWF:n tavallinen malli. Se on vahva laajoissa sääjärjestelmissä muutaman päivän päähän, mutta karkeampi paikallisissa yksityiskohdissa. Siksi sen paino yhdistelmässä kasvaa ennusteen iän mukaan: lähitunneilla pieni, viikon päässä lähes ECMWF:n veroinen. Se näkyy myös Varmuus-sivun helmissä ja mallivertailussa.
- **Lähimmän sääaseman havainto korjaa lähituntien lämpötilaa.** Jos Ilmatieteen laitoksen asema mittaa eri lämpötilan kuin mallien yhdistelmä, ero siirretään ennusteeseen. Korjaus on täysi havaintohetkellä ja vaimenee noin 10 tunnissa takaisin mallien ennusteeseen (puolet jäljellä noin 2 tunnin päästä). Mallit pysyvät pohjana: korjaus on enintään ±4°, yli 10 km:n päässä olevan aseman havainto vaikuttaa vähemmän, eikä yli 90 minuuttia vanhaa havaintoa käytetä. Sateen olomuoto ja sääsymboli tulevat edelleen malleista.
- Varmuus-sivun havaintokortti vertaa nyt havaintoa mallien yhdistelmään ja kertoo, paljonko SääÄly korjasi.

## 1.8.1 – Viikko 5 näkyy

- Korjaus: pitkän ennusteen viikko 5 jäi pois, koska parviennusteen viimeinen päivä on usein vajaa (ajo loppuu kesken päivän), ja viikko hylättiin, jos siitä puuttui yksikin päivä. Nyt viikko lasketaan, kun siitä on vähintään neljä päivää, ja kortissa kerrotaan, montako päivää ennuste kattaa. Sademäärä skaalataan koko viikolle.

## 1.8.0 – Ennuste 16 päivään ja pitkä ennuste viikoille 3–5

- **Päivät 8–16.** Viikko-sivun seitsemän päivän alle tulee yhdeksän päivää lisää. Ne lasketaan ECMWF:n (51 ajoa) ja GFS:n (31 ajoa) parviennusteista: kapseli on todennäköisin alin ja ylin lämpötila, haalea nauha väli, jolle sää osuu 8 kertaa 10:stä, ja oikealla sateen tai lumen todennäköisyys. Sääsymboli näytetään vain, kun sade on todennäköistä, koska näin kaukana pilvisyyttä ei pysty ennustamaan.
- **Pitkä ennuste viikoille 3–5.** Kortit kertovat jokaisesta viikosta suunnan, esimerkiksi "Tavallista kylmempää 80 % todennäköisyydellä, noin −2,5°", sekä keskilämpötilan, sademäärän ja lumisateen mahdollisuuden. Vertailukohtana on saman paikan kymmenen edellisen vuoden sää samoina päivinä (ERA5-arkisto).
- Haku tehdään vasta, kun avaat Viikko-sivun, ja tulos pysyy voimassa kuusi tuntia (vertailusää kuukauden), joten sovelluksen avautuminen ei hidastu. Jos parviennuste ei vastaa, seitsemän päivän ennuste toimii kuten ennenkin.

## 1.7.1 – Gemini vaihtaa varamalliin, kun malli on ruuhkautunut

- **Gemini ei jää jumiin ruuhkautuneeseen malliin.** Uusimmat Gemini-mallit (esim. gemini-3.8-flash) vastaavat ajoittain Googlen päässä palvelinvirheellä tai ilmoituksella, että malli on ylikuormittunut. Aiemmin chat ja selitykset putosivat silloin sovelluksen omaan laskentaan. Nyt sovellus kokeilee automaattisesti enintään kahta muuta Flash-mallia (ensin gemini-flash-latest) vaihtamatta asetusta, joten valittu malli on taas käytössä heti, kun se vastaa.
- "Testaa yhteys" kertoo nyt virheen tarkemman syyn (tilakoodi ja Googlen viesti) ja ilmoittaa, jos vastaus tuli varamallilta.

## 1.7.0 – Kuutio leijuu säätaivaalla

- **Tavallinen näyttötila takaisin.** Koko näytön tilassa Android vaihtoi ikkunan kokoa aina, kun palkit vedettiin esiin, ja välillä yläreunaan jäi musta kaistale. Sovellus avautuu taas tavallisessa tilassa: puhelimen ylä- ja alapalkki näkyvät, eikä näkymä hypi. Muutos tulee voimaan, kun Chrome päivittää asennetun sovelluksen (yleensä muutaman päivän sisällä), tai heti, kun sovelluksen poistaa aloitusnäytöltä ja lisää uudelleen.
- **Kuutio pysyy palkkien välissä.** Sivuja käännettäessä kuutio pienenee hieman ja pysyy kokonaan näkyvällä alueella, vähintään 8 px irti puhelimen ylä- ja alapalkista, joten kääntyvä kuutio ei enää katoa palkkien alle.
- **Kuution takana elävä säätaivas.** Kun kuutiota kääntää, sen taakse aukeaa nykyisen sään mukainen liikkuva taivas: päivällä sininen taivas ja aurinko, yöllä tähdet ja kuun vaihe, pilvet ajelehtivat tuulen suuntaan, ja sade, lumi ja ukkosen salamat näkyvät. Kerrokset liikkuvat eri tahtiin kääntämisen mukana (syvyysvaikutelma). Taivas piirretään vain käännön aikana, joten levossa se ei kuluta akkua.

## 1.6.1 – Näkymä ei muuta kokoaan yläreunasta vedettäessä

- Korjaus: versiossa 1.6.0 kameran varaus kasvoi jokaisen käynnistyksen ensimmäisellä vedolla yläreunasta (puhelin kertoo oikean yläreunan vasta, kun palkit näkyvät), ja koska kotisivun kuutio mitoitetaan jäljelle jäävän korkeuden mukaan, koko näkymä muutti kokoaan. Nyt suurin havaittu yläreuna tallennetaan laitteelle: kasvu tapahtuu vain kerran, ja sen jälkeen asettelu on joka käynnistyksellä sama.

## 1.6.0 – Varoitukset kolmiossa, etukamera ei peitä yläpalkkia

- **Varoitukset eivät vie etusivulta tilaa.** Varoituskortit on korvattu alapalkin kolmiolla (Kysy SääÄlyltä- ja karttapainikkeen välissä). Kolmiossa on varoitusten ja huomioiden määrä, ja sen väri on vakavimman virallisen varoituksen väri (keltainen, oranssi, punainen); pelkät SääÄlyn omat huomiot näkyvät katkoviivalla ja vanha varoitustieto harmaana. Napautus avaa paneelin, jossa ovat kaikki varoitukset ja huomiot yksityiskohtineen. Etusivun tuntirata ei enää kutistu varoitusten mukaan.
- **Etukamera ei peitä Tänään-painiketta.** Koko näytön tilassa Android ei kerro kameran kohtaa, joten yläpalkille varataan nyt vähintään 32 px; jos puhelin ilmoittaa palkkien näkyessä suuremman yläreunan, sitä käytetään.

## 1.5.2 – Näkymä pysyy paikallaan, kun puhelimen palkit käyvät näkyvissä

- Kun koko näytön tilassa vetää näytön reunasta, puhelimen palkit tulevat hetkeksi näkyviin. Aiemmin koko näkymä aseteltiin silloin uudelleen: tuntirata pieneni ja "Kysy SääÄlyltä" -palkki hyppäsi ylös ja takaisin. Nyt sovellus pitää täyden korkeuden ja palkittoman tilan reunavaraukset, joten mikään ei liiku; palkit näkyvät läpinäkyvinä sisällön päällä ja häviävät taas.
- Näppäimistön avautumista seurataan edelleen, joten chatin kirjoituskenttä ei jää näppäimistön alle.

## 1.5.1 – Koko näytön tila

- Aloitusnäytöltä avattu SääÄly käyttää nyt koko näyttöä: puhelimen yläpalkki (kello, akku) ja alapalkki (navigointinapit) ovat piilossa, ja taivas ja sivukuutio täyttävät koko ruudun. Palkit saa hetkeksi esiin pyyhkäisemällä näytön ylä- tai alareunasta; Androidin takaisin-ele toimii kuten ennenkin. Sisältö väistää kameran loven.
- Muutos tulee voimaan, kun Chrome päivittää asennetun sovelluksen (yleensä muutaman päivän sisällä), tai heti, kun sovelluksen poistaa aloitusnäytöltä ja lisää uudelleen.

## 1.5.0 – Lumen määrä senttimetreinä

- **Lumisade kerrotaan senttimetreinä.** Aiemmin sovellus kertoi kaikesta sateesta vain vesimäärän millimetreinä. Nyt lumisateesta näkyy lumen määrä: "Lunta 0,7 cm (vettä 1,1 mm) tunnissa", päivän rivillä "lunta 18 cm (vettä 26 mm)" ja viikkolistassa "18 cm". Räntäsateesta näkyy vesimäärä ja arvio lumen osuudesta: "räntää 2,0 mm (lunta noin 0,6 cm)".
- Sama koskee sääkaaviota, chatin vastauksia ("Yhteensä noin 1,4 cm lunta (vettä 2,0 mm)") ja Geminille annettavaa dataa.
- Lumen syvyys on arvio: 1 mm vettä on noin 0,7 cm lunta, sama kerroin kuin säämallien lumisademuuttujassa. Märkä nuoska painuu vähemmäksi ja kova pakkaslumi on kuohkeampaa.

## 1.4.3 – Rännälle oma kuvake

- Räntä näkyy nyt omalla 3D-kuvakkeellaan: pilvi, jonka alla pisara, lumihiutale ja pisara. Aiemmin räntä käytti sadekuvaketta, joten sitä ei erottanut vesisateesta. Kuvake on koottu sade- ja lumikuvakkeista, joten se on samaa tyyliä (päivä- ja yöversio).

## 1.4.2 – Pilviennuste ei kuluta sääpalvelun kutsurajaa loppuun

- **Korjaus:** kartan Pilvet-välilehti saattoi näyttää "Ennuste ei vastannut juuri nyt". Open-Meteon ilmainen rajapinta laskee jokaisen kartan ruudukon pisteen omaksi kutsukseen (raja 600 minuutissa). Versiosta 1.2.0 alkaen kartan avaus teki kaksi 250 pisteen hakua, ja jokainen siirto tai zoomaus saattoi tehdä uuden, joten raja täyttyi nopeasti.
- Nyt ruudukko haetaan yhdellä haulla (kaikki 48 tuntia ja 15 minuutin sade), enintään 200 pisteellä, ja pienet kartan siirrot eivät käynnistä uutta hakua. Kartan avaus kuluttaa 200 kutsua aiemman 500:n sijaan.
- Jos raja silti täyttyy, kartta kertoo syyn ("Sääpalvelun kutsuraja täyttyi hetkeksi") eikä yritä uudelleen ennen kuin minuutti on kulunut; sitten se hakee itse.

## 1.4.1 – Karttapohja OpenStreetMapista, selkeä malliennuste

- **Korjaus: karttapohja.** Version 1.4.0 karttatiilet (CARTO) näyttivät puhelimessa vain tekstiä "API KEY REQUIRED", koska palvelu vaatii nykyään avaimen. Karttapohja tulee nyt suoraan OpenStreetMapista: tiet, taajamat ja kadut näkyvät, yöllä kartta on tummennettu sovelluksen väreihin. Kaupunkien nimet piirretään sateen päälle.
- **Selkeä malliennuste.** Malliennusteen sade näytetään samoilla Ilmatieteen laitoksen tutkan väreillä kuin tutka ja tutkaennuste, selkeinä vyöhykkeinä (0,1 / 0,3 / 0,7 / 1,5 / 3 / 6 / 10 / 20 / 40 mm/h) eikä haaleana liukuvärinä. Lumi omalla sinivioletilla asteikollaan. Selite kertoo rajat.
- Kartta hakee tiiliä vähemmän: avattaessa noin 18 ja siirrettäessä noin 6 (ennen 36 ja 12), eikä mitään haeta kesken sormella liikuttamisen.

## 1.4.0 – Tarkka kartta, selkeä tutkaennuste ja oma sijainti

- **Selkeä tutkaennuste.** Ennustekuvat eivät enää haalistu läpinäkyviksi eivätkä sumene: ne näyttävät samoilta kuin havaitut tutkakuvat, Ilmatieteen laitoksen väreillä ja terävin reunoin. Ennusteen epävarmuuden kertoo aikajanan merkintä ("tutkaennuste +45 min").
- **Tarkka karttapohja.** Kartalla näkyvät nyt tiet, taajamat ja paikannimet (OpenStreetMap-aineisto, CARTO): päivällä vaalea, yöllä tumma. Paikannimet ovat sadetutkan päällä, joten ne näkyvät sateessakin. Kartan voi zoomata katutasolle. Lähelle zoomatessa kadut näkyvät sateen läpi; alueellisessa näkymässä tutka on täysin peittävä. Jos karttapalvelu ei vastaa, käytetään sovelluksen mukana tulevaa pohjaa kuten ennenkin.
- **Oma sijainti kartalla.** Puhelimen GPS-sijainti näkyy sinisenä pisteenä tarkkuusympyrän kanssa, jos sijainti on jo sallittu tai käytät omaa sijaintia. Uusi **Näytä sijaintini** -painike kysyy luvan ja keskittää kartan sinuun. Pelkkä kartan avaaminen ei kysy lupaa. Sijaintia ei lähetetä minnekään, ja seuranta pysähtyy, kun kartta suljetaan.
- Tummassa teemassa kartan paneeli ja painikkeet ovat nyt lähes peittäviä, jotta teksti erottuu kirkkaan tutkan päällä.

## 1.3.0 – Uusi logo, joka seuraa aurinkoa

- **Uusi merkki:** hehkuva aurinkopallo ja sen edessä punottu kromirata, sama aihe kuin kotisivun tuntiradassa, pastellitaivaalla. Korvaa vanhan tummansinisen kuvakkeen, joka oli edellisestä värimaailmasta.
- **Logo vaihtaa väriä auringon mukaan:** aamu (persikka ja ruusu), päivä (pastelli), ilta (violetti ja vaaleanpunainen aurinko) ja yö (tumma violetti, aurinko vaihtuu kuuksi). Värit liukuvat samoilla rajoilla kuin taustan taivas. Elävä logo näkyy selaimen välilehden kuvakkeena sekä Tietoja-paneelissa ja tervetulokortissa.
- Aloitusnäytön kuvake on uusi merkki päivän väreissä. Puhelin ei päivitä asennetun sovelluksen kuvaketta ajon aikana, joten se ei vaihda väriä. Androidissa kuvake päivittyy itsestään muutaman päivän kuluessa; iPhonessa sovellus pitää lisätä aloitusnäytölle uudelleen.
- iPhonelle oma 180 px:n kuvake täydellä taustalla, ja Androidin käynnistysruudun tausta on nyt pastelli tummansinisen sijaan.

## 1.2.1 – Tihku ei ole "kuivaa"

- Korjaus: etusivu saattoi sanoa "Kuivaa koko päivän", vaikka sääkuvake ja kuvaus näyttivät tihkua. Otsikko laski sateeksi vain tunnit, joilla useampi malli ennustaa vähintään 0,2 mm, kun kuvake näyttää sadetta jo 0,1 mm:stä. Nyt heikko sade kerrotaan samalla rajalla kuin kuvakkeessa: "Ajoittain tihkua klo 19 asti." tai "Kuivaa klo 17 asti, sitten tihkua." Sateenvarjoa tihkulle ei edelleenkään suositella.
- Sama korjaus Tunnit-sivun ja huomisen otsikkoon sekä chatiin ("Tänään vain tihkua: klo 17–20, yhteensä noin 0,4 mm." eikä "Tänään ei sada: poutaa").
- Kun tutka sanoo, ettei nyt sada, kuluvan tunnin tihku ei muuta otsikkoa (kuten sadejaksoissakin).

## 1.2.0 – Tutka 5 minuutin välein ja ennuste 48 tuntiin

- **Tutka 5 minuutin välein.** Suomessa tutkakartta käyttää Ilmatieteen laitoksen tutkaa (5 minuutin välein, viimeiset 2 tuntia). Suomen ulkopuolella ja varalla RainViewer (10 minuutin välein).
- **Tutkaennuste 2 tuntia eteenpäin.** Sovellus laskee sadealueiden liikkeen viimeisistä tutkakuvista ja siirtää sadetta eteenpäin 5 minuutin välein. Ennuste haalenee ajan myötä, koska se ei näe uusien kuurojen syntymistä.
- **Säämallien sade-ennuste 48 tuntiin.** Tutkaennusteen jälkeen aikajana jatkuu Open-Meteon sade-ennusteella: 15 minuutin välein noin 6 tuntia eteenpäin ja sen jälkeen tunneittain kahteen vuorokauteen (tunnit 25–48 haetaan vasta, kun aikajanaa vedetään sinne).
- Yksi aikajana kertoo, mitä katsot: "klo 14.35 · havainto", "klo 15.20 · tutkaennuste +45 min", "ti klo 09 · malliennuste". Selite ja lähdemaininta vaihtuvat sen mukaan, ja Ilmatieteen laitoksen tutkalla selite käyttää sen omaa väriasteikkoa.
- Pilvet-välilehti näyttää edelleen pilvisyyden vuorokauden ajalta.

## 1.1.0 – Parhaat ajat ja ennusteiden osuvuuden mittaus

- **Parhaat ajat.** Tunnit-sivulla kerrotaan paras aika kävelylle, lenkille ja pyöräilylle tänään tai huomenna ("klo 15–17 · hyvä"). Napautus kertoo perustelut (kuivaa, tuuli heikkenee, pakkasta −8°, tuntuu −14°, pimeää) ja varaukset ("sade voi alkaa jo klo 16 mallista riippuen"). Laskenta on sääntöpohjainen: sade, tuuli ja puuskat, tuntuva lämpötila, liukkaus, pimeys, ukkonen, ilmanlaatu ja siitepöly; pyöräily on tuulelle herkin, lenkki kestää kylmää paremmin. Jos hyvää aikaa ei ole, sovellus sanoo sen ja kertoo vähiten huonon hetken. Ilmatieteen laitoksen varoitus näytetään aina ensin.
- Chat vastaa samalla laskennalla: "Milloin paras aika lenkille?", "Kannattaako pyöräillä töihin huomenna aamulla?". Gemini saa samat ajat.
- **Ennusteiden osuvuuden mittaus alkoi.** GitHub Actions tallentaa kuuden tunnin välein kymmenen sääaseman ennusteet ja vertaa niitä myöhemmin havaintoihin. Varmuus-sivun kortti "SääÄlyn osuvuus" kertoo tulokset, kun vertailudataa on kaksi viikkoa ("lämpötila osui keskimäärin ±1,1°", "kun satoi, sade oli ennusteessa 8 kertaa 10:stä", vertailu parhaaseen yksittäiseen malliin). Chat kertoo saman.
- Korjaus: "Milloin kannattaa lähteä ulos?" ei enää tarkoita Lahtea.

## 1.0.1 – Kesäaika, rehellisempi Varmuus ja automaattiset testit

- **Kesä- ja talviaika.** Ennusteen tunnit haetaan nyt UTC-aikaleimoina, ja paikallinen aika lasketaan jokaiselle tunnille erikseen. Kellonsiirron jälkeiset tunnit ovat oikeassa kohdassa, eikä syksyn toistuva tunti (klo 3 kahdesti) sekoita aikajanaa. Uudet regressiotestit kattavat kevään ja syksyn siirtopäivät.
- **Varmuus kertoo, mitä se mittaa.** Sivu sanoo "Tänään mallit samaa mieltä" eikä "luotettava": mittari on mallien yksimielisyys, ei havainnoista mitattu osuvuus. Selitysteksti ja chatin vastaus kertovat saman.
- **Automaattiset testit GitHubissa.** Jokainen muutos ajaa buildin, yksikkötestit kolmessa aikavyöhykkeessä, julkaistujen tiedostojen tarkistuksen ja selaintestit. `npm test` tekee buildin ensin.
- README: käyttöehdot ja lisenssit lähteittäin, myös mitä kaupallinen käyttö vaatisi.

## 1.0.0 – Suosikkipaikat, ilmanlaatu ja siitepöly, saavutettavuus

Uutta

- **Suosikkipaikat.** Paikkapaneelissa voi tallentaa tähdellä enintään kahdeksan paikkaa; talo merkitsee kodin, joka on aina ensimmäisenä. Jokaisesta suosikista näkyy nykyinen lämpötila ja sää (kaikki yhdellä kevyellä haulla, vasta kun paneeli avataan). Äsken katsottu paikka avautuu heti muistista ja päivittyy taustalla. Chat tunnistaa suosikit nimeltä, myös taivutettuna ("Särkisalossa").
- **Ilmanlaatu, siitepöly ja UV** (Open-Meteo / CAMS). Kotisivulla pienet pillerit otsikon alla vain, kun niillä on merkitystä (siitepöly kohtalainen tai enemmän, ilmanlaatu huono, UV 3 tai yli). Huono ilmanlaatu ja erittäin runsas siitepöly näkyvät SääÄlyn huomiona varoitusrivillä. Tunnit-sivun avattu tunti näyttää ilmanlaadun, UV:n ja siitepölyn lajeittain (leppä, koivu, heinät, pujo, tuoksukki) neuvoineen, ja Viikko-sivun päivä kertoo runsaan siitepölyn ja UV:n.
- Chat vastaa siitepöly-, ilmanlaatu- ja UV-kysymyksiin omalla laskennalla ("Kukkiiko koivu huomenna?", "Tarvitsenko aurinkovoidetta?"). Gemini saa samat tiedot.
- **Pikakuvakkeet.** Aloitusnäytön kuvaketta painamalla pitkään pääsee suoraan chattiin, karttaan, Tunteihin tai Viikkoon.
- **Ilman verkkoa** sovellus kertoo selvästi: "Ei verkkoyhteyttä. Näytetään ennuste klo 9.05 (2 h sitten)."

Laatu ja korjaukset

- Mallivertailu näytti aukon jälkeen edellisen tunnin luvut; "nyt" saattoi hypätä ennusteen loppuun, jos nykyinen tunti puuttui datasta.
- Viikon sateen todennäköisyys painottaa malleja samoin kuin sateenvarjoneuvo, joten sivut eivät enää ole eri mieltä.
- Tutkan "seuraava tunti" on tunti myös silloin, kun tutka antaa 15 minuutin välein.
- Chat ei enää väitä datasta puuttuvaa tuntia ennusteen ulkopuoliseksi.
- Paikkahaku kestää virheelliset vastaukset; nimettömiä tai koordinaatittomia tuloksia ei näytetä.
- Nopea paikan vaihto: edellisen paikan nimi, tutka tai havainto ei enää jää uuden paikan päälle eikä viivästytä sitä. Rikkinäinen välimuisti ei pysäytä automaattista päivitystä.
- Varoitustiedon kellonaika näytetään paikan ajassa, ei puhelimen aikavyöhykkeessä.

Saavutettavuus ja suorituskyky

- Kaikki näkymät läpäisevät axe-tarkistuksen (WCAG 2.2 AA) ilman huomautuksia: painikkeiden nimet alkavat näkyvällä tekstillä, etusivun otsikko on otsikko ruudunlukijalle, kartan välilehdet on merkitty oikein. Pieni toissijainen teksti on hieman tummempi (vaalea teema) ja vaaleampi (tumma teema), jotta kontrasti riittää kaikilla taivailla.
- Taivasanimaatio piirtyy tasaisella tahdilla eikä herää taustalla, kun chat tai kartta on auki (chatissa kirjoittaminen kuormittaa suoritinta murto-osan entisestä). Kuution kääntö tekee noin kolmanneksen entisestä työstä, ja kartta ei toista kehyksiä piilossa.
- Service worker tallentaa jokaisen tiedoston vain kerran (osoitteen parametrit eivät kasvata välimuistia), ei tallenna osittaisia vastauksia ja käyttää navigoinnin esilatausta.

## 0.8.0 – Koko näytön kuutio, tutka ja pilviennuste kartalla

Kuutio

- **Koko näyttö kääntyy.** Kuution kyljet ovat nyt koko näytön kokoisia: taivas, yläpalkki, ilmoitukset, varoitukset ja alapalkki kääntyvät sivun mukana, ja kuution ympärillä näkyy syvä tausta. Levossa näkymä on ennallaan.

Kartta

- **Tutka ja Pilvet.** Alapalkin uusi karttapainike (Kysy SääÄlyltä -pillerin vieressä) avaa koko näytön kartan. Tunnit-sivun tutkakortissa on lisäksi Kartta-painike.
- **Tutka** näyttää havaitun sateen viimeisen kahden tunnin ajalta 20 minuutin välein (RainViewer). Kehykset toistuvat automaattisesti, ja liukusäätimellä voi valita ajan ("klo 13.30 · uusin", "klo 11.30 · 2 t sitten").
- **Pilvet** näyttää säämallien pilvisyyden ja sateen seuraavalle vuorokaudelle tunneittain (Open-Meteo, noin 40–60 km:n ruudukko, lähelle zoomatessa tiheämpi). Lumi näkyy omalla värillään.
- Kartta liikkuu sormella ja zoomautuu nipistämällä, kaksoisnapautuksella tai painikkeilla. Keskitä-painike palauttaa oman paikan keskelle.
- Pohjakartta (rannikot, järvet ja rajat) tulee sovelluksen mukana (Natural Earth): Pohjoismaat tarkkana, muu Eurooppa karkeampana. Karttapohjaa ei siis haeta karttapalvelusta.
- Kartta sulkeutuu ×:stä, Esc-näppäimellä ja Androidin takaisin-eleellä.

Korjaukset

- Asetusten, chatin tai kartan sulkeminen Tunnit-, Viikko- tai Varmuus-sivulla ei enää palauta Kotiin.

## 0.7.1 – Sivukuutio

- **Sivut ovat nyt kuution kyljet.** Koti, Tunnit, Viikko ja Varmuus ovat näytön kokoisen kuution neljä kylkeä. Kuutio kääntyy sormen mukana; irrotus kääntää sen lähimmälle kyljelle ja nopea pyyhkäisy seuraavalle. Kuutio jatkaa ympäri: Varmuudesta eteenpäin tulee Koti ja Kodista taaksepäin Varmuus.
- Kääntyessään kyljet ovat pehmeäkulmaista huurrelasia, jossa on vaaleat reunat ja varjostus. Levossa sivu on litteä ja teksti terävä kuten ennenkin. Alapalkin pisteet seuraavat kääntöä, ja pisteistä kuutio kääntyy lyhintä reittiä.
- Sivujen vieritys, vedä päivittääksesi, päivän tuntinauha ja sääkaavio toimivat kuten ennenkin. Veto ei ole napautus, joten kääntö ei valitse radalta tuntia. Piilossa olevat kyljet eivät ole ruudunlukijan eivätkä sarkaimen ulottuvilla.
- Kun puhelimessa on valittu vähemmän liikettä, sivu vaihtuu häivyttäen ilman 3D-kääntöä.

## 0.7.0 – Arvion korjaukset: neljä sivua ja selkeämpi etusivu

Etusivu

- **Otsikko kertoo ensin olennaisen.** Kuivana päivänä takkisuositus ja mihin asti on kuivaa ("Välikausitakki tai tuulitakki. Kuivaa koko päivän."), sateella sateenvarjo ja sateen todellinen alkamis- tai loppumisaika ("Sade alkaa klo 16."). Kun tutkaennuste on käytettävissä, aika tulee tutkasta minuutteina ("Sade alkaa noin 20 min kuluttua."). Pieni lisärivi kertoo liukkauden, puuskat tai seuraavan sateen ("Seuraava sade ma klo 11.").
- Sankarissa on tämän päivän alin ja ylin lämpötila; maakunta näkyy yläpalkissa paikan alla.
- **Huomenna** vaihtaa koko etusivun huomiseen: otsikko, sankari ja rata alkavat huomisaamusta.
- Radan tunnin napautus näyttää tunnin tiedot sankarissa samalla sivulla; "×" palaa nykyhetkeen.
- Etusivu mahtuu yhdelle ruudulle myös 360 px:n puhelimessa kahden varoituksen kanssa. Hyvin lyhyellä ruudulla sivu vierii, eikä mikään jää alapalkin alle.
- Etusivulta poistettiin SääÄly kertoo -kortti, faktakortti, mallirivi, sääkaavio, kuivan sään tutkarivi ja "Lisää Gemini-avain" -painike. Ne löytyvät nyt omilta sivuiltaan tai asetuksista.
- **Varoitusrivi**: viralliset varoitukset värirenkaalla, omat huomiot katkoviivalla, tiivis kaksirivinen yhteenveto (alue, lähde ja teksti avautuvat napautuksella). Jos varoituksia ei voitu tarkistaa tai tieto on yli 90 minuuttia vanha, näkyy pieni merkki "Varoitustieto klo 4.24 · tarkista Ilmatieteen laitokselta".

Sivut

- **Neljä pyyhkäistävää sivua**: Koti, Tunnit, Viikko ja Varmuus. Alapalkin pisteet näyttävät sivun ja vievät suoraan sinne; Androidin takaisin-ele palaa kotisivulle. Ensimmäisellä kerralla vihje kertoo pyyhkäisystä.
- **Tunnit**: 13 tuntia ja painike "Näytä 48 tuntia". Rivin napautus avaa tunnin tiedot paikallaan (tuntuu kuin, tuuli ja puuskat, sade, pilvisyys ja mallien ero, lähimmän aseman havainto, "Kysy tästä tunnista"). Lista/Kaavio-valinta; sääkaaviossa 3D-sääkuvakkeet. Kun sade on alle kahden tunnin päässä, tutkan sadekäyrä näyttää seuraavat 2 tuntia. Tyhjät 0 %:n palkit ja viivat poistettiin.
- **Viikko**: otsikko kertoo viikon suunnan ja sadepäivät ("Pakkanen hellittää lauantaina."), viikonlopun yhteenveto ja liukkaat päivät. Lämpötilavälit kromikapseleina; päivän napautus avaa sen tunnit.
- **Varmuus**: yksi mittari tänään ja huomenna (luotettava, melko luotettava, epävarma) ja kahdeksan helmeä, yksi kullekin mallille sen mukaan, paljonko malli poikkeaa SääÄlyn ennusteesta. Teksti kertoo, mistä epävarmuus tulee ("sade alkaa klo 15–17 mallista riippuen"). Lähimmän sääaseman havainto kertoo, osuuko ennuste juuri nyt.

Chat ja asetukset

- Chatin lähdevalitsin siirtyi asetuksiin (Lisäasetukset). Chatissa lukee "Vastaa: Oma laskenta · vaihda".
- Chat aukeaa yhteenvedolla nykyhetkestä; uudet kysymysehdotukset (seuraava sade, huominen, viikonloppu, lenkki, toinen paikkakunta).
- Asetukset uudessa järjestyksessä: päivitys ja sijainti, pukeutuminen, päivitysväli, ulkoasu ja tiedot. Lisäasetuksissa ovat vastausten lähde, Gemini ja diagnostiikka.

Ulkoasu

- Inter Display -fontti (tulee sovelluksen mukana, OFL-lisenssi), täysmittainen miinusmerkki ja tummempi toissijainen teksti, jotta pieni teksti erottuu vaalealla taivaalla.
- Ei laatikoita: kromipunos tuntilistassa, kromikapselit viikossa ja 3D-helmet varmuudessa. Paneelit, painikkeet ja sääkaavio uudistettu samaan tyyliin.
- Hämärä on sininen hetki eikä harmaa; sade on rauhallisempi ja harvempi.

Uusi lähde

- **Lähimmän sääaseman havainto** Ilmatieteen laitoksen avoimesta datasta (enintään 35 km:n päästä ja 90 minuuttia vanha). Näkyy Tunnit- ja Varmuus-sivuilla, jos palvelu sallii selaimen haun; muuten sovellus toimii ilman sitä.

Korjaukset

- Keskiyö: teksteissä "keskiyöllä" ja "keskiyöhön", sarakkeissa tunnit kahdella numerolla (23, 00, 01).
- Tunnit-sivun otsikko käyttää tutkaa samoin kuin etusivu, joten sivut eivät kerro sateesta eri aikoja.
- Sumun taustan piirtovirhe korjattu.
- Selaimen vaaraton ResizeObserver-ilmoitus ei enää avaa virhenäyttöä.

Ei vielä tässä versiossa

- Tutkakartta. Ilmatieteen laitoksen karttatasoja ja sopivaa taustakarttaa ei voitu varmistaa toimiviksi, joten kartta tulee myöhemmin. Tutkan sadekäyrä on Tunnit-sivulla.

## 0.6.0 – Hyväksytty konsepti käyttöön

- **Elävät pastellitaustat** aamulle, päivälle, illalle ja yölle (yö on violetti, ei lähes musta). Yläpalkissa on paikkapilleri, Tänään/Huomenna-valitsin ja valikkopainike; alalaidassa lasinen "Kysy SääÄlyltä" -pilleri. Päivitys ja "Käytä sijaintiani" ovat asetuksissa.
- **Tunnit**: pystylista 24 tunnille, jossa jokaisella tunnilla on kuvake, lämpötila ja sateen todennäköisyyspalkki. Otsikko kertoo, milloin sade alkaa tai loppuu.
- **Viikko**: kromikapselit lämpötilaväleille ja viikon yhteenveto otsikossa. Päivän napautus avaa edelleen sen tunnit.
- **Varmuus**: helmirypäs näyttää, kuinka samaa mieltä säämallit ovat tänään ja huomenna.
- Sateenvarjolause mahtuu kahdelle riville, ja radan tuntiobjektit on sijoiteltu uudelleen niin, etteivät ne peitä tekstiä.

## 0.5.0 – Uusi etusivu

- **Etusivu rakennettu uudelleen**: iso lihavoitu lämpötila, pehmeä 3D-kuvake, iso sateenvarjolause ja pieni takkirivi ilman laatikoita. Tänään/Huomenna-valinta on lauseen alla.
- **Kromirata**: seuraavat 12 tuntia kulkevat radalla, ja jokaisella tunnilla on oma sääobjekti, lämpötila ja kellonaika. Tunnin voi napauttaa. Yöllä rata ja tausta ovat tummat.
- Mitoitus skaalautuu ruudun leveyden mukaan (360–480 px). Tutkalause, lisähuomiot ja päivän ääriarvot ovat hiljaisena osiona radan alla.

## 0.4.0 – Pehmeä pastelliteema ja päivän tuntiennuste

- **Uusi ulkoasu**: päivällä ja aamu- ja ilta-auringossa taivas on pastellinen (persikka, vaaleanpunainen, laventeli, taivaansininen) ja teksti tumma indigo; yöllä tumma teema säilyy. Teema vaihtuu auringon korkeuden mukaan ja myös selaimen teemaväri seuraa sitä. Sade ei harmauta vaaleaa taivasta kokonaan.
- **3D-sääkuvakkeet**: aurinko, kuu, pilvet, sade, lumi ja ukkonen ovat pehmeitä helmiäisobjekteja (esirenderöidyt kuvat, toimivat ilman verkkoa). Käytössä sankarissa, tuntinauhassa ja päiväennusteessa; sumulle on oma raitakuvake. Sankarin kuvake kelluu hitaasti (ei, kun liikettä on vähennetty).
- **Kromiraita** kulkee tuntinauhan ruutujen alla ja vierii niiden mukana.
- **Päivän tunnit**: kun napautat päivää päiväennusteessa, sen tunnit avautuvat päivän alle (tänään nykyhetkestä alkaen, muut päivät klo 07 kohdalta). Tunnin valinta pitää päivän auki, uusi napautus sulkee sen. Napautus ei enää vie sivua tekoälykortille.
- Muutokset käyttöliittymän katseluun: kaaviot, ilmoitukset, varoitukset, asetukset ja chat toimivat myös vaalealla teemalla.

## 0.3.2 – UI- ja UX-arvioiden korjaukset

- Vastauskaista: takki ja sateenvarjo aina kahdessa sarakkeessa, tutkalause niiden alle; huomiokaista näyttää vakavimman täysrivinä ja loput yhtenä tiivistettynä rivinä. Vastaus mahtuu 360 px:n ruudulle.
- Uusi Tänään/Huomenna-valinta vastauskaistan otsikossa; chat-ehdotukset päivitetty.
- Sateenvarjokaistan teksti kertoo, mihin asti sadetta ei ole ja milloin seuraava sade alkaa ("ei sadetta klo 21 asti · seuraava sade huomenna klo 00"). Sadejaksojen päättymisaika on sama kaikissa teksteissä.
- Jos virallisia varoituksia ei voitu tarkistaa (yhteysvirhe, vanhentunut peili, offline), etusivu kertoo sen ja linkittää Ilmatieteen laitoksen varoituksiin.
- Paikannimen tunnistus: pienellä kirjoitettu sana ("lapsen", "kotona") ei enää tulkitu paikaksi, paikallissijat ("lapuassa", "lahdessa") toimivat.
- Valintapainikkeiden korkeus 44 px.

## 0.3.1 (2026-11)

Korjaukset

- **Viralliset varoitukset toimivat nyt.** Puhelimen diagnostiikka osoitti, ettei Ilmatieteen laitoksen syöte (`alerts.fmi.fi`) salli selaimen suoraa hakua. GitHub Actions hakee syötteen itse neljännestunnin välein (`.github/workflows/mirror-warnings.yml`, `tools/mirror-warnings.mjs`) ja tallentaa tiivistelmän haaraan `warnings-data`; sovellus lukee sen osoitteesta `raw.githubusercontent.com` (CSP päivitetty) ja valitsee oman alueen laitteella. Peili tarkistetaan tarkasti (muoto, koordinaattirajat, koot), yli kuusi tuntia vanhaa ei käytetä, ja tyhjää peiliä ei kirjoiteta, jos syötteen muoto näyttää muuttuneen.
- Peili on testattu oikealla Ilmatieteen laitoksen aineistolla (17.11.2026: 7 varoitusta, 590 kt; liikennesää- ja merituulivaroituksia). Koko-, alue- ja pistemäärärajat mitoitettiin sen mukaan reilusti yläkanttiin, ja testeissä on pieni oikea näyte.
- **Diagnostiikka erottaa vian syyn**: palvelu vastaa mutta selain ei saa lukea sitä (CORS), tietoturvapolitiikka (CSP) esti haun, ei yhteyttä, HTTP-virhe tai virheellinen peili.
- Gemini-avaimen kenttä: avain tarkistetaan (välilyönti ja erikoismerkit eivät tallennu), tallennuksen epäonnistuminen kerrotaan, kenttä ei ole salasanakenttä, ja tekoälyvastausten välimuisti on rajattu 50 vastaukseen.

## 0.3.0 (2026-11)

Uutta

- **Sääkaavio**: lämpötila (vaihteluväli), sade (mediaani ja vaihteluväli), tuuli ja puuskat, aurinko ja yö yhdessä kuvassa. Aikavälit 24 h, 48 h ja 7 pv. Kosketus, vetäminen ja nuolinäppäimet tarkastavat kohdan; saatavilla myös taulukkona ja ruudunlukijalle.
- **Tutkaennuste** (MET Norway Nowcast, Pohjoismaat): "Tutkan mukaan sade alkaa noin 15 min päästä", "Sataa nyt (heikkoa). Tutkan mukaan sade päättyy noin 20 min päästä". Näkyy vastauskaistalla ja chatissa ("Sataako vielä?"). Kohina (yksittäinen heikko tutka-askel) suodatetaan, yli 30 min vanhaa ennustetta ei käytetä.
- **Viralliset säävaroitukset** Ilmatieteen laitoksen CAP-syötteestä: väri (keltainen, oranssi, punainen), voimassaoloaika ja ohje; valitaan laitteella pisteen ja monikulmion leikkauksella, joten sijaintia ei lähetetä. Omat huomiot, jotka virallinen varoitus jo kattaa, piilotetaan; rivejä on enintään kolme.
- **Chatin suomen ymmärrys** (asiantuntijan 08 paketti): ääkköseton kirjoitus, arkikieli ("keli", "kumpparit"), englanninkieliset kysymykset, aikailmaisut ("ens viikolla", "vkl", kellonajat sanoin), paikkojen lempinimet ja kirjoitusvirheet (Hesa, Turus, Åbo, Rovanimellä), uudet aiheet (sataako vielä, pyykki, ajokeli, talvirenkaat, kuu, vertailu päivien ja paikkojen välillä) sekä rehelliset kieltäytymiset. 420 lauseen mittauksessa 68,8 % → 98,3 % (mittaus tehty samalla aineistolla kuin korjaukset; ulkopuolinen taso arvio 85–90 %).
- **Uusi versio saatavilla** -ilmoitus: sovellus vertaa omaa versiotunnustaan tiedostoon `version.json` ja tarjoaa päivityspainikkeen.
- **Akkua säästävä taivas**: animaatio hidastuu ja pysähtyy, kun ruutuun ei kosketa tai akku on vähissä; Asetukset → Ulkoasu → Animaatio -kytkin.
- **Kaatumissuojaus**: rikkinäinen tallennettu tieto ei kaada käynnistystä, ja virhenäytöstä voi tyhjentää tiedot (Gemini-avain säilyy).
- **Tietoturvapolitiikka** (Content-Security-Policy): selain saa ottaa yhteyttä vain sovelluksen käyttämiin palveluihin; testi varmistaa, että lista vastaa koodia.
- Tietoja-näkymässä ja diagnostiikassa **Lisälähteet**: näkyy, vastaako kukin valinnainen lähde kyseisessä laitteessa.

Parannuksia

- Päivitys ei vaivu: haku on keskeytettävissä ja sillä on 10 s aikaraja; rinnakkaiset päivitykset yhdistyvät yhdeksi.
- Service worker uusittu: atomaarinen asennus, 3 s verkkoaikaraja ja välimuistiin palautuminen; vanhat välimuistit siivotaan.
- Sijainti pyöristetään kahteen desimaaliin kaikissa säähauissa.
- Näppäimistökohdistus säilyy uudelleenpiirrossa (myös sääkaavion napautuksen jälkeen).
- Pitkä sadejakso ("25 h") ei enää näy harhaanjohtavana kellonaikavälinä.
- Gemini-avaimen kenttä tarkistaa merkit (välilyönti tai erikoismerkki ei tallennu, ja virheestä kerrotaan selvästi), kertoo jos selain ei voi tallentaa avainta eikä ole salasanakenttä (selain ei tarjoa avaimen tallennusta salasanana). Tekoälyvastausten välimuisti on rajattu 50 vastaukseen.

Tiedossa (ei vielä tehty)

- Kesäaikaan siirtymä: aikaleimat on tarkoitus hakea Unix-aikana ennen 28.3.2027 (nyt Open-Meteon paikallisaika, jonka siirtymäkäyttäytymistä ei ole varmistettu).
- Tutkaennusteen ja varoitussyötteen CORS-tuki on varmistamaton; ne toimivat vain jos palvelut sallivat haun suoraan selaimesta (sovellus hiljenee muuten).
- Automaattinen julkaisuputki (GitHub Actions) vaatii omistajan toimen: Pagesin lähteeksi "GitHub Actions". Siihen asti julkaisu tehdään komennolla `node tools/publish.mjs` (ks. README).

## 0.2.0

Ensimmäinen julkaistu versio: usean mallin yhdistelmäennuste, selityskortti, chat omalla vastausmoottorilla (Gemini valinnainen), animoitu taivas, mallivertailu ja diagnostiikka.
