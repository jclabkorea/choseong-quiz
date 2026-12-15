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
    page.evaluate("""() => {
      /* 테스트 격리 — 실제 Firebase(config/app)의 편지·상점 설정이 섞이지 않게.
         편지 즉시 동기화는 아래 #5483 구간에서 스텁으로 직접 검사한다. */
      if (window.WebAuth && WebAuth.refreshLetters) {
        window.__realRefreshLetters = WebAuth.refreshLetters;
        WebAuth.refreshLetters = function (cb) { if (cb) cb(null); return true; };
      }
    }""")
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


def open_level_game(page):
    """홈 '게임 시작' → 게임 모드 선택 → ① 레벨별 게임 (v1.5.3)"""
    page.evaluate("() => App.go('modes')")
    page.wait_for_timeout(260)
    page.click('[data-act="daily:start"]')
    page.wait_for_timeout(340)


BAG_KEYS = ['syll', 'remove', 'meaning', 'time', 'double', 'shield', 'key', 'summon']
BAG_NAMES = ['음절 공개권', '오답 절반 제거권', '뜻 힌트권', '시간 +5초', '점수 2배', '출석 보호권', '상자 열쇠', '캐릭터 소환권']


def bag_owned(page):
    """가방 화면에 보이는 카드 = 보유 수량 1개 이상인 아이템만 (#5525)"""
    return page.evaluate("""() => {
      const keys = %s;
      const names = %s;
      const rows = [].map.call(document.querySelectorAll('.bag-card'), (c) => c.innerText);
      const owned = keys.filter((k) => Store.itemCount(k) > 0);
      if (rows.length !== owned.length) return { ok: false, rows: rows.length, owned: owned.length };
      for (let i = 0; i < keys.length; i++) {
        const r = rows.find((t) => t.indexOf(names[i]) >= 0);
        const n = Store.itemCount(keys[i]);
        if (n > 0) {
          if (!r) return { ok: false, missing: names[i] };
          if (r.indexOf(String(n)) < 0) return { ok: false, name: names[i], n: n, row: r };
        } else if (r) {
          return { ok: false, leaked: names[i], row: r };
        }
      }
      return { ok: true, rows: rows.length, owned: owned.length };
    }""" % (repr(BAG_KEYS).replace("'", '"'), repr(BAG_NAMES).replace("'", '"')))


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

                open_level_game(page)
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
                open_level_game(page)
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

                # ── 3-a) 게임 모드 선택 — 5가지 모드 (v1.5.3) ──
                page.click('[data-act="nav:modes"]')
                page.wait_for_timeout(320)
                check(page.evaluate("() => App.state.screen") == "modes", "[%d] 홈 '게임 시작' → 모드 선택 화면" % w)
                check(page.locator(".modecard").count() == 5, "[%d] 게임 모드 5가지" % w, page.locator(".modecard").count())
                check(page.is_visible('[data-act="daily:start"]'), "[%d] ① 레벨별 게임" % w)
                check(page.locator(".mt-chips .mchip").count() == 5, "[%d] ② 주제별 게임 주제 5개" % w, page.locator(".mt-chips .mchip").count())
                check(page.is_visible('[data-act="pvp:start"][data-v="online"]'), "[%d] ③ 온라인 대결" % w)
                check(page.is_visible('[data-act="pvp:start"][data-v="ai"]'), "[%d] ④ AI와 1:1" % w)
                check(page.is_visible('[data-act="pvp:start"][data-v="friend"]'), "[%d] ⑤ 친구와 1:1" % w)
                check(page.is_visible('[data-act="pass:pvpopen"]'), "[%d] 보조 · 1:1 대결 패스" % w)
                check(page.is_visible('[data-act="nav:leaderboard"]'), "[%d] 보조 · 전체 랭킹" % w)
                check(page.is_visible('[data-act="archive:sheet"]'), "[%d] 보조 · 지난 문제" % w)

                # ① 레벨별 게임 — 누르면 바로 5주제 10문제
                page.click('[data-act="daily:start"]')
                page.wait_for_timeout(380)
                LVL_JS = """() => {
                  const s = Session.get(); if (!s) return null;
                  const c = {}; s.items.forEach(q => c[q.category] = (c[q.category] || 0) + 1);
                  return { kind: s.kind, n: s.items.length, cats: Object.keys(c).length };
                }"""
                lvl = page.evaluate(LVL_JS)
                check(bool(lvl) and lvl["kind"] == "daily" and lvl["n"] == 10 and lvl["cats"] == 5,
                      "[%d] ① 레벨별 게임 → 5주제 10문제 바로 시작" % w, lvl)

                # ② 주제별 게임 — 주제를 고르면 그 주제 단계가 바로 시작
                page.evaluate("() => { Session.clear(); App.go('modes', {replace:true}); }")
                page.wait_for_timeout(300)
                page.click('[data-act="mode:cat"][data-cat="과학·자연"]')
                page.wait_for_timeout(260)
                check("과학·자연" in page.inner_text(".mt-start"), "[%d] 주제 선택 → 시작 버튼 문구" % w, page.inner_text(".mt-start"))
                page.click('[data-act="mode:catstart"]')
                page.wait_for_timeout(380)
                tp = page.evaluate("() => { const s = Session.get(); return s ? { kind: s.kind, cat: s.cat, n: s.items.length } : null; }")
                check(bool(tp) and tp["kind"] == "stage" and tp["cat"] == "과학·자연",
                      "[%d] ② 주제별 게임 → 그 주제 단계 시작" % w, tp)

                # ③ 온라인 대기실 · ④ AI 바로 시작 · ⑤ 친구 초대 코드
                page.evaluate("() => { Session.clear(); App.go('modes', {replace:true}); Pvp.ghostWaitMs = 60000; }")
                page.wait_for_timeout(300)
                page.click('[data-act="pvp:start"][data-v="online"]')
                page.wait_for_timeout(340)
                check(page.evaluate("() => !!Pvp.state && Pvp.state.phase === 'lobby'"), "[%d] ③ 온라인 대결 → 매칭 대기실" % w)
                check(page.is_visible(".lobby"), "[%d] 온라인 대기실 화면" % w)
                page.evaluate("() => Pvp.cancel()")
                page.wait_for_timeout(280)
                page.evaluate("() => App.go('modes')")
                page.wait_for_timeout(260)
                page.click('[data-act="pvp:start"][data-v="ai"]')
                page.wait_for_timeout(420)
                check(page.evaluate("() => !!Pvp.state && Pvp.state.phase === 'battle'"), "[%d] ④ AI와 1:1 → 기다림 없이 대전" % w)
                page.evaluate("() => Pvp.cancel()")
                page.wait_for_timeout(260)
                page.evaluate("() => App.go('modes')")
                page.wait_for_timeout(260)
                page.click('[data-act="pvp:start"][data-v="friend"]')
                page.wait_for_timeout(340)
                check(page.is_visible('[data-act="pvp:roomcreate"]') and page.is_visible('[data-act="pvp:roomjoin"]'),
                      "[%d] ⑤ 친구와 1:1 → 초대 코드 만들기/입력" % w)

                # 이어서 친구 대결 흐름(방 만들기 → 코드 입력)은 PvP 화면에서 그대로 확인한다
                page.evaluate("() => Pvp.cancel()")
                page.wait_for_timeout(280)
                page.evaluate("() => { Pvp.begin('select'); App.go('pvp', {replace:true}); }")
                page.wait_for_timeout(280)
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

                # ── 6) v1.5.1 편지함 → 가방 지급 ──
                page.evaluate("() => { Store.state.letters = []; Store.letterDebugAdd({ coins: 500, items: { syll: 2 }, chest: 'rare' }); App.go('mailbox'); }")
                page.wait_for_timeout(320)
                page.evaluate("() => { App.go('mailbox'); }")
                page.wait_for_timeout(260)
                check(page.locator(".mb-item").count() >= 1, "[%d] 편지함에 편지 1통" % w, page.locator(".mb-item").count())
                check(page.locator(".gbadge.wide").count() >= 1 or "선물" in page.inner_text(".scr.on"), "[%d] 편지 선물 표시" % w)
                info = page.evaluate("""() => {
                  const l = Store.letters().find((x) => !x.claimed && x.reward) || Store.letters()[0];
                  return l ? { id: l.id, reward: l.reward, unread: Store.letterCounts().unread,
                               coins: Store.coins(), syll: Store.itemCount('syll') } : null;
                }""")
                check(bool(info), "[%d] 받을 편지 찾음" % w, info)
                page.click('[data-act="mail:open"][data-id="%s"]' % info["id"])
                page.wait_for_timeout(300)
                check(page.is_visible('[data-act="letter:open"]'), "[%d] 편지 열기 버튼" % w)
                page.click('[data-act="letter:open"]')
                page.wait_for_timeout(520)
                check(page.is_visible("#chestModal.on"), "[%d] 선물 상자 개봉 연출" % w)
                page.evaluate("() => ChestUI.fastForward()")
                page.wait_for_timeout(800)
                page.click('[data-act="letter:take"]')
                page.wait_for_timeout(420)
                after = page.evaluate("""() => ({
                  coins: Store.coins(), syll: Store.itemCount('syll'),
                  unread: Store.letterCounts().unread,
                  claimed: (Store.letters().find((x) => x.id === arguments[0]) || {}).claimed
                })""".replace("arguments[0]", "'" + info["id"] + "'"))
                want_coins = (info["reward"] or {}).get("coins", 0) or 0
                want_syll = ((info["reward"] or {}).get("items") or {}).get("syll", 0) or 0
                check(after["coins"] >= info["coins"] + want_coins, "[%d] 편지 받기 → 코인 지급" % w, [info, after, want_coins])
                check(after["syll"] >= info["syll"] + want_syll, "[%d] 편지 받기 → 아이템 지급(가방)" % w, [info, after, want_syll])
                check(after["claimed"] is True, "[%d] 받은 편지는 수령 표시" % w, after)
                check(after["unread"] <= max(0, info["unread"] - 1), "[%d] 읽음 처리" % w, [info["unread"], after["unread"]])
                page.evaluate("() => App.go('bag')")
                page.wait_for_timeout(300)
                okbag = bag_owned(page)
                check(okbag["ok"], "[%d] 가방에는 보유 아이템만 보인다" % w, okbag)
                check(page.locator(".bag-card").count() >= 1, "[%d] 받은 아이템이 가방에 보인다" % w,
                      page.locator(".bag-card").count())

                # 빈 가방 — 0개 아이템은 목록에 두지 않고 안내 + 상점 가기
                page.evaluate("() => { Store.state.items = {}; Store.save(); App.go('bag'); }")
                page.wait_for_timeout(320)
                check(page.locator(".bag-card").count() == 0, "[%d] 아이템 0개면 목록 없음" % w,
                      page.locator(".bag-card").count())
                check(page.is_visible(".bag-empty"), "[%d] 빈 가방 안내" % w)
                check("가방이 비어 있어요" in page.inner_text(".scr.on"), "[%d] 빈 가방 문구" % w,
                      page.inner_text(".scr.on")[:80])
                check(page.is_visible('[data-act="shop:open"].btn'), "[%d] 빈 가방 → 상점 가기 버튼" % w)
                page.click('[data-act="shop:open"].btn')
                page.wait_for_timeout(340)
                check(page.evaluate("() => App.state.screen") == "shop", "[%d] 상점 가기로 이동" % w)
                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(240)

                # ── 6-b) #5483 편지 즉시 동기화 · 프로필 이메일 / #5509 제목 중앙 정렬 ──
                page.evaluate("""() => {
                  window.__refreshed = 0;
                  window.__origRefresh = WebAuth.refreshLetters;
                  WebAuth.refreshLetters = function (cb) {
                    window.__refreshed += 1;
                    Remote.applyConfig({ letters: [{
                      id: 'live-1', title: '방금 온 편지', body: '어드민이 방금 보냈어요', from: '운영자',
                      target: { type: 'email', email: ' Test.User@GMAIL.com ' }, at: Date.now(),
                      reward: { coins: 10 }
                    }] });
                    if (cb) cb({ letters: Remote.letters() });
                    if (window.App) App.render();
                    return true;
                  };
                }""")
                page.evaluate("() => { Store.setEmail('test.user@gmail.com'); App.go('home', {replace:true}); }")
                page.wait_for_timeout(260)
                page.evaluate("() => App.go('mailbox')")
                page.wait_for_timeout(460)
                check(page.evaluate("() => window.__refreshed") >= 1, "[%d] 편지함 진입 시 강제 새로고침" % w,
                      page.evaluate("() => window.__refreshed"))
                check("방금 온 편지" in page.inner_text(".scr.on"),
                      "[%d] 이메일로 보낸 편지가 즉시 보인다(대소문자·공백 무시)" % w, page.inner_text(".scr.on")[:120])
                page.evaluate("""() => {
                  if (window.__origRefresh) WebAuth.refreshLetters = window.__origRefresh;
                  App.go('profile');
                }""")
                page.wait_for_timeout(380)
                check("test.user@gmail.com" in page.inner_text(".scr.on"), "[%d] 프로필에 로그인 구글 이메일 표시" % w,
                      page.inner_text(".scr.on")[:160])
                centered = page.evaluate("""() => {
                  const nav = document.querySelector('.scr.on .nav');
                  const mid = nav.querySelector('.cnt, .ttl');
                  const r = mid.getBoundingClientRect();
                  return Math.round((r.left + r.right) / 2 - innerWidth / 2);
                }""")
                check(abs(centered) <= 2, "[%d] 프로필 제목이 화면 정중앙(#5509)" % w, centered)
                page.evaluate("() => { Store.setEmail(''); App.go('home', {replace:true}); }")
                page.wait_for_timeout(240)

                # ── 7) 희귀 이상 캐릭터 소환 ──
                summ = page.evaluate("""() => {
                  Store.addCoins(20000);
                  const rates = Store.summonRates();
                  const pctSum = rates.reduce((n, r) => n + r.pct, 0);
                  const before = Store.coins();
                  const r1 = Store.summon(1);
                  return { rates: rates.map(r => r.key), pctSum, before, after: Store.coins(), ok: r1.ok, one: r1.results && r1.results[0] };
                }""")
                check(sum(pctSum_appx for pctSum_appx in [summ["pctSum"]]) == 100, "[%d] 소환 확률 합 100%%" % w, summ["pctSum"])
                check("rare" in summ["rates"] and "epic" in summ["rates"] and "legend" in summ["rates"] and "myth" in summ["rates"],
                      "[%d] 희귀·에픽·전설·초월 등급" % w, summ["rates"])
                check(summ["ok"] and summ["one"], "[%d] 1회 소환 성공" % w, summ)
                check(summ["after"] < summ["before"], "[%d] 소환에 코인 사용" % w, [summ["before"], summ["after"]])
                ten = page.evaluate("""() => {
                  const r = Store.summon(10);
                  const dup = (r.results || []).filter(x => x.dup).length;
                  const refund = (r.results || []).reduce((n, x) => n + (x.dup ? x.refund : 0), 0);
                  return { ok: r.ok, n: (r.results || []).length, dup, refund };
                }""")
                check(ten["ok"] and ten["n"] == 10, "[%d] 10회 소환 10종" % w, ten)
                check(ten["dup"] == 0 or ten["refund"] > 0, "[%d] 중복이면 코인 환급" % w, ten)

                # ── 8) 11레벨+ 확장 팩 프리페치 ──
                pack = page.evaluate("""async () => {
                  Prefetch.reset && Prefetch.reset();
                  const r0 = await new Promise((res) => Prefetch.loadFile('data/packs/lv11.json', (err, added, n) => res({ err, added, n })));
                  const st = Prefetch.status();
                  const items = (window.__packItems || []).slice(0, 3);
                  return { loaded: r0, count: st.count };
                }""")
                check(pack["loaded"] and pack["loaded"]["err"] is None and pack["loaded"]["n"] >= 200, "[%d] 확장 팩 200문항 프리페치" % w, pack)
                check(pack["count"] >= 200, "[%d] 팩 문항수 집계" % w, pack["count"])
                band = page.evaluate("() => ({ band: Store.levelBand(11), pool: (window.QUESTIONS_BANK ? Store.poolForLevel(window.QUESTIONS_BANK.items, 11).length : 0) })")
                check(band["pool"] > 0, "[%d] 11레벨 풀 구성" % w, band)

                # ── 9) 웹 구글 로그인 분기 ──
                web = page.evaluate("""() => ({
                  isWeb: Auth.isWeb ? Auth.isWeb() : null,
                  hasWebAuth: !!window.WebAuth,
                  available: window.WebAuth ? WebAuth.available() : null,
                  fallback: window.WebAuth ? typeof WebAuth.signIn === 'function' : false,
                  native: window.WebAuth ? WebAuth.status().native : null
                })""")
                check(web["isWeb"] is True, "[%d] 웹 환경 감지" % w, web)
                check(web["hasWebAuth"], "[%d] 웹 구글 로그인 모듈" % w, web)
                check(web["fallback"], "[%d] 팝업·리다이렉트 로그인 경로" % w, web)
                check(web["native"] is False, "[%d] 웹에서는 네이티브 브리지 미사용" % w, web)


                # ── 10) 진행 중 퀴즈 → 상점 → 뒤로가기 → 같은 문제로 복귀 (#5303 · #5311) ──
                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(260)
                open_level_game(page)
                page.wait_for_timeout(60)
                qid = page.evaluate("() => { const s = Session.get(); return s ? { id: s.q.id, i: s.i, mode: s.q.answerMode } : null }")
                check(bool(qid), "[%d] 퀴즈 진행 중" % w, qid)
                page.click('[data-act="q:hint"]')
                page.wait_for_timeout(320)
                check(page.is_visible('[data-act="shop:open"]'), "[%d] 힌트 시트에 상점 링크" % w)
                page.click('[data-act="shop:open"]')
                page.wait_for_timeout(360)
                check(page.evaluate("() => App.state.screen") == "shop", "[%d] 상점으로 이동" % w)
                check(not page.is_visible(".sheet"), "[%d] 상점 진입 시 바텀시트 닫힘" % w)   # #5311
                shown = page.evaluate("() => document.querySelectorAll('.sc-b').length")
                check(shown >= 4, "[%d] 상점 구매 버튼 표시" % w, shown)
                page.evaluate("() => { Store.addCoins(1000); App.render(); }")
                page.wait_for_timeout(200)
                page.click('[data-act="shop:buy"][data-id="syll1"][data-method="coin"]')
                page.wait_for_timeout(300)
                page.click('[data-act="shop:buyok"]')
                page.wait_for_timeout(400)
                check(page.evaluate("() => Store.itemCount('syll')") >= 1, "[%d] 상점에서 구매 완료" % w)
                page.click('[data-act="back"]')      # 상단 < 뒤로가기
                page.wait_for_timeout(360)
                back = page.evaluate("() => { const s = Session.get(); return { screen: App.state.screen, id: s ? s.q.id : null, i: s ? s.i : null, sheet: !!document.querySelector('.sheet') } }")
                check(back["screen"] == "quiz", "[%d] 상점 뒤로가기 → 퀴즈 복귀" % w, back)      # #5303
                check(back["id"] == qid["id"], "[%d] 같은 문제 유지" % w, [qid, back])
                check(back["sheet"] is False, "[%d] 복귀 시 바텀시트 닫힘" % w, back)
                # 기기 백버튼 경로도 확인: 퀴즈 → 상점 → AndroidBack → 퀴즈
                page.evaluate("() => App.go('shop')")
                page.wait_for_timeout(300)
                page.evaluate("() => window.AndroidBack()")
                page.wait_for_timeout(320)
                hw = page.evaluate("() => { const s = Session.get(); return { screen: App.state.screen, id: s ? s.q.id : null } }")
                check(hw["screen"] == "quiz" and hw["id"] == qid["id"], "[%d] 기기 백버튼도 퀴즈로 복귀" % w, hw)
                # 시트가 열린 채 다른 화면으로 가면 시트는 닫힌다
                page.evaluate("() => App.go('home')")
                page.wait_for_timeout(260)
                page.click('[data-act="att:open"]')
                page.wait_for_timeout(320)
                check(page.is_visible(".sheet"), "[%d] 출석 시트 열림" % w)
                page.evaluate("() => App.go('mallbox' in window ? 'shop' : 'shop')")
                page.wait_for_timeout(320)
                check(not page.is_visible(".sheet"), "[%d] 화면 이동 시 열린 시트 자동 닫힘" % w)
                page.evaluate("() => { Session.clear(); App.go('home', {replace:true}); }")
                page.wait_for_timeout(240)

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
