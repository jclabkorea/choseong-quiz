#!/usr/bin/env python3
"""tests/test_admin.py — 관리자 사이트(admin/) 정적 검증

    python3 tests/test_admin.py            # 검증만
    python3 tests/test_admin.py --shots    # + tests/shots/admin-*.png

확인 범위(로그인 없이 가능한 부분)
  · 정적 파일 200: admin/index.html · admin/admin.css · admin/admin.js
  · ES 모듈 로드 후 부팅 화면이 사라지고 로그인 카드가 뜬다 (Firebase Auth 미로그인 상태)
  · 콘솔 오류 0건, 가로 넘침 없음
  · tools/question-tools.js 가 페이지에서 동작한다(초성 추출·칩 생성·검증) — 앱과 같은 코드
  · 번들 문항(app/src/main/assets/www/data/questions.json)을 관리자 페이지에서 읽을 수 있다
"""
import http.server
import json
import pathlib
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
SHOTS = ROOT / "tests" / "shots"
SHOT = "--shots" in sys.argv

errors, checks = [], []


def check(cond, label, detail=""):
    checks.append((bool(cond), label, detail))
    if not cond:
        errors.append(label + ((" — " + str(detail)) if detail else ""))
    print(("  ✓ " if cond else "  ✗ ") + label + (("  [" + str(detail) + "]") if (detail and not cond) else ""))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    handler = lambda *a, **k: Quiet(*a, directory=str(ROOT), **k)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    httpd.daemon_threads = True
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, "http://127.0.0.1:%d" % httpd.server_address[1]


def main():
    httpd, base = serve()
    console_errors = []
    failed = []

    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        ctx = browser.new_context(viewport={"width": 1280, "height": 900}, device_scale_factor=2)
        page = ctx.new_page()
        page.on("console", lambda m: console_errors.append(m.text) if m.type == "error" else None)
        page.on("pageerror", lambda e: console_errors.append(str(e)))
        page.on("requestfailed", lambda r: failed.append(r.url) if "/admin/" in r.url else None)

        print("[정적 파일]")
        resp = page.goto(base + "/admin/index.html", wait_until="domcontentloaded")
        check(resp is not None and resp.ok, "admin/index.html 200", resp.status if resp else "")
        for path in ["/admin/admin.css", "/admin/admin.js", "/tools/question-tools.js",
                     "/app/src/main/assets/www/data/questions.json"]:
            r = ctx.request.get(base + path)
            check(r.ok, f"{path} 200", r.status)

        print("[부팅·로그인]")
        page.wait_for_function("() => window.__choseongAdmin !== undefined", timeout=15000)
        check(page.evaluate("() => !!window.__choseongAdmin"), "admin.js 모듈 로드")
        page.wait_for_selector("#login:not([hidden])", timeout=15000)
        check(page.is_visible("#login"), "로그인 카드 표시")
        check(not page.is_visible("#boot"), "부팅 화면 사라짐")
        check(page.is_visible("#btnGoogle"), "Google 로그인 버튼")
        check(page.is_visible("#emailInput"), "이메일 로그인 입력")
        check(not page.is_visible("#main"), "로그인 전에는 관리자 화면 숨김")

        title = page.title()
        check("관리자" in title, "문서 제목", title)

        css_ok = page.evaluate("""() => {
            const el = document.querySelector('.login-card');
            if (!el) return null;
            const s = getComputedStyle(el);
            return s.borderTopLeftRadius + '|' + s.borderTopWidth;
        }""")
        check(css_ok and css_ok.split("|")[0] != "0px", "admin.css 적용", css_ok)

        print("[question-tools — 앱과 같은 초성/칩 로직]")
        tool = page.evaluate("""() => {
            if (!window.QuestionTools) return null;
            const Q = window.QuestionTools;
            const item = Q.deriveItem({id:'HIS-9999', category:'역사', difficulty:2,
              question:'세종이 만든 글자의 이름은 무엇인가요?', answer:'훈민정음',
              hints:['백성을 가르치는 바른 소리'], explanation:'훈민정음은 세종이 만든 글자이다.',
              explanationFull:'훈민정음은 1443년 창제되어 1446년 반포된 우리글의 이름이다.'}, '2026-12-14');
            const ok = Q.validateBank({schemaVersion:3, updatedAt:'2026-12-14', version:'1.1.0', items:[item]});
            return {prompt:item.prompt, chips:item.chips.length, len:item.answerLength,
                    errors: ok.errors.filter(e => !e.includes('카테고리 누락'))};
        }""")
        check(tool is not None, "QuestionTools 로드")
        if tool:
            check(tool["prompt"] == "ㅎㅁㅈㅇ", "초성 자동 추출", tool["prompt"])
            check(tool["chips"] == 8, "음절 칩 8칸", tool["chips"])
            check(tool["len"] == 4, "글자 수", tool["len"])
            check(len(tool["errors"]) == 0, "규칙 검증 통과", tool["errors"][:2])

        print("[번들 문항 읽기]")
        bundle = page.evaluate("""async () => {
            const r = await fetch('../app/src/main/assets/www/data/questions.json', {cache:'no-store'});
            if (!r.ok) return {ok:false, status:r.status};
            const j = await r.json();
            return {ok:true, count:j.items.length, v:j.version};
        }""")
        check(bundle.get("ok") and bundle.get("count") == 200, "문제은행 200문항", bundle)

        print("[레이아웃·오류]")
        overflow = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
        check(overflow <= 1, "가로 넘침 없음", overflow)
        check(len(console_errors) == 0, "콘솔 오류 0건", console_errors[:3])
        check(len(failed) == 0, "admin 요청 실패 0건", failed[:3])

        if SHOT:
            SHOTS.mkdir(exist_ok=True)
            page.screenshot(path=str(SHOTS / "admin-login.png"), full_page=True)
            print("  · tests/shots/admin-login.png")

        browser.close()

    httpd.shutdown()
    total = len(checks)
    passed = sum(1 for ok, _, _ in checks if ok)
    print(f"\n결과: {passed}/{total} 통과")
    if errors:
        print("❌ 실패:")
        for e in errors:
            print("  -", e)
        return 1
    print("✅ 전체 통과")
    return 0


if __name__ == "__main__":
    sys.exit(main())
