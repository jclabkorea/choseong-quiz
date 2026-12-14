#!/usr/bin/env python3
"""tests/test_web.py — 웹 게임 전 흐름 자동 검증 (헤드리스 Chromium)

    python3 tests/test_web.py            # 검증만
    python3 tests/test_web.py --shots    # + tests/shots/*.png 캡처

검증 범위
  · 스플래시 → 홈 전환, JS 오류 0건
  · 초성 풀이: 칩 → 자동 채점 → 채점 시트 → 다음 문제
  · 4지선다: 보기 선택 즉시 채점 (세트 5·9번 칸)
  · 결과 화면: 정답 수 링·점수·O/X·등급 막대
  · 오답노트 저장·펼치기
  · 주제별 스테이지 잠금/해제
  · 설정(소리·큰 글씨·입력 방식) 저장 지속, 직접 입력 모드
  · 지난 문제 달력
"""
import http.server
import pathlib
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
WWW = ROOT / "app" / "src" / "main" / "assets" / "www"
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
    handler = lambda *a, **k: Quiet(*a, directory=str(WWW), **k)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    t = threading.Thread(target=httpd.serve_forever, daemon=True)
    t.start()
    return httpd, "http://127.0.0.1:%d/index.html" % httpd.server_address[1]


def state(page):
    return page.evaluate("""() => {
      const s = Session.get();
      if (!s) return null;
      return {id:s.q.id, mode:s.q.answerMode, answer:s.q.answer, choices:s.q.choices,
              chips:s.q.chips, len:s.q.answerLength, i:s.i, graded:s.graded,
              tiles:s.tiles.slice(), freeHint:s.freeHint,
              modes:s.items.map(q => q.answerMode)};
    }""")


def chip_clicks(s, correct=True):
    used = [False] * len(s["chips"])
    picks = []
    for ch in s["answer"]:
        idx = next((k for k, c in enumerate(s["chips"]) if c == ch and not used[k]), None)
        if idx is None:
            raise AssertionError("칩에 정답 글자가 없음: " + ch)
        used[idx] = True
        picks.append(idx)
    if not correct:
        alt = next((k for k, c in enumerate(s["chips"]) if c != s["answer"][-1]), 0)
        picks = picks[:-1] + [alt]
    return picks


def play_current(page, correct=True):
    s = state(page)
    if s["mode"] == "choseong":
        for k in chip_clicks(s, correct):
            page.click('[data-act="q:chip"][data-i="%d"]' % k)
            page.wait_for_timeout(12)
    else:
        target = s["answer"] if correct else next(c for c in s["choices"] if c != s["answer"])
        page.click('[data-act="q:opt"][data-v="%s"]' % target)
    page.wait_for_timeout(330)


def advance(page):
    """채점 시트가 열려 있으면 닫고 다음 문제로. 마지막이면 결과로 넘어간다."""
    if page.is_visible(".sheet"):
        page.click('[data-act="q:next"]')
        page.wait_for_timeout(260)


def finish_set(page, correct_flagger=None, limit=40):
    """현재 세트를 끝까지 푼다. correct_flagger(index) -> bool"""
    for _ in range(limit):
        if page.is_visible(".scr.on .ring"):
            return True
        if page.is_visible(".sheet"):
            advance(page)
            continue
        if not page.is_visible(".chipkey") and not page.is_visible(".opt"):
            page.wait_for_timeout(150)
            if page.is_visible(".scr.on .ring"):
                return True
            continue
        idx = state(page)["i"] if state(page) else 0
        play_current(page, correct=(True if correct_flagger is None else correct_flagger(idx)))
    return page.is_visible(".scr.on .ring")


def main():
    httpd, url = serve()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            ctx = browser.new_context(viewport={"width": 412, "height": 915}, device_scale_factor=2,
                                      locale="ko-KR", timezone_id="Asia/Seoul")
            page = ctx.new_page()
            console = []
            page.on("console", lambda m: console.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: console.append(str(e)))
            page.goto(url)
            page.wait_for_timeout(250)

            print("\n[Q01] 스플래시")
            check(page.is_visible(".splash"), "스플래시가 보인다")
            check(page.locator(".logo .lt").count() == 2, "ㅊ·ㅅ 두 타일 로고")
            if SHOT:
                SHOTS.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(SHOTS / "q01-splash.png"))

            print("\n[Q02] 홈")
            page.wait_for_timeout(1350)
            check(page.is_visible(".wordmark"), "홈 워드마크")
            check("오늘 문제 풀기" in page.inner_text(".hero"), "주 버튼 문구")
            check(page.locator(".tabbar .t").count() == 4, "탭 4개")
            check(page.is_visible(".adslot"), "배너 자리")
            check(page.locator(".list .row").count() == 4, "카드 목록 4줄")
            if SHOT:
                page.screenshot(path=str(SHOTS / "q02-home.png"))

            print("\n[Q03] 초성 풀이")
            page.click('[data-act="daily:start"]')
            page.wait_for_timeout(250)
            s = state(page)
            check(s is not None, "세션이 열렸다")
            check(s["modes"][4] == "choice" and s["modes"][8] == "choice",
                  "세트 5·9번 칸은 4지선다", s["modes"])
            check(s["mode"] == "choseong", "1번은 초성형")
            check(page.locator(".chipkey").count() in (8, 12), "음절 키캡 8/12칸",
                  page.locator(".chipkey").count())
            check(page.locator(".tile").count() == s["len"], "빈칸 타일 = 정답 글자수")
            check(page.is_visible(".footbar"), "힌트·입력·모르겠어요 줄")

            page.click('[data-act="q:hint"]')
            page.wait_for_timeout(150)
            after = state(page)
            check(after["freeHint"] == 0, "무료 힌트 1회 소모")
            check(sum(1 for t in after["tiles"] if t) == 1, "힌트로 한 칸 채움")
            page.click('[data-act="q:erase"]')
            page.wait_for_timeout(120)
            check(sum(1 for t in state(page)["tiles"] if t) == 1, "지우기 후에도 힌트 글자는 남는다")
            check(page.locator(".tile.hinted").count() == 1, "힌트 칸은 잠긴다")
            if SHOT:
                page.screenshot(path=str(SHOTS / "q03-quiz.png"))

            print("\n[Q03-b] 채점 시트")
            play_current(page, correct=True)
            check(page.is_visible(".sheet"), "채점 시트가 올라온다")
            txt = page.inner_text(".sheet")
            check("정답입니다" in txt, "정답 문구")
            check("+160점" in txt, "+160점 칩")
            check("전체 해설 더 보기" in txt, "전체 해설 더 보기")
            page.click('[data-act="q:more"]')
            page.wait_for_timeout(180)
            check("해설 접기" in page.inner_text(".sheet"), "전체 해설 펼침")
            if SHOT:
                page.screenshot(path=str(SHOTS / "q03b-grade.png"))

            print("\n[Q04] 4지선다")
            advance(page)
            guard = 0
            while state(page)["mode"] != "choice" and guard < 5:
                play_current(page, correct=True)
                advance(page)
                guard += 1
            s = state(page)
            check(s["mode"] == "choice", "5번 칸에서 4지선다", s["i"])
            check(page.locator(".opt").count() == 4, "보기 4개")
            check(not page.is_visible(".chipkey"), "초성 키캡은 없다")
            page.click('[data-act="q:hint"]')
            page.wait_for_timeout(250)
            if page.is_visible('[data-act="ad:grant"]'):
                check("광고를 보고 열기" in page.inner_text(".sheet"), "무료 힌트 소진 뒤에는 광고 안내")
                page.click('[data-act="ad:grant"]')
                page.wait_for_timeout(280)
            check(page.locator(".opt.out").count() == 1, "힌트가 오답 1개를 제외",
                  page.locator(".opt.out").count())
            if SHOT:
                page.screenshot(path=str(SHOTS / "q04-choice.png"))
            remaining = [c for c in s["choices"] if c != s["answer"]]
            page.click('[data-act="q:opt"][data-v="%s"]' % remaining[-1])
            page.wait_for_timeout(320)
            check("아쉬워요" in page.inner_text(".sheet"), "오답 문구")
            check("정답은" in page.inner_text(".sheet"), "정답 병기")

            print("\n[Q05] 결과")
            # 6문제는 맞히고 나머지는 틀리게 풀어 결과까지
            finish_set(page, correct_flagger=lambda i: i < 6)
            check(page.is_visible(".ring"), "결과 링")
            res = page.inner_text(".scr.on")
            check("/10" in res, "10문제 기준")
            check("점" in res, "점수 표시")
            check(page.locator(".ox span").count() == 10, "O/X 10칸")
            check("오답노트에 저장" in res, "오답 저장 안내")
            check(page.locator(".ladder").count() == 0, "결과에는 사다리 없음")
            if SHOT:
                page.screenshot(path=str(SHOTS / "q05-result.png"))

            print("\n[Q02'] 완료 후 홈")
            page.click('[data-act="result:home"]')
            page.wait_for_timeout(320)
            check("결과 보기" in page.inner_text(".hero"), "홈 버튼이 '결과 보기'")
            streak_txt = page.inner_text(".pad") if page.is_visible(".pad") else ""
            check("1일 연속" in page.inner_text(".scr.on"), "연속 출석 1일")

            print("\n[Q07] 오답노트")
            page.click('[data-act="nav:wrong"]')
            page.wait_for_timeout(250)
            n = page.locator(".wcard").count()
            check(n >= 3, "틀린 문제 카드", n)
            page.click(".wcard")
            page.wait_for_timeout(150)
            check("open" in (page.get_attribute(".wcard", "class") or ""), "카드 펼침")
            check(page.locator(".wcard .ans").count() >= 1, "정답 칩")
            if SHOT:
                page.screenshot(path=str(SHOTS / "q07-wrong.png"))

            print("\n[Q06] 주제별")
            page.click('[data-act="nav:topics"]')
            page.wait_for_timeout(250)
            check(page.locator(".tabs .tab").count() == 6, "탭 6개(전체+5주제)")
            check(page.locator(".stage.locked").count() == 15, "1단계 외 잠김",
                  page.locator(".stage.locked").count())
            if SHOT:
                page.screenshot(path=str(SHOTS / "q06-topics.png"))
            page.click('[data-act="stage:play"][data-cat="역사"][data-n="1"]')
            page.wait_for_timeout(250)
            check(state(page) is not None, "스테이지 세션 시작")
            finish_set(page, correct_flagger=lambda i: i < 8)
            check(page.is_visible(".ring"), "스테이지 결과")
            page.click('[data-act="result:home"]')
            page.wait_for_timeout(280)
            page.click('[data-act="nav:topics"]')
            page.wait_for_timeout(280)
            unlocked = page.locator('.stage[data-cat="역사"]:not(.locked)').count()
            check(unlocked >= 2, "8문제로 다음 단계 해제", unlocked)

            print("\n[Q08] 등급·기록")
            page.click('[data-act="nav:rank"]')
            page.wait_for_timeout(250)
            rt = page.inner_text(".scr.on")
            check("누적 정답" in rt, "누적 정답")
            check(page.locator(".ladder .st").count() == 7, "등급 7단계")
            check(page.locator(".week .d").count() == 7, "최근 7일 출석")
            check(page.locator(".catbar .r").count() == 5, "주제별 정답률 5줄")
            check("기기에만 저장" in rt, "저장 안내")
            if SHOT:
                page.screenshot(path=str(SHOTS / "q08-rank.png"))

            print("\n[Q09] 설정")
            page.click('[data-act="nav:home"]')
            page.wait_for_timeout(200)
            page.click('[data-act="nav:settings"]')
            page.wait_for_timeout(220)
            check(page.locator(".srow").count() >= 8, "설정 행 8개 이상")
            page.click('[data-act="set:sound"]')
            page.click('[data-act="set:big"]')
            page.wait_for_timeout(200)
            check("big" in (page.get_attribute("#app", "class") or ""), "큰 글씨 적용")
            page.reload()
            page.wait_for_timeout(1600)
            st = page.evaluate("() => Store.state.settings")
            check(st["sound"] is True and st["big"] is True, "설정이 새로고침 뒤에도 유지", st)
            page.evaluate("() => { Store.setSetting('big', false); }")
            page.evaluate("() => App.go('settings')")
            page.wait_for_timeout(220)
            if SHOT:
                page.screenshot(path=str(SHOTS / "q09-settings.png"))
            links = page.evaluate("() => { const b=[...document.querySelectorAll('[data-act=\"open:privacy\"]')]; return b.length; }")
            check(links == 1, "개인정보처리방침 링크 존재")
            url_check = page.evaluate("""() => {
                const btn = document.querySelector('[data-act="open:privacy"]');
                return btn ? btn.outerHTML + '|' + (window.App ? 'app' : '') : '';
            }""")
            src = (ROOT / "app/src/main/assets/www/js/app.js").read_text(encoding="utf-8")
            check("choseong-quiz/privacy/" in src, "방침 주소가 앱 전용 경로")

            print("\n[Q03'] 직접 입력 모드")
            page.evaluate("""() => {
              Store.setSetting('input','keyboard');
              const y = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(UI.date.today()), -1));
              Session.start({kind:'archive', date:y, items:Store.dailySet(y), freeHint:1});
              App.go('quiz', {replace:true});
            }""")
            page.wait_for_timeout(320)
            check(page.is_visible("#kbd"), "직접 입력 칸")
            ans = page.evaluate("() => Session.get().q.answer")
            page.fill("#kbd", ans)
            page.dispatch_event("#kbd", "input")
            page.wait_for_timeout(520)
            check(page.is_visible(".sheet"), "입력하면 자동 채점")
            page.evaluate("() => { UI.closeSheet(true); Store.setSetting('input','chips'); Session.clear(); }")

            print("\n[Q10] 지난 문제")
            page.evaluate("() => App.go('home', {replace:true})")
            page.wait_for_timeout(200)
            page.evaluate("""() =>
              Store.state.first = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(UI.date.today()), -20));
            """)
            page.evaluate("() => UI.sheet(Screens.archiveSheet())")
            page.wait_for_timeout(280)
            check(page.is_visible(".sheet"), "지난 문제 시트")
            check(page.locator(".cd").count() >= 28, "달력 날짜 칸", page.locator(".cd").count())
            check("최근 3일은 무료" in page.inner_text(".sheet"), "무료 구간 안내")
            free = page.evaluate("""() => {
              const y = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(UI.date.today()), -1));
              return !!document.querySelector('.cd[data-date="' + y + '"].free:not([disabled])');
            }""")
            check(free, "어제 칸이 무료 구간으로 열린다")
            if SHOT:
                page.screenshot(path=str(SHOTS / "q10-archive.png"))
            page.evaluate("""() => {
              const y = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(UI.date.today()), -1));
              document.querySelector('.cd[data-date="' + y + '"]').click();
            }""")
            page.wait_for_timeout(260)
            check("무료로 열고 풀기" in page.inner_text(".sheet"), "무료 열기 버튼")
            page.evaluate("() => UI.closeSheet(true)")

            print("\n[레이아웃·오류]")
            page.evaluate("() => App.go('home', {replace:true})")
            page.wait_for_timeout(150)
            check(not page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth + 1"),
                  "가로 넘침 없음")
            check(not console, "콘솔 오류 0건", "; ".join(console[:4]))

            browser.close()
    finally:
        httpd.shutdown()

    ok = sum(1 for c in checks if c[0])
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
