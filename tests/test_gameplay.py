#!/usr/bin/env python3
"""tests/test_gameplay.py — v1.5.0 실제 플레이 시나리오 검증

    python3 tests/test_gameplay.py

한 화면씩 훑는 감사(tests/test_play.py)와 달리, 여기서는 **기능이 실제로 되는지**를 본다.
  1. 4칸 타이머 보물상자 — 처음엔 비어 있음 → 한 판 완료 시 1개 생성 → 탭하면 타이머
     → 만료 후 탭하면 개봉 연출 → 받기로 코인 증가 + 칸 비워짐
  2. 오늘의 10문제 6/10 → 한판 더 10/10 → 결과·홈이 최신 10/10 으로 갱신
     + 메인 버튼 문구가 언제나 `게임 시작`
  3. 1:1 대결 — 모드 3종(온라인·친구·AI) 진입, 친구 초대 코드, AI 대결 완료
     → 1:1 퀴즈 패스 포인트 적립 + 보상 수령
  4. 같은 단계(1단계)·오늘의 10문제를 다시 시작하면 출제 문항이 달라진다
  5. 전체 랭킹 — 정렬 탭 · 내 순위 고정 표시
  6. Analytics — 화면 이동마다 screen_view, 주요 게임 이벤트 기록
"""
import http.server
import pathlib
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
WWW = ROOT / "app" / "src" / "main" / "assets" / "www"
VIEWPORTS = [(412, 915), (360, 780)]

checks = []
errors = []


def check(cond, label, detail=""):
    checks.append(bool(cond))
    if not cond:
        errors.append(label + ((" — " + str(detail)) if detail else ""))
    print(("  ✓ " if cond else "  ✗ ") + label + (("  [" + str(detail)[:300] + "]") if (detail and not cond) else ""))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    handler = lambda *a, **k: Quiet(*a, directory=str(WWW), **k)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, "http://127.0.0.1:%d/index.html" % httpd.server_address[1]


def boot(page, url):
    page.goto(url)
    page.wait_for_timeout(280)
    page.evaluate("""async () => {
      await document.fonts.load('900 16px Pretendard');
      await document.fonts.ready;
    }""")
    page.wait_for_timeout(1300)
    page.evaluate("() => { if (App.screen === 'login') Auth.guest(); }")
    page.wait_for_timeout(420)


def state(page):
    return page.evaluate("""() => {
      const s = Session.get();
      if (!s) return null;
      return { mode: s.q.answerMode, answer: s.q.answer, choices: s.q.choices, chips: s.q.chips,
               i: s.i, graded: s.graded, tiles: s.tiles.slice(), kind: s.kind, id: s.q.id };
    }""")


def chip_indices(s):
    used = [False] * len(s["chips"])
    picks = []
    for ch in s["answer"]:
        idx = next((k for k, c in enumerate(s["chips"]) if c == ch and not used[k]), None)
        if idx is None:
            raise AssertionError("칩에 정답 글자가 없음: " + ch)
        used[idx] = True
        picks.append(idx)
    return picks


def answer(page, correct=True):
    s = state(page)
    if not s:
        return
    if s["mode"] == "choseong":
        picks = chip_indices(s)
        if not correct:
            alt = next((k for k, c in enumerate(s["chips"]) if c != s["answer"][-1] and k not in picks), 0)
            picks = picks[:-1] + [alt]
        for k in picks:
            page.click('[data-act="q:chip"][data-i="%d"]' % k)
            page.wait_for_timeout(12)
    else:
        target = s["answer"] if correct else next(c for c in s["choices"] if c != s["answer"])
        page.click('[data-act="q:opt"][data-v="%s"]' % target)
    page.wait_for_timeout(430)


def play_set(page, correct_fn, limit=40):
    """세트를 끝까지 푼다. 결과 화면(.rs)이 뜨면 True"""
    for _ in range(limit):
        if page.is_visible(".scr.on .rs"):
            return True
        if page.is_visible("#layer.on .sheet"):
            page.click("#layer [data-act='q:next']")
            page.wait_for_timeout(260)
            continue
        s = state(page)
        if not s:
            page.wait_for_timeout(120)
            continue
        answer(page, correct_fn(s["i"]))
    return page.is_visible(".scr.on .rs")


def main():
    global PORT
    httpd, url = serve()
    PORT = httpd.server_address
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            for (w, h) in VIEWPORTS:
                print("\n=== 뷰포트 %d×%d ===" % (w, h))
                ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2,
                                          locale="ko-KR", timezone_id="Asia/Seoul")
                page = ctx.new_page()
                console = []
                page.on("console", lambda m: console.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda e: console.append(str(e)))
                boot(page, url)


                check(page.evaluate("() => Analytics.count('login')") >= 1, "[%d] login 이벤트 기록" % w)

                # ── 1) 보물상자 4칸 ──
                empty = page.evaluate("() => Store.chests().slots.map(s => s.status)")
                check(empty == ["empty"] * 4, "[%d] 처음엔 상자 4칸이 모두 비어 있음" % w, empty)
                page.evaluate("() => Analytics.clear()")
                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(200)
                check(page.locator(".g-slot.empty").count() == 4, "[%d] 홈에 빈 상자 4칸 표시" % w,
                      page.locator(".g-slot.empty").count())

                page.click('[data-act="daily:start"]')
                page.wait_for_timeout(340)
                play_set(page, lambda i: True)
                page.wait_for_timeout(300)
                cs = page.evaluate("() => Store.chests()")
                check(cs["filled"] == 1, "[%d] 한 판 완료 → 상자 1개 생성" % w, cs["filled"])
                check(page.evaluate("() => Analytics.count('chest_drop')") >= 1, "[%d] chest_drop 로깅" % w)
                slot = page.evaluate("() => Store.chests().slots[0]")
                check(slot["status"] in ("locked", "ready"), "[%d] 생성된 상자 상태" % w, slot["status"])

                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(260)
                page.click('[data-act="chest:tap"][data-i="0"]')
                page.wait_for_timeout(300)
                st = page.evaluate("() => Store.chests().slots[0]")
                check(st["status"] == "charging" and st["left"] > 0, "[%d] 상자를 누르면 타이머 시작" % w, st["status"])
                check(page.locator('[data-chest-timer]').count() == 1, "[%d] 타이머 mm:ss 표시" % w,
                      page.locator('[data-chest-timer]').count())
                check(page.evaluate("() => Analytics.count('chest_unlock_start')") >= 1, "[%d] chest_unlock_start 로깅" % w)

                page.click('[data-act="chest:tap"][data-i="0"]')
                page.wait_for_timeout(320)
                check(page.is_visible("#layer.on .sheet"), "[%d] 타이머 중 상자를 누르면 줄이기 시트" % w)
                page.evaluate("() => UI.closeSheet(true)")
                page.wait_for_timeout(200)

                page.evaluate("() => { Store.chestDebugReady(0); App.render(); }")
                page.wait_for_timeout(260)
                check(page.locator(".g-slot.ready").count() == 1, "[%d] 0초 → 열기 가능 상태" % w)
                coins_before = page.evaluate("() => Store.coins()")
                page.click('[data-act="chest:tap"][data-i="0"]')
                page.wait_for_timeout(500)
                check(page.is_visible("#chestModal.on"), "[%d] 상자를 누르면 개봉 모달" % w)
                page.evaluate("() => ChestUI.fastForward()")
                page.wait_for_timeout(700)
                check(page.is_visible("#cmPanel.show"), "[%d] 개봉 연출 뒤 보상 패널(받기)" % w)
                page.click('[data-act="chest:take"]')
                page.wait_for_timeout(400)
                check(page.evaluate("() => Store.coins()") > coins_before, "[%d] 받기 → 코인 증가" % w,
                      page.evaluate("() => Store.coins()"))
                check(page.evaluate("() => Store.chests().slots[0].status") == "empty", "[%d] 받은 칸은 비워짐" % w)
                check(page.evaluate("() => Analytics.count('chest_open')") >= 1, "[%d] chest_open 로깅" % w)

                # ── 2) 6/10 → 한판 더 → 10/10 ──
                page.evaluate("""() => { Store.state.days = {}; Store.save(); App.go('home', {replace:true}); }""")
                page.wait_for_timeout(260)
                page.click('[data-act="daily:start"]')
                page.wait_for_timeout(320)
                play_set(page, lambda i: i < 6)
                page.wait_for_timeout(300)
                first = page.evaluate("() => ({ c: Store.day(UI.date.today()).correct, done: Store.day(UI.date.today()).done })")
                check(first["c"] == 6 and first["done"], "[%d] 1차 6/10 완료 기록" % w, first)
                page.click('[data-act="result:again"]')
                page.wait_for_timeout(320)
                play_set(page, lambda i: True)
                page.wait_for_timeout(320)
                score_txt = page.inner_text(".rs-score")
                check("10" in score_txt, "[%d] 한판 더 결과 화면 10/10" % w, score_txt)
                rec = page.evaluate("() => ({ c: Store.day(UI.date.today()).correct, done: Store.day(UI.date.today()).done, n: Store.day(UI.date.today()).results.length })")
                check(rec["c"] == 10, "[%d] 한판 더 뒤 오늘 기록이 10/10 으로 갱신" % w, rec)
                page.click('[data-act="result:home"]')
                page.wait_for_timeout(420)
                if page.is_visible("#layer.on .sheet"):
                    page.evaluate("() => UI.closeSheet(true)")
                    page.wait_for_timeout(220)
                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(280)
                check("게임 시작" in page.inner_text(".gplay"), "[%d] 메인 버튼 문구는 언제나 '게임 시작'" % w,
                      page.inner_text(".gplay"))
                check("결과 보기" not in page.inner_text(".gplay"), "[%d] 메인 버튼에 '결과 보기' 없음" % w)
                prog = page.inner_text(".gdbprog")
                check("10" in prog, "[%d] 홈 오늘 진행도 10/10" % w, prog)

                # ── 4) 같은 단계·오늘의 10문제 재시작 → 다른 문제 ──
                ids1 = page.evaluate("() => Store.stageSet('역사', 1, Store.nextRun()).map(q => q.id)")
                ids2 = page.evaluate("() => Store.stageSet('역사', 1, Store.nextRun()).map(q => q.id)")
                check(ids1 != ids2, "[%d] 같은 1단계를 두 번 시작하면 문제가 달라진다" % w, (ids1[:3], ids2[:3]))
                d1 = page.evaluate("() => Store.dailySet(UI.date.today(), Store.nextRun()).map(q => q.id)")
                d2 = page.evaluate("() => Store.dailySet(UI.date.today(), Store.nextRun()).map(q => q.id)")
                check(d1 != d2, "[%d] 오늘의 10문제도 다시 시작하면 문제가 달라진다" % w, (d1[:3], d2[:3]))
                bal = page.evaluate("""() => {
                  const set = Store.dailySet(UI.date.today(), Store.nextRun());
                  const c = {};
                  set.forEach(q => c[q.category] = (c[q.category] || 0) + 1);
                  return c;
                }""")
                check(len(bal) == 5 and all(v == 2 for v in bal.values()), "[%d] 10문제가 5개 주제 2문제씩" % w, bal)
                same = page.evaluate("""() => {
                  const day = Store.day(UI.date.today());
                  const a = Store.dailySet(UI.date.today()).map(q => q.id);
                  Store.beginDay(UI.date.today());
                  const b = Store.dailySet(UI.date.today()).map(q => q.id);
                  return a.join(',') === b.join(',');
                }""")
                check(same, "[%d] 한 판 안에서는 같은 문제 순서가 유지된다" % w)

                # ── 3) 1:1 대결 3모드 + 패스 ──
                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(240)
                page.click('[data-act="pvp:start"]')
                page.wait_for_timeout(340)
                check(page.locator(".pmode").count() == 3, "[%d] 1:1 대결 모드 3종" % w, page.locator(".pmode").count())
                check(page.is_visible('[data-act="pvp:mode"][data-v="friend"]'), "[%d] 친구와 1:1 진입" % w)
                check(page.is_visible('[data-act="pvp:mode"][data-v="ai"]'), "[%d] AI 1:1 진입" % w)

                page.click('[data-act="pvp:mode"][data-v="friend"]')
                page.wait_for_timeout(300)
                page.click('[data-act="pvp:roomcreate"]')
                page.wait_for_timeout(400)
                code = page.evaluate("() => Pvp.state.code")
                check(bool(code) and len(code) == 6, "[%d] 친구 초대 코드 6자리 생성" % w, code)
                check(code in page.inner_text(".pfr-code"), "[%d] 코드가 화면에 크게 표시" % w)
                page.click('[data-act="pvp:roomcancel"]')
                page.wait_for_timeout(300)
                page.click('[data-act="pvp:mode"][data-v="friend"]')
                page.wait_for_timeout(260)
                page.click('[data-act="pvp:roomjoin"]')
                page.wait_for_timeout(340)
                check(page.is_visible("#roomCode"), "[%d] 친구 코드 입력 시트" % w)
                page.fill("#roomCode", "K7M2QP")
                page.click('[data-act="pvp:roomjoinok"]')
                page.wait_for_timeout(360)
                check(page.evaluate("() => Pvp.state.code") == "K7M2QP", "[%d] 코드로 방 입장" % w)
                page.evaluate("() => Pvp.cancelRoom()")
                page.wait_for_timeout(240)

                pts_before = page.evaluate("() => Store.pvpPassState().pts")
                page.evaluate("() => { Pvp.chooseMode('ai'); App.render(); }")
                page.wait_for_timeout(420)
                check(page.evaluate("() => !!Pvp.state && Pvp.state.phase === 'battle'"), "[%d] AI 대결 바로 시작" % w)
                page.evaluate("() => { Pvp.state.oppScore = 10; Pvp.state.oppProgress = 5; Pvp.finish(); }")
                page.wait_for_timeout(420)
                check(page.evaluate("() => Pvp.state.phase") == "result", "[%d] AI 대결 결과 화면" % w)
                pts_after = page.evaluate("() => Store.pvpPassState().pts")
                check(pts_after > pts_before, "[%d] 대결 완료 → 1:1 패스 포인트 적립" % w, (pts_before, pts_after))
                check(page.evaluate("() => Analytics.count('pvp_complete')") >= 1, "[%d] pvp_complete 로깅" % w)
                page.evaluate("() => Pvp.cancel()")
                page.wait_for_timeout(280)

                page.evaluate("() => { App.state.passTab = 'pvp'; App.go('pass'); }")
                page.wait_for_timeout(320)
                check(page.is_visible('[data-act="pass:tab"][data-v="pvp"]'), "[%d] 퀴즈 패스에 1:1 트랙" % w)
                check(page.locator(".tier").count() == 10, "[%d] 대결 패스 10단계" % w, page.locator(".tier").count())
                reward_before = page.evaluate("() => Store.coins()")
                claimed = page.evaluate("""() => {
                  const b = document.querySelector('[data-act="pvppass:claim"][data-paid="0"]:not([disabled])');
                  if (!b) return false; b.click(); return true;
                }""")
                page.wait_for_timeout(320)
                check(claimed and page.evaluate("() => Store.pvpPassState().tiers[0].freeClaimed"), "[%d] 대결 패스 보상 수령" % w)
                check(page.evaluate("() => Store.coins()") >= reward_before, "[%d] 보상 지급" % w)

                # ── 5) 전체 랭킹 ──
                page.evaluate("() => App.go('leaderboard')")
                page.wait_for_timeout(700)
                rows = page.locator(".lb-row").count()
                check(rows >= 10, "[%d] 랭킹 목록 10줄 이상" % w, rows)
                check(page.locator(".lb-podium").count() == 3, "[%d] 상위 3명 포디움" % w)
                check(page.is_visible(".lb-me"), "[%d] 내 순위 고정 표시" % w)
                page.click('[data-act="lb:sort"][data-v="score"]')
                page.wait_for_timeout(400)
                check(page.evaluate("() => Leaderboard.sort()") == "score", "[%d] 상식력 정렬 전환" % w)
                check(page.evaluate("() => Analytics.count('screen_view')") > 3, "[%d] 화면 이동 screen_view 기록" % w,
                      page.evaluate("() => Analytics.count('screen_view')"))

                check(not console, "[%d] 콘솔 오류 0건" % w, "; ".join(console[:3]))
                ctx.close()
            browser.close()
    finally:
        httpd.shutdown()

    print("\n검사 %d개" % len(checks))
    print("결과: %d/%d 통과" % (len(checks) - len(errors), len(checks)))
    if errors:
        print("\n실패 항목")
        for e in errors:
            print(" - " + e)
        sys.exit(1)


if __name__ == "__main__":
    main()
