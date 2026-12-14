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
  · v1.3.2 모르겠어(포기) → 시트 닫기 → 채점 완료 바 → 정답·해설 다시 보기 → 다음 문제
"""
import http.server
import pathlib
import re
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


def chip_clicks(s, correct=True, used=None, tiles=None):
    used = list(used or [False] * len(s["chips"]))
    tiles = tiles or [""] * len(s["answer"])
    picks = []
    for pos, ch in enumerate(s["answer"]):
        if tiles[pos]:
            continue          # 힌트로 이미 잠긴 칸은 건드리지 않는다
        idx = next((k for k, c in enumerate(s["chips"]) if c == ch and not used[k]), None)
        if idx is None:
            raise AssertionError("칩에 정답 글자가 없음: " + ch)
        used[idx] = True
        picks.append(idx)
    if not correct:
        alt = next((k for k, c in enumerate(s["chips"]) if c != s["answer"][-1] and not used[k]), 0)
        picks = picks[:-1] + [alt]
    return picks


def chip_used(page):
    return page.evaluate("() => Array.from(document.querySelectorAll('.chipkey')).map(b => b.classList.contains('used'))")


def play_current(page, correct=True):
    s = state(page)
    if s["mode"] == "choseong":
        tiles = page.evaluate("() => (Session.get() || {tiles:[]}).tiles")
        for k in chip_clicks(s, correct, chip_used(page), tiles):
            page.click('[data-act="q:chip"][data-i="%d"]' % k)
            page.wait_for_timeout(12)
    else:
        target = s["answer"] if correct else next(c for c in s["choices"] if c != s["answer"])
        page.click('[data-act="q:opt"][data-v="%s"]' % target)
    page.wait_for_timeout(330)


def advance(page):
    """채점 시트가 열려 있으면 닫고 다음 문제로. 마지막이면 결과로 넘어간다."""
    if page.is_visible(".sheet"):
        page.click('#layer [data-act="q:next"]')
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

            print("\n[v1.2.0] 무한 출제 엔진")
            page.reload()
            page.wait_for_timeout(1600)
            home_txt = page.inner_text(".scr.on")
            check(re.search(r"신규 \d+문항 / 전체 200문항 정복", home_txt) is not None,
                  "홈에 신규/전체 정복 카운터", home_txt[:80])
            check("무한 출제 가동 중" in home_txt, "무한 출제 가동 문구")

            engine = page.evaluate("""() => {
              // 역사 40문항을 모두 '초성형으로 한 번 풀었다'로 기록
              Store.itemsOf('역사').forEach(function (q, i) {
                Store.noteAnswer({ id: q.id, answerMode: 'choseong', category: q.category }, i % 2 === 0, 'submit');
              });
              Store.save();
              var s5 = Store.stageSet('역사', 5);
              var s1 = Store.stageSet('역사', 1);
              return {
                s5: s5.length,
                s5variants: s5.filter(function (x) { return x.variant; }).length,
                s5modes: s5.map(function (x) { return x.answerMode; }),
                s1fresh: s1.filter(function (x) { return !Store.histOf(x.id); }).length,
                progress: Store.progress()
              };
            }""")
            check(engine["s5"] == 10, "5단계도 10문제", engine["s5"])
            check(engine["s5variants"] >= 6, "푼 문항은 반대 유형으로 변형", engine["s5variants"])
            check("choice" in engine["s5modes"], "초성형으로 풀었던 문항이 4지선다로 변형", engine["s5modes"])
            check(engine["progress"]["solved"] >= 40, "역사 40문항 정복 기록", engine["progress"])

            page.evaluate("""() => {
              Store.state.stages['역사:1'] = { best: 8, correct: 8, done: true, at: UI.date.today() };
              Store.state.stages['역사:2'] = { best: 9, correct: 9, done: true, at: UI.date.today() };
              Store.state.stages['역사:3'] = { best: 7, correct: 7, done: true, at: UI.date.today() };
              Store.state.stages['역사:4'] = { best: 10, correct: 10, done: true, at: UI.date.today() };
              Store.save();
              App.go('topics');
            }""")
            page.wait_for_timeout(260)
            has5 = page.evaluate("() => !!document.querySelector('.stage[data-cat=\"역사\"][data-n=\"5\"]')")
            check(has5, "4단계 뒤에 5단계가 이어진다")
            check("무한 단계" in page.inner_text(".scr.on"), "주제별 헤더에 무한 단계")
            page.click('.stage[data-cat="역사"][data-n="5"]')
            page.wait_for_timeout(280)
            check(state(page) is not None, "5단계 세션 시작")
            check(page.evaluate("() => Session.get().items.length") == 10, "5단계 10문제")
            badge = page.inner_text(".scr.on")
            check("변형" in badge, "변형 배지 표시", badge[:60])
            s = state(page)
            if s["mode"] == "choice":
                check(page.locator(".opt").count() == 4, "변형 4지선다 보기 4개")
                page.click('[data-act="q:opt"][data-v="%s"]' % s["answer"])
                page.wait_for_timeout(320)
                check("정답입니다" in page.inner_text(".sheet"), "변형 문항 정답 처리")
            else:
                check(page.locator(".chipkey").count() in (8, 12), "변형 초성 칩 8/12칸")
            page.evaluate("() => { UI.closeSheet(true); Session.clear(); }")

            print("\n[v1.2.0] 모든 문항 정복 뒤에도 계속")
            all_done = page.evaluate("""() => {
              Store.state.hist = {};
              Store.itemsOf('').forEach(function (q) { Store.noteAnswer({ id: q.id, answerMode: q.answerMode, category: q.category }, true, 'submit'); });
              Store.save();
              var set = Store.dailySet(UI.date.today());
              return { size: set.length, allVariant: set.every(function (x) { return x.variant || Store.histOf(x.id); }), p: Store.progress() };
            }""")
            check(all_done["size"] == 10, "전 문항 1회 풀이 후에도 10문제 출제")
            check(all_done["p"]["infinite"] and all_done["p"]["fresh"] == 0, "무한 모드 진입", all_done["p"])
            page.evaluate("() => App.go('home', {replace:true})")
            page.wait_for_timeout(220)
            check("신규 0문항 / 전체 200문항 정복 · 무한 출제 가동 중" in page.inner_text(".scr.on"),
                  "홈 카운터가 무한 모드를 보여 준다")

            print("\n[v1.2.0] 점검 모드")
            page.evaluate("""() => {
              Remote.applyConfig({ maintenance: { enabled: true, message: '서버 점검 중입니다', until: '' } });
              App.render();
            }""")
            page.wait_for_timeout(200)
            check(page.is_visible(".splash") and "점검 중이에요" in page.inner_text(".scr.on"), "점검 화면 표시")
            page.evaluate("() => App.go('home')")
            page.wait_for_timeout(160)
            check("점검 중이에요" in page.inner_text(".scr.on"), "점검 중에는 홈으로 못 들어간다")
            page.evaluate("""() => {
              Remote.applyConfig({ maintenance: { enabled: true, message: 'x', until: '2020-01-01T00:00:00Z' } });
              App.render();
            }""")
            page.wait_for_timeout(160)
            check(page.evaluate("() => Remote.maintenanceActive()") is False, "종료 시각이 지나면 자동 해제")
            page.evaluate("() => { Remote.applyConfig({ maintenance: { enabled: false } }); App.go('home', {replace:true}); }")

            print("\n[v1.2.0] 버전·피처 플래그·A/B")
            ver = page.evaluate("""() => {
              Remote.applyConfig({ version: { min: '9.9.9', latest: '9.9.9', storeUrl: 'https://example.com/app' } });
              var force = Remote.updateStatus();
              App.showUpdate(force);
              return { force: force, store: Remote.storeUrl() };
            }""")
            page.wait_for_timeout(260)
            check(ver["force"] == "force", "최소 버전 미만이면 강제 업데이트", ver)
            check("업데이트가 필요해요" in page.inner_text(".sheet"), "강제 업데이트 팝업")
            page.evaluate("() => UI.closeSheet(true)")
            soft = page.evaluate("""() => {
              Remote.applyConfig({ version: { min: '', latest: '9.9.9', storeUrl: '' } });
              return Remote.updateStatus();
            }""")
            check(soft == "soft", "최신 버전 미만이면 권장 업데이트", soft)
            page.evaluate("""() => {
              Remote.applyConfig({ version: { min: '', latest: '' } });
              Remote.applyConfig({ flags: { abTest: { on: true, everyA: 1, everyB: 7 } } });
            }""")
            ab = page.evaluate("() => ({ info: Remote.abInfo(), first: Remote.bucket(), again: Remote.bucket() })")
            expect = 1 if ab["first"] == "A" else 7
            check(ab["info"]["interval"] == expect, "A/B 버킷별 전면 광고 간격", ab)
            check(ab["first"] == ab["again"], "A/B 버킷은 설치마다 고정")
            adunit = page.evaluate("""() => {
              Remote.applyConfig({ ads: { bannerUnitId: 'ca-app-pub-111/222', interstitialUnitId: 'bad-id' } });
              return { banner: Remote.adUnit('banner'), interstitial: Remote.adUnit('interstitial') };
            }""")
            check(adunit["banner"] == "ca-app-pub-111/222", "광고 단위 원격 값 사용", adunit)
            check(adunit["interstitial"] == "", "형식이 틀린 ID는 무시(기본값)", adunit)

            page.evaluate("""() => {
              Remote.applyConfig({ flags: { directInput: false, bigText: false, infiniteVariation: false } });
              App.go('settings');
            }""")
            page.wait_for_timeout(240)
            st_txt = page.inner_text(".scr.on")
            check(page.locator('[data-act="set:input"]').count() == 0, "플래그 OFF → 직접 입력 숨김")
            check("큰 글씨" not in st_txt, "플래그 OFF → 큰 글씨 숨김")
            check(page.locator('[data-act="set:variant"]').count() == 0, "플래그 OFF → 무한 변형 숨김")
            check(page.evaluate("() => Store.variantEnabled()") is False, "변형 OFF 면 같은 유형으로 반복")
            page.evaluate("""() => {
              Remote.applyConfig({ flags: { directInput: true, bigText: true, infiniteVariation: true } });
              App.go('settings');
            }""")
            page.wait_for_timeout(220)
            check(page.locator('[data-act="set:variant"]').count() == 1, "플래그 ON → 무한 변형 스위치")

            print("\n[v1.2.0] 경량 통계")
            stats = page.evaluate("() => Remote.localStats()")
            check(stats is not None and stats["counts"].get("home_view", 0) >= 1, "홈 도달 카운터 기록", stats)

            print("\n[v1.3.2] 모르겠어 → 시트 닫기 → 채점 완료 바")
            # 초성형 문항 3개로 짧은 세션을 직접 만들어 상태를 결정적으로 둔다
            page.evaluate("""() => {
              const ch = Store.itemsOf('').filter(function (q) { return q.answerMode === 'choseong'; }).slice(0, 3);
              Session.start({ kind: 'archive', date: UI.date.today(), items: ch, freeHint: 1, title: '검증' });
              App.go('quiz', { replace: true });
            }""")
            page.wait_for_timeout(320)
            first = state(page)
            check(first is not None and first["mode"] == "choseong" and not first["graded"],
                  "채점 전 초성 세션이 열린다", first and first["mode"])

            # ① 모르겠어 → 채점 시트 → 바깥을 눌러 닫기
            page.click('[data-act="q:giveup"]')
            page.wait_for_timeout(360)
            check(page.is_visible(".sheet"), "모르겠어를 누르면 채점 시트가 열린다")
            check("정답을 확인했어요" in page.inner_text(".sheet"), "포기 안내 문구")
            page.click(".scrim")
            page.wait_for_timeout(340)
            check(not page.is_visible(".sheet"), "시트 바깥을 눌러 닫을 수 있다")
            check(page.is_visible(".gradedbar"), "닫아도 채점 완료 바가 남아 화면이 멈추지 않는다")
            bar = page.inner_text(".gradedbar")
            check("정답" in bar and first["answer"] in bar, "완료 바에 정답 요약", bar)
            check("정답·해설 다시 보기" in bar, "정답·해설 다시 보기 버튼")
            check("다음 문제" in bar, "다음 문제 버튼")
            check(page.locator('.gradedbar [data-act="q:next"]').count() == 1, "완료 바의 다음 문제 버튼 1개")
            check(page.locator(".chipkey").count() == 0, "죽은 초성 키패드가 사라진다")
            check(page.locator(".footbar").count() == 0, "힌트·모르겠어 줄이 사라진다")
            check(page.locator(".tile[disabled]").count() == first["len"], "채점 뒤 정답 칸은 비활성",
                  page.locator(".tile[disabled]").count())
            if SHOT:
                page.screenshot(path=str(SHOTS / "q11-graded-bar.png"))

            # ② 정답·해설 다시 보기 → 시트가 다시 열린다
            page.click('[data-act="q:reopen"]')
            page.wait_for_timeout(340)
            check(page.is_visible(".sheet") and "정답을 확인했어요" in page.inner_text(".sheet"),
                  "정답·해설 다시 보기가 시트를 다시 연다")
            page.click(".scrim")
            page.wait_for_timeout(320)

            # ③ 다음 문제로 정상 진행, 입력이 다시 살아난다
            i_before = state(page)["i"]
            page.click('.gradedbar [data-act="q:next"]')
            page.wait_for_timeout(360)
            nx = state(page)
            check(nx is not None and nx["i"] == i_before + 1 and not nx["graded"],
                  "다음 문제로 넘어간다", nx and (nx["i"], nx["graded"]))
            check(page.locator(".gradedbar").count() == 0, "다음 문제에서는 완료 바가 사라진다")
            check(page.is_visible(".chipkey"), "초성 키패드가 다시 나온다")
            page.click('[data-act="q:chip"][data-i="0"]')
            page.wait_for_timeout(200)
            check(any(state(page)["tiles"]), "초성을 누르면 다시 반응한다", state(page)["tiles"])

            # ④ 마지막 문제는 '결과 보기'로 이어진다
            page.evaluate("() => { while (!Session.isLast()) Session.next(); App.render(); }")
            page.wait_for_timeout(300)
            page.click('[data-act="q:giveup"]')
            page.wait_for_timeout(360)
            page.click(".scrim")
            page.wait_for_timeout(320)
            check("결과 보기" in page.inner_text(".gradedbar"), "마지막 문제는 결과 보기 버튼")
            page.click('.gradedbar [data-act="q:next"]')
            page.wait_for_timeout(460)
            check(page.is_visible(".scr.on .ring"), "결과 화면으로 이어진다")
            page.evaluate("() => { Session.clear(); App.go('home', {replace:true}); }")
            page.wait_for_timeout(240)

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
