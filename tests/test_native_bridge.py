#!/usr/bin/env python3
"""tests/test_native_bridge.py — 안드로이드 WebView 상황 흉내 검사

    python3 tests/test_native_bridge.py

앱 안에서는 window.AndroidBridge 가 있고 navigator.vibrate 가 없다.
이 스크립트는 그 조건을 만들고 다음을 확인한다.
  · 부팅·홈·풀이·채점·결과가 오류 없이 돈다
  · 웹 광고 자리(placeholder)는 숨고, 네이티브 배너 호출이 화면별로 맞게 들어온다
  · 보상형 광고 콜백(window.__onRewarded)으로 지난 문제가 열린다
  · 하드웨어 뒤로가기(window.AndroidBack)가 시트→화면→홈 순서로 처리된다
"""
import http.server
import pathlib
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
WWW = ROOT / "app" / "src" / "main" / "assets" / "www"

errors, checks = [], []


def check(cond, label, detail=""):
    checks.append(bool(cond))
    if not cond:
        errors.append(label + ((" — " + str(detail)) if detail else ""))
    print(("  ✓ " if cond else "  ✗ ") + label + (("  [" + str(detail) + "]") if (detail and not cond) else ""))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    handler = lambda *a, **k: Quiet(*a, directory=str(WWW), **k)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, "http://127.0.0.1:%d/index.html" % httpd.server_address[1]


FAKE_BRIDGE = """
window.__calls = [];
window.AndroidBridge = {
  showBanner: function (v) { window.__calls.push(['banner', v]); },
  hideBanner: function () { window.__calls.push(['banner', false]); },
  showInterstitial: function () {
    window.__calls.push(['interstitial']);
    setTimeout(function () { window.__onInterstitialClosed && window.__onInterstitialClosed(); }, 30);
  },
  showRewarded: function (t) {
    window.__calls.push(['rewarded', t]);
    setTimeout(function () { window.__onRewarded && window.__onRewarded(); }, 30);
  },
  vibrate: function (ms) { window.__calls.push(['vibrate', ms]); },
  shareText: function (t) { window.__calls.push(['share', t]); },
  openExternal: function (u) { window.__calls.push(['open', u]); },
  appVersion: function () { return '1.0.0'; }
};
navigator.vibrate = undefined;
"""


def main():
    httpd, url = serve()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            ctx = browser.new_context(viewport={"width": 360, "height": 740},
                                      device_scale_factor=2, locale="ko-KR", timezone_id="Asia/Seoul")
            page = ctx.new_page()
            console = []
            page.on("console", lambda m: console.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: console.append(str(e)))
            page.add_init_script(FAKE_BRIDGE)
            page.goto(url)
            page.wait_for_timeout(1600)

            print("\n[앱 모드] 부팅·홈")
            check(page.is_visible(".hero"), "홈이 그려진다")
            check(not page.is_visible(".adslot"), "웹 광고 자리(placeholder)는 숨는다")
            calls = page.evaluate("() => window.__calls")
            check(any(c[0] == "banner" and c[1] is True for c in calls), "홈에서 네이티브 배너 표시 요청", calls[:3])

            print("\n[앱 모드] 풀이")
            page.click('[data-act="daily:start"]')
            page.wait_for_timeout(300)
            calls = page.evaluate("() => window.__calls")
            check(any(c[0] == "banner" and c[1] is False for c in calls), "풀이 화면에서 배너 숨김")
            ans = page.evaluate("() => Session.get().q.answer")
            chips = page.evaluate("() => Session.get().q.chips")
            used = [False] * len(chips)
            for ch in ans:
                i = next(k for k, c in enumerate(chips) if c == ch and not used[k])
                used[i] = True
                page.click('[data-act="q:chip"][data-i="%d"]' % i)
                page.wait_for_timeout(10)
            page.wait_for_timeout(400)
            check(page.is_visible(".sheet"), "채점 시트")
            calls = page.evaluate("() => window.__calls")
            check(any(c[0] == "vibrate" for c in calls), "정답에 진동 요청")

            print("\n[앱 모드] 뒤로가기")
            r1 = page.evaluate("() => window.AndroidBack()")
            page.wait_for_timeout(320)
            check(r1 is True and not page.is_visible(".layer.on"), "뒤로가기 → 시트 닫힘")
            r2 = page.evaluate("() => window.AndroidBack()")
            check(r2 is True and page.evaluate("() => App.screen") == "home", "뒤로가기 → 홈")
            r3 = page.evaluate("() => window.AndroidBack()")
            check(r3 is False, "홈에서는 false를 돌려 앱이 종료되게 한다")

            print("\n[앱 모드] 보상형 광고")
            page.evaluate("""() => {
              Store.state.first = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(UI.date.today()), -20));
            }""")
            page.evaluate("() => { App.state.topic = '전체'; }")
            page.evaluate("() => UI.sheet(Screens.archiveSheet())")
            page.wait_for_timeout(250)
            page.evaluate("""() => {
              const d = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(UI.date.today()), -6));
              document.querySelector('.cd[data-date="' + d + '"]').click();
            }""")
            page.wait_for_timeout(250)
            page.click('[data-act="archive:ad"]')
            page.wait_for_timeout(600)
            calls = page.evaluate("() => window.__calls")
            check(any(c[0] == "rewarded" for c in calls), "보상형 광고 요청")
            check(page.evaluate("() => App.screen") == "quiz", "보상을 받으면 그 날짜 세트가 열린다")
            check(page.evaluate("() => Session.get().kind") == "archive", "kind=archive 세션")

            print("\n[앱 모드] 설정 링크")
            page.evaluate("() => { Session.clear(); App.go('settings'); }")
            page.wait_for_timeout(250)
            page.click('[data-act="open:privacy"]')
            page.wait_for_timeout(150)
            calls = page.evaluate("() => window.__calls")
            opened = [c[1] for c in calls if c[0] == "open"]
            check(opened and opened[-1].rstrip("/").endswith("/choseong-quiz/privacy"), "방침 링크가 앱 전용 주소", opened[-1:])

            print("\n[좁은 화면] 가로 넘침·오류")
            check(not page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth + 1"),
                  "360px 폭에서 가로 넘침 없음")
            check(not console, "콘솔 오류 0건", "; ".join(console[:3]))

            browser.close()
    finally:
        httpd.shutdown()

    ok = sum(1 for c in checks if c)
    print("\n결과: %d/%d 통과" % (ok, len(checks)))
    if errors:
        print("\n실패 항목")
        for e in errors:
            print(" -", e)
        return 1
    print("✅ 전체 통과")
    return 0


if __name__ == "__main__":
    sys.exit(main())
