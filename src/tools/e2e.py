"""Päästä päähän -testit oikealla selaimella (Chromium). Verkkokutsut korvataan esimerkkidatalla,
mutta sovellus käyttää tavallista fetch-polkua. Käyttö: python3 tools/e2e.py"""
import base64, datetime, functools, http.server, json, os, pathlib, re, subprocess, sys, threading
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
NOW_ISO = '2026-10-14T20:04:00+03:00'
NOW_MS = int(datetime.datetime.fromisoformat(NOW_ISO).timestamp() * 1000)
TURKU = (60.4518, 22.2666)

# ---- staattinen palvelin ----
# Oletuksena testataan julkaise/-kansio samasta alipolusta kuin GitHub Pages palvelee sen (/saaaly/).
# E2E_TARGET=root testaa lähdekansion sellaisenaan.
TARGET = os.environ.get('E2E_TARGET', 'julkaise')
if TARGET not in ('julkaise', 'root'):
    sys.exit('E2E_TARGET on julkaise tai root')
SITE = ROOT / 'julkaise' if TARGET == 'julkaise' else ROOT
PREFIX = '/saaaly/' if TARGET == 'julkaise' else '/'
if not (SITE / 'index.html').exists():
    sys.exit('Julkaisukansiota ei ole. Aja ensin: node tools/build.mjs')
SERVER = {'down': False}  # true = palvelin ei vastaa (jäljittelee verkon katkeamista)

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
    def translate_path(self, path):
        if PREFIX != '/':
            if not path.startswith(PREFIX):
                return str(SITE / '_ei_ole_')
            path = '/' + path[len(PREFIX):]
        return super().translate_path(path)
    def send_head(self):
        if SERVER['down']:
            self.close_connection = True
            return None  # yhteys katkeaa vastaamatta, selain näkee verkkovirheen
        return super().send_head()
srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=str(SITE)))
threading.Thread(target=srv.serve_forever, daemon=True).start()
ORIGIN = f'http://127.0.0.1:{srv.server_address[1]}'
BASE = ORIGIN + (PREFIX if TARGET == 'julkaise' else '/index.html')
print(f'Testataan: {TARGET} ({BASE})')

# ---- verkkokutsujen korvaajat ----
cache = {}
net_log = []
gemini_calls = []
GEMINI = {'fail': None}  # esim. 500 tai 429: Gemini-mock vastaa virheellä
CORS = {'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json'}

def mock_data(url, scenario='mixed'):
    key = (url, scenario)
    if key not in cache:
        out = subprocess.run(['node', str(ROOT / 'tools/mock.mjs'), url, scenario, str(NOW_MS)], capture_output=True, text=True, check=True).stdout
        cache[key] = json.loads(out)
    return cache[key]

def data_route(route):
    req = route.request
    net_log.append(req.url)
    if req.method == 'OPTIONS':
        return route.fulfill(status=204, headers=CORS)
    m = mock_data(req.url)
    if 'b64' in m:  # esimerkkitilan tutkakuva (PNG)
        return route.fulfill(status=m['status'], headers={**CORS, 'content-type': m['type']}, body=base64.b64decode(m['b64']))
    route.fulfill(status=m['status'], headers=CORS, body=m['body'])

def gemini_route(route):
    req = route.request
    if req.method == 'OPTIONS':
        return route.fulfill(status=204, headers=CORS)
    if '/models?' in req.url:
        body = {'models': [{'name': 'models/gemini-2.5-flash', 'supportedGenerationMethods': ['generateContent']}, {'name': 'models/gemini-3-flash-preview', 'supportedGenerationMethods': ['generateContent']}]}
        return route.fulfill(status=200, headers=CORS, body=json.dumps(body))
    body = json.loads(req.post_data or '{}')
    gemini_calls.append({'url': req.url, 'key': req.headers.get('x-goog-api-key'), 'body': body})
    if GEMINI['fail']:
        return route.fulfill(status=GEMINI['fail'], headers=CORS, body=json.dumps({'error': {'message': 'testivirhe'}}))
    if 'bad-model' in req.url:
        return route.fulfill(status=404, headers=CORS, body=json.dumps({'error': {'message': 'models/bad-model is not found'}}))
    last = body['contents'][-1]
    ask = ' '.join(p.get('text', '') for p in last['parts'])
    if body.get('tools') and 'Rovaniemellä' in ask and 'functionResponse' not in json.dumps(last):
        parts = [{'functionCall': {'name': 'get_forecast', 'args': {'place': 'Rovaniemi'}}}]
    elif 'functionResponse' in json.dumps(last):
        parts = [{'text': 'Rovaniemellä on **kylmempää** kuin Turussa.'}]
    else:
        parts = [{'text': '**Illalla sataa.** Ota takki mukaan.\n\n- Tuuli on heikkoa\n- Lämpötila laskee'}]
    route.fulfill(status=200, headers=CORS, body=json.dumps({'candidates': [{'content': {'role': 'model', 'parts': parts}, 'finishReason': 'STOP'}]}))

def other_route(route):
    route.fulfill(status=403, headers=CORS, body='{"error":{"message":"estetty testissä"}}')

DATA_RX = re.compile(r'https://(api\.open-meteo\.com|geocoding-api\.open-meteo\.com|air-quality-api\.open-meteo\.com|ensemble-api\.open-meteo\.com|archive-api\.open-meteo\.com|api\.bigdatacloud\.net|api\.met\.no|raw\.githubusercontent\.com|opendata\.fmi\.fi|openwms\.fmi\.fi|api\.rainviewer\.com)/')
TILE_RX = re.compile(r'https://tilecache\.rainviewer\.com/')
tile_log = []

def tile_png():
    """Tutkatiili testiin: läpinäkyvä 256 px kuva, jossa sininen sadealue."""
    from PIL import Image, ImageDraw
    import io
    im = Image.new('RGBA', (256, 256), (0, 0, 0, 0))
    ImageDraw.Draw(im).ellipse([60, 70, 200, 180], fill=(60, 140, 255, 200))
    buf = io.BytesIO()
    im.save(buf, 'PNG')
    return buf.getvalue()

TILE_BYTES = tile_png()

def tile_route(route):
    tile_log.append(route.request.url)
    route.fulfill(status=200, headers={'content-type': 'image/png', 'access-control-allow-origin': '*'}, body=TILE_BYTES)

# Karttatiilet (OpenStreetMap): esimerkkitilan keksityt kuvat (tools/mock.mjs). Kuvio toistuu 4 tiilen välein ja on sama
# kaikilla tasoilla, jotta node-kutsuja on vähän (enintään 16).
OSM_RX = re.compile(r'https://tile\.openstreetmap\.org/')
OSM_URL = re.compile(r'^https://tile\.openstreetmap\.org/(\d+)/(\d+)/(\d+)\.png$')
osm_log = []

def osm_route(route):
    url = route.request.url
    osm_log.append(url)
    m = OSM_URL.match(url)
    if not m:
        return route.fulfill(status=404, headers=CORS, body='ei tiiltä')
    d = mock_data(f'https://tile.openstreetmap.org/10/{int(m[2]) % 4}/{int(m[3]) % 4}.png')
    route.fulfill(status=200, headers={'content-type': 'image/png', 'access-control-allow-origin': '*', 'cache-control': 'max-age=60'}, body=base64.b64decode(d['b64']))

def install(ctx):
    ctx.route(DATA_RX, data_route)
    ctx.route(TILE_RX, tile_route)
    ctx.route(OSM_RX, osm_route)
    ctx.route(re.compile(r'https://generativelanguage\.googleapis\.com/'), gemini_route)
    ctx.route(re.compile(r'https://(nominatim\.openstreetmap\.org|aistudio\.google\.com)/'), other_route)

# ---- apurit ----
passed, failed = [], []
PAGES = []
def check(name, fn):
    try:
        fn()
        passed.append(name)
        print('  ok  ', name)
    except Exception as e:
        failed.append((name, e))
        print('  VIRHE', name, '\n       ', str(e).strip().splitlines()[0][:300])
        for pg in PAGES:  # suljetaan mahdollisesti auki jäänyt paneeli, ettei yksi virhe kaada seuraavia testejä
            try:
                pg.keyboard.press('Escape')
            except Exception:
                pass

def new_page(browser, geo=True, width=412, height=915, **extra):
    ctx = browser.new_context(viewport={'width': width, 'height': height}, device_scale_factor=1, is_mobile=True, has_touch=True, locale='fi-FI', timezone_id='Europe/Helsinki',
                              geolocation={'latitude': TURKU[0], 'longitude': TURKU[1]} if geo else None, permissions=['geolocation'] if geo else [], **extra)
    ctx.clock.set_fixed_time(NOW_ISO)
    install(ctx)
    page = ctx.new_page()
    PAGES.append(page)
    page.errors = []
    page.responses = []  # (osoite, tila) kaikista testipalvelimen vastauksista
    page.on('response', lambda r: page.responses.append((r.url, r.status)) if r.url.startswith(ORIGIN) else None)
    page.on('pageerror', lambda e: page.errors.append(f'pageerror: {e}'))
    page.on('console', lambda m: page.errors.append(f'console: {m.text}') if m.type == 'error' else None)
    return ctx, page

def chat_calls(question):
    """Gemini-kutsut, joissa käyttäjän kysymys on mukana (erottaa chatin selityskortin kutsuista)."""
    return [c for c in gemini_calls if question in json.dumps(c['body']['contents'], ensure_ascii=False)]

def sys_prompt(call):
    return call['body']['systemInstruction']['parts'][0]['text']

CUBE_REST = "document.querySelector('#pages').classList.contains('cube-rest')"

def goto_page(page, i):
    """Kääntää sivukuution pisteiden kautta (0 koti, 1 tunnit, 2 viikko, 3 varmuus) ja odottaa, että se on levossa sivulla."""
    page.click(f'#dots [data-page="{i}"]')
    page.wait_for_function(f"(i) => {CUBE_REST} && window.__saaaly.state.page === i", arg=i, timeout=5000)

def cube_drag(page, x0, x1, y, steps=10, hold=0):
    """Vaakaveto hiirellä (osoitintapahtumat kuten sormella). hold: ms paikallaan ennen irrotusta."""
    page.mouse.move(x0, y)
    page.mouse.down()
    for k in range(1, steps + 1):
        page.mouse.move(x0 + (x1 - x0) * k / steps, y)
        page.wait_for_timeout(16)
    if hold:
        page.wait_for_timeout(hold)
    page.mouse.up()
    page.wait_for_function(f"() => {CUBE_REST}", timeout=3000)

def open_adv(page):
    """Avaa asetukset ja niiden Lisäasetukset-osion (vastausten lähde, Gemini, diagnostiikka)."""
    page.click('[data-act=open-settings]')
    page.evaluate("document.getElementById('advSet').open = true")

def set_mode(page, mode):
    open_adv(page)
    page.click(f'#advSet .modebar .seg[data-mode={mode}]')
    page.click('.sheet-head [data-act=close]')

def ask(page, q):
    page.fill('#msg', q)
    page.click('.send')

def ready(page, name='Turku'):
    page.wait_for_function("(n) => { const s = window.__saaaly && window.__saaaly.state; return s && s.place && s.place.name === n && s.fc && Math.abs(s.fc.lat - s.place.lat) < 0.01 && !s.loading; }", arg=name, timeout=20000)

def expected_temp(lat, lon):
    out = subprocess.run(['node', str(ROOT / 'tools/expected.mjs'), str(lat), str(lon), str(NOW_MS)], capture_output=True, text=True, check=True).stdout
    return json.loads(out)

with sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("PW_CHROMIUM") or None)  # PW_CHROMIUM: valmiiksi asennettu Chromium
    print('Ensimmäinen käynnistys (sijainti sallittu)')
    ctx, page = new_page(browser)
    page.goto(BASE)
    ready(page)

    def t_place():
        expect(page.locator('#placeBtn .pn')).to_have_text('Turku')
        expect(page.locator('#placeBtn .place-sub')).to_contain_text('Varsinais-Suomi')
        assert 'Oma sijainti' not in page.inner_text('body')
    check('paikan nimi ja maakunta näkyvät (ei "Oma sijainti")', t_place)

    def t_temp():
        exp = expected_temp(*TURKU)
        shown = page.text_content('.temp').strip()  # visuaalinen lämpötila (merkki + luku + aste); ruudunlukijalle on erillinen .sr-only-teksti
        assert shown == exp['temp'], f'näytetty {shown}, odotettu {exp["temp"]}'
        sr = page.text_content('#hero .sr-only')
        assert exp['temp'] in sr, f'ruudunlukijateksti ei sisällä lämpötilaa: {sr}'
    check('nykyhetken lämpötila vastaa laskettua arvoa', t_temp)

    def t_hourly():
        goto_page(page, 1)
        expect(page.locator('#strip .hv')).to_have_count(13)
        expect(page.locator('#strip .hv').first).to_contain_text('nyt')
        page.click('[data-act=hours-more]')
        expect(page.locator('#strip .hv')).to_have_count(48)
        page.click('[data-act=hours-more]')
        assert not [u for u in net_log if 'ensemble-api' in u or 'archive-api' in u], 'pitkä ennuste haettiin ennen Viikko-sivua'
        goto_page(page, 2)
        expect(page.locator('#daily .wd:not(.lr)')).to_have_count(7)
        # Pidempi ennuste: päivät 8–16 parvista ja viikot 3–5 normaaliin verrattuna
        expect(page.locator('#daily .wd.lr')).to_have_count(9, timeout=8000)
        expect(page.locator('#daily .lr-week')).to_have_count(3)
        expect(page.locator('#daily .lr-week').first).to_contain_text('Tavallista')
        expect(page.locator('#daily .lr-src')).to_contain_text('GFS-parvi')
        ens = [u for u in net_log if 'ensemble-api' in u]
        assert len(ens) == 2 and any('forecast_days=35' in u for u in ens), f'parvihaut väärin: {ens}'
        assert len([u for u in net_log if 'archive-api' in u]) == 10, 'normaalit: 10 vuoden haku puuttuu'
        goto_page(page, 0)
        goto_page(page, 2)
        assert len([u for u in net_log if 'ensemble-api' in u]) == 2, 'pitkä ennuste haettiin uudelleen'
        goto_page(page, 0)
    check('Tunnit (13 tai 48 h), Viikko (7 pv) ja pidempi ennuste (päivät 8–16, viikot 3–5) vasta Viikko-sivulla', t_hourly)

    def t_meteo():
        goto_page(page, 1)
        page.click('[data-act=hours-view][data-view=chart]')
        expect(page.locator('#meteo svg.mg')).to_be_visible()
        expect(page.locator('#meteo .mg-ic .wx3').first).to_be_visible()
        expect(page.locator('#mgRead')).to_contain_text('Seuraavat 24 tuntia')
        page.locator('#mgWrap').scroll_into_view_if_needed()
        box = page.locator('#mgWrap').bounding_box()
        page.mouse.click(box['x'] + box['width'] * 0.5, box['y'] + box['height'] * 0.5)
        expect(page.locator('#mgRead b')).to_be_visible()
        expect(page.locator('#mgRead')).to_contain_text('klo')
        n0 = int(page.get_attribute('#mgWrap', 'aria-valuenow'))
        assert 0 < n0 < 23, f'tarkastuskohta ei osunut keskelle: {n0}'
        expect(page.locator('#mgWrap')).to_be_focused()  # napautus antaa kaaviolle fokuksen, jotta nuolinäppäimet toimivat
        page.keyboard.press('ArrowRight')
        expect(page.locator('#mgWrap'), 'nuolinäppäin ei siirtänyt tarkastuskohtaa').to_have_attribute('aria-valuenow', str(n0 + 1))
        assert page.evaluate("document.activeElement.id") == 'mgWrap', 'fokus katosi uudelleenpiirrossa'
        page.keyboard.press('Escape')
        expect(page.locator('#mgRead')).to_contain_text('Seuraavat 24 tuntia')
        page.click('[data-act=mg-range][data-range="7d"]')
        expect(page.locator('#mgRead')).to_contain_text('Seuraavat 7 päivää')
        expect(page.locator('[data-act=mg-range][data-range="7d"]')).to_have_attribute('aria-pressed', 'true')
        page.click('[data-act=mg-range][data-range="24h"]')
        assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), 'kaavio aiheutti vaakavierityksen'
        page.locator('#meteo details summary').click()
        assert page.locator('#meteo .tbl tbody tr').count() >= 6, 'taulukkoversio puuttuu'
        page.locator('#meteo details summary').click()
        page.click('[data-act=hours-view][data-view=list]')
        goto_page(page, 0)
    def t_meteo_safe():
        # Epäonnistuessaan testi ei saa jättää kaavionäkymää päälle: seuraavat testit olettavat tuntilistan ja kotisivun
        try:
            t_meteo()
        finally:
            if page.locator('[data-act=hours-view][data-view=list][aria-pressed=false]').count():
                goto_page(page, 1)
                page.click('[data-act=hours-view][data-view=list]')
            goto_page(page, 0)
    check('sääkaavio: näkyy, kosketus ja nuolinäppäimet tarkastavat kohdan, aikavälit vaihtuvat ja taulukko löytyy', t_meteo_safe)

    def t_models():
        goto_page(page, 3)
        page.click('#models summary')
        expect(page.locator('#models .tbl tbody tr')).to_have_count(10)  # 9 mallia + yhdistelmä
        expect(page.locator('#models .tbl tbody')).to_contain_text('AIFS')
        expect(page.locator('#models .tbl tr.blend')).to_contain_text('Yhdistelmä')
        expect(page.locator('#certainty .pearl')).to_have_count(18)  # 9 mallia, tänään ja huomenna
        expect(page.locator('#certainty .cert-c.obs')).to_contain_text('Esimerkkiasema')
        expect(page.locator('#certainty .cert-c.obs')).to_contain_text('Mallien yhdistelmä')
        expect(page.locator('#certainty .cert-c.obs')).to_contain_text(re.compile(r'SääÄly korjasi lähituntien lämpötilaa|Korjausta ei tarvittu'))
        acc = page.locator('#certainty .cert-c.acc')
        expect(acc).to_have_count(1)
        expect(acc).to_contain_text('SääÄlyn osuvuus')
        expect(acc).to_contain_text('Viimeisen 30 päivän aikana lämpötila osui keskimäärin ±')
        expect(acc).to_contain_text('kertaa 10:stä')
        assert '%' not in acc.inner_text(), 'osuvuutta ei saa esittää prosentteina'
        assert any('/validation-data/summary.json' in u for u in net_log), 'osuvuuden tiivistelmää ei haettu'
        goto_page(page, 0)
    check('Varmuus: helmet malleittain, havainto, mitattu osuvuus ja mallivertailu', t_models)

    def t_cube():
        st = lambda: page.evaluate("window.__saaaly.state.page")
        goto_page(page, 0)
        cube_drag(page, 330, 110, 520)
        assert st() == 1, f'vaakaveto vasemmalle ei kääntänyt Tunteihin: {st()}'
        expect(page.locator('#dots [data-page="1"]')).to_have_attribute('aria-current', 'true')
        cube_drag(page, 110, 330, 520)
        assert st() == 0, f'veto oikealle ei palannut Kotiin: {st()}'
        cube_drag(page, 110, 330, 520)
        assert st() == 3, f'kuutio ei jatkanut ympäri Kodista Varmuuteen: {st()}'
        cube_drag(page, 330, 110, 520)
        assert st() == 0, f'Varmuudesta eteenpäin ei tullut Koti: {st()}'
        cube_drag(page, 300, 250, 520, steps=5, hold=300)
        assert st() == 0, 'lyhyt hidas veto vaihtoi sivun'
        b = page.locator('#track .th').nth(2).bounding_box()
        cube_drag(page, b['x'] + b['width'] / 2, b['x'] + b['width'] / 2 - 220, b['y'] + b['height'] / 2)
        assert page.evaluate("window.__saaaly.state.sel.type") == 'now', 'veto radan tunnin päältä valitsi tunnin'
        goto_page(page, 0)
        assert page.evaluate("[...document.querySelectorAll('.face')].map((f) => f.inert).join()") == 'false,true,true,true', 'piilossa oleva kylki on kohdistettavissa'
        goto_page(page, 2)
        page.go_back()
        page.wait_for_function(f"() => {CUBE_REST} && window.__saaaly.state.page === 0", timeout=3000)
    check('sivukuutio: vaakaveto kääntää ja jatkaa ympäri, lyhyt veto palaa, veto ei ole napautus, takaisin palaa kotiin', t_cube)

    FACE_RECTS = "() => [...document.querySelectorAll('.face')].filter((f) => getComputedStyle(f).visibility === 'visible').map((f) => { const r = f.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom]; })"
    BACKDROP = "() => { const c = document.getElementById('backdrop'); const b = window.__saaaly.backdrop; const cs = getComputedStyle(c); return { vis: cs.visibility, op: +cs.opacity, frames: b.frames(), running: b.running(), hidden: c.getAttribute('aria-hidden') }; }"

    def t_cube_space():
        goto_page(page, 0)
        W, H = page.evaluate("[innerWidth, innerHeight]")
        rest0 = page.evaluate(BACKDROP)
        assert rest0['hidden'] == 'true', 'taustataivas ei ole aria-hidden'
        assert rest0['vis'] == 'hidden' and not rest0['running'], f'taustataivas näkyy tai piirtää levossa: {rest0}'
        x0, y = 380, 520
        page.mouse.move(x0, y)
        page.mouse.down()
        worst = 1e9
        for k in range(1, 21):
            x = x0 - 340 * k / 20
            page.mouse.move(x, y)
            page.wait_for_timeout(16)
            rects = page.evaluate(FACE_RECTS)
            p = (x0 - x) / W
            for r in rects:
                m = min(r[0], r[1], W - r[2], H - r[3])
                assert m >= -0.5, f'kuutio ylittää näkymän reunan {m:.1f} px (veto {p:.2f}): {rects}'
                if 0.15 <= p <= 0.8:
                    worst = min(worst, m)
        assert worst >= 7.5, f'kuution reunavara kesken käännön vain {worst:.1f} px'
        page.wait_for_timeout(250)
        a = page.evaluate(BACKDROP)
        assert a['vis'] == 'visible' and a['op'] > 0.9 and a['running'], f'taustataivas ei näy käännön aikana: {a}'
        page.wait_for_timeout(300)
        b = page.evaluate(BACKDROP)
        assert b['frames'] > a['frames'], 'taustataivas ei animoidu käännön aikana'
        page.mouse.up()
        page.wait_for_function(f"() => {CUBE_REST}", timeout=3000)
        c = page.evaluate(BACKDROP)
        assert c['vis'] == 'hidden' and not c['running'], f'taustataivas jäi näkyviin levossa: {c}'
        page.wait_for_timeout(400)
        assert page.evaluate(BACKDROP)['frames'] == c['frames'], 'taustataivas piirtää levossa'
        # Levossa kylki on taas koko näytön kokoinen (ei pienennystä eikä 3D-muunnosta)
        assert page.evaluate("document.querySelector('.cube').style.transform") == ''
        goto_page(page, 0)
    check('sivukuutio leijuu: kääntyvä kuutio pysyy näkymän sisällä, taustataivas näkyy vain käännön aikana', t_cube_space)

    MAP_DEBUG = "window.__saaaly.map.debug()"
    SET_RANGE = "(v) => { const r = document.querySelector('.mv-range'); r.value = String(v); r.dispatchEvent(new Event('input', { bubbles: true })); }"
    RADAR_READY = "() => { const d = window.__saaaly.map && window.__saaaly.map.debug(); return d && d.base && d.obs > 0 && d.obsOk === d.obs && d.ncState === 'done' && d.m15 > 0; }"
    FMI_RX = re.compile(r'^https://openwms\.fmi\.fi/geoserver/wms\?service=WMS&version=1\.3\.0&request=GetMap&layers=Radar:suomi_dbz_eureffin&styles=&crs=EPSG:3857&bbox=\d+,\d+,\d+,\d+&width=\d+&height=\d+&format=image/png&transparent=true&time=2026-10-14T1[4-6]:[0-5][05]:00Z$')

    def t_map():
        goto_page(page, 0)
        tile_log.clear()
        osm_log.clear()
        n0 = len(net_log)
        page.click('.map-btn')
        expect(page.locator('#mapView')).to_be_visible()
        page.wait_for_function(RADAR_READY, timeout=20000)
        d = page.evaluate(MAP_DEBUG)
        fmi = [u for u in net_log[n0:] if 'openwms.fmi.fi' in u]
        assert fmi and all(FMI_RX.match(u) for u in fmi), fmi[:2]
        assert len(set(fmi)) == 25 and d['fmiReq'] == 25, f'tutkakuvia {len(set(fmi))} / {d["fmiReq"]}'
        assert not tile_log, 'Suomessa ei pidä hakea RainViewerin tiiliä'
        assert osm_log and all(OSM_URL.match(u) for u in osm_log), osm_log[:3]
        assert d['src'] == 'fmi' and d['map'] == 'nordic', d
        # Yksi aikajana: havainnot 2 h (5 min), tutkaennuste 2 h (5 min) ja malliennuste 48 h asti
        assert d['segs'][:2] == ['obs:25', 'nowcast:24'] and d['segs'][2].startswith('model:'), d['segs']
        assert d['first'] <= NOW_MS - 115 * 60000 and d['last'] >= NOW_MS + 47 * 3600000, (d['first'], d['last'])
        assert page.evaluate("+document.querySelector('.mv-range').max") == d['steps'] - 1
        # Tutkaennuste on laskettu: kaikki 24 askelta, niissä on sadetta, ja liike on itään kuten esimerkkisäässä
        assert d['nc'] == 24 and d['ncCover'] > 0.01, d
        assert d['motion'][0] > 10 and d['motion'][2] >= 3, d['motion']
        expect(page.locator('.mv-segl .sl')).to_have_text(['Havainto', 'Tutkaennuste', 'Malliennuste'])
        expect(page.locator('.mv-segs .sg-now')).to_have_text('nyt')
        page.evaluate(SET_RANGE, 24)
        expect(page.locator('.mv-time')).to_have_text('klo 19.55 · uusin havainto')
        expect(page.locator('.mv-range')).to_have_attribute('aria-valuetext', 'klo 19.55 · uusin havainto')
        assert not page.evaluate("window.__saaaly.map.debug().playing"), 'liukusäädin ei pysäyttänyt toistoa'
        page.evaluate(SET_RANGE, 0)
        expect(page.locator('.mv-time')).to_have_text('klo 17.55 · havainto')
        page.evaluate(SET_RANGE, 25 + 11)
        expect(page.locator('.mv-time')).to_have_text('klo 20.55 · tutkaennuste +50 min')
        expect(page.locator('.mv-attr')).to_contain_text('Tutkaennuste (laskettu tutkan liikkeestä)')
        expect(page.locator('.mv-segl .sl.on')).to_have_text('Tutkaennuste')
        assert page.evaluate("window.__saaaly.map.debug().ready"), 'tutkaennusteen kuva puuttuu'
        page.evaluate(SET_RANGE, 25 + 24)
        expect(page.locator('.mv-time')).to_have_text('klo 22 · malliennuste')
        expect(page.locator('.mv-segl .sl.on')).to_have_text('Malliennuste')
        page.wait_for_function("() => window.__saaaly.map.debug().ready", timeout=5000)
        page.evaluate(SET_RANGE, d['steps'] - 1)
        expect(page.locator('.mv-time')).to_have_text('pe klo 20 · malliennuste')
        page.wait_for_function("() => { const d = window.__saaaly.map.debug(); return d.ready && d.modelHours === 49; }", timeout=10000)  # tunnit 25–48 haetaan vasta tarvittaessa
        grid_calls = [u for u in net_log[n0:] if u.startswith('https://api.open-meteo.com/') and ',' in u.split('latitude=')[1].split('&')[0]]
        assert any('minutely_15=precipitation,snowfall' in u for u in grid_calls) and any('forecast_hours=49' in u for u in grid_calls), grid_calls
        page.click('[data-mv="play"]')
        page.wait_for_function("() => window.__saaaly.map.debug().playing")
        page.click('[data-mv="play"]')
        page.click('[data-mv="tab"][data-tab="cloud"]')
        page.wait_for_function("() => { const d = window.__saaaly.map.debug(); return d.tab === 'cloud' && d.grid > 100 && d.hours === 25; }", timeout=10000)
        expect(page.locator('.mv-segs')).to_be_hidden()
        multi = [u for u in net_log if u.startswith('https://api.open-meteo.com/') and ',' in u.split('latitude=')[1].split('&')[0]]
        assert multi, 'pilviennusteen monen pisteen hakua ei tehty'
        expect(page.locator('.mv-time')).to_have_text('nyt')
        page.evaluate(SET_RANGE, 5)
        expect(page.locator('.mv-time')).to_have_text(re.compile(r'^(tänään|huomenna) klo \d{1,2}$'))
        km0 = page.evaluate("window.__saaaly.map.debug().km")
        page.click('[data-mv="zoom-in"]')
        assert page.evaluate("window.__saaaly.map.debug().km") < km0 * 0.8, 'lähennys ei pienentänyt aluetta'
        page.click('[data-mv="close"]')
        expect(page.locator('#mapView')).to_be_hidden()
        # Alisivulta avattu kartta (ja paneeli) sulkeutuu samalle sivulle; takaisin-ele sulkee ensin kartan, sitten palaa kotiin.
        goto_page(page, 2)
        page.click('.map-btn')
        page.wait_for_function("() => window.__saaaly.map.isOpen")
        page.click('[data-mv="close"]')
        page.wait_for_timeout(400)
        assert page.evaluate("window.__saaaly.state.page") == 2, 'kartan sulkeminen vaihtoi sivua'
        page.click('[data-act="open-settings"]')
        page.keyboard.press('Escape')
        page.wait_for_timeout(400)
        assert page.evaluate("window.__saaaly.state.page") == 2, 'asetusten sulkeminen vaihtoi sivua'
        page.click('.map-btn')
        page.wait_for_function("() => window.__saaaly.map.isOpen")
        page.go_back()
        page.wait_for_function("() => !window.__saaaly.map.isOpen")
        expect(page.locator('#mapView')).to_be_hidden()
        page.wait_for_timeout(300)
        assert page.evaluate("window.__saaaly.state.page") == 2, 'takaisin-ele vaihtoi sivua kartan sulkemisen sijaan'
        page.go_back()
        page.wait_for_function(f"() => {CUBE_REST} && window.__saaaly.state.page === 0", timeout=3000)
        bad = [e for e in page.errors if 'Content Security Policy' in e or 'Refused' in e]
        assert not bad, bad
    check('kartta: tutka (havainnot, tutkaennuste ja malliennuste yhdellä aikajanalla) ja pilvet avautuvat alapalkista, lähennys toimii, sulkeutuu ×:stä ja takaisin-eleellä', t_map)

    ctx14, page14 = new_page(browser, width=360, height=740, reduced_motion='reduce')
    def t_map_narrow():
        page14.goto(BASE)
        ready(page14)
        page14.click('.map-btn')
        page14.wait_for_function(RADAR_READY, timeout=20000)
        assert not page14.evaluate("window.__saaaly.map.debug().playing"), 'vähennetty liike: aikajana ei saa toistua itsestään'
        steps = page14.evaluate(MAP_DEBUG)['steps']
        for i in (0, 25 + 23, 25 + 24, steps - 1):
            page14.evaluate(SET_RANGE, i)
            page14.wait_for_function("() => window.__saaaly.map.debug().ready", timeout=10000)
            info = page14.evaluate("(() => { const t = document.querySelector('.mv-time'); const p = document.querySelector('.mv-panel').getBoundingClientRect(); const l = [...document.querySelectorAll('.mv-segl .sl')].map((e) => e.getBoundingClientRect()); return { sw: document.documentElement.scrollWidth, iw: innerWidth, cut: t.scrollWidth > t.clientWidth, right: p.right, labels: l.length === 3 && l.every((r) => r.right <= p.right && r.width > 0) }; })()")
            assert info['sw'] <= info['iw'] and info['right'] <= 360 and not info['cut'] and info['labels'], (i, info)
        expect(page14.locator('.mv-time')).to_have_text('pe klo 20 · malliennuste')
        lay = page14.evaluate("(() => { const z = document.querySelector('.mv-zoom').getBoundingClientRect(); const p = document.querySelector('.mv-panel').getBoundingClientRect(); const t = document.querySelector('.mv-top').getBoundingClientRect(); return { zt: z.top, zb: z.bottom, zr: z.right, pt: p.top, tb: t.bottom, sw: document.documentElement.scrollWidth, iw: innerWidth }; })()")
        assert lay['zb'] <= lay['pt'] - 4 and lay['zt'] >= lay['tb'] and lay['zr'] <= 360 and lay['sw'] <= lay['iw'], lay
        expect(page14.locator('[data-mv="locate"]')).to_have_attribute('aria-label', 'Näytä sijaintini')
        page14.keyboard.press('Escape')
        expect(page14.locator('#mapView')).to_be_hidden()
        real = [e for e in page14.errors if 'Failed to load resource' not in e]
        assert not real, real[:3]
    check('kartta 360 px: aikajana ja tekstit mahtuvat, vähennetty liike ei toista, Esc sulkee, ei konsolivirheitä', t_map_narrow)
    ctx14.close()

    ctx15, page15 = new_page(browser)
    fmi_calls = []
    ctx15.route(re.compile(r'https://openwms\.fmi\.fi/'), lambda r: (fmi_calls.append(r.request.url), r.abort('failed')))
    def t_map_fallback():
        page15.goto(BASE)
        ready(page15)
        tile_log.clear()
        page15.click('.map-btn')
        page15.wait_for_function("() => { const d = window.__saaaly.map && window.__saaaly.map.debug(); return d && d.src === 'rv' && d.obs === 13 && d.tilesOk > 0 && d.ncState === 'done'; }", timeout=20000)
        assert 1 <= len(fmi_calls) <= 2, f'Ilmatieteen laitoksen kuvaa yritettiin {len(fmi_calls)} kertaa'
        assert tile_log and all(re.search(r'/v2/radar/demo\d+/256/\d/\d+/\d+/2/1_0\.png$', u) for u in tile_log), tile_log[:3]
        assert len(set(tile_log)) <= 13 * 12, f'liikaa tiilihakuja: {len(set(tile_log))}'
        d = page15.evaluate(MAP_DEBUG)
        assert d['segs'][:2] == ['obs:13', 'nowcast:24'], d['segs']
        page15.evaluate(SET_RANGE, 12)
        expect(page15.locator('.mv-time')).to_have_text(re.compile(r'^klo \d{1,2}\.\d0 · uusin havainto$'))
        expect(page15.locator('.mv-attr')).to_contain_text('RainViewer')
        page15.click('[data-mv="close"]')
        expect(page15.locator('#mapView')).to_be_hidden()
    check('kartta: jos Ilmatieteen laitoksen tutka ei vastaa, käytetään RainViewerin kuvia (10 min) ja ennuste lasketaan niistä', t_map_fallback)
    ctx15.close()

    # ---- Karttatiilet, paikannimet sään päällä, tarkka tutkaennuste ja oma GPS-sijainti ----
    FMI_HEX = ['6CEBF3', '58C797', '409857', 'F1F35A', 'DFC40A', 'EB951A', 'E85616', 'CE0202', '830A46', 'FA51A5']
    FMI_RGB = {','.join(str(int(h[i:i + 2], 16)) for i in (0, 2, 4)) for h in FMI_HEX}
    SNOW_HEX = ['D8ECFF', 'B4D7FF', '8CBBFF', '6A9CF5', '5079E6', '3F59CF', '3A3FB4', '3B2A94', '3A1F74']
    MODEL_RGB = {','.join(str(int(h[i:i + 2], 16)) for i in (0, 2, 4)) for h in FMI_HEX[:9] + SNOW_HEX}
    TILE_KEY = re.compile(r'/(\d+)/(\d+)/(\d+)\.png$')
    CANVAS_COLORS = "(sel) => { const c = document.querySelector(sel); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const m = {}; let partial = 0, n = 0, lum = 0; for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue; n++; lum += 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]; if (d[i + 3] < 255) partial++; const k = d[i] + ',' + d[i + 1] + ',' + d[i + 2]; m[k] = (m[k] || 0) + 1; } return { n, partial, lum: n ? lum / n : 0, colors: m }; }"
    AXE_JS = os.environ.get('AXE_JS')  # valinnainen: axe-core (axe.min.js) saavutettavuustarkistukseen

    def wait_tiles(pg, zmin=0):
        pg.wait_for_function("(z) => { const d = window.__saaaly.map.debug(); return d.tileOk > 0 && d.tileLoading === 0 && d.z >= z; }", arg=zmin, timeout=20000)

    ctx16, page16 = new_page(browser, geo=True)
    def t_map_tiles():
        page16.goto(BASE)
        ready(page16)
        osm_log.clear()
        page16.click('.map-btn')
        page16.wait_for_function(RADAR_READY, timeout=20000)
        wait_tiles(page16)
        d = page16.evaluate(MAP_DEBUG)
        vis = set(d['tiles'])
        urls = list(osm_log)
        # Vain OpenStreetMapin tiilipalvelimelta (yksi osoite), vain näkyvät tiilet, kukin kerran
        assert urls and all(OSM_URL.match(u) for u in urls), urls[:3]
        assert all('/'.join(TILE_KEY.search(u).groups()) in vis for u in urls), (sorted(vis)[:4], urls[:4])
        assert len(set(urls)) == len(urls) <= len(vis), f'{len(urls)} hakua, {len(vis)} näkyvää tiiltä'
        print(f'        (avaus: {len(urls)} tiilihakua, {len(vis)} näkyvää tiiltä, taso {d["z"]})')
        # Kerrokset: pohja (tiilet), sää, kaupunkinimet ja merkit sään päällä
        order = page16.evaluate("[...document.querySelectorAll('.mv-stage > *')].map((e) => e.className)")
        assert order == ['mv-base', 'mv-wx', 'mv-marks'], order
        assert page16.locator('.mv-marks .mv-label:not(.mv-here)').count() > 0, 'kaupunkinimet puuttuvat sään päältä'
        expect(page16.locator('.mv-marks .mv-here')).to_have_text('Turku')
        attr = page16.locator('.mv-attr').inner_text().replace('\xa0', ' ')
        assert '© OpenStreetMap-tekijät' in attr and 'CARTO' not in attr and 'Ilmatieteen laitos' in attr, attr
        # Testiaika klo 20.04: tumma teema, joten vaaleat tiilet on tummennettu suodattimella
        night = not page16.evaluate("document.body.classList.contains('light')")
        base = page16.evaluate(CANVAS_COLORS, '.mv-base')
        assert night and d['tileDark'] and base['lum'] < 110, (night, d['tileDark'], round(base['lum']))
        # Tutkaennuste: peittävät kuvapisteet ja vain Ilmatieteen laitoksen selitteen värit
        for i in (0, 9, 23):
            px = page16.evaluate("(i) => window.__saaaly.map.ncPixels(i)", i)
            assert px and px['opaque'] > 100 and px['partial'] == 0, (i, {k: px[k] for k in ('w', 'h', 'opaque', 'partial')})
            bad = set(px['colors']) - FMI_RGB
            assert not bad, (i, sorted(bad)[:5])
        # Malliennuste (aikajanan kohdat 49–): samat portaat ja värit kuin tutkassa (tai lumen värit), täysin peittävä
        found = 0
        for i in range(49, 89, 4):
            page16.evaluate(SET_RANGE, i)
            page16.wait_for_function("() => window.__saaaly.map.debug().ready", timeout=10000)
            page16.wait_for_timeout(80)
            px = page16.evaluate(CANVAS_COLORS, '.mv-wx')
            bad = set(px['colors']) - MODEL_RGB
            assert not bad and px['partial'] == 0, (i, sorted(bad)[:5], px['partial'])
            found += px['n']
        assert found > 1000, f'malliennusteessa ei sadetta ({found})'
        page16.evaluate(SET_RANGE, 24)
        # GPS-lupa on annettu: sininen piste näkyy, eikä sitä ole keskitetty itsestään
        page16.wait_for_function("() => { const d = window.__saaaly.map.debug(); return d.gps && d.gpsWatch; }", timeout=10000)
        expect(page16.locator('.mv-gps')).to_be_visible()
        g = page16.evaluate(MAP_DEBUG)['gps']
        assert abs(g['lat'] - TURKU[0]) < 1e-6 and abs(g['lon'] - TURKU[1]) < 1e-6, g
        # Siirto: haetaan vain uudet näkyvät tiilet
        n0 = len(osm_log)
        box = page16.locator('.mv-stage').bounding_box()
        page16.mouse.move(box['width'] / 2, box['height'] / 2)
        page16.mouse.down()
        for k in range(1, 9):
            page16.mouse.move(box['width'] / 2 - 18 * k, box['height'] / 2 - 6 * k)
            page16.wait_for_timeout(16)
        page16.mouse.up()
        wait_tiles(page16)
        d2 = page16.evaluate(MAP_DEBUG)
        pan = osm_log[n0:]
        assert pan and len(pan) <= len(d2['tiles']) and all('/'.join(TILE_KEY.search(u).groups()) in set(d2['tiles']) for u in pan), (len(pan), len(d2['tiles']))
        print(f'        (siirto 144 px: {len(pan)} uutta tiilihakua)')
        # Syvä zoomaus katutasolle: tiilitaso vähintään 16, tutka venyy ja näkyy edelleen
        for _ in range(16):
            page16.click('[data-mv="zoom-in"]')
        wait_tiles(page16, 16)
        d3 = page16.evaluate(MAP_DEBUG)
        assert d3['km'] <= 0.6 and d3['z'] >= 16 and d3['ready'], {k: d3[k] for k in ('km', 'z', 'ready')}
        assert any(TILE_KEY.search(u)[1] == str(d3['z']) for u in osm_log), 'katutason tiiliä ei haettu'
        # Keskitä: GPS-sijaintiin, kun se on tiedossa
        page16.click('[data-mv="recenter"]')
        c = page16.evaluate("(() => { const s = document.querySelector('.mv-stage'); return window.__saaaly.map.unproject(s.clientWidth / 2, s.clientHeight / 2); })()")
        assert abs(c[0] - TURKU[1]) < 1e-4 and abs(c[1] - TURKU[0]) < 1e-4, c
        # Näytä sijaintini lähentää sijaintiin
        page16.click('[data-mv="locate"]')
        page16.wait_for_function("() => window.__saaaly.map.debug().km <= 2.01", timeout=5000)
        expect(page16.locator('.mv-gps')).to_be_visible()
        if AXE_JS:
            page16.evaluate(pathlib.Path(AXE_JS).read_text() + '\n;0')  # ei script-tagia: CSP estää sivuun lisätyt skriptit
            res = page16.evaluate("axe.run(document.querySelector('#mapView'), { runOnly: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] }).then((r) => r.violations.map((v) => v.id + ': ' + v.nodes.length))")
            assert not res, res
        page16.click('[data-mv="close"]')
        expect(page16.locator('#mapView')).to_be_hidden()
        assert not page16.evaluate(MAP_DEBUG)['gpsWatch'], 'sijainnin seuranta jatkui kartan sulkemisen jälkeen'
        real = [e for e in page16.errors if 'Failed to load resource' not in e]
        assert not real, real[:3]
    check('kartta: OpenStreetMapin tiilet vain näkyvälle alueelle, tummassa teemassa tummennettuina, kaupunkinimet sään päällä, tutkaennuste ja malliennuste selitteen värein, katutaso, GPS-piste ja Keskitä', t_map_tiles)

    def t_map_dark():
        page16.goto(BASE + '?demo=rain&at=2026-10-14T23:30:00%2B03:00')
        expect(page16.locator('.temp')).to_be_visible(timeout=15000)
        assert not page16.evaluate("document.body.classList.contains('light')"), 'yöllä pitäisi olla tumma teema'
        page16.click('.map-btn')
        page16.wait_for_function("() => { const d = window.__saaaly.map.debug(); return d.tileOk > 0 && d.tileLoading === 0 && d.tileDark; }", timeout=20000)
        expect(page16.locator('.mv-attr')).to_contain_text('OpenStreetMap')
        page16.keyboard.press('Escape')
        expect(page16.locator('#mapView')).to_be_hidden()
    check('kartta: tummassa teemassa karttatiilet tummennetaan (esimerkkitila tekee tiilet itse)', t_map_dark)
    ctx16.close()

    # Ilman sijaintilupaa kartan avaaminen ei kysy sijaintia; Näytä sijaintini kysyy (ja kertoo, jos se on estetty)
    ctx17, page17 = new_page(browser, geo=False)
    ctx17.add_init_script("(() => { window.__geoCalls = 0; const g = navigator.geolocation; if (!g) return; for (const k of ['watchPosition', 'getCurrentPosition']) { const f = g[k].bind(g); g[k] = (...a) => { window.__geoCalls++; return f(...a); }; } })()")
    def t_map_nogps():
        page17.goto(BASE)
        expect(page17.locator('.temp')).to_be_visible(timeout=15000)
        calls0 = page17.evaluate("window.__geoCalls")
        page17.click('.map-btn')
        page17.wait_for_function(RADAR_READY, timeout=20000)
        page17.wait_for_timeout(500)
        d = page17.evaluate(MAP_DEBUG)
        assert d['gpsCalls'] == 0 and not d['gpsWatch'] and d['gps'] is None, d
        assert page17.evaluate("window.__geoCalls") == calls0, 'kartan avaaminen kysyi sijaintia'
        assert page17.locator('.mv-gps').count() == 0
        page17.click('[data-mv="locate"]')
        page17.wait_for_function("() => window.__saaaly.map.debug().gpsCalls === 1")
        assert page17.evaluate("window.__geoCalls") == calls0 + 1
        expect(page17.locator('.mv-status')).to_contain_text('Sijainnin käyttö on estetty', timeout=5000)
        page17.keyboard.press('Escape')
        expect(page17.locator('#mapView')).to_be_hidden()
    check('kartta: ilman sijaintilupaa avaus ei kysy sijaintia, Näytä sijaintini kysyy ja kertoo eston', t_map_nogps)
    ctx17.close()

    # Karttatiilet eivät tule: oma pohjakartta jää, ei konsolivirheitä
    ctx18, page18 = new_page(browser)
    osm_fail = []
    ctx18.route(OSM_RX, lambda r: (osm_fail.append(r.request.url), r.abort('failed')))
    def t_map_notiles():
        page18.goto(BASE)
        ready(page18)
        page18.click('.map-btn')
        page18.wait_for_function(RADAR_READY, timeout=20000)
        page18.wait_for_function("() => window.__saaaly.map.debug().tilesDown", timeout=15000)
        d = page18.evaluate(MAP_DEBUG)
        assert d['base'] and d['tileOk'] == 0 and not d['tileDark'], d
        n = len(osm_fail)
        assert 6 <= n <= 12, f'{n} epäonnistunutta tiilihakua'
        assert page18.locator('.mv-marks .mv-label:not(.mv-here)').count() > 0, 'omat kaupunkinimet puuttuvat'
        expect(page18.locator('.mv-attr')).to_contain_text('Natural Earth')
        page18.click('[data-mv="zoom-in"]')
        page18.wait_for_timeout(300)
        assert len(osm_fail) == n, 'tiiliä haettiin uudelleen, vaikka palvelu ei vastaa'
        # Pohjakartta on piirretty (maan väri näkyy)
        filled = page18.evaluate("(() => { const c = document.querySelector('.mv-base'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; return d[3] === 255; })()")
        assert filled
        page18.keyboard.press('Escape')
        real = [e for e in page18.errors if 'Failed to load resource' not in e]
        assert not real, real[:3]
    check('kartta: jos karttatiilet eivät tule, oma pohjakartta ja kaupunkinimet jäävät, eikä hakuja toisteta', t_map_notiles)
    ctx18.close()

    # Open-Meteon kutsuraja täynnä (429) ruudukkohaussa: syy kerrotaan, eikä ruudukkoa haeta kahdesti samalla avauksella
    ctx19, page19 = new_page(browser)
    grid_calls = []
    GRID_RX = re.compile(r'https://api\.open-meteo\.com/v1/forecast\?latitude=[-\d.]+,')  # monen pisteen haku
    ctx19.route(GRID_RX, lambda r: (grid_calls.append(r.request.url), r.fulfill(status=429, headers=CORS, body='{"error":true,"reason":"Minutely API request limit exceeded. Please try again in one minute."}')))
    def t_map_ratelimit():
        page19.goto(BASE)
        ready(page19)
        page19.click('.map-btn')
        page19.click('[data-tab="cloud"]')
        expect(page19.locator('.mv-panel')).to_contain_text('kutsuraja', timeout=15000)
        assert len(grid_calls) == 1, f'{len(grid_calls)} ruudukkohakua'
        q = grid_calls[0].split('?', 1)[1]
        assert len(re.search(r'latitude=([^&]+)', q)[1].split(',')) <= 200, 'ruudukossa liikaa pisteitä'
        assert 'forecast_hours=49' in q and 'minutely_15=' in q, 'kaikki tunnit ja 15 min yhdellä haulla'
        page19.keyboard.press('Escape')
    check('kartta: Open-Meteon kutsuraja (429) kerrotaan, ruudukko enintään 200 pistettä yhdellä haulla', t_map_ratelimit)
    ctx19.close()

    def t_day():
        goto_page(page, 2)
        row = page.locator('#daily .wd').nth(1)
        row.click()
        expect(page.locator('#daily .day-hours')).to_be_visible()
        expect(row).to_have_attribute('aria-expanded', 'true')
        row.click()
        expect(page.locator('#daily .day-hours')).to_have_count(0)
        goto_page(page, 0)
    check('Viikko: päivän napautus avaa sen tunnit paikallaan ja sulkee ne', t_day)

    def t_hour():
        goto_page(page, 1)
        y0 = page.evaluate("document.querySelector('#pgHours').scrollTop")
        page.locator('#strip .hv').nth(5).click()
        expect(page.locator('#strip .hv-more')).to_be_visible()
        expect(page.locator('#strip .hv').nth(5)).to_have_attribute('aria-expanded', 'true')
        assert abs(page.evaluate("document.querySelector('#pgHours').scrollTop") - y0) < 60, 'tunnin avaus vieritti sivua'
        page.locator('#strip .hv').nth(5).click()
        expect(page.locator('#strip .hv-more')).to_have_count(0)
        goto_page(page, 0)
        page.locator('#track .th').nth(2).click()
        expect(page.locator('#hero .hero-chip')).to_contain_text('klo')
        expect(page.locator('#track .th').nth(2)).to_have_attribute('aria-pressed', 'true')
        page.click('#hero .hero-chip')
        expect(page.locator('#hero .hero-chip')).to_have_count(0)
    check('tunnin valinta: Tunnit-rivi avautuu paikallaan, radan tunti näkyy sankarissa', t_hour)

    def t_best():
        goto_page(page, 1)
        bt = page.locator('#pgHours .bt')
        expect(bt).to_be_visible()
        expect(bt.locator('.bt-h')).to_contain_text('Parhaat ajat tänään')
        expect(bt.locator('[data-act=bt]')).to_have_count(3)
        assert page.evaluate("document.querySelector('#pgHours .bt').compareDocumentPosition(document.querySelector('#strip')) & Node.DOCUMENT_POSITION_FOLLOWING"), 'Parhaat ajat ei ole tuntilistan yläpuolella'
        for i, name in enumerate(('Kävely', 'Lenkki', 'Pyöräily')):
            expect(bt.locator('[data-act=bt]').nth(i)).to_contain_text(name)
            assert re.search(r'klo \d+–\d+|ei hyvää aikaa', bt.locator('[data-act=bt]').nth(i).inner_text()), 'aika tai "ei hyvää aikaa" puuttuu'
        expect(page.locator('#bt-walk')).to_be_hidden()
        page.click('[data-act=bt][data-i=walk]')
        expect(page.locator('[data-act=bt][data-i=walk]')).to_have_attribute('aria-expanded', 'true')
        expect(page.locator('#bt-walk')).to_be_visible()
        expect(page.locator('#bt-walk .bt-hl')).to_contain_text('kävelylle')
        # Näppäimistö: fokus säilyy uudelleenpiirrossa, ja Enter avaa toisen lajin (edellinen sulkeutuu)
        page.focus('[data-act=bt][data-i=run]')
        page.keyboard.press('Enter')
        expect(page.locator('#bt-run')).to_be_visible()
        expect(page.locator('#bt-walk')).to_be_hidden()
        assert page.evaluate("document.activeElement.dataset.i") == 'run', 'fokus katosi'
        page.keyboard.press('Enter')
        expect(page.locator('#bt-run')).to_be_hidden()
        # Huomenna-valinta vaihtaa päivän
        page.click('#hdSeg [data-day=tomorrow]')
        expect(page.locator('#pgHours .bt-h')).to_contain_text('Parhaat ajat huomenna')
        page.click('#hdSeg [data-day=today]')
        expect(page.locator('#pgHours .bt-h')).to_contain_text('Parhaat ajat tänään')
        page.set_viewport_size({'width': 360, 'height': 800})
        page.click('[data-act=bt][data-i=bike]')
        assert page.evaluate('document.documentElement.scrollWidth') <= 360, 'Parhaat ajat aiheutti vaakavierityksen'
        page.click('[data-act=bt][data-i=bike]')
        page.set_viewport_size({'width': 412, 'height': 915})
        goto_page(page, 0)
    check('Tunnit: Parhaat ajat näkyy tuntilistan yllä, avautuu (myös näppäimistöllä) ja seuraa Tänään/Huomenna-valintaa', t_best)

    def t_layout():
        for w in (360, 412):
            page.set_viewport_size({'width': w, 'height': 800})
            page.wait_for_timeout(200)
            sw = page.evaluate('document.documentElement.scrollWidth')
            assert sw <= w, f'vaakasuuntainen vieritys {w}px:llä: {sw}'
        page.set_viewport_size({'width': 412, 'height': 915})
    check('ei vaakasuuntaista vieritystä (360 ja 412 px)', t_layout)

    # Tekoäly ilman avainta: näkyy laskennallinen yhteenveto ja kehote lisätä avain
    def t_nokey():
        page.click('.ask-btn')
        expect(page.locator('#msgs .msg.intro')).to_contain_text('SääÄly kertoo · oma laskenta')
        expect(page.locator('.chat-src')).to_contain_text('Oma laskenta')
        page.click('.sheet-head [data-act=close]')
    check('ilman avainta chatin ensimmäinen viesti on laskennallinen selitys', t_nokey)

    # Chat ilman avainta: sovelluksen oma vastausmoottori vastaa sovelluksen datalla, Geminiä ei kutsuta
    def t_chat_nokey():
        page.click('.ask-btn')
        expect(page.locator('#msg')).to_be_enabled()
        expect(page.locator('.send')).to_be_enabled()
        expect(page.locator('.chat-src')).to_contain_text('Vastaa: Oma laskenta')
        expect(page.locator('#msgs')).to_contain_text('sovelluksen keräämän säädatan')
        ask(page, 'Sataako huomenna?')
        expect(page.locator('.msg.bot').first).to_contain_text('Huomenna sataa', timeout=8000)
        src = page.locator('.msg.bot .src').first
        expect(src).to_contain_text('Sovelluksen oma laskenta')
        expect(src).to_contain_text('mallia')
        assert '**' not in page.inner_text('#msgs'), 'raaka markdown näkyy'
        assert not gemini_calls, 'Geminiä kutsuttiin ilman avainta'
    check('chat toimii ilman avainta: oma vastaus, lähdemerkintä, ei Gemini-kutsuja', t_chat_nokey)

    def t_chat_followup():
        n0 = len(net_log)
        page.fill('#msg', 'Entä Rovaniemellä?')
        page.click('.send')
        second = page.locator('.msg.bot').nth(1)
        expect(second).to_contain_text('Rovaniemi, Lappi', timeout=10000)
        expect(second).to_contain_text('Huomenna')  # jatkokysymys perii ajankohdan
        assert [u for u in net_log[n0:] if 'api.open-meteo.com' in u and 'latitude=66.' in u], 'Rovaniemen säätä ei haettu'
        page.fill('#msg', 'Kerro vitsi')
        page.click('.send')
        expect(page.locator('.msg.bot').nth(2)).to_contain_text('En ymmärtänyt kysymystä', timeout=8000)
        expect(page.locator('.msg.bot').nth(2)).to_contain_text('Sataako huomenna?')  # ohje kertoo, mitä voi kysyä
        assert not gemini_calls, 'Geminiä kutsuttiin ilman avainta'
    check('chat: jatkokysymys toisesta paikasta hakee sen datan ja perii ajankohdan, outo kysymys ohjataan', t_chat_followup)

    def t_chat_nowcast():
        page.wait_for_function("() => { const s = window.__saaaly.state; return Boolean(s.nc && s.nc.raw); }", timeout=8000)
        page.fill('#msg', 'Sataako nyt?')
        page.click('.send')
        expect(page.locator('.msg.bot').nth(3)).to_contain_text('eikä tutkan mukaan sada seuraavaan 2 tuntiin', timeout=8000)  # mallit ennustavat sadetta vasta huomiselle, tutka kertoo lähitunnit
        assert not gemini_calls, 'Geminiä kutsuttiin ilman avainta'
    check('chat: "Sataako nyt?" käyttää tutkaennustetta, kun se on saatavilla', t_chat_nowcast)

    def t_chat_layout():
        for w in (360, 412):
            page.set_viewport_size({'width': w, 'height': 800})
            page.wait_for_timeout(150)
            r = page.evaluate("""() => {
                const p = document.querySelector('#sheetPanel');
                const segs = [...document.querySelectorAll('#sheetPanel .chips .pill')].slice(0, 0).map((b) => [b.textContent, b.scrollWidth, b.clientWidth]);
                return { panel: [p.scrollWidth, p.clientWidth], page: document.documentElement.scrollWidth, segs };
            }""")
            assert r['panel'][0] <= r['panel'][1] + 1, f'chat-paneeli vuotaa vaakasuunnassa {w}px:llä: {r}'
            assert r['page'] <= w, f'sivu vuotaa vaakasuunnassa {w}px:llä: {r}'
            for text, sw, cw in r['segs']:
                assert sw <= cw + 1, f'tilapainikkeen teksti leikkautuu {w}px:llä: {text} {sw}>{cw}'
        page.set_viewport_size({'width': 412, 'height': 915})
    check('chat-paneeli mahtuu 360 ja 412 px leveään näyttöön', t_chat_layout)

    def t_gemini_needs_key():
        page.click('.sheet-head [data-act=close]')
        open_adv(page)
        page.click('#advSet .modebar .seg[data-mode=free]', force=True)  # aria-disabled-painike: käyttäjä voi silti painaa sitä
        expect(page.locator('#sheetPanel')).to_have_attribute('data-kind', 'settings')
        expect(page.locator('#aiNote')).to_contain_text('Lisää ensin Gemini-avain')
        page.click('.sheet-head [data-act=close]')
    check('Gemini-tilan valinta ilman avainta neuvoo lisäämään avaimen', t_gemini_needs_key)

    # Asetukset: avain tallennetaan ja selitys haetaan
    def t_key():
        open_adv(page)
        # kenttä ei ole type=password (selain ei tarjoa avaimen tallennusta salasanana), mutta merkit piilotetaan
        assert page.get_attribute('#key', 'type') == 'text'
        assert page.evaluate("getComputedStyle(document.getElementById('key')).webkitTextSecurity") == 'disc', 'avaimen merkit eivät ole piilossa'
        # virheellinen avain (välilyönti) ei tallennu, ja käyttäjä saa selkeän ohjeen
        page.fill('#key', 'TESTI AVAIN')
        page.click('[data-act=save-key]')
        expect(page.locator('#aiNote')).to_contain_text('Avaimessa on merkkejä')
        page.fill('#key', 'TESTIAVAIN')
        page.click('[data-act=save-key]')
        expect(page.locator('#aiNote')).to_contain_text('Avain tallennettu')
        page.click('.sheet-head [data-act=close]')
        page.click('.ask-btn')
        if page.locator('#chatClear').is_visible():
            page.click('#chatClear')
        expect(page.locator('#msgs .msg.intro .md strong')).to_have_text('Illalla sataa.', timeout=8000)
        txt = page.inner_text('#msgs')
        page.click('.sheet-head [data-act=close]')
        assert '**' not in txt, 'raaka markdown näkyy'
        assert any(c['key'] == 'TESTIAVAIN' for c in gemini_calls), 'avain ei mennyt otsikossa'
        sys_prompt = gemini_calls[-1]['body']['systemInstruction']['parts'][0]['text']
        assert '2026-10-14 klo 20:04' in sys_prompt, 'tekoäly ei tiedä päivämäärää/kellonaikaa'
        assert 'Turku, Varsinais-Suomi' in sys_prompt
    check('Gemini-avain, selitys, markdown ja päivämäärä kontekstissa', t_key)

    def t_testai():
        open_adv(page)
        page.click('[data-act=test-ai]')
        expect(page.locator('#aiNote')).to_contain_text('Yhteys toimii', timeout=6000)
        page.fill('#model', 'bad-model')
        page.click('[data-act=test-ai]')
        expect(page.locator('#aiNote')).to_contain_text('Hae mallit', timeout=6000)
        page.click('[data-act=list-models]')
        expect(page.locator('#aiNote')).to_contain_text('gemini-3-flash-preview', timeout=6000)
        page.click('.sheet-head [data-act=close]')
    check('yhteyden testaus ja mallin korjaus (404 -> mallilista)', t_testai)

    def t_chat():
        n0 = len(net_log)
        page.click('.ask-btn')
        if page.locator('#chatClear').is_visible():
            page.click('#chatClear')
        expect(page.locator('.msg:not(.intro)')).to_have_count(0)
        page.click('[data-act=ask] >> text=Rovaniemellä')
        expect(page.locator('.msg.bot .md strong')).to_have_text('kylmempää', timeout=10000)
        expect(page.locator('.msg.bot .src')).to_have_text('Gemini · data: sovelluksen säämallit')
        # Rovaniemen data voi olla jo muistissa avaimettoman chatin ajalta, joten työkalun tulos tarkistetaan Geminille menneestä vastauksesta
        tulos = None
        for c in gemini_calls:
            last = c['body']['contents'][-1]['parts'][0]
            if 'functionResponse' in last:
                tulos = last['functionResponse']['response']['tulos']
        assert tulos and tulos['paikka'] == 'Rovaniemi, Lappi', f'työkalu ei palauttanut Rovaniemen sääennustetta: {tulos}'
        assert 'mallit_nyt' in tulos and len(tulos['tunnit']) == 36, 'työkalun tulos ei sisällä mallikohtaisia lukuja tai 36 tuntia'
        assert tulos.get('ilma', {}).get('tunnit'), 'työkalun tulos ei sisällä toisen paikan ilmanlaatua'
        assert '"ilma":' in sys_prompt(chat_calls('Rovaniemellä')[0]), 'Geminin säädatasta puuttuu ilmanlaatu'
        page.click('.sheet-head [data-act=close]')
    check('chat: get_forecast-työkalu palauttaa toisen paikan datan (mallit mukana) ja vastaus kertoo lähteensä', t_chat)

    def t_modes():
        q = 'Sataako huomenna?'
        open_adv(page)
        expect(page.locator('#advSet .modebar .seg[data-mode=grounded]')).to_have_attribute('aria-pressed', 'true')
        page.click('.sheet-head [data-act=close]')
        # oma laskenta: ei Gemini-kutsuja
        set_mode(page, 'internal')
        assert json.loads(page.evaluate("localStorage.getItem('saaaly.aiMode')")) == 'internal'
        page.click('.ask-btn')
        expect(page.locator('.chat-src')).to_contain_text('Oma laskenta')
        ask(page, q)
        expect(page.locator('.msg.bot .src').last).to_contain_text('Sovelluksen oma laskenta', timeout=8000)
        assert not chat_calls(q), 'oma laskenta kutsui Geminiä'
        page.click('.sheet-head [data-act=close]')
        # Gemini + data: vastaus Geminiltä, järjestelmäohje rajaa datan, mallikohtaiset luvut mukana
        set_mode(page, 'grounded')
        page.click('.ask-btn')
        ask(page, q)
        expect(page.locator('.msg.bot .src').last).to_have_text('Gemini · data: sovelluksen säämallit', timeout=8000)
        sp = sys_prompt(chat_calls(q)[-1])
        assert 'Vastaat vain alla olevan SÄÄDATAN perusteella' in sp, 'rajaussääntö puuttuu'
        assert 'mallit_nyt' in sp and 'mallit_paivittain' in sp, 'mallikohtaiset luvut puuttuvat Geminin kontekstista'
        page.click('.sheet-head [data-act=close]')
        # Gemini vapaa: yleistieto sallittu
        set_mode(page, 'free')
        page.click('.ask-btn')
        ask(page, q)
        expect(page.locator('.msg.bot .src').last).to_have_text('Gemini · sovelluksen data + yleistieto', timeout=8000)
        assert 'Yleistietoa saat käyttää' in sys_prompt(chat_calls(q)[-1])
        page.click('.sheet-head [data-act=close]')
    check('tilan vaihto: oma laskenta, Gemini + data ja Gemini vapaa käyttäytyvät eri tavoin ja tila tallentuu', t_modes)

    def t_card_modes():
        # chatin ensimmäinen viesti seuraa tilaa: oma laskenta -> laskennallinen selitys, Gemini -> Geminin selitys
        set_mode(page, 'internal')
        page.click('.ask-btn')
        page.click('#chatClear')
        expect(page.locator('#msgs .msg.intro')).to_contain_text('oma laskenta')
        page.click('.sheet-head [data-act=close]')
        set_mode(page, 'grounded')
        page.click('.ask-btn')
        expect(page.locator('#msgs .msg.intro .md')).to_be_visible(timeout=8000)
        expect(page.locator('#msgs .msg.intro .src')).to_contain_text('Gemini')
        page.click('.sheet-head [data-act=close]')
        assert json.loads(page.evaluate("localStorage.getItem('saaaly.aiMode')")) == 'grounded'
    check('chatin ensimmäinen viesti (SääÄly kertoo) seuraa vastausten lähdettä', t_card_modes)

    def t_fallback():
        set_mode(page, 'grounded')
        page.click('.ask-btn')
        GEMINI['fail'] = 500
        try:
            ask(page, 'Mitä pukisin tänään?')
            expect(page.locator('.msg.bot .src').last).to_contain_text('Gemini ei vastannut (palvelu ei vastaa)', timeout=10000)
            expect(page.locator('.msg.bot .src').last).to_contain_text('sovelluksen oma laskenta')
            expect(page.locator('.msg.bot').last).to_contain_text('Pukeutuminen')  # vastaus tuli silti
            GEMINI['fail'] = 429
            ask(page, 'Sataako huomenna?')
            expect(page.locator('.msg.bot .src').last).to_contain_text('kiintiö täynnä', timeout=10000)
        finally:
            GEMINI['fail'] = None
        page.click('.sheet-head [data-act=close]')
    check('Geminin virhe (500, 429): vastaus tulee oman laskennan varalta ja syy kerrotaan', t_fallback)

    def t_search():
        page.click('#placeBtn')
        page.fill('#q', 'Rovan')
        expect(page.locator('#results .row-btn').first).to_contain_text('Rovaniemi', timeout=6000)
        page.locator('#results .row-btn').first.click()
        ready(page, 'Rovaniemi')
        expect(page.locator('#placeBtn .pn')).to_have_text('Rovaniemi')
        expect(page.locator('#placeBtn .place-sub')).to_contain_text('Lappi')
        saved = json.loads(page.evaluate("localStorage.getItem('saaaly.place')"))
        assert saved['name'] == 'Rovaniemi' and saved['mode'] == 'manual'
    check('paikkahaku vaihtaa paikkakunnan ja tallentaa sen', t_search)

    def t_locate_btn():
        page.click('[data-act=open-settings]')
        page.click('.quick [data-act=locate]')
        page.keyboard.press('Escape')
        ready(page, 'Turku')
        expect(page.locator('#placeBtn .pin')).to_be_visible()
    check('"Käytä sijaintiani" -painike palaa omaan sijaintiin', t_locate_btn)

    def t_diag():
        open_adv(page)
        page.click('[data-act=diag]')
        expect(page.locator('#diag')).to_contain_text('Valmis.', timeout=20000)
        txt = page.inner_text('#diag')
        for part in ('✓ ECMWF', '✓ DMI', 'Yhdistelmä nyt:', 'Paikkahaku: ✓', 'Oma vastausmoottori: ✓', 'Gemini: ✓', '✓ Tutkaennuste (MET Norway)', '✓ Viralliset varoitukset (Ilmatieteen laitos, GitHub-peilin kautta)'):
            assert part in txt, f'puuttuu: {part}\n{txt[:600]}'
        page.click('.sheet-head [data-act=close]')
    check('diagnostiikka listaa mallit, yhdistelmän, palvelut, oman vastausmoottorin ja Geminin', t_diag)

    def t_clearkey():
        open_adv(page)
        page.click('[data-act=clear-key]')
        expect(page.locator('#aiNote')).to_contain_text('Avain poistettu')
        expect(page.locator('.modebar .seg[data-mode=internal]')).to_have_attribute('aria-pressed', 'true')
        expect(page.locator('.modebar .seg[data-mode=grounded]')).to_have_attribute('aria-disabled', 'true')
        page.click('.sheet-head [data-act=close]')
        n = len(gemini_calls)
        page.click('.ask-btn')
        ask(page, 'Mitä pukisin tänään?')
        expect(page.locator('.msg.bot .src').last).to_have_text(re.compile(r'^Sovelluksen oma laskenta · \d+/9 mallia$'), timeout=8000)
        assert len(gemini_calls) == n, 'avaimen poiston jälkeen kutsuttiin Geminiä'
        page.click('.sheet-head [data-act=close]')
    check('avaimen poisto palauttaa chatin omaan laskentaan', t_clearkey)

    def t_refresh():
        n0 = len(net_log)
        page.click('[data-act=open-settings]')
        page.click('#refreshBtn')
        page.wait_for_timeout(1500)
        assert len([u for u in net_log[n0:] if 'api.open-meteo.com' in u]) >= 7, 'päivitys ei hakenut malleja'
    check('päivityspainike hakee mallit uudelleen', t_refresh)

    def t_noerr():
        assert not page.query_selector('#crash'), 'käynnistysvirhe näkyvissä'
        real = [e for e in page.errors if 'Failed to load resource' not in e]  # selaimen oma verkkokutsuhuomautus (esim. tarkoituksella hylätty FMI-malli)
        assert not real, f'konsolivirheet: {real[:3]}'
    check('ei konsolivirheitä eikä virhepaneelia', t_noerr)

    # Julkaisun tarkistukset: tiedostot, manifest, kuvakkeet ja service worker
    def t_assets():
        bad = [(u, s) for u, s in page.responses if s >= 400]
        assert not bad, f'puuttuvia tiedostoja: {bad[:5]}'
        paths = {urlparse(u).path for u, _ in page.responses}
        for ext in ('.css', '.js'):
            assert any(p.endswith(ext) for p in paths), f'sivu ei ladannut {ext}-tiedostoa: {sorted(paths)}'
    check('kaikki sivun lataamat tiedostot löytyvät (ei 404)', t_assets)

    def t_manifest():
        r = page.evaluate("""async () => {
            const href = document.querySelector('link[rel=manifest]').href;
            const m = await (await fetch(href)).json();
            const icons = [];
            for (const ic of m.icons) {
                const res = await fetch(new URL(ic.src, href));
                const blob = await res.blob();
                let size = null;
                if (ic.type === 'image/png') { const b = await createImageBitmap(blob); size = b.width + 'x' + b.height; }
                icons.push({ src: ic.src, status: res.status, sizes: ic.sizes, size });
            }
            return { icons, start: new URL(m.start_url, href).href, scope: new URL(m.scope, href).href, dir: location.href.replace(/[^/]*$/, '') };
        }""")
        assert len(r['icons']) == 4, f"kuvakkeita {len(r['icons'])}"
        for ic in r['icons']:
            assert ic['status'] == 200, f"kuvake puuttuu: {ic['src']} ({ic['status']})"
            if ic['size']:
                assert ic['size'] == ic['sizes'], f"kuvakkeen koko {ic['size']} ei vastaa ilmoitettua {ic['sizes']}: {ic['src']}"
        assert r['start'] == r['dir'] and r['scope'] == r['dir'], f'start_url tai scope ei osoita sivun kansioon: {r}'
    check('manifest ja kuvakkeet löytyvät ja ovat ilmoitetun kokoisia', t_manifest)

    def t_sw():
        r = page.evaluate("""async () => {
            const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('service worker ei valmistunut')), 8000))]);
            const names = await caches.keys();
            const urls = names.length ? (await (await caches.open(names[0])).keys()).map((q) => new URL(q.url).pathname) : [];
            return { scope: reg.scope, active: !!reg.active, urls, dir: location.href.replace(/[^/]*$/, '') };
        }""")
        assert r['active'], 'service worker ei aktivoitunut'
        assert r['scope'] == r['dir'], f"service workerin laajuus {r['scope']} ei vastaa sivun kansiota {r['dir']}"
        cached = {u.rsplit('/', 1)[-1] for u in r['urls']}
        for need in ('index.html', 'saaaly.js', 'app.css', 'manifest.webmanifest', 'icon.svg', 'icon-192.png', 'icon-512.png'):
            assert need in cached, f'kuoresta puuttuu {need}: {sorted(cached)}'
    check('service worker aktivoituu ja kuori tallentuu välimuistiin', t_sw)

    # Uudelleenlataus: tallennettu paikka ja välimuisti näkyvät heti, vaikka verkko ei vastaa
    print('Uudelleenlataus ilman säärajapintaa')
    def t_cache():
        ctx.unroute(DATA_RX)
        ctx.route(re.compile(r'https://api\.open-meteo\.com/'), lambda r: r.abort('failed'))
        page.reload()
        expect(page.locator('.temp')).to_be_visible(timeout=5000)
        expect(page.locator('#placeBtn .pn')).to_have_text('Turku')
        expect(page.locator('#banner')).to_contain_text('Päivitys ei onnistunut', timeout=15000)
    check('välimuistista näytetään ennuste ja ilmoitetaan päivityksen epäonnistumisesta', t_cache)

    def t_offline():
        SERVER['down'] = True  # sivusto ei vastaa lainkaan: kuoren pitää tulla service workerin välimuistista
        try:
            page.reload()
            expect(page.locator('.temp')).to_be_visible(timeout=8000)
            expect(page.locator('#placeBtn .pn')).to_have_text('Turku')
        finally:
            SERVER['down'] = False
    check('ilman verkkoa sovelluksen kuori aukeaa service workerin välimuistista', t_offline)

    def t_offline_notice():
        ctx.set_offline(True)  # laite ilman verkkoa: navigator.onLine on false
        try:
            page.reload()
            expect(page.locator('.temp')).to_be_visible(timeout=8000)
            banner = page.locator('#banner')
            expect(banner).to_contain_text('Ei verkkoyhteyttä', timeout=15000)
            expect(banner).to_contain_text(re.compile(r'Näytetään ennuste klo \d{1,2}\.\d\d'))
            assert banner.get_attribute('role') == 'status', 'ilmoitus ei ole ruudunlukijan tilaviesti'
        finally:
            ctx.set_offline(False)
    check('ilman verkkoa ilmoitus kertoo, minkä kellonajan ennuste näkyy', t_offline_notice)

    def t_shortcut():
        page.goto(BASE + '?avaa=kysy')
        expect(page.locator('#sheetPanel[data-kind=chat]')).to_be_visible(timeout=8000)
        assert 'avaa=' not in page.url, f'pikakuvakkeen kyselyosa jäi osoitteeseen: {page.url}'
        page.keyboard.press('Escape')
        page.goto(BASE + '?avaa=viikko')
        page.wait_for_function("() => window.__saaaly.state.page === 2", timeout=8000)
    check('aloitusnäytön pikakuvake avaa chatin tai Viikko-sivun', t_shortcut)
    ctx.close()

    print('Ensimmäinen käynnistys ilman sijaintilupaa')
    ctx2, page2 = new_page(browser, geo=False)
    def t_denied():
        page2.goto(BASE)
        expect(page2.locator('#banner')).to_contain_text('Sijaintilupa', timeout=8000)
        expect(page2.locator('#placeBtn .pn')).to_have_text('Helsinki')
        expect(page2.locator('.temp')).to_be_visible(timeout=15000)
    check('sijaintiluvan puuttuessa näytetään Helsinki ja ohje', t_denied)
    ctx2.close()

    print('Kaikki mallit kaatuvat')
    ctx3, page3 = new_page(browser, geo=False)
    def t_alldown():
        ctx3.unroute(re.compile(r'https://(api\.open-meteo\.com|geocoding-api\.open-meteo\.com|api\.bigdatacloud\.net)/'))
        ctx3.route(re.compile(r'https://api\.open-meteo\.com/'), lambda r: r.fulfill(status=503, headers=CORS, body='{"error":true,"reason":"Palvelu poissa"}'))
        page3.goto(BASE)
        expect(page3.locator('.problem')).to_contain_text('Yksikään säämalli ei vastannut', timeout=15000)
        expect(page3.locator('.problem')).to_contain_text('Palvelu poissa')
        page3.click('.problem [data-act=open-diag]')
        expect(page3.locator('#diag')).to_contain_text('✗ ECMWF', timeout=15000)
    check('virhetila kertoo syyn ja avaa diagnostiikan', t_alldown)
    ctx3.close()

    print('Kestävyys')
    GARBAGE = {'recent': '{"a":1}', 'place': '[1,2]', 'cache': '"x"', 'sens': '"x"', 'refreshMin': '{}', 'geminiKey': '{"a":1}', 'geminiModel': '[]', 'aiMode': '[]', 'anim': '"x"', 'resolved': '1', 'dead': '[]', 'schema': '"x"', 'favs': '{"a":1}', 'favWx': '[1,2]'}
    ctx4, page4 = new_page(browser)
    def t_garbage():
        ctx4.add_init_script('(() => { const g = %s; for (const k in g) localStorage.setItem("saaaly." + k, g[k]); })()' % json.dumps(GARBAGE))
        page4.goto(BASE)
        ready(page4)
        assert not page4.query_selector('#crash'), 'rikkinäinen tallennus kaatoi käynnistyksen: ' + (page4.text_content('#crash') or '')
        expect(page4.locator('.temp')).to_be_visible()
        assert not [e for e in page4.errors if 'Failed to load resource' not in e], page4.errors[:3]
    check('rikkinäinen tallennettu tieto ei kaada sovellusta', t_garbage)
    ctx4.close()

    ctx5, page5 = new_page(browser)
    page5.goto(BASE)
    ready(page5)
    def t_update():
        page5.route('**/version.json', lambda r: r.fulfill(status=200, headers={**CORS, 'cache-control': 'no-store'}, body='{"version":"9.9.9","build":"ffffffffff"}'))
        assert page5.evaluate('window.__saaaly.BUILD') != 'ffffffffff'
        page5.evaluate('window.__saaaly.checkForUpdate({ force: true })')
        expect(page5.locator('#update')).to_contain_text('Uusi versio', timeout=5000)
        expect(page5.locator('#update button')).to_have_text('Päivitä')
        # sama tunnus ei näytä ilmoitusta
        page5.unroute('**/version.json')
        build = page5.evaluate('window.__saaaly.BUILD')
        page5.route('**/version.json', lambda r: r.fulfill(status=200, headers=CORS, body=json.dumps({'version': '0.3.1', 'build': build})))
        page5.evaluate("document.querySelector('#update').hidden = true")
        page5.evaluate('window.__saaaly.checkForUpdate({ force: true })')
        page5.wait_for_timeout(400)
        assert page5.locator('#update').is_hidden(), 'ilmoitus näkyy, vaikka versio on sama'
    check('uusi versio -ilmoitus näkyy vain, kun version.json poikkeaa omasta tunnuksesta', t_update)

    def t_anim():
        page5.click('[data-act=open-settings]')
        expect(page5.locator('#anim')).to_have_value('on')
        page5.select_option('#anim', 'off')
        assert page5.evaluate("localStorage.getItem('saaaly.anim')") == 'false'
        page5.click('.sheet-head [data-act=close]')
        page5.reload()
        ready(page5)
        page5.click('[data-act=open-settings]')
        expect(page5.locator('#anim')).to_have_value('off')
        page5.select_option('#anim', 'on')
        page5.click('.sheet-head [data-act=close]')
    check('animaatiokytkin tallentuu ja säilyy uudelleenlatauksessa', t_anim)

    def t_crash_reset():
        page5.evaluate("localStorage.setItem('saaaly.recent', '[]'); localStorage.setItem('saaaly.geminiKey', 'avain-123')")
        page5.evaluate("void Promise.reject(new Error('testivirhe'))")  # käsittelemätön lupaus -> crash.js näyttää virheen (Playwrightin kello nielisi setTimeout-poikkeuksen)
        expect(page5.locator('#crash')).to_be_visible(timeout=3000)
        expect(page5.locator('#crash')).to_contain_text('testivirhe')
        page5.click('#crash button:has-text("Tyhjennä")')
        page5.wait_for_load_state('load')
        ready(page5)
        assert page5.evaluate("localStorage.getItem('saaaly.recent')") is None, 'tallennus ei tyhjentynyt'
        assert page5.evaluate("localStorage.getItem('saaaly.geminiKey')") == 'avain-123', 'Gemini-avain ei saa kadota'
        page5.evaluate("localStorage.removeItem('saaaly.geminiKey')")
    check('virhenäytön "Tyhjennä tallennetut tiedot" korjaa tilan ja säilyttää Gemini-avaimen', t_crash_reset)
    ctx5.close()

    print('Valinnaiset lähteet')
    ctx6, page6 = new_page(browser)
    met_calls = []
    ctx6.route(re.compile(r'https://api\.met\.no/'), lambda r: (met_calls.append(r.request.url), r.abort('failed')))  # myöhemmin lisätty reitti ohittaa install()-reitin
    def t_src_blocked():
        page6.goto(BASE)
        ready(page6)
        expect(page6.locator('.temp')).to_be_visible()
        page6.wait_for_timeout(1500)  # tutkahaku ehtii epäonnistua
        assert len(met_calls) == 1, f'tutkaennustetta haettiin {len(met_calls)} kertaa'
        assert page6.evaluate('window.__saaaly.state.nowcast') is None
        assert page6.locator('#banner').is_hidden(), 'lähteen epäonnistuminen ei saa näkyä ilmoituksena'
        assert page6.locator('#hourly .radar').count() == 0
        src = json.loads(page6.evaluate("localStorage.getItem('saaaly.src')"))
        assert src['nowcast']['fails'] == 1 and src['nowcast']['until'] > NOW_MS, src
        page6.reload()
        ready(page6)
        page6.wait_for_timeout(1500)
        assert len(met_calls) == 1, 'epäonnistunutta lähdettä kokeiltiin heti uudelleen (odotusaika ei toimi)'
        assert not [e for e in page6.errors if 'Failed to load resource' not in e and 'met.no' not in e], page6.errors[:3]
    check('estetty tutkalähde ei näy käyttäjälle eikä sitä kokeilla heti uudelleen', t_src_blocked)

    def t_src_diag():
        open_adv(page6)
        page6.click('[data-act=diag]')
        expect(page6.locator('#diag')).to_contain_text('Valmis.', timeout=20000)
        expect(page6.locator('#diag')).to_contain_text('Valinnaiset lähteet')
        expect(page6.locator('#diag')).to_contain_text('✗ Tutkaennuste', timeout=20000)
        expect(page6.locator('#diag')).to_contain_text('palveluun ei saatu yhteyttä')  # sekä CORS- että no-cors-haku hylättiin: ei palvelua
    check('diagnostiikka kertoo estetyn lähteen syyn', t_src_diag)
    ctx6.close()

    # Virheellinen peili: lähde vastaa, mutta sisältö ei kelpaa. Käyttäjälle ei näy mitään, diagnostiikka kertoo syyn.
    ctx8, page8 = new_page(browser)
    ctx8.route(re.compile(r'https://raw\.githubusercontent\.com/'), lambda r: r.fulfill(status=200, headers=CORS, body='{"v":1}'))
    def t_bad_mirror():
        page8.goto(BASE)
        ready(page8)
        expect(page8.locator('.temp')).to_be_visible()
        assert page8.locator('#banner').is_hidden(), 'virheellinen peili ei saa näkyä käyttäjälle ilmoituksena'
        assert page8.locator('#warnBtn.sev-yellow, #warnBtn.sev-orange, #warnBtn.sev-red').count() == 0, 'virheellinen peili ei saa tuottaa virallista varoitusta'
        open_adv(page8)
        page8.click('[data-act=diag]')
        expect(page8.locator('#diag')).to_contain_text('Valmis.', timeout=20000)
        expect(page8.locator('#diag')).to_contain_text('✗ Viralliset varoitukset: Varoitukset: peilin muoto ei täsmää')
    check('virheellinen varoituspeili ei näy käyttäjälle, diagnostiikka kertoo syyn', t_bad_mirror)

    def t_explain_csp():
        # osoite, jota tietoturvapolitiikka (CSP) ei salli: selain esti haun ennen verkkoa
        msg = page8.evaluate("window.__saaaly.explainFetchError(new TypeError('Failed to fetch'), 'https://example.org/ei-sallittu')")
        assert 'tietoturvapolitiikka' in msg and 'connect-src' in msg, msg
        assert page8.evaluate("window.__saaaly.explainFetchError(new Error('oma virhe'), 'https://x.example/')") == 'oma virhe'
    check('virheen selitys tunnistaa tietoturvapolitiikan (CSP) eston', t_explain_csp)
    ctx8.close()

    # CORS-esto oikealla toisella alkuperällä: palvelin vastaa mutta ei lähetä Access-Control-Allow-Origin-otsikkoa (kuten Ilmatieteen laitoksen syöte).
    # Playwrightin route.fulfill ei valvo CORSia, joten tarvitaan oikea toinen palvelin; CSP ohitetaan, ettei se peitä CORS-tilannetta.
    class NoCors(http.server.BaseHTTPRequestHandler):
        def log_message(self, *a): pass
        def do_GET(self):
            self.send_response(200); self.send_header('content-type', 'text/plain'); self.end_headers(); self.wfile.write(b'ok')
    other = http.server.ThreadingHTTPServer(('127.0.0.1', 0), NoCors)
    threading.Thread(target=other.serve_forever, daemon=True).start()
    import socket
    sock = socket.socket(); sock.bind(('127.0.0.1', 0)); dead_port = sock.getsockname()[1]; sock.close()  # portti, jossa ei kuuntele kukaan
    ctx9 = browser.new_context(bypass_csp=True, viewport={'width': 412, 'height': 915}, locale='fi-FI', timezone_id='Europe/Helsinki')
    install(ctx9)
    page9 = ctx9.new_page()
    def t_explain_cors():
        page9.goto(BASE)
        page9.wait_for_function("() => window.__saaaly && window.__saaaly.explainFetchError")
        cors = page9.evaluate(f"window.__saaaly.explainFetchError(new TypeError('Failed to fetch'), 'http://127.0.0.1:{other.server_address[1]}/x')")
        assert 'CORS' in cors and 'palvelu vastaa' in cors, cors
        down = page9.evaluate(f"window.__saaaly.explainFetchError(new TypeError('Failed to fetch'), 'http://127.0.0.1:{dead_port}/x')")
        assert 'palveluun ei saatu yhteyttä' in down, down
    check('virheen selitys erottaa CORS-eston (palvelin vastaa) ja puuttuvan yhteyden', t_explain_cors)
    ctx9.close()
    other.shutdown()

    print('Suosikit')
    FAVS0 = [{'name': 'Rovaniemi', 'region': 'Lappi', 'country': 'Suomi', 'lat': 66.5039, 'lon': 25.7294},
             {'name': 'Oulu', 'region': 'Pohjois-Pohjanmaa', 'country': 'Suomi', 'lat': 65.0121, 'lon': 25.4651},
             {'name': 'Särkisalo', 'region': 'Varsinais-Suomi', 'country': 'Suomi', 'lat': 60.07, 'lon': 22.79}]
    ctx10, page10 = new_page(browser)
    # Tallennettu paikka (Turku) ja kolme suosikkia valmiina; vain ensimmäisellä latauksella, ettei testin muutoksia kirjoiteta yli
    ctx10.add_init_script("""(() => { if (localStorage.getItem('saaaly.favs')) return;
        localStorage.setItem('saaaly.place', JSON.stringify({ name: 'Turku', region: 'Varsinais-Suomi', country: 'Suomi', lat: 60.4518, lon: 22.2666, mode: 'manual' }));
        localStorage.setItem('saaaly.favs', %s); })()""" % json.dumps(json.dumps(FAVS0)))
    cur_reqs = lambda: [u for u in net_log if u.startswith('https://api.open-meteo.com/') and 'current=' in u]

    def t_fav_lazy():
        n0 = len(cur_reqs())
        page10.goto(BASE)
        ready(page10)
        page10.wait_for_timeout(500)
        assert len(cur_reqs()) == n0, 'suosikkien säätä haettiin ennen kuin paikkapaneeli avattiin (hidastaisi pääennustetta)'
        page10.click('#placeBtn')
        expect(page10.locator('#favs .fav-row')).to_have_count(3)
        expect(page10.locator('#favs .fav-t')).to_have_count(3, timeout=8000)
        new = cur_reqs()[n0:]
        assert len(new) == 1, f'suosikkien sää pitää hakea yhdellä pyynnöllä: {new}'
        q = new[0].split('?', 1)[1]
        assert 'latitude=66.50%2C65.01%2C60.07' in q or 'latitude=66.50,65.01,60.07' in q, q
        assert 'hourly' not in q, 'kevyt haku: ei tuntiennustetta'
        page10.keyboard.press('Escape')
        page10.click('#placeBtn')
        expect(page10.locator('#favs .fav-t')).to_have_count(3)
        page10.wait_for_timeout(300)
        assert len(cur_reqs()) == n0 + 1, 'avattiin uudelleen 15 minuutin sisällä: välimuistin pitäisi riittää'
        cached = json.loads(page10.evaluate("localStorage.getItem('saaaly.favWx')"))
        assert len(cached) == 3, cached
    check('suosikit: sää haetaan vasta paneelia avattaessa yhdellä monen paikan pyynnöllä ja välimuistista uudelleen', t_fav_lazy)

    def t_fav_star():
        star = page10.locator('#favCur [data-act=fav-cur]')
        expect(star).to_have_attribute('aria-pressed', 'false')
        expect(star).to_have_attribute('aria-label', 'Suosikki: Turku')
        star.focus()
        page10.keyboard.press('Space')  # näppäimistöllä
        expect(page10.locator('#favCur [data-act=fav-cur]')).to_have_attribute('aria-pressed', 'true')
        assert page10.evaluate("document.activeElement.dataset.act") == 'fav-cur', 'fokus katosi tähden painalluksessa'
        expect(page10.locator('#favNote')).to_contain_text('Turku tallennettu suosikiksi')
        expect(page10.locator('#favs .fav-row')).to_have_count(4)
        row = page10.locator('#favs .fav-row').nth(3)
        expect(row).to_contain_text('Nyt')
        # Nykyisen paikan lämpötila tulee yhdistelmästä: sama luku kuin etusivulla
        assert row.locator('.fav-t').text_content() == page10.text_content('.temp').strip(), 'suosikin lämpötila poikkeaa etusivusta'
        saved = json.loads(page10.evaluate("localStorage.getItem('saaaly.favs')"))
        assert [f['name'] for f in saved] == ['Rovaniemi', 'Oulu', 'Särkisalo', 'Turku'], saved
        # Koti: Turku ensimmäiseksi
        page10.click('#favs [data-act=fav-home][data-i="3"]')
        expect(page10.locator('#favs .fav-row').first).to_contain_text('Turku')
        expect(page10.locator('#favs [data-act=fav-home][data-i="0"]')).to_have_attribute('aria-pressed', 'true')
        expect(page10.locator('#favs [data-act=fav-home][aria-pressed=true]')).to_have_count(1)
        assert json.loads(page10.evaluate("localStorage.getItem('saaaly.favs')"))[0] == {'name': 'Turku', 'region': 'Varsinais-Suomi', 'country': 'Suomi', 'lat': 60.4518, 'lon': 22.2666, 'home': True}
        # Haun tuloksen tähti; sama paikka ~1 km:n sisällä ei tule kahdesti
        page10.fill('#q', 'Rovan')
        res = page10.locator('#results .fav-row').first
        expect(res).to_contain_text('Rovaniemi', timeout=6000)
        expect(res.locator('[data-act=fav-found]')).to_have_attribute('aria-pressed', 'true')
        page10.fill('#q', 'Kuop')
        res = page10.locator('#results .fav-row').first
        expect(res).to_contain_text('Kuopio', timeout=6000)
        res.locator('[data-act=fav-found]').click()
        expect(res.locator('[data-act=fav-found]')).to_have_attribute('aria-pressed', 'true')
        expect(page10.locator('#favs .fav-row')).to_have_count(5)
        expect(page10.locator('#favs .fav-t')).to_have_count(5, timeout=8000)
        page10.fill('#q', '')
    check('suosikit: tähti (myös näppäimistöllä) tallentaa paikan, koti siirtyy ensimmäiseksi, haun tuloksen voi tallentaa', t_fav_star)

    def t_fav_full():
        page10.evaluate("""() => { const s = window.__saaaly.state; for (let i = 0; s.favs.length < 8; i++) s.favs.push({ name: 'Testi ' + i, region: '', country: 'Suomi', lat: 61 + i, lon: 30 }); }""")
        page10.keyboard.press('Escape')
        page10.click('#placeBtn')
        expect(page10.locator('.fav-count')).to_have_text('8/8')
        page10.fill('#q', 'Tamp')
        res = page10.locator('#results .fav-row').first
        expect(res).to_contain_text('Tampere', timeout=6000)
        res.locator('[data-act=fav-found]').click()
        expect(page10.locator('#favNote')).to_contain_text('enintään 8')
        expect(res.locator('[data-act=fav-found]')).to_have_attribute('aria-pressed', 'false')
        page10.fill('#q', '')
        # Poisto: rivi pois, fokus seuraavan rivin tähteen
        for _ in range(3):
            page10.click('#favs [data-act=fav-del][data-i="5"]')
        expect(page10.locator('#favs .fav-row')).to_have_count(5)
        assert page10.evaluate("document.activeElement.dataset.act") == 'fav-del', 'fokus putosi poiston jälkeen'
        expect(page10.locator('#favNote')).to_contain_text('poistettu suosikeista')
        assert len(json.loads(page10.evaluate("localStorage.getItem('saaaly.favs')"))) == 5
    check('suosikit: enintään 8 (syy kerrotaan), poisto on yksi napautus ja fokus säilyy', t_fav_full)

    def t_fav_stale():
        # Oulun ennuste viivästyy; käyttäjä vaihtaa heti takaisin Turkuun. Myöhästynyt vastaus ei saa korvata Turun säätä.
        held = []
        rx = re.compile(r'https://api\.open-meteo\.com/v1/forecast\?latitude=65\.01&.*models=')
        ctx10.route(rx, lambda r: held.append(r))
        try:
            page10.click('#favs .fav-row:has-text("Oulu") [data-act=pick-fav]')
            page10.wait_for_function("() => window.__saaaly.state.place.name === 'Oulu' && window.__saaaly.state.loading")
            page10.wait_for_timeout(300)
            assert held, 'Oulun hakua ei pidätetty'
            page10.click('#placeBtn')
            page10.click('#favs .fav-row:has-text("Turku") [data-act=pick-fav]')
            ready(page10, 'Turku')
            temp = page10.text_content('.temp').strip()
        finally:
            ctx10.unroute(rx)
        for r in held:
            try:
                m = mock_data(r.request.url)
                r.fulfill(status=m['status'], headers=CORS, body=m['body'])
            except Exception:
                pass  # peruttu pyyntö: selain ei enää odota vastausta
        page10.wait_for_timeout(1200)
        s = page10.evaluate("(() => { const s = window.__saaaly.state; return { name: s.place.name, lat: s.fc.lat, loading: s.loading }; })()")
        assert s['name'] == 'Turku' and abs(s['lat'] - TURKU[0]) < 0.01, f'vanhan paikan vastaus korvasi uuden: {s}'
        assert page10.text_content('.temp').strip() == temp
        expect(page10.locator('#placeBtn .pn')).to_have_text('Turku')
    check('paikan vaihto: edellisen paikan myöhästynyt vastaus ei korvaa uuden paikan säätä', t_fav_stale)

    def t_fav_switch():
        # Äsken katsottu paikka näkyy heti muistista (ei luurankoa), ja uusi haku päivittää taustalla
        page10.click('#placeBtn')
        page10.click('#favs .fav-row:has-text("Rovaniemi") [data-act=pick-fav]')
        ready(page10, 'Rovaniemi')
        page10.click('#placeBtn')
        page10.click('#favs .fav-row:has-text("Turku") [data-act=pick-fav]')
        assert page10.evaluate("(() => { const s = window.__saaaly.state; return Boolean(s.fc) && Math.abs(s.fc.lat - s.place.lat) < 0.01; })()"), 'suosikin ennuste ei näkynyt heti'
        expect(page10.locator('.temp')).to_be_visible()
        ready(page10, 'Turku')
    check('suosikkiin vaihto näyttää äsken haetun ennusteen heti', t_fav_switch)

    def t_fav_chat():
        page10.click('.ask-btn')
        n0 = len(net_log)
        ask(page10, 'Sataako Särkisalossa huomenna?')
        expect(page10.locator('.msg.bot').last).to_contain_text('Särkisalo, Varsinais-Suomi', timeout=10000)
        assert not [u for u in net_log[n0:] if 'geocoding-api' in u], 'suosikki haettiin paikkahaulla'
        assert [u for u in net_log[n0:] if 'latitude=60.07' in u], 'suosikin säätä ei haettu sen koordinaateilla'
        page10.click('.sheet-head [data-act=close]')
        assert not [e for e in page10.errors if 'Failed to load resource' not in e], page10.errors[:3]
    check('chat: suosikin nimi ratkeaa ilman paikkahakua', t_fav_chat)
    ctx10.close()

    # Ilmanlaatu: sumuskenaarion ilma (inversio, huono ilmanlaatu huomenna aamulla) muuten tavallisen sään päälle
    ctx10, page10 = new_page(browser)
    air_calls = []
    ctx10.route(re.compile(r'https://air-quality-api\.open-meteo\.com/'), lambda r: (air_calls.append(r.request.url), r.fulfill(status=200, headers=CORS, body=mock_data(r.request.url, 'fog')['body'])))
    def t_air():
        page10.goto(BASE)
        ready(page10)
        page10.wait_for_function("() => Boolean(window.__saaaly.state.air.raw)", timeout=8000)
        assert len(air_calls) == 1, air_calls
        assert 'latitude=60.45&longitude=22.27' in air_calls[0], f'sijaintia ei pyöristetty: {air_calls[0]}'
        # Huomio on yläpalkin kolmiossa (katkoviiva: vain omia huomioita); lista avautuu paneeliin
        expect(page10.locator('#warnBtn.own')).to_be_visible()
        page10.click('#warnBtn')
        own = page10.locator('#warnList .alert.own')
        expect(own).to_contain_text('Huono ilmanlaatu')
        expect(own).to_contain_text('SääÄlyn huomio')
        page10.keyboard.press('Escape')
        assert page10.locator('#verdict .vair').count() == 0, 'huomio kertoo jo huonosta ilmasta: ei toista pilleriä'
        goto_page(page10, 1)
        page10.click('#strip .hv[data-iso="2026-10-15T08:00"]')
        expect(page10.locator('#strip .hv-more .air-row')).to_contain_text('Ilmanlaatu huono')
        page10.click('.ask-btn')
        ask(page10, 'Millainen ilmanlaatu on huomenna?')
        expect(page10.locator('.msg.bot').first).to_contain_text('Ilmanlaatu huomenna: huono', timeout=8000)
        ask(page10, 'Onko siitepölyä?')
        expect(page10.locator('.msg.bot').nth(1)).to_contain_text('Siitepölyä ei ennusteta nyt', timeout=8000)
        page10.click('.sheet-head [data-act=close]')
        page10.reload()
        ready(page10)
        page10.wait_for_timeout(800)
        assert len(air_calls) == 1, 'ilmanlaatu haettiin uudelleen, vaikka edellinen haku on alle tunnin vanha'
        expect(page10.locator('#warnBtn')).to_have_attribute('aria-label', re.compile('SääÄlyn huomio'))
        assert not page10.errors, page10.errors[:3]
    check('ilmanlaatu: huomio etusivulla, tunnin ilmapillerit, chat vastaa datasta, haku pyöristetty ja välimuistissa', t_air)
    ctx10.close()

    ctx11, page11 = new_page(browser)
    ctx11.route(re.compile(r'https://air-quality-api\.open-meteo\.com/'), lambda r: r.abort('failed'))
    def t_air_blocked():
        page11.goto(BASE)
        ready(page11)
        page11.wait_for_function("() => JSON.parse(localStorage.getItem('saaaly.src') || '{}').air?.fails === 1", timeout=8000)
        assert page11.locator('#banner').is_hidden(), 'lähteen epäonnistuminen ei saa näkyä ilmoituksena'
        assert page11.locator('#warnBtn').is_hidden() or 'ilmanlaatu' not in (page11.get_attribute('#warnBtn', 'aria-label') or '').lower()
        page11.click('.ask-btn')
        ask(page11, 'Onko siitepölyä?')
        expect(page11.locator('.msg.bot').first).to_contain_text('Siitepölytietoa ei juuri nyt saatu', timeout=8000)
        page11.click('.sheet-head [data-act=close]')
        open_adv(page11)
        page11.click('[data-act=diag]')
        expect(page11.locator('#diag')).to_contain_text('Valmis.', timeout=20000)
        expect(page11.locator('#diag')).to_contain_text('✗ Ilmanlaatu ja siitepöly')
    check('estetty ilmanlaatulähde ei näy käyttäjälle; chat ja diagnostiikka kertovat syyn', t_air_blocked)
    ctx11.close()

    ctx7, page7 = new_page(browser)
    ctx7.route(re.compile(r'https://raw\.githubusercontent\.com/'), lambda r: r.fulfill(status=200, headers=CORS, body=mock_data(r.request.url, 'thunder')['body']))
    def t_official():
        page7.goto(BASE)
        ready(page7)
        # Etusivulla vain kolmio (määrä ja väri), ei varoituskortteja
        btn = page7.locator('#warnBtn')
        expect(btn).to_have_class(re.compile('sev-orange'), timeout=8000)
        expect(btn.locator('.wb-n')).to_have_text('1')
        expect(btn).to_have_attribute('aria-label', re.compile('1 virallinen varoitus, vakavin oranssi'))
        assert page7.locator('#alerts .alert').count() == 0, 'varoituskortit vievät etusivulta tilaa'
        btn.click()
        row = page7.locator('#warnList .alert.off')
        expect(row).to_have_count(1)
        expect(row).to_contain_text('Ukkosvaroitus')
        expect(row).to_contain_text('Oranssi varoitus')
        expect(row).to_contain_text('Ilmatieteen laitos')
        row.locator('summary').click()
        expect(row).to_contain_text('Voimakkaita ukkoskuuroja')
        page7.keyboard.press('Escape')
        expect(page7.locator('#sheetPanel')).to_be_hidden()
    check('virallinen varoitus: yläpalkin kolmio (määrä ja väri), lista Ilmatieteen laitoksen merkinnällä paneelissa', t_official)
    ctx7.close()

    # Ennusteiden osuvuus: ennen kahta viikkoa vain huomautus, ja epäonnistunut lähde ei näy lainkaan
    VAL_RX = re.compile(r'https://raw\.githubusercontent\.com/[^?]*/validation-data/')
    early = json.loads(subprocess.run(['node', '-e', f"import('{(ROOT / 'js/demo.js').as_uri()}').then(d => process.stdout.write(JSON.stringify({{...d.syntheticValidation({{ nowMs: {NOW_MS}, days: 3 }}), since: '2026-10-11T07:00:00Z'}})))"], capture_output=True, text=True, check=True).stdout)
    ctx12, page12 = new_page(browser)
    ctx12.route(VAL_RX, lambda r: r.fulfill(status=200, headers=CORS, body=json.dumps(early)))
    def t_acc_early():
        page12.goto(BASE)
        ready(page12)
        goto_page(page12, 3)
        acc = page12.locator('#certainty .cert-c.acc')
        expect(acc).to_have_text('SääÄlyn osuvuusOsuvuuden mittaus alkoi 11.10. Tulokset näkyvät, kun vertailudataa on kertynyt kaksi viikkoa.')
    check('osuvuus: ennen kahta viikkoa näkyy vain mittauksen alkupäivä', t_acc_early)
    ctx12.close()

    ctx13, page13 = new_page(browser)
    val_calls = []
    ctx13.route(VAL_RX, lambda r: (val_calls.append(r.request.url), r.abort('failed')))
    def t_acc_fail():
        page13.goto(BASE)
        ready(page13)
        goto_page(page13, 3)
        expect(page13.locator('#certainty .pearl')).to_have_count(18)
        page13.wait_for_timeout(800)
        assert len(val_calls) >= 1, 'tiivistelmää ei yritetty hakea'
        assert page13.locator('#certainty .cert-c.acc').count() == 0, 'epäonnistunut lähde ei saa näkyä'
        assert page13.locator('#banner').is_hidden(), 'lähteen epäonnistuminen ei saa näkyä ilmoituksena'
        assert not [e for e in page13.errors if 'Failed to load resource' not in e and 'validation-data' not in e], page13.errors[:3]
    check('osuvuus: epäonnistunut lähde ei näy käyttäjälle', t_acc_fail)
    ctx13.close()

    print('Logo')
    ctx14, page14 = new_page(browser)
    def t_logo():
        favs = {}
        for name, at in (('päivä', '2026-10-14T13:00:00%2B03:00'), ('yö', '2026-10-14T23:30:00%2B03:00')):
            page14.goto(BASE + f'?demo=clear&at={at}')
            expect(page14.locator('.temp')).to_be_visible(timeout=15000)
            expect(page14.locator('link[rel="icon"]')).to_have_attribute('href', re.compile(r'^data:image/svg\+xml'))
            favs[name] = page14.get_attribute('link[rel="icon"]', 'href')
            page14.click('.menu-btn')
            page14.locator('[data-act=open-about]:visible').first.click()
            logo = page14.locator('#sheetPanel .about-brand .app-logo svg')
            expect(logo).to_be_visible()
            assert logo.get_attribute('aria-hidden') == 'true', 'logo on koriste: nimi on vieressä tekstinä'
            page14.keyboard.press('Escape')
        assert favs['päivä'] != favs['yö'], 'välilehden kuvake ei vaihtunut auringon mukaan'
    check('logo: välilehden kuvake ja Tietoja-paneelin logo vaihtavat väriä auringon mukaan', t_logo)
    ctx14.close()

    print('Koko näytön tila')
    ctx20, page20 = new_page(browser)
    # Selain ei osaa jäljitellä manifestin koko näytön tilaa, joten tilakysely ohjataan vastaamaan "fullscreen"
    ctx20.add_init_script("""(() => { const mm = window.matchMedia.bind(window);
      window.matchMedia = (q) => /display-mode:\\s*fullscreen/.test(q) ? { matches: true, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} } : mm(q); })()""")
    def t_fullscreen():
        page20.set_viewport_size({'width': 412, 'height': 915})
        page20.goto(BASE)
        ready(page20)
        pos = lambda: page20.evaluate("(() => { const q = (s) => document.querySelector(s).getBoundingClientRect(); return [Math.round(q('.askbar').top), Math.round(q('#stage').width), Math.round(q('.top').top), Math.round(q('#app').height)]; })()")
        a = pos()
        page20.set_viewport_size({'width': 412, 'height': 867})  # Androidin navigointipalkki ilmestyy hetkeksi
        page20.wait_for_timeout(300)
        assert pos() == a, f'asettelu muuttui palkin ilmestyessä: {a} -> {pos()}'
        page20.set_viewport_size({'width': 412, 'height': 915})
        page20.wait_for_timeout(300)
        assert pos() == a
        page20.set_viewport_size({'width': 412, 'height': 560})  # näppäimistö: seurataan
        page20.wait_for_timeout(300)
        assert pos()[3] == 560, pos()
        page20.set_viewport_size({'width': 412, 'height': 915})
        # Kameran varaus: vähintään 32 px, ja aiemmin havaittu suurempi yläreuna on käytössä heti käynnistyksessä (ei kasva kesken käytön)
        assert page20.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--sat')") == '32px'
        page20.evaluate("localStorage.setItem('saaaly.sat-portrait', '44')")
        page20.reload()
        ready(page20)
        assert page20.evaluate("getComputedStyle(document.documentElement).getPropertyValue('--sat')") == '44px'
    check('koko näytön tila: palkkien hetkellinen ilmestyminen ei siirrä mitään, näppäimistöä seurataan, kameran varaus muistetaan', t_fullscreen)
    ctx20.close()
    browser.close()

print(f'\n{len(passed)} läpi, {len(failed)} epäonnistui')
for n, e in failed:
    print(' -', n)
sys.exit(1 if failed else 0)
