import pathlib, re, json
from playwright.sync_api import sync_playwright
from PIL import Image, ImageDraw

ROOT = pathlib.Path('/workspace')
items = json.load(open(ROOT / 'tmp/mascots/mascots40.json'))
hero = next(x for x in items if x['num'] == 3)
svg = hero['svg']
pathlib.Path(ROOT / 'choseong-quiz/tmp/hero.svg').write_text('<?xml version="1.0" encoding="UTF-8"?>' + svg)

svg2 = re.sub(r'<svg([^>]*)width="[^"]*"', r'<svg\1', svg)
html = """<!doctype html><html><body style="margin:0;background:transparent">
<div style="width:512px;height:512px">%s</div>
<script>const s=document.querySelector('svg');s.setAttribute('width','512');s.setAttribute('height','512');</script>
</body></html>""" % svg2
(ROOT / 'choseong-quiz/tmp/icon.html').write_text(html)

with sync_playwright() as pw:
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={"width": 512, "height": 512}, device_scale_factor=1)
    p = ctx.new_page()
    p.goto('file:///workspace/choseong-quiz/tmp/icon.html')
    p.wait_for_timeout(300)
    p.screenshot(path=str(ROOT / 'choseong-quiz/tmp/hero512.png'), omit_background=True)
    b.close()

src = Image.open(ROOT / 'choseong-quiz/tmp/hero512.png').convert('RGBA')
src = src.crop(src.getbbox())
cream = (253, 248, 240, 255)


def mascot(size, pad):
    inner = size * (1 - pad * 2)
    w, h = src.size
    scale = min(inner / w, inner / h)
    return src.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.LANCZOS)


def tile(size, pad=0.13, radius_ratio=0.22):
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(img).rounded_rectangle([0, 0, size - 1, size - 1], radius=int(size * radius_ratio), fill=cream)
    m = mascot(size, pad)
    img.alpha_composite(m, ((size - m.size[0]) // 2, int(size * 0.5 - m.size[1] * 0.52)))
    return img


def circle_icon(size, pad=0.13):
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    ImageDraw.Draw(img).ellipse([0, 0, size - 1, size - 1], fill=cream)
    m = mascot(size, pad)
    img.alpha_composite(m, ((size - m.size[0]) // 2, int(size * 0.5 - m.size[1] * 0.52)))
    return img


res = ROOT / 'choseong-quiz/app/src/main/res'
for dpi, size in [('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)]:
    d = res / ('mipmap-' + dpi)
    d.mkdir(parents=True, exist_ok=True)
    tile(size).save(d / 'ic_launcher.png')
    circle_icon(size).save(d / 'ic_launcher_round.png')

for dpi, size in [('mdpi', 108), ('hdpi', 162), ('xhdpi', 216), ('xxhdpi', 324), ('xxxhdpi', 432)]:
    d = res / ('drawable-' + dpi)
    d.mkdir(parents=True, exist_ok=True)
    fg = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    m = mascot(size, 0.24)
    fg.alpha_composite(m, ((size - m.size[0]) // 2, int(size * 0.5 - m.size[1] * 0.52)))
    fg.save(d / 'ic_launcher_fg.png')

# 미리보기 (사용자에게 보여 줄 아이콘 시안)
tile(512).save(ROOT / 'downloads/초성상식-1.4.0-앱아이콘.png')
print('icons written from', hero['num'], hero['name'])
