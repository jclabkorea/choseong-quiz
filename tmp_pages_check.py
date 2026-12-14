import hashlib, pathlib
from playwright.sync_api import sync_playwright

local = pathlib.Path('/workspace/downloads/choseong-quiz-1.4.0-release.apk').read_bytes()
print('local sha256', hashlib.sha256(local).hexdigest())

with sync_playwright() as pw:
    b = pw.chromium.launch()
    ctx = b.new_context(viewport={"width": 412, "height": 915}, locale="ko-KR", timezone_id="Asia/Seoul")
    p = ctx.new_page()
    errs = []
    p.on("pageerror", lambda e: errs.append(str(e)))
    p.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
    p.goto("https://jclabkorea.github.io/choseong-quiz/app/src/main/assets/www/index.html")
    p.wait_for_timeout(2200)
    print('login visible:', p.is_visible('.lg'))
    p.click('[data-act="auth:guest"]')
    p.wait_for_timeout(600)
    print('home visible:', p.is_visible('.hm'))
    print('version:', p.evaluate("() => (window.APP_VERSION || (Screens && 'ok'))"))
    print('mascots:', p.evaluate("() => (window.MASCOTS || []).length"))
    print('hero:', p.evaluate("() => Store.heroId()"))
    print('pets unlocked@1:', p.evaluate("() => Store.mascotUnlockedCount()"))
    p.screenshot(path='/workspace/downloads/초성상식-1.4.0-Pages홈.png')
    print('errors:', errs[:4])

    # 관리자 배포본 로드 확인
    p2 = ctx.new_page()
    e2 = []
    p2.on("pageerror", lambda e: e2.append(str(e)))
    p2.goto("https://jclabkorea.github.io/choseong-quiz/admin/")
    p2.wait_for_function("() => window.__choseongAdmin !== undefined", timeout=20000)
    nav = p2.evaluate("() => Array.from(document.querySelectorAll('#nav button')).map(b => b.dataset.view)")
    print('admin menus:', len(nav), nav[-4:])
    print('admin errors:', e2[:3])
    b.close()
