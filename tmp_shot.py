#!/usr/bin/env python3
"""tmp_shot.py — v1.4.0 화면 캡처(눈으로 보는 검수용)"""
import http.server, pathlib, socketserver, threading, sys
from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parent
WWW = ROOT / "app" / "src" / "main" / "assets" / "www"
OUT = ROOT / "tmp" / "shots"
OUT.mkdir(parents=True, exist_ok=True)
W, H = (int(x) for x in (sys.argv[1].split("x") if len(sys.argv) > 1 else ["378", "800"]))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    handler = lambda *a, **k: Quiet(*a, directory=str(WWW), **k)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, "http://127.0.0.1:%d/index.html" % httpd.server_address[1]


def shot(page, name):
    page.screenshot(path=str(OUT / name))
    print("saved", OUT / name)


def st(page, prefix="q"):
    if prefix == "pvp":
        return page.evaluate("""() => { const s = Pvp.state; return s ? {mode:s.q.answerMode, answer:s.q.answer,
          chips:s.q.chips, choices:s.q.choices, i:s.i, tiles:s.tiles.slice(), used:s.chipUsed.slice()} : null; }""")
    return page.evaluate("""() => { const s = Session.get(); return s ? {mode:s.q.answerMode, answer:s.q.answer,
      chips:s.q.chips, choices:s.q.choices, i:s.i, tiles:s.tiles.slice(), used:s.chipUsed.slice()} : null; }""")


def solve(page, prefix="q"):
    s = st(page, prefix)
    if not s:
        return
    if s["mode"] == "choseong":
        used = s["used"]
        for pos, ch in enumerate(s["answer"]):
            if s["tiles"][pos]:
                continue
            k = next(i for i, c in enumerate(s["chips"]) if c == ch and not used[i])
            used[k] = True
            page.click('[data-act="%s:chip"][data-i="%d"]' % (prefix, k))
            page.wait_for_timeout(20)
    else:
        page.click('[data-act="%s:opt"][data-v="%s"]' % (prefix, s["answer"]))
    page.wait_for_timeout(700)


def main():
    httpd, url = serve()
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            ctx = b.new_context(viewport={"width": W, "height": H}, device_scale_factor=2,
                                locale="ko-KR", timezone_id="Asia/Seoul")
            p = ctx.new_page()
            errs = []
            p.on("pageerror", lambda e: errs.append(str(e)))
            p.on("console", lambda m: errs.append(m.text) if m.type == "error" else None)
            p.goto(url)
            p.wait_for_timeout(1700)
            shot(p, "v14-login-%d.png" % W)

            p.click('[data-act="auth:guest"]')
            p.wait_for_timeout(500)
            shot(p, "v14-home-%d.png" % W)

            # 출석
            p.click('[data-act="att:open"]')
            p.wait_for_timeout(450)
            shot(p, "v14-attendance-%d.png" % W)
            p.click('[data-act="att:claim"]')
            p.wait_for_timeout(500)
            p.evaluate("() => UI.closeSheet(true)")
            p.wait_for_timeout(300)

            # 상자 열기
            p.evaluate("""() => { const t = UI.date.today(); Store.state.playsByDay[t] = 3; Store.save(); App.render(); }""")
            p.wait_for_timeout(300)
            p.click('[data-act="chest:claim"][data-i="0"]')
            p.wait_for_timeout(300)
            p.click('[data-act="chest:claim"][data-i="1"]')
            p.wait_for_timeout(300)
            shot(p, "v14-home-chests-%d.png" % W)

            # 패스
            p.evaluate("() => App.go('pass')")
            p.wait_for_timeout(400)
            shot(p, "v14-pass-%d.png" % W)

            # 상점
            p.evaluate("() => App.go('shop')")
            p.wait_for_timeout(400)
            shot(p, "v14-shop-%d.png" % W)

            # 프로필
            p.evaluate("() => App.go('profile')")
            p.wait_for_timeout(400)
            shot(p, "v14-profile-%d.png" % W)

            # 퀴즈 + 힌트 시트
            p.evaluate("() => { Store.addCoins(2000); Store.addItem('syll',2); Store.addItem('remove',2); Store.addItem('meaning',1); Store.addItem('time',2); Store.addItem('double',1); }")
            p.evaluate("() => App.go('home', {replace:true})")
            p.wait_for_timeout(300)
            p.click('[data-act="daily:start"]')
            p.wait_for_timeout(450)
            shot(p, "v14-play-%d.png" % W)
            p.click('[data-act="q:hint"]')
            p.wait_for_timeout(400)
            shot(p, "v14-hint-sheet-%d.png" % W)
            p.evaluate("() => UI.closeSheet(true)")
            p.wait_for_timeout(300)
            p.evaluate("() => { Session.setMeaning(true); App.render(); }")
            p.wait_for_timeout(300)
            shot(p, "v14-meaning-%d.png" % W)

            solve(p)
            shot(p, "v14-correct-%d.png" % W)
            p.wait_for_timeout(300)
            p.click('.sh-next')
            p.wait_for_timeout(400)

            guard = 0
            while st(p) and st(p)["i"] < 4 and guard < 10:
                solve(p)
                if p.is_visible(".sheet"):
                    p.click('.sh-next')
                    p.wait_for_timeout(350)
                guard += 1
            shot(p, "v14-choice-%d.png" % W)

            for _ in range(40):
                if p.is_visible(".scr.on .rs"):
                    break
                if p.is_visible(".sheet"):
                    p.click('.sh-next')
                    p.wait_for_timeout(280)
                    continue
                if not (p.is_visible(".tray .tile") or p.is_visible(".opt")):
                    p.wait_for_timeout(150)
                    continue
                solve(p)
            p.wait_for_timeout(500)
            shot(p, "v14-result-%d.png" % W)

            # PvP
            p.evaluate("() => { Pvp.ghostWaitMs = 100; Pvp.ghostSpeed = 0.2; }")
            p.evaluate("() => App.go('home', {replace:true})")
            p.wait_for_timeout(300)
            p.click('[data-act="pvp:start"]')
            p.wait_for_timeout(120)
            shot(p, "v14-pvp-lobby-%d.png" % W)
            p.wait_for_timeout(500)
            shot(p, "v14-pvp-battle-%d.png" % W)
            for _ in range(30):
                if p.evaluate("() => Pvp.state && Pvp.state.phase === 'result'"):
                    break
                if p.evaluate("() => Pvp.state && Pvp.state.phase === 'waiting'"):
                    p.wait_for_timeout(400)
                    continue
                if p.evaluate("() => Pvp.state && Pvp.state.graded"):
                    p.click('[data-act="pvp:next"]')
                    p.wait_for_timeout(320)
                    continue
                solve(p, "pvp")
                p.wait_for_timeout(240)
            p.wait_for_timeout(600)
            shot(p, "v14-pvp-result-%d.png" % W)

            for screen, name in [("wordbook", "wordbook"), ("topics", "topics"), ("settings", "settings"), ("rank", "rank")]:
                p.evaluate("(s) => App.go(s)", screen)
                p.wait_for_timeout(350)
                shot(p, "v14-%s-%d.png" % (name, W))

            print("errors:", errs[:8])
            b.close()
    finally:
        httpd.shutdown()


if __name__ == "__main__":
    main()
