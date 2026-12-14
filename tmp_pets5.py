import json, pathlib
from playwright.sync_api import sync_playwright

items = json.load(open('/workspace/tmp/mascots/mascots40.json'))
pick = [x for x in items if x['num'] in (5, 11, 23, 24, 27)]
cells = ''.join(
    '<div style="width:150px;text-align:center;font:700 12px sans-serif;color:#5B4E44">'
    '<div style="width:150px;height:150px;background:#F6EFE6;border-radius:24px;display:flex;align-items:center;justify-content:center">'
    + x['svg'].replace('<svg ', '<svg width="120" height="120" ') +
    '</div><div style="margin-top:6px">%d. %s</div></div>' % (x['num'], x['name'])
    for x in pick)
html = ('<!doctype html><html><body style="margin:0;background:#FDF8F0;padding:20px">'
        '<div style="display:flex;gap:14px">%s</div></body></html>' % cells)
pathlib.Path('/workspace/choseong-quiz/tmp/pets5.html').write_text(html)

with sync_playwright() as pw:
    b = pw.chromium.launch()
    p = b.new_context(viewport={"width": 850, "height": 240}, device_scale_factor=2).new_page()
    p.goto('file:///workspace/choseong-quiz/tmp/pets5.html')
    p.wait_for_timeout(400)
    p.screenshot(path='/workspace/choseong-quiz/tmp/shots/v14-pets5.png')
    b.close()
print('ok')
