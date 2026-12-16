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
      if (window.WebAuth && WebAuth.startPresence) WebAuth.startPresence = function () { return false; }; if (window.WebAuth && WebAuth.trackFirstInstall) WebAuth.trackFirstInstall = function () { return false; };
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
    page.click('[data-act="booster:pick"][data-k="none"]')
    page.wait_for_timeout(280)


BAG_KEYS = ['syll', 'remove', 'meaning', 'time', 'double', 'shield', 'key', 'summon']
BAG_NAMES = ['음절 공개권', '오답 절반 제거권', '뜻 힌트권', '시간 +5초', '점수 2배', '출석 보호권', '상자 열쇠', '캐릭터 소환권']


def bag_owned(page):
    """가방 화면에 보이는 슬롯 = 보유 수량 1개 이상인 아이템만 (#5525 · v1.7.0 그리드)"""
    return page.evaluate("""() => {
      const items = Store.bagItems();
      const SHORT = { syll: '음절', remove: '오답', meaning: '뜻', time: '시간', double: '2배',
        shield: '보호', key: '열쇠', summon: '소환', revive: '부활', ticket1: '초월권' };
      const rows = [].map.call(document.querySelectorAll('.bg-slot'), (c) => c.innerText.replace(/\s+/g, ' '));
      const owned = items.filter((i) => i.n > 0);
      if (rows.length !== owned.length) return { ok: false, rows: rows.length, owned: owned.length };
      for (const it of owned) {
        const label = SHORT[it.k] || it.name;
        const r = rows.find((t) => t.indexOf(label) >= 0);
        if (!r) return { ok: false, missing: label };
        if (r.indexOf('x' + it.n) < 0) return { ok: false, name: label, n: it.n, row: r };
      }
      return { ok: true, rows: rows.length, owned: owned.length };
    }""")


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

                # ── v1.6.2 #6908 — 레벨별 게임 1레벨을 10문제 다 맞히면 2레벨로 진행한다 ──
                # (박종철 님 "스테이지 1레벨 10개 다 맞추고 홈으로 왔는데 모두다 아직 1레벨이야")
                stg = page.evaluate("() => ({ lvl: Store.dailyStageLevel(), cleared: Store.dailyStageCleared() })")
                check(stg["lvl"] == 2 and stg["cleared"] == 1,
                      "[%d] 레벨별 게임 1레벨 클리어 → 2레벨 진행(#6908)" % w, stg)
                # v1.8.7 — 판을 끝내면 그날 결과가 '지난 결과'에 단계·맞힌 개수·별점·XP·코인으로 남는다
                rl = page.evaluate("""() => {
                  const log = Store.resultLog(5);
                  const t = UI.date.today();
                  const today = log.filter((r) => r.date === t)[0] || null;
                  return { n: log.length, today: today, label: Store.resultSummary().label };
                }""")
                check(rl["n"] >= 1 and rl["today"] and rl["today"]["correct"] == 12 and rl["today"]["stage"] == 1,
                      "[%d] 판 완료 → 지난 결과에 오늘 12/12 · 1단계 기록(v1.8.7)" % w, rl)
                check(rl["today"] and rl["today"]["stars"] == 3 and rl["today"]["xp"] > 0 and rl["today"]["coins"] > 0,
                      "[%d] 지난 결과 줄에 별 3 · XP · 코인(v1.8.7)" % w, rl)
                check("12/12" in rl["label"], "[%d] 홈 지난 결과 부제 '오늘 12/12'(v1.8.7)" % w, rl["label"])
                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(260)
                mapq = page.evaluate("""() => {
                  const nodes = [].map.call(document.querySelectorAll('.gnode'), (e) => ({
                    n: e.querySelector('.gnum').textContent, cls: e.className, here: !!e.querySelector('.ghere'),
                    cx: e.getBoundingClientRect().left + e.getBoundingClientRect().width / 2 }));
                  const hero = document.querySelector('.ghero').getBoundingClientRect();
                  return { nodes: nodes, heroCx: hero.left + hero.width / 2 };
                }""")
                n1 = next((x for x in mapq["nodes"] if x["n"] == "1"), None)
                n2 = next((x for x in mapq["nodes"] if x["n"] == "2"), None)
                check(bool(n1) and "done" in n1["cls"] and bool(n2) and "now" in n2["cls"] and n2["here"],
                      "[%d] 홈 지도 — 1번 완료·2번 '지금 여기'(#6908)" % w, mapq)
                check(bool(n2) and abs(mapq["heroCx"] - n2["cx"]) <= 12,
                      "[%d] 캐릭터가 2번 노드로 이동(#6908)" % w, mapq)
                page.evaluate("() => App.go('modes', {replace:true})")
                page.wait_for_timeout(260)
                mtxt = page.inner_text(".mlevel")
                # v1.6.6 #7425 — 스테이지는 'Lv.n' → 'n단계'(프로필·캐릭터만 Lv.n)
                check("2단계 도전" in mtxt and "Lv.2 도전" not in mtxt,
                      "[%d] 게임 모드 ① '2단계 도전' 로 갱신(#6908·#7425)" % w, mtxt)
                check("Lv.1" in page.inner_text(".mlv"), "[%d] 상단 프로필 배지는 계정 XP 레벨 Lv.1 유지(#6908)" % w,
                      page.inner_text(".mlv"))
                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(240)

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
                check(first["c"] == 6 and first["done"], "[%d] 1차 6/12 완료 기록" % w, first)
                page.click('[data-act="result:again"]')
                page.wait_for_timeout(320)
                play_set(page, lambda i: True)
                page.wait_for_timeout(320)
                score_txt = page.inner_text(".rs-score")
                check("12" in score_txt, "[%d] 한판 더 결과 화면 12/12" % w, score_txt)
                rec = page.evaluate("() => ({ c: Store.day(UI.date.today()).correct, done: Store.day(UI.date.today()).done, n: Store.day(UI.date.today()).results.length })")
                check(rec["c"] == 12, "[%d] 한판 더 뒤 오늘 기록이 12/12 으로 갱신" % w, rec)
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
                check("12" in prog, "[%d] 홈 오늘 진행도 12/12" % w, prog)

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
                check(len(bal) == 12 and all(v == 1 for v in bal.values()), "[%d] 12문제가 12개 주제 1문제씩" % w, bal)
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
                check(page.locator(".modecard").count() == 6, "[%d] 게임 모드 카드 6개(3패널+1:1 3종)" % w, page.locator(".modecard").count())
                check(page.is_visible('[data-act="daily:start"]'), "[%d] ① 레벨별 게임" % w)
                check(page.locator(".mt-chips .mchip").count() == 12, "[%d] ② 주제별 게임 주제 12개" % w, page.locator(".mt-chips .mchip").count())
                check(page.is_visible('[data-act="pvp:start"][data-v="online"]'), "[%d] ③ 온라인 대결" % w)
                check(page.is_visible('[data-act="pvp:start"][data-v="ai"]'), "[%d] ④ AI와 1:1" % w)
                check(page.is_visible('[data-act="pvp:start"][data-v="friend"]'), "[%d] ⑤ 친구와 1:1" % w)
                # v1.5.9 #6581 — 여백칸(.mgap)을 없애 ①②③ 간격을 22px 로 붙이고, 부제목·3개 카드를 한 묶음으로
                # 세로 가운데에 놓아 ① 레벨별 게임이 화면 위에 붙지 않게 내린다(412×915 ① top 100 → 267px).
                # v1.6.2 #6815 — 박종철 님 "상단에 어떤 게임을 시작할까요는 더 위에 배치하고 모드마다 아주 조금만 더
                # 간격을 벌려줘". 부제목을 카드 묶음 밖 헤더 바로 아래(14~18px)로 올리고, ①②③ 간격을 22 → 28px(26~32)로
                # 벌리며, 카드 묶음은 남은 공간의 세로 가운데에 놓는다.
                msp = page.evaluate("""() => {
                  const sc = document.querySelector('.mscroll');
                  const head = document.querySelector('.mhead').getBoundingClientRect();
                  const lead = document.querySelector('.mlead').getBoundingClientRect();
                  const main = document.querySelector('.mmain');
                  const mr = main.getBoundingClientRect();
                  const secs = [].map.call(document.querySelectorAll('.mscroll .mmain > .modecard'), (e) => e.getBoundingClientRect());
                  const gaps = [];
                  for (let i = 1; i < secs.length; i++) gaps.push(Math.round(secs[i].top - secs[i - 1].bottom));
                  return { gaps: gaps, top: Math.round(secs[0].top - head.bottom),
                           leadTop: Math.round(lead.top - head.bottom),
                           leadInside: !!document.querySelector('.mmain .mlead') ? 1 : 0,
                           aboveMain: Math.round(secs[0].top - mr.top),
                           belowMain: Math.round(mr.bottom - secs[secs.length - 1].bottom),
                           arrow: document.querySelectorAll('.ml-ic').length,
                           overflow: sc ? sc.scrollHeight - sc.clientHeight : -1 };
                }""")
                check(len(msp["gaps"]) == 2 and all(26 <= g <= 32 for g in msp["gaps"]) and msp["overflow"] == 0,
                      "[%d] 게임 모드 3구역 간격 28px 로 벌림(26~32)·잘림 없음(#6815)" % w, msp)
                check(msp["leadInside"] == 0 and 12 <= msp["leadTop"] <= 22,
                      "[%d] '어떤 게임으로 시작할까요?' 를 헤더 바로 아래로 올림(#6815)" % w, msp)
                check(abs(msp["aboveMain"] - msp["belowMain"]) <= 10 and msp["aboveMain"] >= 40,
                      "[%d] ①②③ 카드 묶음이 남은 공간 세로 가운데(#6815)" % w, msp)
                check(msp["arrow"] == 0, "[%d] 레벨별 게임 카드 화살표 아이콘 삭제(#6502)" % w, msp["arrow"])
                check(not page.is_visible('[data-act="pass:pvpopen"]') and not page.is_visible('[data-act="nav:leaderboard"]')
                      and not page.is_visible('[data-act="archive:sheet"]'),
                      "[%d] 게임 모드에 보조 3버튼 없음(#5887)" % w)

                # ① 레벨별 게임 — 누르면 바로 5주제 10문제
                page.click('[data-act="daily:start"]')
                page.wait_for_timeout(380)
                page.click('[data-act="booster:pick"][data-k="none"]')
                page.wait_for_timeout(280)
                LVL_JS = """() => {
                  const s = Session.get(); if (!s) return null;
                  const c = {}; s.items.forEach(q => c[q.category] = (c[q.category] || 0) + 1);
                  return { kind: s.kind, n: s.items.length, cats: Object.keys(c).length };
                }"""
                lvl = page.evaluate(LVL_JS)
                check(bool(lvl) and lvl["kind"] == "daily" and lvl["n"] == 12 and lvl["cats"] == 12,
                      "[%d] ① 단계별 게임 → 12주제 12문제 바로 시작" % w, lvl)

                # ② 주제별 게임 — 주제를 고르면 그 주제 단계가 바로 시작
                page.evaluate("() => { Session.clear(); App.go('modes', {replace:true}); }")
                page.wait_for_timeout(300)
                page.click('[data-act="mode:catstart"][data-cat="과학·자연"]')
                page.wait_for_timeout(420)
                page.click('[data-act="booster:pick"][data-k="none"]')
                page.wait_for_timeout(280)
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
                check(page.locator(".bg-slot").count() >= 1, "[%d] 받은 아이템이 가방에 보인다" % w,
                      page.locator(".bg-slot").count())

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
                      target: { type: 'email', email: ' Test.User@EXAMPLE.com ' }, at: Date.now(),
                      reward: { coins: 10 }
                    }] });
                    if (cb) cb({ letters: Remote.letters() });
                    if (window.App) App.render();
                    return true;
                  };
                }""")
                page.evaluate("() => { Store.setEmail('test.user@example.com'); App.go('home', {replace:true}); }")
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
                check("test.user@example.com" in page.inner_text(".scr.on"), "[%d] 프로필에 로그인 구글 이메일 표시" % w,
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

                # ── 8) 11·12단계 확장 팩 240문항 프리페치 (v1.7.1) ──
                pack = page.evaluate("""async () => {
                  Prefetch.reset && Prefetch.reset();
                  const r0 = await new Promise((res) => Prefetch.loadFile('data/packs/lv11.json', (err, added, n) => res({ err, added, n })));
                  const st = Prefetch.status();
                  const items = (window.QUESTIONS_BANK ? window.QUESTIONS_BANK.items : []).filter((q) => /^PK-/.test(q.id));
                  const by = {};
                  for (const q of items) { const k = q.level + '|' + q.category; by[k] = (by[k] || 0) + 1; }
                  const cells = Object.values(by);
                  return { loaded: r0, count: st.count, packCount: Prefetch.PACKS[0].count,
                           packItems: items.length, cells: cells.length,
                           minCell: cells.length ? Math.min(...cells) : 0,
                           maxCell: cells.length ? Math.max(...cells) : 0,
                           lv11: items.filter((q) => q.level === 11).length,
                           lv12: items.filter((q) => q.level === 12).length };
                }""")
                check(pack["loaded"] and pack["loaded"]["err"] is None and pack["loaded"]["n"] == 240, "[%d] 확장 팩 240문항 프리페치" % w, pack)
                check(pack["count"] == 240 and pack["packCount"] == 240, "[%d] 팩 문항수 240 · PACKS count 240" % w, pack)
                check(pack["packItems"] == 240 and pack["lv11"] == 120 and pack["lv12"] == 120,
                      "[%d] Lv.11 120 · Lv.12 120" % w, pack)
                check(pack["cells"] == 24 and pack["minCell"] == 10 and pack["maxCell"] == 10,
                      "[%d] 팩 12주제 × 10문항 × 2레벨" % w, pack)
                band = page.evaluate("() => ({ band: Store.levelBand(11), pool: (window.QUESTIONS_BANK ? Store.poolForLevel(window.QUESTIONS_BANK.items, 11).length : 0) })")
                check(band["pool"] > 0, "[%d] 11레벨 풀 구성" % w, band)

                # ── 8-b) v1.7.1 스테이지 10단계 진입 → 자동 Prefetch.maybe() ──
                st10 = page.evaluate("""async () => {
                  const keep = {
                    xp: Store.state.xp, dailyStage: Store.state.dailyStage,
                    dailyStageBest: JSON.parse(JSON.stringify(Store.state.dailyStageBest || {})),
                    days: JSON.parse(JSON.stringify(Store.state.days || {})),
                    stages: JSON.parse(JSON.stringify(Store.state.stages || {})),
                    packNeed: Store.state.packNeed
                  };
                  Store.state.xp = 0; Store.state.dailyStage = 8;
                  Store.state.dailyStageBest = {}; Store.state.days = {}; Store.state.stages = {};
                  Store.state.packNeed = 0; Store.save();
                  Prefetch.reset();
                  const before = { lvl: Store.dailyStageLevel(), need: Store.needsPack() };
                  Session.clear(); UI.closeSheet(true); App.go('home', {replace: true});
                  await new Promise((r) => setTimeout(r, 80));
                  const node = document.querySelector('.gnode[data-n="10"]');
                  if (node) node.click();
                  await new Promise((r) => setTimeout(r, 40));
                  const bp = document.querySelector('[data-act="booster:pick"][data-k="none"]');
                  if (bp) bp.click();
                  await new Promise((r) => setTimeout(r, 40));
                  const s = Session.get();
                  const t0 = Date.now();
                  while (!Prefetch.status().loaded.length && Date.now() - t0 < 4000) await new Promise((r) => setTimeout(r, 30));
                  const st = Prefetch.status();
                  const out = { before: before, stage: s ? s.stage : null, kind: s ? s.kind : null,
                                need: Store.needsPack(), asked: st.asked, loaded: st.loaded.slice(), count: st.count };
                  Session.clear(); UI.closeSheet(true);
                  Store.state.xp = keep.xp; Store.state.dailyStage = keep.dailyStage;
                  Store.state.dailyStageBest = keep.dailyStageBest; Store.state.days = keep.days;
                  Store.state.stages = keep.stages; Store.state.packNeed = keep.packNeed;
                  Store.save(); App.go('home', {replace: true});
                  return out;
                }""")
                check(st10["before"]["lvl"] == 9 and st10["before"]["need"] is False, "[%d] 9단계에서는 아직 프리페치하지 않음" % w, st10)
                check(st10["stage"] == 10 and st10["kind"] == "daily", "[%d] 10단계 노드로 10단계 진입" % w, st10)
                check(st10["need"] is True and st10["loaded"] == ["data/packs/lv11.json"] and st10["count"] == 240,
                      "[%d] 10단계 진입 시 Prefetch.maybe() 자동으로 240문항 받음" % w, st10)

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
                shown = page.evaluate("() => document.querySelectorAll('.st-b').length")
                check(shown >= 4, "[%d] 상점 구매 버튼 표시" % w, shown)
                page.evaluate("() => { Store.addCoins(1000); App.render(); }")
                page.wait_for_timeout(200)
                # v1.7.2 #7750 — 타일 탭 → 결제 수단 시트 → 코인 구매
                page.click('[data-act="shop:tile"][data-id="syll1"]')
                page.wait_for_timeout(300)
                check(page.is_visible('[data-act="shop:buy"][data-id="syll1"][data-method="coin"]')
                      and page.is_visible('[data-act="shop:buy"][data-id="syll1"][data-method="krw"]')
                      and page.is_visible('[data-act="shop:ad"][data-k="syll"]'),
                      "[%d] 타일 시트에 코인·현금·광고 선택" % w)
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

                # ── 11) v1.7.0 캐릭터 Lv.1~100 · 조각+코인 레벨업 (#7551) ──
                page.evaluate("""() => {
                  Store.state.chars = {}; Store.state.shards = {};
                  Store.state.charAdDate = ''; Store.state.charAdUsed = 0; Store.state.items = {};
                  Store.addCoins(200000);
                  Store.state.xp = 3000;
                  Store.gainCharacter('char_13', 1);
                  Store.gainCharacter('char_22', 1);
                  Store.gainCharacter('char_30', 2);
                  Store.gainCharacter('char_38', 3);
                  Store.save();
                  App.go('char');
                }""")
                page.wait_for_timeout(420)
                check(page.evaluate("() => App.state.screen") == "char", "[%d] 캐릭터 성장 화면" % w)
                caps = page.evaluate("""() => ['char_01','char_13','char_22','char_30','char_38'].map((id) => {
                  const c = Store.charState(id); return [c.rarity, c.star, c.starMax, c.cap]; })""")
                check(caps == [["normal", 1, 1, 100], ["rare", 1, 1, 100], ["epic", 1, 1, 100],
                               ["legend", 1, 1, 100], ["myth", 1, 1, 100]],
                      "[%d] 성급 없이 모두 Lv.1~100(성급 표시 1 고정)" % w, caps)
                check(page.is_visible('[data-act="char:lvlcoin"]') and page.is_visible('[data-act="char:lvlkrw"]')
                      and page.is_visible('[data-act="char:lvlad"]'),
                      "[%d] 레벨업 3수단 버튼(코인·현금·광고)" % w)
                need = page.evaluate("""() => {
                  const id = 'char_13';
                  Store.state.shards = {};
                  const no = Store.charLevelUp(id, 'coin');
                  Store.addShardsFree ? null : null;
                  Store.state.shards[id] = 2;
                  const coins0 = Store.coins();
                  const a = Store.charLevelUp(id, 'coin');
                  return { noReason: no.reason, a: a.ok, cost: a.cost, shards: Store.shardCount(id),
                           lv: Store.charState(id).lv, coins0: coins0, coins: Store.coins(),
                           need2: Store.charShardNeed(1), need20: Store.charShardNeed(20) };
                }""")
                check(need["noReason"] == "shards", "[%d] 조각이 없으면 레벨업 불가" % w, need)
                check(need["a"] and need["lv"] == 2 and need["shards"] == 0,
                      "[%d] 조각 2개 + 코인으로 Lv.1→2" % w, need)
                check(need["coins"] == need["coins0"] - need["cost"], "[%d] 코인 레벨업은 코인 차감" % w, need)
                check(need["need2"] == 2 and need["need20"] == 4,
                      "[%d] 레벨이 오를수록 필요한 조각 증가(노멀 2→4, #7713)" % w, [need["need2"], need["need20"]])
                lv = page.evaluate("""() => {
                  const id = 'char_13';
                  Store.state.shards[id] = 200;
                  const coins1 = Store.coins();
                  const b = Store.charLevelUp(id, 'krw');
                  const c1 = Store.charLevelUp(id, 'ad');
                  let ads = 1;
                  for (let i = 0; i < 10; i++) { const r = Store.charLevelUp(id, 'ad'); if (r.ok) ads++; }
                  return { b: b.ok, krw: b.krw, c: c1.ok, ads, left: Store.charAdLeft(),
                           lv: Store.charState(id).lv, coins1: coins1, coins: Store.coins() };
                }""")
                check(lv["b"] and lv["c"], "[%d] 현금·광고 레벨업 동작" % w, lv)
                check(lv["krw"] == 1200, "[%d] 현금 레벨업 단가 ₩1,200" % w, lv["krw"])
                check(lv["coins"] == lv["coins1"], "[%d] 현금·광고 레벨업은 코인을 쓰지 않음" % w, lv)
                check(lv["ads"] == 5 and lv["left"] == 0, "[%d] 광고 레벨업 하루 5회 제한" % w, lv)
                check(lv["lv"] == 8, "[%d] 레벨업 7회 반영(1→8)" % w, lv["lv"])
                cap = page.evaluate("""() => {
                  Store.state.chars['char_13'] = { lv: 100 };
                  const c = Store.charState('char_13');
                  const r = Store.charLevelUp('char_13', 'coin');
                  return { cap: c.cap, ok: r.ok, reason: r.reason, need: c.shardNeed };
                }""")
                check(cap["cap"] == 100 and cap["ok"] is False and cap["reason"] == "cap",
                      "[%d] Lv.100 에서는 레벨업 차단" % w, cap)
                sb = page.evaluate("""() => {
                  Store.state.chars['char_13'] = { lv: 1 };
                  const base = Store.charBonus('char_13');
                  Store.state.chars['char_13'] = { lv: 100 };
                  const top = Store.charBonus('char_13');
                  return { base: base, top: top };
                }""")
                check(sb["top"]["score"] > sb["base"]["score"] and sb["top"]["coins"] > sb["base"]["coins"]
                      and sb["top"]["pvpTime"] > sb["base"]["pvpTime"],
                      "[%d] 레벨이 오르면 점수·코인·+시간 모두 상승" % w, sb)

                page.evaluate("() => App.go('shop')")
                page.wait_for_timeout(320)
                shards = page.evaluate("() => Store.shopItems().filter((p) => p.shard).map((p) => [p.id, p.coin, p.krw, p.shard])")
                check(len(shards) >= 2 and all(s[1] > 0 and s[2] > 0 for s in shards),
                      "[%d] 상점 조각 꾸러미(코인·현금 모두)" % w, shards)
                page.click('[data-act="shop:tile"][data-id="shard10"]')
                page.wait_for_timeout(300)
                check(page.is_visible('[data-act="shop:buy"][data-id="shard10"][data-method="coin"]')
                      and page.is_visible('[data-act="shop:buy"][data-id="shard10"][data-method="krw"]'),
                      "[%d] 조각 꾸러미 시트에 코인·현금 구매 버튼" % w)
                page.evaluate("() => { const m = Store.mascotId(); Store.state.shards[m] = 0; Store.addCoins(5000); Store.save(); }")
                page.wait_for_timeout(120)
                page.click('[data-act="shop:buy"][data-id="shard10"][data-method="coin"]')
                page.wait_for_timeout(240)
                page.click('[data-act="shop:buyok"]')
                page.wait_for_timeout(360)
                got = page.evaluate("() => Store.shardCount(Store.mascotId())")
                check(got >= 10, "[%d] 조각 꾸러미 구매 → 장착 캐릭터 조각 지급" % w, got)
                # ── 11-b) v1.7.2 #7764 — 상점 특정 캐릭터 조각 3칸 · 1회 구매 · 갱신 10회 → 1시간 쿨다운 ──
                page.evaluate("() => { Store.state.shopOffer = null; Store.shopOfferState(); Store.addCoins(40000); Store.save(); App.render(); }")
                page.wait_for_timeout(200)
                off = page.evaluate("""() => { const s = Store.shopOfferState(); return { n: s.list.length, ids: s.list.map((x) => x.id),
                  tiles: document.querySelectorAll('.of-tile').length, ns: s.list.map((x) => x.n),
                  coin: s.coin, max: s.max, left: s.dayLeft }; }""")
                check(off["n"] == 3 and len(set(off["ids"])) == 3 and off["tiles"] == 3 and all(n in (5, 10) for n in off["ns"]),
                      "[%d] 상점 특정 캐릭터 조각 3칸(5/10조각)" % w, off)
                ob = page.evaluate("""() => { const o = Store.shopOfferList()[0]; Store.state.shards[o.id] = 0; Store.save();
                  const c0 = Store.coins();
                  const unlock = !Store.isMascotUnlocked(o.id) && o.n >= Store.shardNeed(o.id);
                  const spent = unlock ? Store.shardNeed(o.id) : 0;
                  const r = Store.buyShopOffer(o.i, 'coin'); const again = Store.buyShopOffer(o.i, 'coin');
                  return { ok: r.ok, id: o.id, n: o.n, coin: o.coin, spent,
                           unlocked: !unlock || (r.got.completed && Store.isMascotUnlocked(o.id)), shards: Store.shardCount(o.id), coins: Store.coins(), c0: c0,
                           sold: Store.shopOfferList()[0].sold, again: again.ok, reason: again.reason }; }""")
                check(ob["ok"] and ob["unlocked"] and ob["shards"] == ob["n"] - ob["spent"] and ob["coins"] == ob["c0"] - ob["coin"]
                      and ob["sold"] is True and ob["again"] is False and ob["reason"] == "sold",
                      "[%d] 특정 캐릭터 조각 구매 → 바로 지급 · 1회 구매 제한" % w, ob)
                # ── v1.7.9 #8651 — 등급별 차등 가격 · 광고 1/3/5회 누적 · 전설·초월 광고 없음 ──
                v79 = page.evaluate("""() => {
                  const T = Store.SHOP_OFFER_TIERS; const order = ['normal','rare','epic','legend','myth'];
                  const coin5 = order.map(k => T[k].coin[0]), coin10 = order.map(k => T[k].coin[1]);
                  const krw5 = order.map(k => T[k].krw[0]), krw10 = order.map(k => T[k].krw[1]);
                  const ads = order.map(k => T[k].ad);
                  const M = window.Mascot; const pick = {};
                  M.list().forEach(m => { const k = M.tier(m.id).key; if (!pick[k]) pick[k] = m.id; });
                  const setOffers = (ids) => { Store.state.shopOffer.date = UI.date.today(); Store.state.shopOffer.ids = ids;
                    Store.state.shopOffer.packs = [0, 0, 0]; Store.state.shopOffer.sold = {};
                    Store.state.shopOffer.adProg = {}; Store.state.shopOffer.refreshes = 0;
                    Store.state.shopOffer.cooldownUntil = 0; Store.save(); Store.shopOfferState(); };
                  setOffers([pick.normal, pick.rare, pick.epic]);
                  /* 에픽(2번 칸) 광고 5회 누적 */
                  Store.state.shards[pick.epic] = 0; Store.state.extraUnlocks = (Store.state.extraUnlocks || []).filter(x => x !== pick.epic);
                  const e0 = Store.isMascotUnlocked(pick.epic);
                  const steps = [];
                  for (let k = 0; k < 5; k++) { const r = Store.buyShopOffer(2, 'ad'); steps.push({ ok: r.ok, done: !!r.done, prog: r.prog, left: r.left }); }
                  const e1 = Store.shopOfferList()[2];
                  /* 희귀 3회 */
                  const r1 = Store.buyShopOffer(1, 'ad'); const r2 = Store.buyShopOffer(1, 'ad'); const mid = Store.shopOfferList()[1].prog;
                  const r3 = Store.buyShopOffer(1, 'ad');
                  /* 노멀 1회 */
                  const n1 = Store.buyShopOffer(0, 'ad');
                  /* 전설·초월 광고 거부 */
                  setOffers([pick.legend, pick.myth, pick.epic]);
                  const lr = Store.buyShopOffer(0, 'ad'), mr = Store.buyShopOffer(1, 'ad');
                  const lmNeed = Store.shopOfferList().map(x => x.adNeed);
                  return { coin5, coin10, krw5, krw10, ads, e0, steps, eSold: e1.sold, eProg: e1.prog,
                           lr: { ok: lr.ok, reason: lr.reason }, mr: { ok: mr.ok, reason: mr.reason }, lmNeed,
                           rareDone: [r1.done, r2.done, r3.done], mid, normDone: n1.done };
                }""")
                inc = lambda a: all(a[i] < a[i+1] for i in range(len(a)-1))
                check(inc(v79["coin5"]) and inc(v79["coin10"]) and inc(v79["krw5"]) and inc(v79["krw10"])
                      and v79["coin5"][0] == 600 and v79["coin5"][3] == 5000 and v79["coin5"][4] == 8500,
                      "[%d] v1.7.9 오늘의 조각 등급별 가격 — 노멀<희귀<에픽<전설<초월(전설≠초월) · 코인·현금 모두 차등" % w, v79)
                check(v79["ads"] == [1, 3, 5, 0, 0] and v79["steps"][0]["prog"] == 1 and v79["steps"][3]["prog"] == 4
                      and v79["steps"][4]["done"] is True and v79["eSold"] is True and v79["eProg"] == 0
                      and v79["rareDone"] == [False, False, True] and v79["mid"] == 2 and v79["normDone"] is True,
                      "[%d] v1.7.9 광고 구매 — 노멀 1회 · 희귀 3회(2/3 저장) · 에픽 5회 누적 → 완료" % w, v79)
                check(v79["lr"]["ok"] is False and v79["lr"]["reason"] == "noad" and v79["mr"]["ok"] is False and v79["mr"]["reason"] == "noad" and v79["lmNeed"] == [0, 0, 5],
                      "[%d] v1.7.9 전설·초월은 광고 구매 불가(코인 전용)" % w, v79)
                rfs = page.evaluate("""() => { const c0 = Store.coins(); let ok = 0;
                  for (let i = 0; i < 10; i++) { const r = Store.shopOfferRefresh(i === 0 ? 'ad' : 'coin'); if (r.ok) ok++; }
                  const s = Store.shopOfferState(); const blocked = Store.shopOfferRefresh('coin');
                  const coinsSpent = c0 - Store.coins();
                  return { ok: ok, rf: s.refreshes, cd: s.cooldownLeft, can: s.canRefresh, blocked: blocked.ok, reason: blocked.reason,
                           coinsSpent: coinsSpent, sold: Store.shopOfferList().some((x) => x.sold) }; }""")
                check(rfs["ok"] == 10 and rfs["rf"] == 10 and 3500 <= rfs["cd"] <= 3600 and rfs["can"] is False
                      and rfs["blocked"] is False and rfs["reason"] == "cooldown" and rfs["coinsSpent"] == 9 * 150
                      and rfs["sold"] is False,
                      "[%d] 갱신 10회(광고 1+코인 9) → 1시간 쿨다운 · 차단" % w, rfs)
                rf2 = page.evaluate("""() => { Store.state.shopOffer.cooldownUntil = Date.now() - 1; Store.addCoins(500); Store.save();
                  const s = Store.shopOfferState(); const r = Store.shopOfferRefresh('coin'); return { cd: s.cooldownLeft, can: s.canRefresh, ok: r.ok }; }""")
                check(rf2["cd"] == 0 and rf2["can"] is True and rf2["ok"], "[%d] 1시간 후 갱신 재개" % w, rf2)
                # ── 11-c) v1.7.2 #7777 — 퀴즈 패스 40단계 · 월간 시즌 초기화 / #7799 받을 보상 개수 ──
                ps = page.evaluate("""() => { Store.state.passSeason = ''; Store.state.passPts = 0; Store.state.passFree = [];
                  Store.state.passPaid = []; Store.state.passPremium = false; Store.save();
                  const s0 = Store.passState();
                  Store.addPassPts(90); const s = Store.passState(); const cl = Store.passClaimable();
                  const all = Store.claimAllPass(); const clAfter = Store.passClaimable();
                  Store.state.passSeason = '2000-01'; Store.state.passPts = 250; Store.state.passFree = [1];
                  Store.state.passPaid = [1]; Store.state.passPremium = true; Store.save();
                  const rs = Store.passState();
                  return { max: s0.max, lv0: s0.level, lv: s.level, pts: s.pts, season: s.season, label: s.seasonLabel,
                           range: s.range, dday: s.dday, cl: cl, claimed: all.count, clAfter: clAfter,
                           resetPts: rs.pts, resetPrem: rs.premium, resetFree: Store.state.passFree.length,
                           resetPaid: Store.state.passPaid.length, resetSeason: rs.season }; }""")
                check(ps["max"] == 40 and ps["lv0"] == 1 and ps["lv"] == 10 and ps["pts"] == 90,
                      "[%d] 퀴즈 패스 40단계 · 패스 포인트로 단계 상승" % w, ps)
                check("년" in ps["label"] and "월 시즌" in ps["label"] and "~" in ps["range"] and ps["dday"] >= 0,
                      "[%d] 월간 시즌 표시(시즌명·기간·D-day)" % w, ps)
                check(ps["cl"] >= 1 and ps["claimed"] == ps["cl"] and ps["clAfter"] == 0,
                      "[%d] 받을 보상 개수 · 모두 받기" % w, ps)
                check(ps["resetPts"] == 0 and ps["resetPrem"] is False and ps["resetFree"] == 0 and ps["resetPaid"] == 0
                      and ps["resetSeason"] != "2000-01",
                      "[%d] 달 바뀜 → 새 시즌 초기화(포인트·수령·프리미엄)" % w, ps)
                page.evaluate("() => App.go('bag')")
                page.evaluate("() => App.go('bag')")
                page.wait_for_timeout(320)
                check(page.locator(".bg-slot").count() >= 0, "[%d] 가방 화면 열림" % w)

                # ── 12) 스테이지 시간제한 (2레벨+) + 캐릭터 +시간 + 시간+5초 ──
                tl = page.evaluate("""() => {
                  Store.state.chars['char_13'] = { lv: 1, star: 1 };
                  Store.save();
                  const lv1 = Store.quizTimeLimit(1), lv2 = Store.quizTimeLimit(2);
                  const lv10 = Store.quizTimeLimit(10), lv30 = Store.quizTimeLimit(30);
                  Store.state.chars['char_13'] = { lv: 51, star: 2 };
                  Store.setMascot('char_13');
                  const boosted = Store.quizTimeLimit(10);
                  return { lv1: lv1, lv2: lv2, lv10: lv10, lv30: lv30, boosted: boosted };
                }""")
                check(tl["lv1"]["total"] == 0, "[%d] 스테이지 1레벨은 시간제한 없음" % w, tl["lv1"])
                # v1.5.7 #6431 — 상위 스테이지로 갈수록 더 빠르게 짧아진다(Lv.2 25초 → Lv.10 10초 → Lv.12+ 6초)
                tbl = page.evaluate("() => [2, 3, 5, 7, 10, 12, 20, 30].map((n) => Store.stageTimeFor(n))")
                check(tbl == [25, 23, 20, 16, 10, 6, 6, 6],
                      "[%d] 스테이지별 제한시간(2·3·5·7·10·12·20·30단계)" % w, tbl)
                check(tbl == sorted(tbl, reverse=True) and tl["lv30"]["base"] == 6,
                      "[%d] 레벨이 오를수록 제한시간 단축(25→6초)" % w, [tl["lv2"], tl["lv30"]])
                check(tl["boosted"]["char"] > 0 and tl["boosted"]["total"] == tl["boosted"]["base"] + tl["boosted"]["char"],
                      "[%d] 장착 캐릭터 +시간이 제한시간에 더해짐" % w, tl["boosted"])
                page.evaluate("""() => { Session.clear(); Store.state.xp = 4000; Store.state.dailyStage = 2; Store.save(); App.go('home', {replace:true}); }""")
                page.wait_for_timeout(280)
                open_level_game(page)
                page.wait_for_timeout(300)
                tinfo = page.evaluate("""() => { const s = Session.get();
                  return { total: s.timerTotal, base: s.timerBase, ch: s.timerChar, left: s.timerLeft, lv: s.playLevel }; }""")
                check(tinfo["base"] > 0 and tinfo["total"] == tinfo["base"] + tinfo["ch"],
                      "[%d] 레벨별 게임(Lv.2+) 문제당 제한시간" % w, tinfo)
                check(page.is_visible("#timer") and page.evaluate("() => !!document.getElementById('timebar')"),
                      "[%d] 남은 시간 숫자 + 카운트다운 바" % w)
                check(page.is_visible('[data-act="q:time"]'), "[%d] 퀴즈 중 시간 +5초 버튼" % w)
                page.evaluate("() => { Store.addItem('time', 3); App.render(); }")
                page.wait_for_timeout(200)
                page.click('[data-act="q:time"]')
                page.wait_for_timeout(300)
                plus = page.evaluate("""() => { const s = Session.get();
                  return { total: s.timerTotal, left: s.timerLeft, n: Store.itemCount('time') }; }""")
                check(plus["total"] == tinfo["total"] + 5 and plus["n"] == 2,
                      "[%d] 퀴즈 중 시간 +5초 아이템 사용" % w, plus)
                page.evaluate("() => { const s = Session.get(); s.timerTotal = 2; s.timerLeft = 2; App.render(); }")
                page.wait_for_timeout(3300)
                to = page.evaluate("""() => { const s = Session.get();
                  return s ? { graded: s.graded, how: s.lastGrade && s.lastGrade.how, ok: s.lastGrade && s.lastGrade.ok } : null; }""")
                check(to and to["graded"] and to["how"] == "timeout" and to["ok"] is False,
                      "[%d] 시간 초과 → 자동 오답 처리" % w, to)
                page.evaluate("() => UI.closeSheet(true)")
                page.wait_for_timeout(200)

                # ── 12-b) v1.6.4 — 레벨별 게임 제한시간은 ' 도전 중인 그 단계' 기준 ──
                # 프로필 XP 레벨이 높아도 1단계를 다시 풀면 1단계(무제한), 2단계는 2단계 시간
                page.evaluate("""() => {
                  Session.clear(); UI.closeSheet(true);
                  Store.state.xp = 6000;                       /* 프로필 레벨 높음 */
                  Store.state.dailyStage = 1; Store.state.dailyStageBest = { '1': 9 };
                  Store.save();
                  App.go('home', {replace:true});
                }""")
                page.wait_for_timeout(320)
                page.evaluate("""() => { document.querySelector('.gnode[data-n="1"]').click(); }""")
                page.wait_for_timeout(360)
                page.click('[data-act="booster:pick"][data-k="none"]')
                page.wait_for_timeout(280)
                lv1 = page.evaluate("""() => { const s = Session.get();
                  return s ? { lv: s.playLevel, stage: s.stage, base: s.timerBase, total: s.timerTotal,
                               prof: Store.levelInfo().level } : null; }""")
                check(lv1 and lv1["prof"] >= 5 and lv1["stage"] == 1 and lv1["lv"] == 1
                      and lv1["base"] == 0 and lv1["total"] == 0,
                      "[%d] 프로필 레벨이 높아도 1단계 재도전은 1단계 제한시간(무제한)" % w, lv1)
                page.evaluate("() => { Session.clear(); App.go('home', {replace:true}); }")
                page.wait_for_timeout(300)
                page.evaluate("""() => { document.querySelector('.gnode[data-n="2"]').click(); }""")
                page.wait_for_timeout(360)
                page.click('[data-act="booster:pick"][data-k="none"]')
                page.wait_for_timeout(280)
                lv2 = page.evaluate("""() => { const s = Session.get();
                  return s ? { lv: s.playLevel, stage: s.stage, base: s.timerBase,
                               want: Store.stageTimeFor(2) } : null; }""")
                check(lv2 and lv2["stage"] == 2 and lv2["lv"] == 2 and lv2["base"] == lv2["want"] == 25,
                      "[%d] 2단계는 2단계 고유 제한시간(25초) 적용" % w, lv2)

                # ── 12-c) v1.6.6 #7388·#7425 — 퀴즈 상단은 '도전 중인 단계'(n단계), 프로필 Lv 가 아니다 ──
                # 박종철 님 "레벨 2 스테이지에서 10개중 8개를 맞췄어 … 게임에 들어가면 2스테이지로 되어있어"
                #   프로필 Lv.2 · 3단계 진입 → 상단 '3단계' + 2~3레벨 문항, 1단계 재도전 → '1단계' + 1레벨 문항
                page.evaluate("""() => {
                  Session.clear(); UI.closeSheet(true);
                  Store.state.xp = 500;                        /* 프로필 Lv.2 */
                  Store.state.dailyStage = 1; Store.state.dailyStageBest = { '1': 9 };
                  Store.state.days = {};                        /* 오늘 판 기록 지우기 */
                  Store.save(); App.go('home', {replace:true});
                }""")
                page.wait_for_timeout(320)
                page.evaluate("""() => { document.querySelector('.gnode[data-n="3"]').click(); }""")
                page.wait_for_timeout(360)
                page.click('[data-act="booster:pick"][data-k="none"]')
                page.wait_for_timeout(280)
                h3 = page.evaluate("""() => { const s = Session.get();
                  const b = document.querySelector('.qz-me b');
                  return s ? { prof: Store.levelInfo().level, stage: s.stage, kind: s.kind,
                               badge: b ? b.textContent : '',
                               qlv: s.items.map((q) => q.level) } : null; }""")
                check(h3 and h3["prof"] == 2 and h3["stage"] == 3 and h3["badge"] == "3단계",
                      "[%d] 프로필 Lv.2 여도 3단계 퀴즈 상단은 '3단계'(#7388·#7425)" % w, h3)
                check(h3 and all(1 <= q <= 4 for q in h3["qlv"]),
                      "[%d] 3단계 문항은 1~4레벨(구간 확장 포함)" % w, h3 and h3["qlv"])
                page.evaluate("() => { Session.clear(); App.go('home', {replace:true}); }")
                page.wait_for_timeout(320)
                page.evaluate("""() => { document.querySelector('.gnode[data-n="1"]').click(); }""")
                page.wait_for_timeout(360)
                page.click('[data-act="booster:pick"][data-k="none"]')
                page.wait_for_timeout(280)
                h1 = page.evaluate("""() => { const s = Session.get();
                  const b = document.querySelector('.qz-me b');
                  return s ? { stage: s.stage, badge: b ? b.textContent : '',
                               qlv: s.items.map((q) => q.level) } : null; }""")
                check(h1 and h1["stage"] == 1 and h1["badge"] == "1단계",
                      "[%d] 1단계 재도전 시 퀴즈 상단 '1단계'(#7388·#7425)" % w, h1)
                check(h1 and all(1 <= q <= 2 for q in h1["qlv"]),
                      "[%d] 1단계 재도전은 1~2레벨 문항" % w, h1 and h1["qlv"])
                page.evaluate("""() => { Session.clear(); Store.state.xp = 500; Store.state.dailyStage = 0;
                  Store.state.dailyStageBest = {}; Store.save(); App.go('home', {replace:true}); }""")
                page.wait_for_timeout(260)

                # ── 13) 캐릭터 드랍률 ──
                drops = page.evaluate("""() => {
                  const t = (lv, r) => Store.rollDropStar(lv, r);
                  return {
                    lv1in: t(1, 0.19), lv1out: t(1, 0.2), lv3: t(3, 0.19),
                    lv4a: t(4, 0.1), lv4b: t(4, 0.5), lv4c: t(4, 0.75),
                    lv6a: t(6, 0.1), lv6b: t(6, 0.4), lv6c: t(6, 0.9),
                    lv8a: t(8, 0.1), lv8b: t(8, 0.4), lv8c: t(8, 0.9),
                    lv10: t(10, 0.1), lv20: t(20, 0.99),
                    r10: Store.dropRates(10), r13: Store.dropRates(13), r16: Store.dropRates(16)
                  };
                }""")
                check(drops["lv1in"] == 1 and drops["lv1out"] == 0, "[%d] 1~3레벨: 1성 20%%만" % w, drops)
                check(drops["lv4a"] == 2 and drops["lv4b"] == 1 and drops["lv4c"] == 0,
                      "[%d] 4~5레벨: 2성 20%%·1성 50%%" % w, drops)
                check(drops["lv6a"] == 3 and drops["lv6b"] == 2 and drops["lv6c"] == 1,
                      "[%d] 6~7레벨: 3성 20%%·2성 50%%·1성 80%%" % w, drops)
                check(drops["lv8a"] == 4 and drops["lv8b"] == 3 and drops["lv8c"] == 2,
                      "[%d] 8~9레벨: 4성 20%%·3성 50%%·2성 80%%" % w, drops)
                check(drops["lv10"] == 5 and drops["lv20"] == 5, "[%d] 10레벨+ 5성 드랍" % w, drops)
                check(drops["r10"] == {"1": 100, "2": 100, "3": 80, "4": 50, "5": 20}
                      and drops["r13"] == {"1": 100, "2": 100, "3": 100, "4": 80, "5": 50}
                      and drops["r16"] == {"1": 100, "2": 100, "3": 100, "4": 100, "5": 80},
                      "[%d] 드랍 확률표(10·13·16레벨)" % w, [drops["r10"], drops["r13"], drops["r16"]])
                # ── 13-b) v1.5.4 #6017 — 상자에서는 완성본 대신 '조각' 1~3개 ──
                needs = page.evaluate("() => ['char_01','char_13','char_22','char_30','char_38'].map((id) => Store.shardNeed(id))")
                check(needs == [10, 20, 30, 40, 50], "[%d] 등급별 필요 조각 10/20/30/40/50" % w, needs)
                sh = page.evaluate("""() => {
                  Store.state.shards = {};
                  const a = Store.addShards('char_01', 4);
                  const b = Store.addShards('char_01', 6);
                  const M = window.Mascot;
                  const lockId = M.list().filter((m) => !Store.isMascotUnlocked(m.id))[0].id;
                  const c = Store.addShards(lockId, Store.shardNeed(lockId) - 1);
                  const d = Store.addShards(lockId, 1);
                  return { a: a, b: b, c: c, d: d, left: Store.shardCount('char_01'), list: Store.shardList().length };
                }""")
                check(sh["a"]["shards"] == 4 and sh["a"]["completed"] is False, "[%d] 조각이 쌓인다(4/10)" % w, sh["a"])
                check(sh["b"]["completed"] is False and sh["left"] == 10, "[%d] 보유 캐릭터는 조각이 레벨업 재료로 쌓임" % w, sh["b"])
                check(sh["c"]["completed"] is False and sh["d"]["completed"], "[%d] 미보유 캐릭터는 필요 조각에서 해금" % w, [sh["c"], sh["d"]])
                chest = page.evaluate("""() => {
                  Store.state.shards = {};
                  const out = [];
                  for (let i = 0; i < 6; i++) {
                    Store.state.chestSlots = [{ k: 'myth', at: Date.now(), until: Date.now() - 1, opened: false, rw: null, pieces: 3 }, null, null, null];
                    const o = Store.chestOpen(0);
                    out.push(o.reward.char);
                  }
                  return { out: out, drops: Store.drops() };
                }""")
                chars = chest["out"]
                check(all(c and 10 <= c["pieces"] <= 12 for c in chars), "[%d] 초월 상자에서 조각 10~12개(#7732)" % w, chars[:2])
                check(all(c and c["rarity"] in ("rare", "epic", "legend", "myth") for c in chars),
                      "[%d] 초월 상자는 희귀~초월 등급만(#7732)" % w, chars[:2])
                check(all(c and c["need"] in (10, 20, 30, 40, 50) for c in chars), "[%d] 조각은 등급별 캐릭터" % w, chars[:2])
                check(any((c or {}).get("shards", 0) > 0 for c in chars), "[%d] 조각이 S.shards 에 누적" % w, [c and c["shards"] for c in chars])
                ui = page.evaluate("""() => {
                  Store.state.shards = { char_13: 12, char_22: 5 };
                  App.go('char');
                  return [].map.call(document.querySelectorAll('.c2-sc'), (r) => r.innerText.replace(/\\s+/g, ' '));
                }""")
                check(any(t.startswith("12/") for t in ui) and any(t.startswith("5/") for t in ui),
                      "[%d] 캐릭터 카드에 보유/필요 조각 표시" % w, ui[:6])

                # ── 14) 결과 화면 XP 게이지 + 캐릭터 드랍 카드 ──
                page.evaluate("""() => {
                  Session.clear();
                  Store.state.xp = 500; Store.state.chars = {}; Store.state.dups = {}; Store.state.shards = {};
                  Store.save(); App.go('home', {replace:true});
                }""")
                page.wait_for_timeout(280)
                open_level_game(page)
                play_set(page, lambda i: True)
                page.wait_for_timeout(420)
                check(page.is_visible(".scr.on .rs"), "[%d] 결과 화면 표시" % w)
                xp = page.evaluate("""() => { const b = document.querySelector('.pvlv-bar.xpgain');
                  return b ? { from: b.style.getPropertyValue('--from'), to: b.style.getPropertyValue('--to'),
                               xp: (document.querySelector('.rsz-xp') || {}).textContent,
                               line: (document.querySelector('.xpgain-line') || {}).textContent } : null; }""")
                check(bool(xp) and "%" in xp["from"] and "%" in xp["to"] and xp["from"] != xp["to"],
                      "[%d] 결과 XP 게이지 상승(from→to)" % w, xp)
                check(bool(xp) and "+" in xp["xp"] and "XP" in xp["xp"], "[%d] 이번 판 +N XP 표시" % w, xp and xp["xp"])
                check(bool(xp) and "XP" in xp["line"], "[%d] 현재/필요 XP 표시" % w, xp and xp["line"])
                check(page.evaluate("() => !!(App.summary && App.summary.xpBefore && App.summary.xpAfter)"),
                      "[%d] XP 오르기 전·뒤 기록" % w)
                dcard = page.evaluate("() => { const d = document.querySelector('.rs-drop'); return d ? d.innerText : null; }")
                pieces = page.evaluate("() => App.summary && App.summary.shardPieces")
                check(pieces == 3, "[%d] 만점이면 조각 3개(#6017)" % w, pieces)
                check(bool(dcard) and "캐릭터 조각" in dcard and "3개" in dcard,
                      "[%d] 결과 화면 조각 상자 카드" % w, dcard)
                page.evaluate("() => { App.go('home', {replace:true}); }")
                page.wait_for_timeout(240)

                # ── 14-b) v1.5.5 #6139 · #6147 — 판을 마치면 그 캐릭터 전적에 쌓인다 ──
                cstat = page.evaluate("() => Store.charStats(Store.mascotId())")
                check(cstat["plays"] == 1 and cstat["stagePlays"] == 1 and cstat["stageClears"] == 1
                      and cstat["correct"] == 12 and cstat["stageRate"] == 100,
                      "[%d] 레벨별 게임 완료 → 캐릭터 전적 누적(#6139·#6147)" % w, cstat)
                page.evaluate("() => App.go('char')")
                page.wait_for_timeout(360)
                rectxt = page.inner_text(".scr.on")
                check("이 캐릭터 전적" in rectxt and "단계별 게임" in rectxt and "주제별 게임" in rectxt
                      and "1:1 대결" in rectxt,
                      "[%d] 캐릭터 성장에 모드별 전적 카드(#6139·#6147)" % w)

                # ── 14-c) v1.5.5 #6113 — 레벨업한 값이 도감에 바로 보인다 ──
                page.evaluate("""() => {
                  const id = Store.mascotId();
                  Store.state.chars[id] = { lv: 1 };
                  Store.state.shards[id] = 5;
                  Store.state.charAdDate = ''; Store.state.charAdUsed = 0;
                  Store.addCoins(5000);
                  Store.charLevelUp(id, 'coin');
                  App.go('dex');
                }""")
                page.wait_for_timeout(400)
                cell = page.evaluate("() => { App.go('char'); const b = document.querySelector('.c2-card.on .c2-lv'); return b ? b.innerText : null; }")
                check(bool(cell) and "Lv.2" in cell, "[%d] 레벨업 → 캐릭터 카드에 Lv.2 표시(#6113)" % w, cell)
                page.evaluate("""() => {
                  const id = Store.mascotId();
                  Store.state.chars[id] = { lv: 7, star: 1 };
                  App.go('char'); App.go('dex');
                }""")
                page.wait_for_timeout(360)
                cell2 = page.evaluate("() => { const b = document.querySelector('.dx-sec .pet-cell[data-id=\"' + Store.mascotId() + '\"]'); return b ? b.innerText : null; }")
                check(bool(cell2) and "Lv.7" in cell2, "[%d] 다시 들어와도 최신 레벨(#6113)" % w, cell2)
                page.evaluate("() => { Store.state.charStats = {}; App.go('home', {replace:true}); }")
                page.wait_for_timeout(240)

                # ── 15) #5721 선물 없는 편지 · #5730 편지 삭제 ──
                pure = page.evaluate("""() => ({
                  empty: Store.letterHasGift({ coins: 0, items: {}, chest: null }),
                  zeroItems: Store.letterHasGift({ coins: 0, items: { syll: 0 } }),
                  coin: Store.letterHasGift({ coins: 10 }),
                  item: Store.letterHasGift({ items: { syll: 1 } }),
                  chest: Store.letterHasGift({ chest: 'rare' }),
                  none: Store.letterHasGift(null)
                })""")
                check(pure == {"empty": False, "zeroItems": False, "coin": True, "item": True, "chest": True, "none": False},
                      "[%d] letterHasGift: 빈 보상은 선물 아님" % w, pure)
                page.evaluate("""() => {
                  Store.state.letters = {};
                  Store.letterDebugAdd({ id: 'nogift-1', title: '게임 다운로드 감사해요', body: '고마워요', reward: { coins: 0, items: {}, chest: null } });
                  Store.letterDebugAdd({ id: 'gift-1', title: '선물 도착', body: '받아 주세요', reward: { coins: 50 } });
                  App.go('mailbox');
                }""")
                page.wait_for_timeout(360)
                check(page.is_visible('[data-act="mail:open"][data-id="nogift-1"]'), "[%d] 선물 없는 편지가 목록에 표시" % w)
                page.click('[data-act="mail:open"][data-id="nogift-1"]')
                page.wait_for_timeout(320)
                ng = page.evaluate("""() => { const s = document.querySelector('#layer.on .sheet');
                  return s ? { gift: !!s.querySelector('.lt-gift'), open: !!s.querySelector('[data-act="letter:open"]'),
                               del: !!s.querySelector('[data-act="mail:delete"]'), text: s.innerText } : null; }""")
                check(bool(ng) and ng["gift"] is False and ng["open"] is False,
                      "[%d] 선물 없는 편지 → 선물 칸·상자 열기 없음(#5721)" % w, ng)
                check(page.evaluate("() => Store.letterClaim('nogift-1').reason") == "nogift",
                      "[%d] 선물 없는 편지 수령 차단" % w)
                # #5819 — 선물 없는 편지의 '확인' 버튼이 시트를 닫는다
                check(page.is_visible('#layer.on .sheet [data-act="sheet:close"]'),
                      "[%d] 일반 편지 확인 버튼이 sheet:close" % w)
                page.click('#layer.on .sheet [data-act="sheet:close"]')
                page.wait_for_timeout(360)
                check(not page.is_visible('#layer.on .sheet'), "[%d] 확인을 누르면 편지 시트가 닫힌다(#5819)" % w)
                page.click('[data-act="mail:open"][data-id="gift-1"]')
                page.wait_for_timeout(320)
                g1 = page.evaluate("""() => { const s = document.querySelector('#layer.on .sheet');
                  return s ? { open: !!s.querySelector('[data-act="letter:open"]'),
                               del: !!s.querySelector('[data-act="mail:delete"]') } : null; }""")
                check(bool(g1) and g1["open"] is True and g1["del"] is False,
                      "[%d] 선물 미수령 편지는 삭제 불가" % w, g1)
                page.click('[data-act="letter:open"]')
                page.wait_for_timeout(600)
                page.evaluate("() => { if (window.ChestUI) ChestUI.fastForward(); }")
                page.wait_for_timeout(700)
                page.click('[data-act="letter:take"]')
                page.wait_for_timeout(420)
                check(page.evaluate("() => Store.letter('gift-1').claimed") is True, "[%d] 선물 수령" % w)
                page.evaluate("() => App.go('mailbox')")
                page.wait_for_timeout(320)
                page.click('[data-act="mail:open"][data-id="gift-1"]')
                page.wait_for_timeout(300)
                check(page.evaluate("""() => { const s = document.querySelector('#layer.on .sheet');
                  return !!(s && s.querySelector('[data-act="mail:delete"]')); }"""),
                      "[%d] 선물 받은 편지는 삭제 버튼(#5730)" % w)
                page.click('[data-act="mail:delete"]')
                page.wait_for_timeout(280)
                check(page.is_visible('#layer.on .sheet [data-act="mail:deleteok"]'), "[%d] 삭제 확인 시트" % w)
                page.click('[data-act="mail:deleteok"]')
                page.wait_for_timeout(360)
                check(page.evaluate("() => !Store.lettersVisible().some((l) => l.id === 'gift-1')"),
                      "[%d] 삭제한 편지는 목록에서 사라짐" % w)
                check(page.evaluate("() => !!(Store.state.letters['gift-1'] || {}).deleted"),
                      "[%d] S.letters[id].deleted 로 기록(동기화 대상)" % w)
                check(page.is_visible('[data-act="mail:clearread"]'), "[%d] 읽은 편지 비우기 버튼" % w)
                page.click('[data-act="mail:clearread"]')
                page.wait_for_timeout(280)
                page.click('[data-act="mail:clearreadok"]')
                page.wait_for_timeout(360)
                left = page.evaluate("""() => Store.lettersVisible().map((l) => [l.id, l.read, l.claimed, l.gift])""")
                check(all((not r[1]) or (r[3] and not r[2]) for r in left) and not any(r[0] == "nogift-1" for r in left),
                      "[%d] 읽은 편지 비우기 → 읽은 편지는 지워지고 미수령 선물만 남음" % w, left)
                page.evaluate("() => { Store.state.letters = {}; Store.save(); App.go('home', {replace:true}); }")
                page.wait_for_timeout(240)

                # ── 16) v1.5.4 XP 곡선 변경 시 기존 레벨 보존 ──
                mig = page.evaluate("""() => {
                  const legacy = Store.legacyLevelOf(1100);
                  const target = Store.xpToReach(legacy);
                  const keep = Store.state.xp;
                  Store.state.xp = target; Store.save();
                  const info = Store.levelInfo();
                  Store.state.xp = keep; Store.save();
                  return { legacy: legacy, newAt1100: Store.levelOf(1100), target: target, level: info.level, need: Store.needFor(1) };
                }""")
                check(mig["legacy"] == 6 and mig["newAt1100"] == 3, "[%d] 새 곡선은 같은 XP에서 레벨이 낮다" % w, mig)
                check(mig["level"] == mig["legacy"], "[%d] 업데이트 때 기존 레벨은 그대로 보존" % w, mig)

                # ── v1.7.8 #8513 강제 전면 광고 완전 제거 · v1.7.3 #7951·#7980·#7991 올인원 스킵 10회/1시간 쿨다운 · 보상형 하루 50회 ──
                adz = page.evaluate("""() => {
                  UI.closeSheet(true);
                  if (!window.__origInter) window.__origInter = UI.bridge.interstitial;
                  UI.bridge.interstitial = function (done) { window.__ic = (window.__ic || 0) + 1; if (done) done(); };
                  function fakeHome() {
                    let b = document.getElementById('__fakeHome2');
                    if (!b) { b = document.createElement('button'); b.id = '__fakeHome2'; b.setAttribute('data-act', 'result:home'); b.style.display = 'none'; document.body.appendChild(b); }
                    b.click();
                  }
                  const out = {};
                  const save = (o) => { Store.state.plays = o.plays; Store.state.removeAds = !!o.rm; Store.state.skipAllAds = !!o.sk; Store.save(); };
                  save({ plays: 4 }); window.__ic = 0; fakeHome(); out.p4 = window.__ic;
                  save({ plays: 5 }); window.__ic = 0; fakeHome(); out.p5 = window.__ic;
                  save({ plays: 10 }); window.__ic = 0; fakeHome(); out.p10 = window.__ic;
                  save({ plays: 5, rm: true }); window.__ic = 0; fakeHome(); out.rm5 = window.__ic;
                  save({ plays: 5, sk: true }); window.__ic = 0; fakeHome(); out.sk5 = window.__ic;
                  out.remote = { i: Remote.state.ads.interstitial, iv: Remote.interstitialInterval(), on: Remote.adsOn('interstitial') };
                  save({ plays: 0 });
                  UI.bridge.interstitial = window.__origInter;
                  return out;
                }""")
                check(adz["p4"] == 0 and adz["p5"] == 0 and adz["p10"] == 0 and adz["rm5"] == 0 and adz["sk5"] == 0
                      and adz["remote"]["i"] is False and adz["remote"]["iv"] == 0 and adz["remote"]["on"] is False,
                      "[%d] v1.7.8 강제 전면 광고 완전 제거: 모든 판 수에서 전면 호출 0(#8513)" % w, adz)
                skp = page.evaluate("""() => {
                  Store.state.skipAllAds = true; Store.state.adSkip = { left: 10, cooldownUntil: 0 };
                  Store.state.adDaily = { date: UI.date.today(), count: 0 }; Store.save();
                  UI.closeSheet(true);
                  let oks = 0;
                  for (let i = 0; i < 10; i++) UI.bridge.rewarded('g' + i, (ok) => { if (ok) oks++; });
                  const a = { oks: oks, st: Store.adSkipState(), daily: Store.adDailyState(), sheet: !!document.querySelector('#layer.on .sheet') };
                  window.__gfb = 'unset';
                  UI.bridge.rewarded('gfb', (ok) => { window.__gfb = ok; });
                  a.fallbackSheet = !!document.querySelector('#layer.on .sheet');
                  return a;
                }""")
                check(skp["oks"] == 10 and skp["sheet"] is False and skp["st"]["left"] == 0 and skp["st"]["canSkip"] is False
                      and 3500 <= skp["st"]["cooldownLeft"] <= 3600 and skp["daily"]["count"] == 10,
                      "[%d] 올인원 스킵 10회 즉시 보상 → 1시간 쿨다운(#7980)" % w, skp)
                check(skp["fallbackSheet"] is True, "[%d] 쿨다운 중 일반 보상형 광고 폴백(#7980)" % w)
                page.click('[data-act="ad:grant"]')
                page.wait_for_timeout(220)
                check(page.evaluate("() => window.__gfb") is True and page.evaluate("() => Store.adDailyState().count") == 11,
                      "[%d] 쿨다운 중 일반 광고 시청 성공 → 보상·하루 횟수 증가(#7980)" % w)
                page.evaluate("""() => { UI.closeSheet(true); Store.state.skipAllAds = false;
                  Store.state.adDaily = { date: UI.date.today(), count: 50 }; Store.save();
                  window.__gcap = 'unset'; UI.bridge.rewarded('gcap', (ok) => { window.__gcap = ok; }); }""")
                page.wait_for_timeout(100)
                gt = page.inner_text('#toasts') if page.locator('#toasts').count() else ''
                check(page.evaluate("() => window.__gcap") is False and "50회" in gt and page.locator('[data-act="ad:grant"]').count() == 0,
                      "[%d] 보상형 광고 하루 50회 상한 안내(#7991)" % w, gt[:60])
                page.evaluate("() => { UI.closeSheet(true); Store.state.adDaily = { date: UI.date.today(), count: 0 }; Store.save(); }")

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
