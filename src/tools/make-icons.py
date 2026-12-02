"""Piirtää sovelluskuvakkeet js/logo.js-merkistä (päivän värit) Chromiumilla: icons/icon.svg ja PNG-kuvakkeet.
Aloitusnäytön kuvake on kiinteä: selain ei päivitä sitä asennuksen jälkeen. Välilehden kuvake ja sovelluksen sisäinen
logo vaihtavat väriä auringon mukaan (app.js updateLogo).
Käyttö: python3 tools/make-icons.py   (PW_CHROMIUM=/polku/chrome käyttää valmiiksi asennettua Chromiumia)"""
import json, os, pathlib, subprocess
from playwright.sync_api import sync_playwright

root = pathlib.Path(__file__).resolve().parent.parent
js = """
import { logoSvg, LOGO_PAL } from './js/logo.js';
const p = LOGO_PAL.paiva;
console.log(JSON.stringify({
  svg: logoSvg(p, { id: 'i' }),
  // Maskable: täysi tausta ilman pyöristystä; Android leikkaa oman muotonsa, merkki pienennetään turva-alueelle (noin 80 %)
  mask: logoSvg(p, { id: 'm', rounded: false }).replace(/(<\\/defs><rect[^>]*\\/>)([\\s\\S]*)<\\/svg>$/, '$1<g transform="translate(256 256) scale(0.8) translate(-256 -256)">$2</g></svg>'),
  // iOS pyöristää kulmat itse ja näyttää läpinäkyvän alueen mustana: täysi neliö
  apple: logoSvg(p, { id: 'a', rounded: false }),
}));
"""
out = json.loads(subprocess.run(['node', '--input-type=module', '-e', js], cwd=root, capture_output=True, text=True, check=True).stdout)
(root / 'icons' / 'icon.svg').write_text(out['svg'] + '\n')

def render(p, markup, size):
    html = f'<html><body style="margin:0;background:transparent"><div style="width:{size}px;height:{size}px">{markup}</div></body></html>'
    html = html.replace('<svg ', f'<svg width="{size}" height="{size}" ', 1)
    p.set_viewport_size({'width': size, 'height': size})
    p.set_content(html)
    return p.screenshot(omit_background=True, clip={'x': 0, 'y': 0, 'width': size, 'height': size})

with sync_playwright() as pw:
    b = pw.chromium.launch(executable_path=os.environ.get('PW_CHROMIUM') or None)
    page = b.new_page()
    for name, markup, size in [('icon-192.png', out['svg'], 192), ('icon-512.png', out['svg'], 512), ('icon-maskable-512.png', out['mask'], 512), ('icon-apple-180.png', out['apple'], 180)]:
        (root / 'icons' / name).write_bytes(render(page, markup, size))
        print('kirjoitettu', name)
    b.close()
