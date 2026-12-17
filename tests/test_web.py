#!/usr/bin/env python3
"""tests/test_web.py — 웹 게임 전 흐름 자동 검증 (헤드리스 Chromium)

    python3 tests/test_web.py            # 검증만
    python3 tests/test_web.py --shots    # + tests/shots/*.png 캡처

검증 범위 (v1.4.0 담백한 파스텔)
  · 구글 로그인 화면 → 둘러보기 → 홈
  · 홈: Lv·XP·연속 출석 HUD, 스테이지 길, 주제별 게임시작 라벨+주제 칩, 오늘의 10문제 진행 바, 1:1 대결 버튼, 보조 3버튼
  · 초성 풀이: 음절 타일 → 자동 채점 → 채점 시트(정답·XP) → 다음 문제
  · 4지선다: 보기 선택 즉시 채점 (세트 5·9번 칸)
  · 결과: 별점·큰 숫자·3열 요약(정답률·최장 콤보·새 단어)·틀린 문제 → 한판 더
  · 단어 도감: 맞힌 단어 모임·주제 필터·카드 펼치기
  · 1:1 대결: 5초 고스트 매칭 → 5문제 → 승/패/무·레이팅
  · 레벨·난이도: XP·레벨업, 레벨 구간에 맞는 문항 출제
  · PvP 혼잡 안내: 관리자 문구(config/app.pvp) 그대로 표시
  · 인트로: 강제 업데이트 → 선택 업데이트 → 공지 팝업 순서
  · 설정·주제별·오답노트·등급·지난 문제·점검 모드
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
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, "http://127.0.0.1:%d/index.html" % httpd.server_address[1]


def state(page):
    return page.evaluate("""() => {
      const s = Session.get();
      if (!s) return null;
      return {id:s.q.id, mode:s.q.answerMode, answer:s.q.answer, choices:s.q.choices,
              chips:s.q.chips, len:s.q.answerLength, i:s.i, graded:s.graded, kind:s.kind,
              tiles:s.tiles.slice(), freeHint:s.freeHint, diff:s.q.difficulty,
              modes:s.items.map(q => q.answerMode)};
    }""")


def pstate(page):
    return page.evaluate("""() => {
      const s = Pvp.state;
      if (!s) return null;
      return {phase:s.phase, i:s.i, score:s.score, oppScore:s.oppScore, done:s.done,
              graded:s.graded, ghost:s.ghost, result:s.result, mode:s.q ? s.q.answerMode : null,
              answer:s.q ? s.q.answer : null, chips:s.q ? s.q.chips : null,
              tiles:s.tiles.slice(), used:s.chipUsed.slice(), left:s.left};
    }""")


def chip_clicks(s, correct=True, used=None, tiles=None):
    used = list(used or [False] * len(s["chips"]))
    tiles = tiles or [""] * len(s["answer"])
    picks = []
    for pos, ch in enumerate(s["answer"]):
        if tiles[pos]:
            continue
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
    return page.evaluate("() => Array.from(document.querySelectorAll('.tray .tile')).map(b => b.classList.contains('used'))")


def play_current(page, correct=True):
    s = state(page)
    if s["mode"] == "choseong":
        tiles = page.evaluate("() => (Session.get() || {tiles:[]}).tiles")
        for k in chip_clicks(s, correct, chip_used(page), tiles):
            page.click('[data-act="q:chip"][data-i="%d"]' % k)
            page.wait_for_timeout(15)
    else:
        target = s["answer"] if correct else next(c for c in s["choices"] if c != s["answer"])
        page.click('[data-act="q:opt"][data-v="%s"]' % target)
    page.wait_for_timeout(560)


def advance(page):
    if page.is_visible(".sheet"):
        page.click("#layer [data-act='q:next']")
        page.wait_for_timeout(320)


def finish_set(page, correct_flagger=None, limit=60):
    for _ in range(limit):
        if page.is_visible(".scr.on .rs"):
            return True
        if page.is_visible(".sheet"):
            advance(page)
            continue
        if not page.is_visible(".tray .tile") and not page.is_visible(".opt"):
            page.wait_for_timeout(150)
            if page.is_visible(".scr.on .rs"):
                return True
            continue
        idx = state(page)["i"] if state(page) else 0
        play_current(page, correct=(True if correct_flagger is None else correct_flagger(idx)))
    return page.is_visible(".scr.on .rs")


def pvp_play(page, limit=30):
    for _ in range(limit):
        ps = pstate(page)
        if not ps:
            return False
        if ps["phase"] == "result":
            return True
        if ps["phase"] == "waiting":
            page.wait_for_timeout(400)
            continue
        if ps["graded"]:
            page.click('[data-act="pvp:next"]')
            page.wait_for_timeout(350)
            continue
        if ps["mode"] == "choseong":
            used = ps["used"]
            for pos, ch in enumerate(ps["answer"]):
                if ps["tiles"][pos]:
                    continue
                k = next((i for i, c in enumerate(ps["chips"]) if c == ch and not used[i]), None)
                if k is None:
                    break
                used[k] = True
                page.click('[data-act="pvp:chip"][data-i="%d"]' % k)
                page.wait_for_timeout(20)
        else:
            page.click('[data-act="pvp:opt"][data-v="%s"]' % ps["answer"])
        page.wait_for_timeout(600)
    return pstate(page)["phase"] == "result"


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
            page.add_init_script("""
              // 새로고침으로 WebAuth가 다시 생성될 때도 실서비스 쓰기를 차단한다.
              document.addEventListener('DOMContentLoaded', () => {
                if (!window.WebAuth) return;
                WebAuth.refreshLetters = cb => { if (cb) cb(null); return true; };
                WebAuth.startPresence = WebAuth.trackFirstInstall = () => false;
              });
              window.splashWidths = [];
              requestAnimationFrame(function sample() {
                const bar = document.querySelector('.splash .ld .bar i');
                if (bar) splashWidths.push(bar.offsetWidth / bar.parentNode.offsetWidth);
                if (bar || !splashWidths.length) requestAnimationFrame(sample);
              });
            """)
            page.goto(url, wait_until="domcontentloaded")
            page.wait_for_timeout(300)
            print("\n[Q01] 스플래시 → 구글 로그인")
            check(page.is_visible(".splash"), "스플래시가 보인다")
            check(page.locator(".logo .lt").count() == 2, "ㅊ·ㅅ 두 타일 로고")
            if SHOT:
                SHOTS.mkdir(parents=True, exist_ok=True)
                page.screenshot(path=str(SHOTS / "v14-01-splash.png"))
            page.wait_for_timeout(1400)
            widths = page.evaluate("splashWidths")
            check(any(0 < x < 1 for x in widths) and widths[-1] == 1,
                  "인트로 진행 바가 중간 단계를 거쳐 100%까지 채워진다")
            check(page.is_visible(".lg"), "로그인 화면이 뜬다")
            check(page.locator('[data-act="auth:google"]').count() == 1, "Google로 시작하기 버튼")
            check(page.is_visible('[data-act="auth:guest"]'), "둘러보기 링크")
            if SHOT:
                page.screenshot(path=str(SHOTS / "v14-02-login.png"))
            page.click('[data-act="auth:guest"]')
            page.wait_for_timeout(400)

            print("\n[Q02] 홈")
            check(page.is_visible(".gscr"), "홈이 그려진다")
            txt = page.inner_text(".scr.on")
            check("Lv.1" in txt, "상단 HUD 레벨", txt[:60])
            check("XP" in page.inner_text(".gxpwrap"), "XP 줄")
            # v1.7.8 #8595 — 상단 출석(불꽃 N일) 삭제 → 코인 칩 바로 옆 상점 버튼
            hud = page.evaluate("""() => {
              const shop = document.querySelector('.ghud .gshop');
              const purse = document.querySelector('.ghud .gpurse');
              return { streak: !!document.querySelector('.gstreak'), flame: !!document.querySelector('.ghud .gflame'),
                       shop: !!shop, act: shop ? (shop.dataset.act || '') : '',
                       txt: shop ? shop.innerText.replace(/\s+/g, '') : '',
                       label: shop ? (shop.getAttribute('aria-label') || '') : '',
                       h: shop ? Math.round(shop.getBoundingClientRect().height) : 0,
                       nearPurse: (shop && purse) ? Math.round(purse.getBoundingClientRect().left - shop.getBoundingClientRect().right) : 999 };
            }""")
            check(hud["streak"] is False and hud["flame"] is False and hud["shop"] is True
                  and hud["act"] == "shop:open" and hud["txt"] == "상점" and hud["label"] == "상점"
                  and hud["h"] >= 40 and 0 <= hud["nearPurse"] <= 12,
                  "v1.7.8 상단 HUD: 출석(불꽃) 삭제 → 코인 칩 옆 상점 버튼(#8595)", hud)
            # v1.7.7 #8398·#8433 — 아래 3칸 타일(단어 도감·오답노트·내 등급)을 없애고 왼쪽 퀵메뉴 8종에 합친다
            check(page.locator(".gtiles").count() == 0 and page.locator(".gtile").count() == 0,
                  "홈 아래 3칸 타일 제거(#8433)", page.locator(".gtile").count())
            quick = page.evaluate("""() => {
              const box = document.querySelector('.gquick');
              if (!box) return null;
              const b = box.getBoundingClientRect();
              return { acts: [].map.call(box.querySelectorAll('.gqbtn'), (e) => e.dataset.act),
                       labels: [].map.call(box.querySelectorAll('.gqbtn'), (e) => e.innerText.replace(/\s+/g, '')),
                       left: Math.round(b.left), right: Math.round(b.right), width: Math.round(b.width),
                       tops: [].map.call(box.querySelectorAll('.gqbtn'), (e) => Math.round(e.getBoundingClientRect().top)),
                       hei: [].map.call(box.querySelectorAll('.gqbtn'), (e) => Math.round(e.getBoundingClientRect().height)),
                       lefts: [].map.call(box.querySelectorAll('.gqbtn'), (e) => Math.round(e.getBoundingClientRect().left)),
                       wid: [].map.call(box.querySelectorAll('.gqbtn'), (e) => Math.round(e.getBoundingClientRect().width)),
                       fs: [].map.call(box.querySelectorAll('.gqlbl'), (e) => parseFloat(getComputedStyle(e).fontSize)),
                       clip: [].map.call(box.querySelectorAll('.gqlbl'), (e) => e.scrollWidth - e.clientWidth) };
            }""")
            check(bool(quick) and quick["acts"] == ["nav:mailbox", "nav:bag", "att:open", "nav:wrong", "nav:wordbook", "nav:rank", "nav:dex"],
                  "v1.7.8 왼쪽 위 퀵아이콘 7종(편지함·가방·출석보상·오답노트·단어 도감·내 등급·캐릭터 · 상점 제외)(#8595)", quick)
            check(bool(quick) and quick["labels"] == ["편지함1", "가방", "출석보상1", "오답노트0", "단어도감0", "내등급새싹", "캐릭터"],
                  "v1.7.8 퀵메뉴 7종 라벨·배지(오답 수·단어 수·등급 유지)", quick and quick["labels"])
            check(bool(quick) and quick["left"] == 12, "퀵아이콘 왼쪽 여백 12px(#6067)", quick and quick["left"])
            # v1.6.0 #6667 — 박종철 님 "색상이나 디자인은 예전 그대로", "버튼 마다 간격을 더 크게".
            # v1.5.9 의 컬러 6종·진한 라벨 바를 걷어내고 v1.5.8 의 파스텔 크림 카드를 되돌린다.
            # v1.6.1 #6706 — 박종철 님 "가로 사이즈 줄이고 세로를 늘려줘".
            # 디자인은 그대로 두고 58×40 → 48×45(가로 -10·세로 +5), 간격 10 → 8px, top 30 → 24px.
            check(bool(quick) and len(set(quick["lefts"])) == 1 and len(set(quick["tops"])) == 7 and len(set(quick["hei"])) == 1,
                  "퀵메뉴 왼쪽 세로 1줄(1열×7줄)(#6627·#8433·#8595)", quick and (quick["lefts"], quick["tops"]))
            check(bool(quick) and all(46 <= w <= 50 for w in quick["wid"]) and all(44 <= h <= 46 for h in quick["hei"]),
                  "퀵메뉴 48×45 세로형 카드(#6706)", quick and (quick["wid"], quick["hei"]))
            qface = page.evaluate("""() => [].map.call(document.querySelectorAll('.gqbtn'), (e) => {
              const cs = getComputedStyle(e);
              const ic = e.querySelector('.gqic').getBoundingClientRect();
              const svg = e.querySelector('.gqic svg');
              const lb = e.querySelector('.gqlbl');
              const ls = getComputedStyle(lb);
              const bb = e.getBoundingClientRect(), lr = lb.getBoundingClientRect();
              return { bg: cs.backgroundImage.slice(0, 60), border: cs.borderTopWidth + ' ' + cs.borderTopColor,
                       icon: svg ? Math.round(svg.getBoundingClientRect().width) : 0,
                       iconTop: Math.round(ic.top - bb.top),
                       lbBg: ls.backgroundColor, lbColor: ls.color,
                       lbTop: Math.round(lr.top - bb.top), lbBot: Math.round(bb.bottom - lr.bottom),
                       lbOver: Math.round(lr.width - bb.width),
                       fs: parseFloat(ls.fontSize), clip: lb.scrollWidth - lb.clientWidth };
            })""")
            check(bool(qface) and all(x["bg"].startswith("linear-gradient(rgb(255, 253, 248)") for x in qface)
                  and all(x["border"] == "2px rgb(224, 200, 168)" for x in qface),
                  "퀵메뉴 7개 모두 같은 파스텔 크림 카드 + 얇은 테두리(#6667)", qface and [x["bg"][:34] for x in qface])
            check(bool(qface) and all(15 <= x["icon"] <= 18 for x in qface) and all(x["iconTop"] <= 10 for x in qface),
                  "퀵메뉴 아이콘 15~18px·카드 위쪽(#6667)", qface and [(x["icon"], x["iconTop"]) for x in qface])
            check(bool(qface) and all(x["lbBg"] == "rgba(0, 0, 0, 0)" for x in qface)
                  and all(x["lbColor"] == "rgb(122, 90, 37)" for x in qface),
                  "퀵메뉴 글씨는 라벨 바 없이 짙은 브라운(#6667)", qface and [(x["lbBg"], x["lbColor"]) for x in qface])
            check(bool(qface) and all(x["lbTop"] >= 0 and x["lbBot"] >= 1 and x["lbOver"] <= 0 for x in qface),
                  "퀵메뉴 글씨가 카드 안에 들어감(#6667)", qface and [(x["lbTop"], x["lbBot"], x["lbOver"]) for x in qface])
            # v1.6.1 #6706 — 가로가 48px 로 좁아져도 '출석보상'·'퀴즈패스' 4글자가 한 줄로 다 들어간다(자간 -.7px)
            # v1.6.2 #6796 — 박종철 님 "왼쪽 상단 글씨만 더 키워줘": 라벨 10 → 12px(11.5 이상)·자간 -.07em.
            # 버튼 48×45·간격 8px·디자인은 v1.6.1 그대로
            check(bool(qface) and all(x["fs"] >= 11.5 for x in qface) and all(x["clip"] <= 0 for x in qface)
                  and all(x["lbOver"] <= 0 for x in qface),
                  "퀵메뉴 글씨 12px(11.5 이상)·잘림 없음(#6796)", qface and [(x["fs"], x["clip"], x["lbOver"]) for x in qface])
            lbl12 = page.evaluate("""() => {
              return [].map.call(document.querySelectorAll('.gqlbl'), (e) => ({
                t: e.textContent.replace(/\s+/g, ''), fs: parseFloat(getComputedStyle(e).fontSize),
                w: Math.round(e.getBoundingClientRect().width * 10) / 10,
                one: getComputedStyle(e).whiteSpace === 'nowrap' && e.scrollWidth <= e.clientWidth + 0.5,
                ls: getComputedStyle(e).letterSpacing }));
            }""")
            check(bool(lbl12) and len(lbl12) == 7 and all(x["fs"] == 12 for x in lbl12) and all(x["one"] for x in lbl12),
                  "퀵메뉴 7개 라벨 모두 12px·한 줄(#6796·#8451·#8595)", lbl12 and [(x["t"], x["fs"], x["w"]) for x in lbl12])
            check(bool(lbl12) and max(x["w"] for x in lbl12) <= 44,
                  "48px 카드 안쪽(42px)에 4글자 라벨이 들어감(#6796)", lbl12 and max(x["w"] for x in lbl12))
            gapsq = page.evaluate("""() => {
              const btns = [].map.call(document.querySelectorAll('.gqbtn'), (e) => e.getBoundingClientRect());
              const tops = Array.from(new Set(btns.map((r) => Math.round(r.top)))).sort((a, b) => a - b);
              if (tops.length < 2) return null;
              const h = Math.round(btns[0].height);
              return Math.round(tops[1] - (tops[0] + h));
            }""")
            check(gapsq is not None and 0 <= gapsq <= 8, "퀵메뉴 세로 간격 최소(0~8px) — 48×45 크기 유지(#8451)", gapsq)
            qspace = page.evaluate("""() => {
              const q = document.querySelector('.gquick').getBoundingClientRect();
              const lv = document.querySelector('.glvl').getBoundingClientRect();
              const ch = document.querySelector('.gchestzone').getBoundingClientRect();
              const node = document.querySelector('.gnode.now').getBoundingClientRect();
              return { lvl: Math.round(q.top - lv.bottom), chest: Math.round(ch.top - q.bottom),
                       node: Math.round(node.left - q.right), h: Math.round(q.height),
                       mapTop: Math.round(document.querySelector('.gmapwrap').getBoundingClientRect().top) };
            }""")
            # v1.5.9 #6627 · v1.6.0 #6667 · v1.6.1 #6706 — .gquick top 24px 로 프로필 Lv 배지와의 간격 67px 유지
            # v1.6.4 #7086 — 맨 아래에 '오늘 결과 보기' 자리(52px)를 여백으로 남기면서 남은 공간이
            #   구역 사이로 나뉘어, 높은 화면(915)의 Lv 배지–퀵메뉴 간격은 52px(겹침 없음)
            check(qspace["lvl"] >= 12 and qspace["chest"] >= 4 and qspace["node"] >= 8,
                  "퀵메뉴 7줄이 Lv 배지(이격 %dpx)·보물상자·지도 노드와 겹치지 않음(#6706·#8581·#8595)" % qspace["lvl"], qspace)
            budge = page.evaluate("""() => {
              return [].map.call(document.querySelectorAll('.gqbadge'), (e) => {
                const bb = e.getBoundingClientRect(), btn = e.closest('.gqbtn').getBoundingClientRect();
                const cs = getComputedStyle(e);
                const m = (cs.backgroundColor.match(/\\d+/g) || []).slice(0, 3).map(Number);
                return { out: Math.round(bb.right - btn.right), up: Math.round(btn.top - bb.top), rgb: m,
                         r: Math.round(bb.width), h: Math.round(bb.height) };
              });
            }""")
            check(bool(budge) and all(b["out"] >= 2 and b["up"] >= 2 for b in budge),
                  "퀵메뉴 배지는 오른쪽 위 모서리 바깥(#6616)", budge)
            check(bool(budge) and all((b["rgb"][0] >= 200 and 140 <= b["rgb"][1] <= 190 and b["rgb"][2] <= 175)
                                       or (b["rgb"][0] >= 200 and b["rgb"][1] < 140 and b["rgb"][2] < 130) for b in budge),
                  "퀵메뉴 배지 색(보통 파스텔 살구 / 받을 보상 강조)", budge and [b["rgb"] for b in budge])
            stack = page.evaluate("""() => {
              const p = document.querySelector('.gplay').getBoundingClientRect();
              const d = document.querySelector('.gduo').getBoundingClientRect();
              return { gap: Math.round(d.top - p.bottom) };
            }""")
            check(stack["gap"] >= 12, "게임 시작 버튼 아래 간격 충분(#6067 — 3D 립 5px 포함)", stack)
            nogap = page.evaluate("""() => {
              const g = document.querySelector('.gscroll');
              const d = document.querySelector('.gduo').getBoundingClientRect();
              return { tiles: document.querySelectorAll('.gtiles .gtile').length,
                       gap: Math.round(g.getBoundingClientRect().bottom - d.bottom) };
            }""")
            check(nogap["tiles"] == 0 and nogap["gap"] >= 45,
                  "홈 아래 3칸 타일 제거 후 맨 아래 여백 %spx(#8433)" % nogap["gap"], nogap)
            check(page.locator(".gsign").count() == 0, "상단 CHAPTER 팻말 삭제(#5914)")
            check(page.locator(".gnode").count() >= 2, "스테이지 길 노드", page.locator(".gnode").count())
            check(page.is_visible(".ghero .gheropet"), "캐릭터가 발판 위에 타고 있다")
            check("오늘의 12문제" in txt and "게임 시작" in txt, "오늘의 12문제 · 게임 시작")
            check(page.is_visible('[data-act="nav:modes"]'), "게임 시작 → 모드 선택 버튼")
            check(page.locator(".gtopics").count() == 0, "홈에 주제 칩 줄 없음(v1.5.3)")
            check(page.locator(".gvs").count() == 0, "홈에 1:1 VS 배너 없음(v1.5.3)")
            check(page.locator(".gfoot").count() == 0, "홈에 지난 문제 줄 없음(v1.5.3)")
            # v1.5.4 #5896 — 홈 3칸(오늘 결과·전체 랭킹·지난 문제)이 같은 높이로 나란히
            trio = page.evaluate("""() => {
              const els = ['.gresrow', '.grankrow', '.gpastrow'].map((s) => document.querySelector(s));
              if (els.some((e) => !e)) return null;
              const r = els.map((e) => e.getBoundingClientRect());
              return { tops: r.map((x) => Math.round(x.top)), heights: r.map((x) => Math.round(x.height)),
                       archive: !!document.querySelector('.gpastrow[data-act="archive:sheet"]'),
                       today: !!document.querySelector('.gresrow[data-act="results:sheet"]'),
                       label: els[2].innerText, first: els[0].innerText };
            }""")
            check(bool(trio) and len(set(trio["tops"])) == 1 and len(set(trio["heights"])) == 1,
                  "홈 3칸 같은 높이·같은 줄(#5896)", trio)
            check(bool(trio) and trio["archive"] and "지난 문제" in trio["label"],
                  "홈에 지난 문제 버튼(#5887)", trio and trio["label"])
            # v1.6.4 #7086 — 긴 '오늘 결과 보기' 줄과 '1:1 대결 패스' 칸을 없애고 첫 칸이 '오늘 결과'
            home7086 = page.evaluate("""() => {
              const g = document.querySelector('.gscroll');
              const duo = document.querySelector('.gduo').getBoundingClientRect();
              const res = document.querySelector('.gresrow');
              return { wide: document.querySelectorAll('.gtodayres').length,
                       passTile: document.querySelectorAll('.gduo [data-act="pass:pvpopen"]').length,
                       tiles: document.querySelectorAll('.gtiles .gtile').length,
                       label: res ? res.innerText.replace(/\\s+/g, ' ').trim() : '',
                       bottomPad: Math.round(g.getBoundingClientRect().bottom - duo.bottom) };
            }""")
            check(home7086["wide"] == 0 and home7086["passTile"] == 0 and home7086["tiles"] == 0
                  and "지난 결과" in home7086["label"],
                  "긴 '오늘 결과 보기' 줄·1:1 대결 패스 칸·하단 타일 삭제, 첫 칸이 '지난 결과'(#7086·#8433·v1.8.7)", home7086)
            check(home7086["bottomPad"] >= 45,
                  "맨 아래 여백 %spx — 하단 배너와 붙지 않음(#7086)" % home7086["bottomPad"], home7086)
            page.click('.gstats .gst.pp')
            page.wait_for_timeout(360)
            check(page.is_visible('[data-act="pass:tab"][data-v="normal"]') and page.is_visible('.passtab.on[data-v="normal"]'),
                  "홈 패스 P 버튼 → 퀴즈 패스 일반 탭(#8393)")
            page.click('.passtab[data-v="pvp"]')
            page.wait_for_timeout(220)
            check(page.is_visible('[data-act="pass:tab"][data-v="pvp"]') and page.is_visible('.passtab.on[data-v="pvp"]'),
                  "1:1 대결 패스는 퀴즈패스 화면에서 그대로 열린다(#7086)")
            page.evaluate("() => App.go('home', {replace:true})")
            page.wait_for_timeout(280)
            # v1.5.6 #6249 — 3칸의 정렬·패딩·글씨를 같게, 진행 막대도 같은 자리(지난 문제는 빈 트랙)
            trio2 = page.evaluate("""() => ['.gresrow', '.grankrow', '.gpastrow'].map((s) => {
              const e = document.querySelector(s);
              const b = e.querySelector('.gdual b'), m = e.querySelector('.gdual em'), bar = e.querySelector('.gprbar');
              const i = bar.querySelector('i');
              const br = bar.getBoundingClientRect();
              return { align: getComputedStyle(e).textAlign, bAlign: getComputedStyle(b).textAlign,
                       bFs: parseFloat(getComputedStyle(b).fontSize), mFs: parseFloat(getComputedStyle(m).fontSize),
                       pad: getComputedStyle(e).padding, bClip: b.scrollWidth - b.clientWidth, mClip: m.scrollWidth - m.clientWidth,
                       barTop: Math.round(br.top), barH: Math.round(br.height),
                       fill: i ? i.style.width : null };
            })""")
            check(all(x["align"] == "center" and x["bAlign"] == "center" for x in trio2),
                  "홈 3칸 글씨 가운데 정렬 통일(#6249)", trio2)
            check(len(set(x["bFs"] for x in trio2)) == 1 and len(set(x["mFs"] for x in trio2)) == 1
                  and len(set(x["pad"] for x in trio2)) == 1,
                  "홈 3칸 글씨 크기·패딩 통일(#6249)", trio2)
            check(all(x["bClip"] <= 0 and x["mClip"] <= 0 for x in trio2),
                  "홈 3칸 글씨 잘림·줄바꿈 어색함 없음(#6249)", trio2)
            check(len(set(x["barTop"] for x in trio2)) == 1 and len(set(x["barH"] for x in trio2)) == 1,
                  "홈 3칸 진행 막대 같은 자리·같은 높이(#6249)", trio2)
            check(trio2[2]["fill"] is None and all(x["fill"] != "100%" for x in trio2),
                  "지난 문제의 의미 없는 꽉 찬 막대 제거(#6249)", trio2)
            check(page.locator(".gchestrow .g-slot").count() == 4, "보물상자 4칸", page.locator(".gchestrow .g-slot").count())
            check(page.locator(".tabbar").count() == 0, "하단 탭바 없음")
            sc = page.evaluate("""() => { const g = document.querySelector('.gscroll'); return g ? [g.scrollHeight, g.clientHeight] : [0, 0]; }""")
            check(sc[0] <= sc[1], "홈 세로 스크롤 없음", sc)
            if SHOT:
                page.screenshot(path=str(SHOTS / "v14-03-home.png"))

            # v1.5.6 #6262 — 지도 노드를 누르면 역사 같은 특정 주제가 아니라 레벨별 게임(5주제 고르게)
            print("\n[Q02-c] 홈 지도 노드 → 레벨별 게임 (#6262)")
            page.click('.gnode.now', force=True)
            page.wait_for_timeout(450)
            page.click('[data-act="booster:pick"][data-k="none"]')
            page.wait_for_timeout(280)
            nodeS = page.evaluate("""() => {
              const s = Session.get();
              if (!s) return null;
              const cnt = {};
              s.items.forEach((q) => { cnt[q.category] = (cnt[q.category] || 0) + 1; });
              return { kind: s.kind, n: s.items.length, cnt: cnt };
            }""")
            check(bool(nodeS) and nodeS["kind"] == "daily", "지도 노드를 누르면 레벨별 게임이 시작(#6262)", nodeS)
            check(bool(nodeS) and nodeS["n"] == 12 and len(nodeS["cnt"]) == 12
                  and all(v == 1 for v in nodeS["cnt"].values()),
                  "단계별 게임은 12주제 1문제씩(#7459)", nodeS and nodeS["cnt"])
            page.evaluate("() => { Session.clear(); App.go('home', { replace: true }); }")
            page.wait_for_timeout(300)

            print("\n[Q02-b] 게임 모드 선택 (v1.5.3)")
            page.click('[data-act="nav:modes"]')
            page.wait_for_timeout(320)
            check(page.is_visible(".mscr"), "게임 모드 화면")
            check(page.locator(".modecard").count() == 6, "모드 카드 6개(3패널 + 1:1 3종)", page.locator(".modecard").count())
            check(page.is_visible('[data-act="daily:start"]'), "① 레벨별 게임")
            # #5986 — 세 영역(① 레벨별 · ② 주제별 · ③ 1:1 대결)이 각각 다른 카드로 구분
            secs = page.evaluate("""() => ['.mlevel', '.mtopic', '.mpvp'].map((s) => {
              const e = document.querySelector(s); if (!e) return null;
              const cs = getComputedStyle(e); const b = e.getBoundingClientRect();
              return { bg: cs.backgroundColor + '|' + cs.borderTopColor, h: Math.round(b.top) };
            })""")
            check(all(secs) and len(set(x["bg"] for x in secs)) == 3 and secs[0]["h"] < secs[1]["h"] < secs[2]["h"],
                  "①②③ 세 영역이 서로 다른 카드로 구분(#5986)", secs)
            check(page.locator(".mt-chips .mchip").count() == 12, "② 주제별 게임 주제 12개", page.locator(".mt-chips .mchip").count())
            # v1.6.2 #6815 — 부제목은 헤더 바로 아래(14~18px), ①②③ 카드는 남은 공간 세로 가운데, 간격 28px
            gm = page.evaluate("""() => {
              const head = document.querySelector('.mhead').getBoundingClientRect();
              const lead = document.querySelector('.mlead').getBoundingClientRect();
              const main = document.querySelector('.mmain').getBoundingClientRect();
              const secs = [].map.call(document.querySelectorAll('.mscroll .mmain > .modecard'), (e) => e.getBoundingClientRect());
              const gaps = [];
              for (let i = 1; i < secs.length; i++) gaps.push(Math.round(secs[i].top - secs[i - 1].bottom));
              return { leadTop: Math.round(lead.top - head.bottom), inMain: !!document.querySelector('.mmain .mlead') ? 1 : 0,
                       gaps: gaps, above: Math.round(secs[0].top - main.top), below: Math.round(main.bottom - secs[secs.length - 1].bottom),
                       firstTop: Math.round(secs[0].top - head.bottom) };
            }""")
            check(gm["inMain"] == 0 and 12 <= gm["leadTop"] <= 22,
                  "'어떤 게임으로 시작할까요?' 를 헤더 바로 아래로 올림(#6815)", gm)
            check(len(gm["gaps"]) == 2 and all(26 <= g <= 32 for g in gm["gaps"]), "게임 모드 카드 간격 28px(#6815)", gm["gaps"])
            check(abs(gm["above"] - gm["below"]) <= 10 and gm["firstTop"] >= 60,
                  "①②③ 카드 묶음이 남은 공간 세로 가운데(#6815)", gm)
            for v in ("online", "ai", "friend"):
                check(page.is_visible('[data-act="pvp:start"][data-v="%s"]' % v), "1:1 %s 진입" % v)
            # #5887 — 게임 모드는 5가지 시작 전용: 보조 3버튼은 홈으로 이동
            check(not page.is_visible('[data-act="pass:pvpopen"]') and not page.is_visible('[data-act="archive:sheet"]'),
                  "게임 모드에 보조 진입 버튼 없음(#5887)")
            check(not page.is_visible(".mt-start") and not page.is_visible('[data-act="nav:topics"]'),
                  "주제 고르기·전체 단계 버튼 없음(#5877)")
            if SHOT:
                page.screenshot(path=str(SHOTS / "v153-03b-modes.png"))
            # #5877 — 주제를 누르면 바로 그 주제 단계 게임이 시작된다
            page.click('[data-act="mode:catstart"][data-cat="역사"]')
            page.wait_for_timeout(420)
            page.click('[data-act="booster:pick"][data-k="none"]')
            page.wait_for_timeout(280)
            started = page.evaluate("""() => { const s = Session.get();
              return s ? { kind: s.kind, cat: s.cat, n: s.items.length } : null; }""")
            check(bool(started) and started["kind"] == "stage" and started["cat"] == "역사" and started["n"] == 12,
                  "주제를 누르면 그 주제 단계 게임이 바로 시작", started)
            page.evaluate("() => { Session.clear(); App.go('home', {replace:true}); }")
            page.wait_for_timeout(300)
            page.click('[data-act="nav:modes"]')
            page.wait_for_timeout(300)

            print("\n[Q03] 초성 풀이")
            page.click('[data-act="daily:start"]')
            page.wait_for_timeout(300)
            page.click('[data-act="booster:pick"][data-k="none"]')
            page.wait_for_timeout(280)
            s = state(page)
            check(s is not None, "세션이 열렸다")
            check(s["modes"][4] == "choice" and s["modes"][8] == "choice", "세트 5·9번 칸은 4지선다", s["modes"])
            check(s["mode"] == "choseong", "1번은 초성형")
            check(page.locator(".tray .tile").count() in (8, 12), "음절 타일 8/12칸", page.locator(".tray .tile").count())
            check(page.locator(".slot").count() == s["len"], "빈칸 수 = 정답 글자수")
            check(page.is_visible(".pl-tools"), "힌트·모르겠어요 줄")
            check(page.is_visible(".qbubble .qtag"), "문제 카드 주제 태그")
            check(page.locator(".cho span").count() == s["len"], "초성 박스")

            # v1.6.2 #6837 — 박종철 님 "흰트가 짤렸어. 흰트가 길면 사이즈를 줄여".
            # 8~12글자 정답에서 초성 타일·정답 칸이 화면 안쪽 폭을 넘지 않고 한 줄로 들어간다(일반 퀴즈·1:1 공통 규칙).
            LONGQ = page.evaluate("""() => {
              const bank = (window.QUESTIONS_BANK && QUESTIONS_BANK.items) || [];
              const pick = bank.filter((it) => it.answerMode === 'choseong' && (it.answer || '').length >= 8);
              pick.sort((a, b) => (b.answer || '').length - (a.answer || '').length);
              return pick.length ? pick[0] : null;
            }""")
            check(bool(LONGQ) and len(LONGQ["answer"]) >= 8, "8글자 이상 초성 문항이 문항은행에 있음(#6837)", LONGQ and LONGQ["answer"])
            if LONGQ:
                page.evaluate("""(it) => { Session.start({ kind: 'stage', cat: it.category, stage: 1, items: [it], freeHint: 0, title: 't' }); App.go('quiz', { replace: true }); }""", LONGQ)
                page.wait_for_timeout(280)
                longrow = page.evaluate("""() => {
                  const cho = document.querySelector('.qz-cho'), slots = document.querySelector('.qz-slots');
                  const pl = document.querySelector('.pl'); const cs = getComputedStyle(pl); const pr = pl.getBoundingClientRect();
                  const inner = pr.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
                  const c0 = cho.querySelector('span').getBoundingClientRect();
                  return { cls: cho.className, n: cho.querySelectorAll('span').length,
                           choOver: Math.round(cho.getBoundingClientRect().width - inner),
                           slotOver: Math.round(slots.getBoundingClientRect().width - inner),
                           cell: Math.round(c0.width), pageOver: document.documentElement.scrollWidth - innerWidth };
                }""")
                check(len(LONGQ["answer"]) < 12 or "len12" in longrow["cls"], "정답 글자수 → 축소 클래스(#6837)", longrow)
                check(longrow["choOver"] <= 0 and longrow["slotOver"] <= 0 and longrow["pageOver"] == 0,
                      "%d글자 정답도 초성 타일·정답 칸이 화면 안에(#6837)" % len(LONGQ["answer"]), longrow)
                # 12글자 극단값까지 같은 규칙으로 들어가는지
                ext = page.evaluate("""() => {
                  const cho = document.querySelector('.qz-cho'), slots = document.querySelector('.qz-slots');
                  const letters = ['ㅁ','ㅈ','ㄱ','ㅁ','ㅂ','ㅈ','ㄷ','ㅇ','ㅅ','ㄴ','ㅎ','ㄹ'];
                  cho.className = 'cho qz-cho len12'; slots.className = 'slots qz-slots len12';
                  cho.innerHTML = letters.map((c) => '<span>' + c + '</span>').join('');
                  slots.innerHTML = new Array(12).fill(0).map(() => '<button class="slot"><span class="fill">가</span></button>').join('');
                  const pl = document.querySelector('.pl'); const cs = getComputedStyle(pl); const pr = pl.getBoundingClientRect();
                  const inner = pr.width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
                  const s0 = slots.querySelector('.slot').getBoundingClientRect();
                  return { choOver: Math.round(cho.getBoundingClientRect().width - inner),
                           slotOver: Math.round(slots.getBoundingClientRect().width - inner),
                           slotH: Math.round(s0.height), pageOver: document.documentElement.scrollWidth - innerWidth };
                }""")
                check(ext["choOver"] <= 0 and ext["slotOver"] <= 0 and ext["pageOver"] == 0,
                      "12글자도 한 줄·화면 안(정답 칸은 높이도 함께 축소)(#6837)", ext)
                page.evaluate("() => { Session.clear(); App.go('modes', { replace: true }); }")
                page.wait_for_timeout(240)
                page.click('[data-act="daily:start"]')
                page.wait_for_timeout(320)
                page.click('[data-act="booster:pick"][data-k="none"]')
                page.wait_for_timeout(280)

            page.click('[data-act="q:hint"]')
            page.wait_for_timeout(300)
            check("힌트 · 아이템" in page.inner_text(".sheet"), "힌트·아이템 시트")
            check(page.is_visible('[data-act="q:hintfree"]'), "무료 힌트 항목")
            page.click('[data-act="q:hintfree"]')
            page.wait_for_timeout(300)
            after = state(page)
            check(after["freeHint"] == 0, "무료 힌트 1회 소모")
            check(sum(1 for t in after["tiles"] if t) == 1, "힌트로 한 칸 채움")
            page.click('[data-act="q:erase"]')
            page.wait_for_timeout(150)
            check(sum(1 for t in state(page)["tiles"] if t) == 1, "지우기 후에도 힌트 글자는 남는다")
            if SHOT:
                page.screenshot(path=str(SHOTS / "v14-04-quiz.png"))

            print("\n[Q03-b] 채점 시트")
            play_current(page, correct=True)
            check(page.is_visible(".sheet"), "채점 시트가 올라온다")
            st = page.inner_text(".sheet")
            check("정답입니다" in st, "정답 문구")
            check("+160점" in st, "+160점")
            check("XP" in st, "획득 XP 표시")
            check("전체 해설 더 보기" in st, "전체 해설 더 보기")
            check(page.locator(".sh-next").count() == 1, "다음 문제 버튼")
            page.click('[data-act="q:more"]')
            page.wait_for_timeout(220)
            check("해설 접기" in page.inner_text(".sheet"), "전체 해설 펼침")
            if SHOT:
                page.screenshot(path=str(SHOTS / "v14-05-grade.png"))

            print("\n[Q04] 4지선다")
            advance(page)
            guard = 0
            while state(page)["mode"] != "choice" and guard < 6:
                play_current(page, correct=True)
                advance(page)
                guard += 1
            s = state(page)
            check(s["mode"] == "choice", "5번 칸에서 4지선다", s["i"])
            check(page.locator(".opt").count() == 4, "보기 4개")
            check(not page.is_visible(".tray .tile"), "초성 타일은 없다")
            page.click('[data-act="q:hint"]')
            page.wait_for_timeout(300)
            page.click('[data-act="q:hintad"]')
            page.wait_for_timeout(320)
            if page.is_visible('[data-act="ad:grant"]'):
                check("광고를 보고 열기" in page.inner_text(".sheet"), "무료 힌트 소진 뒤에는 광고 안내")
                page.click('[data-act="ad:grant"]')
                page.wait_for_timeout(320)
            check(page.locator(".opt.out").count() == 1, "힌트가 오답 1개를 제외", page.locator(".opt.out").count())
            remaining = [c for c in s["choices"] if c != s["answer"]]
            page.click('[data-act="q:opt"][data-v="%s"]' % remaining[-1])
            page.wait_for_timeout(420)
            check("아쉬워요" in page.inner_text(".sheet"), "오답 문구")
            check("정답은" in page.inner_text(".sheet"), "정답 병기")
            if SHOT:
                page.screenshot(path=str(SHOTS / "v14-06-choice.png"))

            print("\n[Q05] 결과")
            finish_set(page, correct_flagger=lambda i: i < 6)
            check(page.is_visible(".rs"), "결과 화면")
            res = page.inner_text(".scr.on")
            check("/12" in res, "12문제 기준")
            check(page.locator(".rs-stars b").count() == 3, "별 3칸")
            check(page.locator(".rs-stats div").count() == 3, "요약 3열")
            check("정답률" in res and "최장 콤보" in res and "새 단어" in res, "요약 항목 이름")
            check("틀린 문제" in res, "틀린 문제 블록")
            check(page.locator(".rs-row").count() >= 1, "틀린 문제 줄")
            check(page.is_visible('[data-act="result:again"]'), "한판 더")
            check(page.is_visible('[data-act="result:home"]'), "홈으로")
            if SHOT:
                page.screenshot(path=str(SHOTS / "v14-07-result.png"))

            print("\n[Q05-b] 한판 더")
            page.click('[data-act="result:again"]')
            page.wait_for_timeout(400)
            s2 = state(page)
            check(s2 is not None and s2["kind"] == "again", "같은 문제로 다시 시작", s2 and s2["kind"])
            check(s2["i"] == 0 and not s2["graded"], "1번 문제부터")
            page.click('[data-act="q:exit"]')
            page.wait_for_timeout(350)

            print("\n[Q06] 단어 도감")
            page.click('[data-act="nav:wordbook"]')
            page.wait_for_timeout(300)
            wb = page.inner_text(".scr.on")
            check("단어 도감" in wb, "단어 도감 화면")
            n_words = page.locator(".wbook").count()
            check(n_words >= 4, "맞힌 단어가 모인다", n_words)
            check(page.locator(".tabs .tab").count() >= 2, "주제 필터 탭")
            page.click(".wbook")
            page.wait_for_timeout(200)
            check("open" in (page.get_attribute(".wbook", "class") or ""), "카드를 누르면 설명이 펼쳐진다")
            if SHOT:
                page.screenshot(path=str(SHOTS / "v14-08-wordbook.png"))
            page.evaluate("() => App.go('home', {replace:true})")
            page.wait_for_timeout(250)

            print("\n[Q07] 1:1 대결 (고스트 매칭)")
            page.evaluate("() => { Pvp.ghostWaitMs = 300; Pvp.ghostSpeed = 0.2; App.go('modes'); }")
            page.wait_for_timeout(280)
            page.click('[data-act="pvp:start"][data-v="online"]')
            page.wait_for_timeout(60)
            check(page.is_visible(".lobby"), "대기실이 뜬다")
            if SHOT:
                page.screenshot(path=str(SHOTS / "v14-09-pvp-lobby.png"))
            page.wait_for_timeout(500)
            check(page.is_visible(".pvp-head"), "대전 화면")
            ps = pstate(page)
            check(ps is not None and ps["ghost"] is True, "AI(고스트) 상대와 매칭")
            check(page.locator(".pvp-side").count() == 2, "내 점수·상대 점수")
            check(page.is_visible(".pvp-live"), "실시간 진행 바")
            check(page.is_visible("#pvptime"), "문제 타이머")
            if SHOT:
                page.screenshot(path=str(SHOTS / "v14-10-pvp-battle.png"))
            ok = pvp_play(page)
            check(ok, "5문제를 끝까지 진행", pstate(page))
            check(page.is_visible(".pvp-verdict"), "승/패/무 표시")
            pr = page.inner_text(".scr.on")
            check(("승리" in pr) or ("패배" in pr) or ("무승부" in pr), "결과 문구", pr[:80])
            check("레이팅" in pr and "XP" in pr, "레이팅·XP 반영")
            if SHOT:
                page.screenshot(path=str(SHOTS / "v14-11-pvp-result.png"))
            rec = page.evaluate("() => Store.pvpRecord()")
            check(rec["wins"] + rec["losses"] + rec["draws"] == 1, "전적 1회 기록", rec)
            pstat = page.evaluate("() => Store.charStats(Store.mascotId())")
            check(pstat["pvpPlays"] >= 1, "1:1 대결 완료 → 캐릭터 1:1 전적 누적(#6139)", pstat)
            page.click('[data-act="pvp:home"]')
            page.wait_for_timeout(400)
            check(page.is_visible(".gscr"), "홈으로 돌아온다")

            print("\n[Q02'] 완료 후 홈")
            home = page.inner_text(".scr.on")
            check("지난 결과" in home, "홈 버튼이 '지난 결과' (v1.8.7)")
            check(re.search(r"Lv\.\d", home) is not None, "레벨 표시")
            page.click('[data-act="results:sheet"]')
            page.wait_for_timeout(320)
            rlog = page.evaluate("""() => ({ rows: document.querySelectorAll('.rl-row').length,
              first: (document.querySelector('.rl-row') || {}).innerText || '', sheet: !!document.querySelector('.sheet') })""")
            check(rlog["sheet"] and rlog["rows"] >= 1 and "오늘" in rlog["first"], "지난 결과 시트 — 오늘 기록이 첫 줄(v1.8.7)", rlog)
            page.click('.rl-row')
            page.wait_for_timeout(300)
            check(page.is_visible(".rl-detail") and "점수" in page.inner_text(".sheet"), "날짜를 누르면 그날 상세(점수·XP·코인)", page.inner_text(".sheet")[:80])
            page.evaluate("() => UI.closeSheet(true)")
            page.wait_for_timeout(250)

            print("\n[Q08] 주제별·오답노트·등급·설정")
            page.evaluate("() => App.go('topics')")
            page.wait_for_timeout(300)
            check("12문제 중 10문제 이상" in page.inner_text(".scr.on"), "주제별 다음 단계는 10문제부터 통과")
            check(page.locator(".tabs .tab").count() == 13, "탭 13개(전체+12주제)")
            check(page.locator(".stage.locked").count() >= 1, "1단계 외 잠김", page.locator(".stage.locked").count())
            if SHOT:
                page.screenshot(path=str(SHOTS / "v14-12-topics.png"))
            page.click('[data-act="stage:play"][data-cat="역사"][data-n="1"]')
            page.wait_for_timeout(300)
            page.click('[data-act="booster:pick"][data-k="none"]')
            page.wait_for_timeout(280)
            check(state(page) is not None, "스테이지 세션 시작")
            dfs = page.evaluate("() => Session.get().items.map(q => q.difficulty)")
            check(all(d <= 3 for d in dfs), "Lv.1 은 어려운 문항(4~5)을 내지 않는다", dfs)
            finish_set(page, correct_flagger=lambda i: i < 10)
            check(page.is_visible(".rs"), "스테이지 결과")
            check(page.is_visible('[data-act="result:nextstage"]'), "다음 단계 도전 링크")
            page.click('[data-act="result:home"]')
            page.wait_for_timeout(320)

            page.click('[data-act="nav:wrong"]')
            page.wait_for_timeout(280)
            check(page.locator(".wcard").count() >= 3, "틀린 문제 카드", page.locator(".wcard").count())
            page.click(".wcard")
            page.wait_for_timeout(180)
            check("open" in (page.get_attribute(".wcard", "class") or ""), "카드 펼침")
            page.evaluate("() => App.go('home', {replace:true})")
            page.wait_for_timeout(220)

            page.click('[data-act="nav:rank"]')
            page.wait_for_timeout(280)
            rt = page.inner_text(".scr.on")
            check("누적 정답" in rt, "누적 정답")
            check(page.locator(".ladder .st").count() == 7, "등급 7단계")
            check(page.locator(".week .d").count() == 7, "최근 7일 출석")
            check(page.locator(".catbar .r").count() == 12, "주제별 정답률 12줄")
            if SHOT:
                page.screenshot(path=str(SHOTS / "v14-13-rank.png"))
            page.evaluate("() => App.go('home', {replace:true})")
            page.wait_for_timeout(220)

            page.click('[data-act="nav:settings"]')
            page.wait_for_timeout(280)
            check(page.locator(".srow").count() >= 9, "설정 행 9개 이상", page.locator(".srow").count())
            check(page.is_visible('[data-act="auth:signin"]'), "설정에 구글 로그인 행")
            page.click('[data-act="set:sound"]')
            page.click('[data-act="set:big"]')
            page.wait_for_timeout(220)
            check("big" in (page.get_attribute("#app", "class") or ""), "큰 글씨 적용")
            page.reload()
            page.wait_for_timeout(1700)
            stt = page.evaluate("() => Store.state.settings")
            check(stt["sound"] is True and stt["big"] is True, "설정이 새로고침 뒤에도 유지", stt)
            check(page.is_visible(".gscr") or page.is_visible(".lg"), "새로고침 뒤 로그인/홈으로 복귀")
            if not page.is_visible(".gscr"):
                page.click('[data-act="auth:guest"]')
                page.wait_for_timeout(300)
            page.evaluate("() => { Store.setSetting('big', false); }")
            page.evaluate("() => App.go('settings')")
            page.wait_for_timeout(300)
            check(page.locator('[data-act="open:privacy"]').count() == 1, "개인정보처리방침 링크")
            if SHOT:
                page.screenshot(path=str(SHOTS / "v14-14-settings.png"))

            print("\n[Q09] 레벨·난이도")
            lv = page.evaluate("""() => {
              Store.state.xp = 2000; Store.save();
              const info = Store.levelInfo();
              const set = Store.pvpSet(10, 'lvcheck');
              return { level: info.level, band: Store.levelBand(info.level), diffs: set.map(q => q.level),
                       need1: Store.needFor(1), need10: Store.needFor(10) };
            }""")
            # v1.5.6 #6284 — 레벨업을 더 천천히: Lv.1→2 에 420 XP
            check(lv["need1"] == 420 and lv["need10"] > lv["need1"] * 4,
                  "XP 곡선: Lv.1→2 420 XP · 단계마다 가파르게(#6284)", [lv["need1"], lv["need10"]])
            check(lv["level"] == 4, "XP 2000 → Lv.4(#6284 — 전 Lv.6보다 느림)", lv)
            check(lv["band"] == [lv["level"] - 1, lv["level"]], "레벨 구간 = [레벨-1, 레벨]", lv["band"])
            check(all(lv["band"][0] <= d <= lv["band"][1] for d in lv["diffs"]), "고레벨은 그 구간 문항만 출제", lv["diffs"])
            low = page.evaluate("""() => {
              Store.state.xp = 0; Store.save();
              const set = Store.pvpSet(10, 'lvcheck2');
              return { band: Store.levelBand(1), diffs: set.map(q => q.level) };
            }""")
            check(low["band"] == [1, 1], "Lv.1 구간은 1레벨 문항", low["band"])
            check(all(1 <= d <= 2 for d in low["diffs"]), "Lv.1 은 쉬운 문항만", low["diffs"])
            # v1.5.7 #6460 — 스테이지(레벨)가 올라갈수록 어려운 문항 비중이 높다
            diffg = page.evaluate("""() => {
              Store.state.xp = 0; Store.save();                 // 플레이어 Lv.1 로 고정
              const flat = (x) => [].concat.apply([], x);
              const avg = (a) => a.reduce((t, x) => t + x, 0) / a.length;
              const grab = (n) => [1, 2, 3].map((k) => Store.stageSet('역사', n, 900 + k).map((q) => q.difficulty));
              const pool = Store.poolForLevel(window.QUESTIONS_BANK.items, 6).map((q) => q.difficulty);
              const raw = window.QUESTIONS_BANK.items.filter((q) => q.level === 5 || q.level === 6).map((q) => q.difficulty);
              const far = Store.poolForLevel(window.QUESTIONS_BANK.items, 13);
              return {
                low: avg(flat(grab(1))), mid: avg(flat(grab(13))), high: avg(flat(grab(29))),
                exp: [Store.expectedDiff(1), Store.expectedDiff(3), Store.expectedDiff(6), Store.expectedDiff(10)],
                lvFor: [Store.stageLevelFor(1), Store.stageLevelFor(13), Store.stageLevelFor(29)],
                poolHard: pool.filter((x) => x >= 3).length, rawHard: raw.filter((x) => x >= 3).length,
                poolEasy: pool.filter((x) => x < 3).length, rawEasy: raw.filter((x) => x < 3).length,
                farLv: far.map((q) => q.level), farHard: far.filter((q) => q.difficulty >= 4).length
              };
            }""")
            check(diffg["exp"] == [1, 2, 3, 5], "레벨별 기대 난이도(1·3·6·10 → 1·2·3·5)", diffg["exp"])
            check(diffg["lvFor"] == [1, 4, 8], "스테이지 → 문항 레벨(1·13·29 → 1·4·8, 4단계마다 +1)", diffg["lvFor"])
            check(diffg["low"] < diffg["mid"] < diffg["high"] and diffg["low"] <= 2.0 and diffg["high"] >= 3.5,
                  "스테이지가 높을수록 평균 난이도가 올라간다(#6460)",
                  [round(diffg["low"], 2), round(diffg["mid"], 2), round(diffg["high"], 2)])
            check((diffg["poolHard"] - diffg["rawHard"]) > (diffg["poolEasy"] - diffg["rawEasy"]) * 5,
                  "출제 풀은 어려운 문항에만 가중(중복)된다(#6460)",
                  [diffg["poolHard"], diffg["rawHard"], diffg["poolEasy"], diffg["rawEasy"]])
            check(all(l >= 9 for l in diffg["farLv"]) and diffg["farHard"] * 2 >= len(diffg["farLv"]),
                  "팩 범위 밖 레벨(13+)은 은행 최상위 레벨·고난도로 채운다(#6460)", diffg["farLv"][:12])
            up = page.evaluate("""() => {
              Store.state.xp = 0; Store.save();
              const before = Store.levelInfo().level;
              const r = Store.addXp(500);
              return { before, after: Store.levelInfo().level, up: r.up };
            }""")
            check(up["after"] > up["before"] and up["up"], "XP가 차면 레벨업", up)

            # v1.5.6 #6284 — 필요 XP 곡선이 가팔라져도 기존 레벨은 내려가지 않는다(한 번만 보정)
            page.evaluate("""() => {
              const raw = localStorage.getItem('choseong.v1');
              localStorage.setItem('choseong.v1.backup', raw);
              const o = JSON.parse(raw); o.xp = 3000; delete o.levelCurve;
              localStorage.setItem('choseong.v1', JSON.stringify(o));
            }""")
            page.reload()
            page.wait_for_timeout(1500)
            mig = page.evaluate("""() => ({ lv: Store.levelInfo().level, xp: Store.state.xp,
              floor: Store.xpToReach(7), curve: Store.state.levelCurve })""")
            check(mig["curve"] == 6 and mig["lv"] == 7 and mig["xp"] >= mig["floor"],
                  "새 XP 곡선에서도 기존 레벨 보존(#6284)", mig)
            page.evaluate("""() => { const bk = localStorage.getItem('choseong.v1.backup');
              if (bk) { localStorage.setItem('choseong.v1', bk); localStorage.removeItem('choseong.v1.backup'); } }""")
            page.reload()
            page.wait_for_timeout(1500)


            print("\n[Q13] 보상·수집 — 상자·출석·패스·상점·프로필")
            page.evaluate("() => { App.go('home', {replace:true}); }")
            page.wait_for_timeout(250)
            before = page.evaluate("() => Store.coins()")
            page.evaluate("() => { Store.state.chestSlots = [null, null, null, null]; Store.save(); App.render(); }")
            page.wait_for_timeout(200)
            check(page.locator(".g-slot.empty").count() == 4, "홈에 빈 보물상자 4칸", page.locator(".g-slot.empty").count())
            page.evaluate("() => { Store.dropChest('normal'); App.render(); }")
            page.wait_for_timeout(200)
            check(page.evaluate("() => Store.chests().filled") == 1, "상자 1개 생성")
            page.click('[data-act="chest:tap"][data-i="0"]')
            page.wait_for_timeout(260)
            check(page.evaluate("() => Store.chests().slots[0].status") == "charging", "상자를 누르면 타이머 시작")
            page.evaluate("() => { Store.chestDebugReady(0); App.render(); }")
            page.wait_for_timeout(200)
            check(page.evaluate("() => Store.chests().slots[0].status") == "ready", "타이머가 끝나면 열기 가능")
            page.click('[data-act="chest:tap"][data-i="0"]')
            page.wait_for_timeout(400)
            page.evaluate("() => ChestUI.fastForward()")
            page.wait_for_timeout(600)
            page.click('[data-act="chest:take"]')
            page.wait_for_timeout(400)
            check(page.evaluate("() => Store.coins()") > before, "받기를 누르면 코인이 들어온다")
            check(page.evaluate("() => Store.chests().slots[0].status") == "empty", "받은 칸은 다시 빈다")

            page.click('[data-act="att:open"]')
            page.wait_for_timeout(350)
            check(page.locator(".att-day").count() == 7, "출석 7일 카드", page.locator(".att-day").count())
            check(page.locator(".att-day.wide").count() == 1, "7일차는 큰 카드")
            check(page.is_visible('[data-act="att:claim"]'), "오늘 보상 받기 버튼")
            coins_before_att = page.evaluate("() => Store.coins()")
            page.click('[data-act="att:claim"]')
            page.wait_for_timeout(450)
            check(page.evaluate("() => Store.coins()") > coins_before_att, "출석 보상 지급")
            check(page.evaluate("() => Store.attendanceState().claimed") is True, "오늘 출석 완료 기록")

            page.evaluate("""() => { Store.state.passSeason = ''; Store.state.passPts = 0;
              Store.state.passFree = []; Store.state.passPaid = []; Store.state.passPremium = false; Store.save(); }""")
            page.evaluate("() => App.go('pass')")
            page.wait_for_timeout(350)
            check(page.locator(".tier").count() == 40, "패스 40단계(#7777)", page.locator(".tier").count())
            pst = page.evaluate("""() => { const s = Store.passState();
              return { max: s.max, season: s.season, label: s.seasonLabel, range: s.range, dday: s.dday,
                       step: s.step, lv: s.level, pts: s.pts,
                       rewards: s.tiers.map((t) => [!!(t.free && Object.keys(t.free).length), !!(t.paid && Object.keys(t.paid).length)]),
                       keys: s.tiers.filter((t) => (t.free.items && t.free.items.key) || (t.paid.items && t.paid.items.key) || t.free.shard || t.paid.shard || (t.free.items && t.free.items.summon) || (t.paid.items && t.paid.items.summon)).length }; }""")
            check(pst["max"] == 40 and pst["lv"] == 1 and pst["pts"] == 0, "패스 40단계·포인트 시작 Lv.1", pst)
            check(all(a and b for a, b in pst["rewards"]) and pst["keys"] >= 10, "1~40단계 모두 무료·프리미엄 보상(열쇠·조각·소환권 포함)", pst["keys"])
            check(len(pst["season"]) == 7 and "년" in pst["label"] and "월 시즌" in pst["label"]
                  and "~" in pst["range"] and pst["dday"] >= 0, "현재 월간 시즌 표시(YYYY-MM · 기간 · D-day)", pst)
            ptxt0 = page.inner_text(".scr.on")
            check(pst["label"] in ptxt0 and pst["range"] in ptxt0 and ("D-" + str(pst["dday"])) in ptxt0,
                  "패스 화면에 시즌·기간·남은 기간 표시")
            check(page.locator(".rw.ready").count() >= 1, "받을 수 있는 무료 보상")
            page.click('.rw[data-tier="1"][data-paid="0"]')
            page.wait_for_timeout(350)
            check(page.evaluate("() => Store.passState().tiers[0].freeClaimed") is True, "무료 보상 수령")
            check(page.evaluate("() => Store.passState().premium") is False, "프리미엄은 아직 잠금")
            page.click('[data-act="pass:premium"]')
            page.wait_for_timeout(300)
            check("퀴즈 패스 프리미엄" in page.inner_text(".sheet"), "프리미엄 확인 시트")
            page.click('[data-act="pass:premiumok"]')
            page.wait_for_timeout(400)
            check(page.evaluate("() => Store.passState().premium") is True, "프리미엄 활성화(테스트 구매)")
            page.click('.rw[data-tier="1"][data-paid="1"]')
            page.wait_for_timeout(350)
            check(page.evaluate("() => Store.passState().tiers[0].paidClaimed") is True, "프리미엄 보상 수령")
            # v1.7.2 #7799 — 받을 수 있는 보상 개수 배지 · 모두 받기
            page.evaluate("""() => { Store.addPassPts(90); Store.save(); App.go('home', {replace: true}); }""")
            page.wait_for_timeout(350)
            pbadge = page.evaluate("""() => { const b = document.querySelector('.gst.pp .gsbadge');
              return b ? { txt: b.innerText.trim(), bg: getComputedStyle(b).backgroundColor } : null; }""")
            expect_n = page.evaluate("() => Store.passClaimable()")
            check(expect_n >= 1 and pbadge and pbadge["txt"] == str(expect_n) and pbadge["bg"] == "rgb(224, 113, 90)",
                  "홈 패스 P 버튼 배지에 받을 수 있는 보상 개수·강조색(#7799·#8433)", [expect_n, pbadge])
            page.evaluate("() => App.go('pass')")
            page.wait_for_timeout(350)
            check(("모두 받기 (" + str(expect_n) + ")") in page.inner_text(".scr.on") and ("받을 수 있는 보상이" in page.inner_text(".scr.on")),
                  "패스 화면 받을 수 있는 보상 개수 안내(#7799)", expect_n)
            page.click('[data-act="pass:claimall"]')
            page.wait_for_timeout(500)
            check(page.evaluate("() => Store.passClaimable()") == 0, "모두 받기 → 받을 보상 0개")
            check(page.evaluate("() => Store.passState().tiers[1].freeClaimed && Store.passState().tiers[1].paidClaimed"),
                  "모두 받기로 2단계 무료·프리미엄 보상 수령")
            # v1.7.2 #7777 — 달이 바뀌면(새 시즌) 포인트·수령 내역·프리미엄 초기화
            reset = page.evaluate("""() => { Store.state.passSeason = '2000-01'; Store.state.passPts = 120;
              Store.state.passFree = [1, 2]; Store.state.passPaid = [1]; Store.state.passPremium = true; Store.save();
              const s = Store.passState();
              return { season: s.season, pts: s.pts, free: Store.state.passFree.slice(), paid: Store.state.passPaid.slice(),
                       premium: s.premium, lv: s.level }; }""")
            check(reset["season"] != "2000-01" and reset["pts"] == 0 and reset["free"] == [] and reset["paid"] == []
                  and reset["premium"] is False and reset["lv"] == 1,
                  "새 시즌이 되면 패스 포인트·수령 내역·프리미엄 초기화(#7777)", reset)

            page.evaluate("() => App.go('shop')")
            page.wait_for_timeout(350)
            cards = page.locator(".st-tile").count()
            check(cards >= 9, "상점 타일 9종 이상", cards)
            # v1.7.8 #8513 — 강제 전면 광고 제거로 강제 광고 제거 패스 상품은 목록에서 빠지고 올인원 스킵 설명 정리
            check("강제 광고 제거 패스" not in page.inner_text(".scr.on"), "상점에서 강제 광고 제거 패스 제외(#8513)")
            check("올인원 광고 스킵 패스" in page.inner_text(".scr.on")
                  and "보상형 광고 시간당 10회 즉시 스킵" in page.inner_text(".scr.on"),
                  "올인원 광고 스킵 패스 설명 '보상형 광고 시간당 10회 즉시 스킵 (1시간마다 충전)'(#8513)")
            check("퀴즈 패스 프리미엄" in page.inner_text(".scr.on"), "패스 프리미엄 상품")
            page.evaluate("() => Store.addCoins(1000)")
            page.evaluate("() => App.render()")
            page.wait_for_timeout(250)
            syll_before = page.evaluate("() => Store.itemCount('syll')")
            # v1.7.2 #7750 — 타일 탭 → 결제 수단 고르기 시트 → 확인
            check(page.locator(".st-tile [data-act]").count() == 0, "상점 타일 안에 별도 버튼 없음(타일 하나만)")
            page.click('[data-act="shop:tile"][data-id="syll1"]')
            page.wait_for_timeout(300)
            sheet_txt = page.inner_text(".sheet")
            check("음절 공개권" in sheet_txt and "코인으로 구매" in sheet_txt and "현금으로 구매" in sheet_txt
                  and "광고 보고 받기" in sheet_txt, "타일 탭 → 결제 수단 시트(코인·현금·광고)", sheet_txt[:120])
            page.click('[data-act="shop:buy"][data-id="syll1"][data-method="coin"]')
            page.wait_for_timeout(300)
            check("음절 공개권" in page.inner_text(".sheet"), "구매 확인 시트")
            page.click('[data-act="shop:buyok"]')
            page.wait_for_timeout(350)
            check(page.evaluate("() => Store.itemCount('syll')") == syll_before + 1, "코인으로 아이템 구매")
            check("캐릭터 소환" in page.inner_text(".scr.on"), "캐릭터 소환 상품(에픽·전설·초월)")
            before_unlock = page.evaluate("() => Store.mascotUnlockedCount()")
            page.click('[data-act="shop:tile"][data-id="char_epic"]')
            page.wait_for_timeout(300)
            tep = page.inner_text(".sheet")
            check("에픽 캐릭터 소환" in tep and "현금으로 구매" in tep and "코인으로 구매" not in tep,
                  "단독 결제(에픽)는 현금만 · 타일에는 ₩ 가격", tep[:100])
            page.click('[data-act="shop:buy"][data-id="char_epic"][data-method="krw"]')
            page.wait_for_timeout(300)
            page.click('[data-act="shop:buyok"]')
            page.wait_for_timeout(400)
            check(page.evaluate("() => Store.mascotUnlockedCount()") > before_unlock, "에픽 캐릭터 소환으로 해금")
            # v1.7.2 #7750 — 타일 비율: 3열 타일이 정사각형에 가깝다(세로/가로 <= 1.25)
            ratios = page.evaluate("""() => [].map.call(document.querySelectorAll('.st-tile'), (e) => {
              const r = e.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), k: +(r.height / r.width).toFixed(2) }; })""")
            check(len(ratios) >= 9 and all(x["k"] <= 1.25 for x in ratios), "상점 타일 정사각형 비율(#7750)",
                  ratios[:4])
            # v1.7.2 #7764 — 오늘의 특정 캐릭터 조각 3칸 · 구매 1회 · 갱신 10회 → 1시간 쿨다운
            of0 = page.evaluate("""() => { Store.state.shopOffer = null; Store.save();
              const o = Store.shopOfferState();
              return { n: o.list.length, ids: o.list.map((x) => x.id),
                       ns: o.list.map((x) => x.n), packs: o.list.map((x) => [x.coin, x.krw]),
                       tiles: document.querySelectorAll('.of-tile').length,
                       refreshTxt: (document.querySelector('.of-refresh') || {}).innerText || '',
                       faces: document.querySelectorAll('.of-tile .of-pet svg').length,
                       txt: (document.querySelector('.of-block') || {}).innerText || '' }; }""")
            check(of0["n"] == 3 and len(set(of0["ids"])) == 3 and of0["tiles"] == 3 and of0["faces"] == 3,
                  "상점 특정 캐릭터 조각 3칸(서로 다른 캐릭터·얼굴)", of0)
            check(all(n in (5, 10) for n in of0["ns"]) and "1회 구매" in of0["txt"] and ("갱신" in of0["refreshTxt"]),
                  "조각 수량(5/10조각)·1회 구매·갱신 버튼 표시", of0)
            page.evaluate("() => { const c = Store.coins(); if (c < 30000) Store.addCoins(30000); Store.save(); App.render(); }")
            page.wait_for_timeout(200)
            oid = page.evaluate("() => { const o = Store.shopOfferList()[0]; const sh = Store.shardCount(o.id); const coins = Store.coins(); return { i: o.i, id: o.id, n: o.n, coin: o.coin, sh: sh, coins: coins, unlocked: o.unlocked }; }")
            page.click('.of-tile[data-i="%d"]' % oid["i"])
            page.wait_for_timeout(300)
            check((oid["id"] in page.inner_text(".sheet")) or ("조각" in page.inner_text(".sheet")),
                  "특정 캐릭터 조각 상세 시트")
            page.click('[data-act="shop:offerbuy"][data-i="%d"][data-method="coin"]' % oid["i"])
            page.wait_for_timeout(300)
            page.click('[data-act="shop:offerbuyok"]')
            page.wait_for_timeout(400)
            bought = page.evaluate("""() => { const o = Store.shopOfferList()[0];
              return { sh: Store.shardCount(o.id), sold: o.sold, coins: Store.coins(), unlocked: o.unlocked,
                       soldTxt: (document.querySelector('.of-tile[data-i="0"]') || {}).innerText || '' }; }""")
            # 미해금 캐릭터는 조각이 필요 수만큼 차면 그 자리에서 해금되고 남은 조각만 쌓인다(랜덤 3칸이라 완성될 수도 있다)
            check(bought["sh"] == oid["sh"] + oid["n"] or (not oid["unlocked"] and bought["unlocked"]),
                  "특정 캐릭터 조각 바로 지급(또는 그 자리에서 해금)", [oid, bought])
            check(bought["sold"] is True and "구매 완료" in bought["soldTxt"] and bought["coins"] == oid["coins"] - oid["coin"],
                  "특정 캐릭터 조각 1회 구매 표시·코인 차감", bought)
            again = page.evaluate("""() => { const r = Store.buyShopOffer(0, 'coin'); return { ok: r.ok, reason: r.reason }; }""")
            check(again["ok"] is False and again["reason"] == "sold", "구매한 칸은 다시 구매 불가(1회)", again)
            rf = page.evaluate("""() => { const before = { coins: Store.coins(), rf: Store.shopOfferState().refreshes, ids: Store.shopOfferList().map((x) => x.id).join(',') };
              const r = Store.shopOfferRefresh('coin');
              return { before: before, ok: r.ok, coins: Store.coins(), rf: Store.shopOfferState().refreshes,
                       left: Store.shopOfferState().dayLeft, sold: Store.shopOfferList().some((x) => x.sold) }; }""")
            check(rf["ok"] and rf["coins"] == rf["before"]["coins"] - 150 and rf["rf"] == rf["before"]["rf"] + 1
                  and rf["sold"] is False, "코인 150으로 갱신 · 판매 상태 초기화", rf)
            adv = page.evaluate("""() => { const r = Store.shopOfferRefresh('ad'); return { ok: r.ok, rf: Store.shopOfferState().refreshes }; }""")
            check(adv["ok"] and adv["rf"] == 2, "광고로 갱신(보상형)", adv)
            cd = page.evaluate("""() => { for (let i = 0; i < 8; i++) Store.shopOfferRefresh('coin');
              const s = Store.shopOfferState(); const blocked = Store.shopOfferRefresh('coin');
              return { rf: s.refreshes, cd: s.cooldownLeft, can: s.canRefresh, dayLeft: s.dayLeft,
                       blocked: blocked.ok, reason: blocked.reason, left: blocked.left }; }""")
            check(cd["rf"] == 10 and 3500 <= cd["cd"] <= 3600 and cd["can"] is False and cd["dayLeft"] == 0,
                  "갱신 10회 후 1시간 쿨다운", cd)
            check(cd["blocked"] is False and cd["reason"] == "cooldown", "쿨다운 중 갱신 차단", cd)
            page.evaluate("() => App.render()")
            page.wait_for_timeout(250)
            check("남은" in page.inner_text(".of-refresh"), "갱신 버튼에 남은 시간 표시")
            cd_after = page.evaluate("""() => { Store.state.shopOffer.cooldownUntil = Date.now() - 1; Store.save();
              const s = Store.shopOfferState(); const r = Store.shopOfferRefresh('coin');
              return { rf: s.refreshes, cd: s.cooldownLeft, can: s.canRefresh, ok: r.ok, after: Store.shopOfferState().refreshes }; }""")
            check(cd_after["cd"] == 0 and cd_after["can"] is True and cd_after["ok"] and cd_after["after"] == 1,
                  "1시간 지나면 다시 갱신 가능(횟수 초기화)", cd_after)
            day_reset = page.evaluate("""() => { Store.state.shopOffer.date = '2000-01-01'; Store.state.shopOffer.refreshes = 10;
              Store.state.shopOffer.cooldownUntil = Date.now() + 3600000; Store.save();
              const s = Store.shopOfferState(); return { rf: s.refreshes, cd: s.cooldownLeft, can: s.canRefresh, date: s.date }; }""")
            check(day_reset["rf"] == 0 and day_reset["cd"] == 0 and day_reset["can"] is True and day_reset["date"] != "2000-01-01",
                  "날짜가 바뀌면 갱신 횟수·쿨다운 초기화", day_reset)

            # ── v1.7.9 #8651 — 오늘의 캐릭터 조각 등급별 차등 가격 · 광고 1/3/5회 · 타일 병기·광고 배지 · 조각 상세 설명 · 하단 여백 ──
            print("\n[상점 1.7.9] 오늘의 캐릭터 조각 등급별 가격·광고 구매·타일 표기·조각 설명·하단 여백")
            tiers = page.evaluate("() => Store.SHOP_OFFER_TIERS")
            order = ["normal", "rare", "epic", "legend", "myth"]
            check(bool(tiers) and all(k in tiers for k in order)
                  and [tiers[k]["ad"] for k in order] == [1, 3, 5, 0, 0],
                  "v1.7.9 오늘의 캐릭터 조각 광고 횟수 — 노멀 1 · 희귀 3 · 에픽 5 · 전설·초월 없음(#8651)",
                  {k: tiers[k].get("ad") for k in order} if tiers else None)
            for cur in ("coin", "krw"):
                for pi in (0, 1):
                    vals = [tiers[k][cur][pi] for k in order] if tiers else []
                    check(len(vals) == 5 and all(vals[j] < vals[j + 1] for j in range(4)) and vals[3] != vals[4],
                          "v1.7.9 등급별 %s 가격 차등(%d조각) — 노멀<희귀<에픽<전설<초월" % (cur, 5 if pi == 0 else 10), vals)
            v179 = page.evaluate("""() => {
              Store.state.shopOffer = null; Store.shopOfferState(); Store.addCoins(200000); Store.save();
              const M = window.Mascot; const pick = {};
              M.list().forEach(m => { const k = M.tier(m.id).key; if (!pick[k]) pick[k] = m.id; });
              Store.state.shopOffer.ids = [pick.normal, pick.rare, pick.epic];
              Store.state.shopOffer.packs = [0, 1, 0];
              Store.state.shopOffer.sold = {}; Store.state.shopOffer.adProg = {}; Store.save();
              App.render();
              const tiles = [].map.call(document.querySelectorAll('.of-tile'), e => ({
                txt: e.innerText.replace(/\s+/g, ' '), ad: (e.querySelector('.of-ad') || {}).innerText || '',
                w: Math.round(e.getBoundingClientRect().width), h: Math.round(e.getBoundingClientRect().height),
                hs: e.scrollWidth - e.clientWidth, vs: e.scrollHeight - e.clientHeight }));
              const st = [].map.call(document.querySelectorAll('.st-tile'), e => ({ id: e.dataset.id, txt: e.innerText.replace(/\s+/g, ' ') }));
              const body = document.querySelector('.body.shopv2');
              return { pick, tiles, st, pad: parseFloat(getComputedStyle(body).paddingBottom),
                       note: (document.querySelector('.shop-note') || {}).innerText || '',
                       list: Store.shopOfferList().map(x => ({ i: x.i, rarity: x.rarity, n: x.n, coin: x.coin, krw: x.krw, adNeed: x.adNeed, prog: x.prog })) };
            }""")
            check(len(v179["list"]) == 3 and [x["adNeed"] for x in v179["list"]] == [1, 3, 5]
                  and v179["list"][0]["coin"] == 600 and v179["list"][1]["coin"] == 2800 and v179["list"][2]["coin"] == 3200,
                  "v1.7.9 오늘의 조각 3칸 — 등급별 필요 광고 횟수·코인 가격(5/10조각)", v179["list"])
            check(all(("광고 " + str(n) + "회") in t["ad"] for t, n in zip(v179["tiles"], [1, 3, 5]))
                  and all("₩" in t["txt"] for t in v179["tiles"]) and all("\n" not in t["txt"] for t in v179["tiles"])
                  and all(t["hs"] == 0 and t["vs"] == 0 for t in v179["tiles"]),
                  "v1.7.9 오늘의 조각 타일 — 광고 아이콘+횟수 배지 · 코인+현금 금액 병기 · 넘침 0", v179["tiles"])
            stmap = {x["id"]: x["txt"] for x in v179["st"]}
            check("250" in stmap.get("syll1", "") and "₩900" in stmap.get("syll1", "") and "광고 1회" in stmap.get("syll1", ""),
                  "v1.7.9 상점 타일 — 코인+현금 병기 + 광고 아이콘·횟수(음절 공개권 1개)", stmap.get("syll1"))
            check("600" in stmap.get("shard10", "") and "₩1,200" in stmap.get("shard10", "")
                  and "₩2,900" in stmap.get("char_epic", "") and "광고" not in stmap.get("char_epic", ""),
                  "v1.7.9 상점 타일 — 조각 꾸러미 코인+현금 병기 · 현금 전용 상품은 ₩만", [stmap.get("shard10"), stmap.get("char_epic")])
            check(v179["pad"] >= 80 and v179["pad"] <= 140 and "결제는 스토어 등록 전이라" in v179["note"],
                  "v1.7.9 상점 하단 padding-bottom 96px 이상(안내 문구가 배너에 가리지 않음)", v179["pad"])

            # 전설·초월은 광고 구매 없음(타일 광고 배지 없음 · buyShopOffer('ad') 거부 · 시트에 광고 버튼 없음)
            lm = page.evaluate("""() => {
              const M = window.Mascot; const pick = {};
              M.list().forEach(m => { const k = M.tier(m.id).key; if (!pick[k]) pick[k] = m.id; });
              Store.state.shopOffer.ids = [pick.legend, pick.myth, pick.normal];
              Store.state.shopOffer.packs = [0, 0, 0];
              Store.state.shopOffer.sold = {}; Store.state.shopOffer.adProg = {}; Store.save(); App.render();
              const tiles = [].map.call(document.querySelectorAll('.of-tile'), e => ({ txt: e.innerText.replace(/\s+/g, ' '), hasAd: !!e.querySelector('.of-ad') }));
              const list = Store.shopOfferList().map(x => ({ i: x.i, rarity: x.rarity, coin: x.coin, adNeed: x.adNeed }));
              const rL = Store.buyShopOffer(0, 'ad'); const rM = Store.buyShopOffer(1, 'ad');
              return { tiles, list, rL: { ok: rL.ok, reason: rL.reason }, rM: { ok: rM.ok, reason: rM.reason } };
            }""")
            check([t["hasAd"] for t in lm["tiles"]] == [False, False, True]
                  and lm["list"][0]["coin"] == 5000 and lm["list"][1]["coin"] == 8500
                  and lm["rL"]["ok"] is False and lm["rL"]["reason"] == "noad"
                  and lm["rM"]["ok"] is False and lm["rM"]["reason"] == "noad",
                  "v1.7.9 전설·초월 — 광고 배지 없음 · 광고 구매 거부(noad) · 전설 5,000 ≠ 초월 8,500", lm)
            page.click('.of-tile[data-i="0"]')
            page.wait_for_timeout(280)
            lsheet = page.inner_text(".sheet")
            check("광고 보고 받기" not in lsheet and "코인으로 구매" in lsheet and "5,000" in lsheet
                  and "미보유 캐릭터" in lsheet and "Lv.1~100 레벨업" in lsheet and "해금" in lsheet,
                  "v1.7.9 전설 조각 상세 시트 — 광고 버튼 없음 · 코인 구매 · 조각 해금/레벨업 설명", lsheet[:160])
            page.evaluate("() => UI.closeSheet(true)")
            page.wait_for_timeout(260)

            # 에픽 조각 상세 시트: 광고 보고 받기(진행 0/5) + 코인 + 현금 + 설명 → 광고 1회 → 진행 1/5 저장
            page.evaluate("""() => {
              const M = window.Mascot; const pick = {};
              M.list().forEach(m => { const k = M.tier(m.id).key; if (!pick[k]) pick[k] = m.id; });
              window.__epicId = pick.epic;
              Store.state.shopOffer.ids = [pick.normal, pick.rare, pick.epic];
              Store.state.shopOffer.packs = [0, 0, 0];
              Store.state.shopOffer.sold = {}; Store.state.shopOffer.adProg = {}; Store.save(); App.render();
            }""")
            page.wait_for_timeout(200)
            page.click('.of-tile[data-i="2"]')
            page.wait_for_timeout(300)
            esheet = page.inner_text(".sheet")
            check("광고 보고 받기" in esheet and "진행 0 / 5" in esheet and "코인으로 구매" in esheet and "현금으로 구매" in esheet
                  and "미보유 캐릭터" in esheet and "Lv.1~100 레벨업" in esheet and "3,200" in esheet
                  and page.locator('.sheet [data-act="shop:offerad"][data-i="2"]').count() == 1,
                  "v1.7.9 에픽 조각 상세 시트 — 광고 보고 받기(진행 0/5) + 코인·현금 + 조각 설명", esheet[:200])
            page.click('.sheet [data-act="shop:offerad"]')
            page.wait_for_timeout(260)
            check(page.locator('[data-act="ad:grant"]').count() == 1, "v1.7.9 광고 보고 받기 → 보상형 광고(웹 미리보기)")
            page.click('[data-act="ad:grant"]')
            page.wait_for_timeout(420)
            ad1 = page.evaluate("""() => { const o = Store.shopOfferList()[2];
              return { prog: o.prog, need: o.adNeed, sold: o.sold, saved: (Store.state.shopOffer.adProg || {})[2],
                       sheet: (document.querySelector('.sheet') || {}).innerText || '', open: UI.sheetOpen() }; }""")
            check(ad1["prog"] == 1 and ad1["need"] == 5 and ad1["sold"] is False and ad1["saved"] == 1
                  and ad1["open"] and "진행 1 / 5" in ad1["sheet"],
                  "v1.7.9 에픽 조각 광고 1회 → 진행 1/5 저장 · 상세 시트 진행도 갱신", {k: (v[:80] if isinstance(v, str) else v) for k, v in ad1.items()})
            adrest = page.evaluate("""() => {
              const o = Store.shopOfferList()[2]; const id = o.id;
              const beforeSh = Store.shardCount(id), beforeUn = Store.isMascotUnlocked(id);
              const steps = [];
              for (let k = 0; k < 4; k++) { const r = Store.buyShopOffer(2, 'ad'); steps.push({ ok: r.ok, done: r.done, prog: r.prog }); }
              const after = Store.shopOfferList()[2];
              return { steps, sold: after.sold, prog: after.prog, adProgLeft: Object.keys(Store.state.shopOffer.adProg || {}).length,
                       shards: Store.shardCount(id), unlocked: Store.isMascotUnlocked(id), beforeSh, beforeUn, n: o.n };
            }""")
            check([s["done"] for s in adrest["steps"]] == [False, False, False, True]
                  and adrest["sold"] is True and adrest["prog"] == 0 and adrest["adProgLeft"] == 0
                  and (adrest["shards"] == adrest["beforeSh"] + adrest["n"] or (not adrest["beforeUn"] and adrest["unlocked"])),
                  "v1.7.9 에픽 조각 광고 5회 누적 → 조각 지급 · 구매 완료 · 진행도 초기화", adrest)
            page.evaluate("() => { App.render(); }")
            page.wait_for_timeout(200)
            check("구매 완료" in page.inner_text('.of-tile[data-i="2"]'), "v1.7.9 광고 구매 완료 타일 표시")

            # 노멀 1회·희귀 3회 누적 + 갱신 시 진행도 초기화
            adprog = page.evaluate("""() => {
              Store.state.shopOffer.ids = Store.state.shopOffer.ids.slice();
              Store.state.shopOffer.sold = {}; Store.state.shopOffer.adProg = {}; Store.save();
              const rN = Store.buyShopOffer(0, 'ad');              // 노멀: 1회로 완료
              const rR1 = Store.buyShopOffer(1, 'ad'); const rR2 = Store.buyShopOffer(1, 'ad');
              const saved = JSON.parse(JSON.stringify(Store.state.shopOffer.adProg || {}));   // 2/3 저장 확인
              const rR3 = Store.buyShopOffer(1, 'ad');
              const before = { soldN: !!Store.state.shopOffer.sold[0], soldR: !!Store.state.shopOffer.sold[1] };
              /* 갱신하면 진행도·판매 초기화 */
              Store.state.shopOffer.adProg = { 2: 4 }; Store.state.shopOffer.sold = {}; Store.save();
              Store.addCoins(500); const rf = Store.shopOfferRefresh('coin');
              const after = { adProg: Object.keys(Store.state.shopOffer.adProg || {}).length, progs: Store.shopOfferList().map(x => x.prog) };
              return { n: { ok: rN.ok, done: rN.done }, r: [rR1.done, rR2.done, rR3.done], saved, before, rf: rf.ok, after };
            }""")
            check(adprog["n"] == {"ok": True, "done": True} and adprog["r"] == [False, False, True]
                  and adprog["before"]["soldN"] and adprog["before"]["soldR"] and adprog["saved"].get("1") == 2
                  and adprog["rf"] and adprog["after"]["adProg"] == 0 and adprog["after"]["progs"] == [0, 0, 0],
                  "v1.7.9 노멀 광고 1회 완료 · 희귀 광고 3회 누적(2/3 저장 후 완료) · 갱신 시 진행도 초기화", adprog)

            # 캐릭터 조각 10개/30개 상세 시트 설명
            page.evaluate("() => { UI.closeSheet(true); App.render(); }")
            page.wait_for_timeout(260)
            page.click('[data-act="shop:tile"][data-id="shard10"]')
            page.wait_for_timeout(300)
            sh10 = page.inner_text(".sheet")
            check("캐릭터 조각은 이렇게 쓰여요" in sh10 and "미보유 캐릭터" in sh10 and "해금" in sh10
                  and "보유 중인 캐릭터" in sh10 and "Lv.1~100 레벨업" in sh10 and "능력치가 상승" in sh10
                  and "코인으로 구매" in sh10 and "현금으로 구매" in sh10,
                  "v1.7.9 캐릭터 조각 10개 상세 시트 — 해금·Lv.1~100 레벨업(능력치 상승) 설명", sh10[:220])
            page.evaluate("() => UI.closeSheet(true)")
            page.wait_for_timeout(240)
            page.click('[data-act="shop:tile"][data-id="shard30"]')
            page.wait_for_timeout(300)
            sh30 = page.inner_text(".sheet")
            check("캐릭터 조각은 이렇게 쓰여요" in sh30 and "미보유 캐릭터" in sh30 and "보유 중인 캐릭터" in sh30
                  and "Lv.1~100 레벨업" in sh30 and "30개" in sh30,
                  "v1.7.9 캐릭터 조각 30개 상세 시트 — 해금·Lv.1~100 레벨업 설명", sh30[:160])
            page.evaluate("() => UI.closeSheet(true)")
            page.wait_for_timeout(240)

            page.evaluate("() => App.go('profile')")
            page.wait_for_timeout(350)
            check(page.locator(".pf-cell").count() == 8, "프로필 지표 8칸", page.locator(".pf-cell").count())
            ptxt = page.inner_text(".scr.on")
            for label in ["레벨", "총 상식력", "대결 수", "승리 수", "승률", "정확도", "트로피", "도감 해금"]:
                check(label in ptxt, "프로필 · " + label)
            check(page.is_visible('[data-act="profile:copy"]'), "유저 ID 복사")
            check("밀크 곰이" in ptxt, "대표 캐릭터는 3번 밀크 곰이")
            check(page.evaluate("() => Store.heroId()") == "char_03", "hero = char_03")
            check(page.evaluate("() => Store.isMascotUnlocked('char_03')") is True, "char_03 은 Lv.1 기본 해금")

            # v1.5.5 #6079 — 40종 도감은 독립 화면으로. 프로필에는 요약 카드와 바로가기만
            check(page.locator(".pet-cell").count() == 0, "프로필에는 40칸 도감 그리드 없음(#6079)", page.locator(".pet-cell").count())
            check(page.is_visible('[data-act="nav:char"]') and page.is_visible('[data-act="nav:dex"]'),
                  "프로필 → 캐릭터 성장 · 도감 바로가기(#6079)")
            check("내 캐릭터" in ptxt, "프로필 내 캐릭터 요약 카드(#6079)")
            page.evaluate("() => App.go('dex')")
            page.wait_for_timeout(350)
            check(page.evaluate("() => App.state.screen") == "dex", "캐릭터 도감 화면(#6079)")
            check(page.locator(".pet-cell").count() == 40, "캐릭터 도감 40칸(#6079)", page.locator(".pet-cell").count())
            dtxt = page.inner_text(".scr.on")
            for label in ["노멀", "희귀", "에픽", "전설", "초월"]:
                check(label in dtxt, "도감 등급 구역 · " + label)
            dex_cells = page.evaluate("() => [].map.call(document.querySelectorAll('.dx-sec .pet-cell'), (e) => e.innerText.replace(/\s+/g, ' '))")
            check(all("Lv." in c for c in dex_cells), "도감 칸마다 ★성급·Lv/해금 레벨 표시(#6079)", dex_cells[:3])
            check(all("Lv." in c or "미보유" in c or "조각" in c for c in dex_cells), "도감 칸마다 보유/미보유 구분(#6079)", dex_cells[:3])
            page.evaluate("() => { const b = document.querySelector('.dx-sec .pet-cell'); if (b) b.click(); }")
            page.wait_for_timeout(320)
            check(page.is_visible(".sheet"), "도감 칸 → 캐릭터 시트(#6079)")
            check("이 캐릭터 전적" in page.inner_text(".sheet"), "도감 시트에 전적 카드(#6139)")
            dshtxt = page.inner_text(".sheet")
            check("Lv." in dshtxt and "/ 100" in dshtxt and ("조각" in dshtxt), "캐릭터 정보 시트 Lv.N / 100 + 조각 줄(#7655)")
            check(bool(re.search(r"조각\s*\d+\s*/\s*\d+|조각\s*MAX", dshtxt)), "캐릭터 정보 시트 보유/필요 조각 표시(#7655)", dshtxt[:160])
            page.evaluate("() => UI.closeSheet(true)")
            page.wait_for_timeout(220)
            page.evaluate("() => App.go('dex')")
            page.wait_for_timeout(300)
            dcells = page.evaluate("""() => [].map.call(document.querySelectorAll('.dx-sec .pet-cell'), (e) => ({
              t: e.innerText.replace(/\\s+/g, ' '), lv: (e.querySelector('.pc-t') || {}).innerText || '',
              sh: (e.querySelector('.pc-sh') || {}).innerText || '' }))""")
            check(all("/ 100" not in c["lv"] for c in dcells), "도감 카드 Lv.N 만 표시(/ 100 없음)(#7655)", dcells[:3])
            check(all(re.match(r"^(Lv\.\d+( 해금)?)$", c["lv"]) for c in dcells), "도감 카드 레벨 줄 형식(#7655)", dcells[:2])
            check(all(re.match(r"^(\d+ / \d+|MAX)$", c["sh"]) for c in dcells) and len(dcells) == 40,
                  "도감 카드 레벨 아래 보유/필요 조각(또는 MAX) 표시(#7655)", dcells[:3])
            # v1.7.2 상자 드랍표 · 10레벨 단위 필요 조각 표
            tbl = page.evaluate("""() => {
              const need = (id) => Store.charState(id).rarity;
              const ids = { normal: 'char_01', rare: 'char_11', epic: 'char_21', legend: 'char_29', myth: 'char_36' };
              const needRows = {}; const sums = {};
              Object.keys(ids).forEach((k) => {
                needRows[k] = [1, 10, 11, 20, 21, 50, 80, 90, 91, 99].map((l) => Store.charShardNeed(l, k));
                let sum = 0; for (let l = 1; l <= 99; l++) sum += Store.charShardNeed(l, k); sums[k] = sum;
              });
              const chest = {}; ['normal', 'rare', 'epic', 'legend', 'myth'].forEach((t) => {
                const tb = Store.chestShardTable(t);
                chest[t] = { min: tb.min, max: tb.max, rates: tb.rates,
                  pLo: [0, 0.999].map((r) => Store.chestShardRoll(t, r, 0.5).pieces),
                  pMid: Store.chestShardRoll(t, 0.5, 0.5).pieces };
              });
              return { needRows: needRows, sums: sums, chest: chest,
                rar: { normal: [0.1, 0.4, 0.6].map((r) => Store.chestShardRoll('epic', 0.5, r).rarity),
                       rare: Store.chestShardRoll('rare', 0.5, 0.69).rarity, rare2: Store.chestShardRoll('rare', 0.5, 0.75).rarity,
                       myth: [0.1, 0.3, 0.6, 0.9].map((r) => Store.chestShardRoll('myth', 0.5, r).rarity) } };
            }""")
            chk_rows = {
              "normal": [2, 2, 4, 4, 6, 10, 16, 18, 20, 20],
              "rare": [2, 2, 3, 3, 4, 6, 9, 10, 11, 11],
              "epic": [1, 1, 2, 2, 3, 5, 8, 9, 10, 10],
              "legend": [1, 1, 2, 2, 2, 3, 5, 5, 6, 6],
              "myth": [1, 1, 1, 1, 2, 3, 4, 5, 5, 5],
            }
            check(tbl["needRows"] == chk_rows, "10레벨 단위 등급별 필요 조각 표(#7713)", tbl["needRows"])
            check(tbl["sums"] == {"normal": 1080, "rare": 639, "epic": 540, "legend": 344, "myth": 295},
                  "등급별 필요 조각 총합 1,080/639/540/344/295", tbl["sums"])
            chest_want = {
              "normal": (2, 4, {"normal": 100}), "rare": (4, 6, {"normal": 70, "rare": 30}),
              "epic": (8, 10, {"normal": 45, "rare": 35, "epic": 20}),
              "legend": (9, 11, {"normal": 20, "rare": 30, "epic": 30, "legend": 20}),
              "myth": (10, 12, {"rare": 20, "epic": 35, "legend": 25, "myth": 20}),
            }
            ok_c = True
            for k, (mn, mx, rates) in chest_want.items():
                c = tbl["chest"][k]
                if c["min"] != mn or c["max"] != mx or c["rates"] != rates: ok_c = False
                if c["pLo"] != [mn, mx] or not (mn <= c["pMid"] <= mx): ok_c = False
            check(ok_c, "보물상자 5종 조각 드랍표(개수 범위·등급 확률)(#7732)", tbl["chest"])
            check(tbl["rar"]["normal"] == ["normal", "normal", "rare"]
                  and tbl["rar"]["rare"] == "normal" and tbl["rar"]["rare2"] == "rare"
                  and tbl["rar"]["myth"] == ["rare", "epic", "legend", "myth"], "상자 등급 확률 경계값", tbl["rar"])
            chest_run = page.evaluate("""() => {
              Store.state.shards = {}; Store.state.chars = {};
              const out = [];
              ['normal', 'rare', 'epic', 'legend', 'myth'].forEach((k) => {
                for (let i = 0; i < 30; i++) {
                  Store.state.chestSlots = [{ k: k, at: Date.now(), until: Date.now() - 1, opened: false, rw: null, pieces: 1 }, null, null, null];
                  const o = Store.chestOpen(0);
                  const c = o.reward.char;
                  out.push({ k: k, pieces: c ? c.pieces : 0, rarity: c ? c.rarity : '', need: c ? c.need : 0 });
                }
              });
              return out;
            }""")
            ranges = {"normal": (2, 4), "rare": (4, 6), "epic": (8, 10), "legend": (9, 11), "myth": (10, 12)}
            check(all(ranges[x["k"]][0] <= x["pieces"] <= ranges[x["k"]][1] for x in chest_run),
                  "상자 열기 → 상자 등급별 조각 개수 범위대로 지급", chest_run[:5])
            check(all(x["rarity"] in chest_want[x["k"]][2] for x in chest_run), "상자 열기 → 상자 등급별 확률 등급만 지급", chest_run[:5])
            check(set(x["k"] for x in chest_run if x["k"] == "normal") == {"normal"}
                  and any(x["rarity"] == "myth" for x in chest_run if x["k"] == "myth"),
                  "노멀 상자는 노멀만 · 초월 상자에서 초월 등급 나옴", chest_run[-5:])
            page.evaluate("() => App.go('profile')")
            page.wait_for_timeout(280)
            tier = page.evaluate("""() => ({
              n1: Mascot.tier('char_01').key, n10: Mascot.tier(Mascot.list()[9].id).key,
              n11: Mascot.tier(Mascot.list()[10].id).key, n28: Mascot.tier(Mascot.list()[27].id).key,
              n29: Mascot.tier(Mascot.list()[28].id).key, n35: Mascot.tier(Mascot.list()[34].id).key,
              n36: Mascot.tier(Mascot.list()[35].id).key, n40: Mascot.tier(Mascot.list()[39].id).key,
              myth: Mascot.bonus(Mascot.list()[39].id), epic: Mascot.bonus(Mascot.list()[20].id)
            })""")
            check(tier["n1"] == "normal" and tier["n10"] == "normal", "1~10 노멀", tier["n1"])
            check(tier["n11"] == "rare" and tier["n28"] == "epic" and tier["n29"] == "legend" and tier["n36"] == "myth",
                  "등급 경계 11·28·29·36", [tier["n11"], tier["n28"], tier["n29"], tier["n36"]])
            # v1.5.7 #6420·#6449 — 기본치는 절반 이하 그대로(초월 점수 22%·코인 20%·콤보 25%·힌트+1·PvP+3초)
            check(abs(tier["myth"]["score"] - 0.22) < 1e-9 and abs(tier["myth"]["coins"] - 0.20) < 1e-9
                  and tier["myth"]["combo"] == 0.25 and tier["myth"]["freeHint"] == 1 and tier["myth"]["pvpTime"] == 3,
                  "초월 기본 능력치(점수 22%·코인 20%·콤보 25%·힌트+1·PvP+3초)", tier["myth"])
            check(tier["epic"]["score"] == 0.09 and tier["epic"]["pvpTime"] == 1, "에픽 능력치", tier["epic"])
            # v1.5.7 #6420·#6449 — 등급 만렙(최대 성급+최대 레벨)의 점수·코인·추가 시간 목표
            #   노멀 ★1 Lv.20 +20%/+1초 · 희귀 ★3 Lv.60 +40%/+3초 · 에픽 ★4 Lv.80 +60%/+6초
            #   전설 ★5 Lv.100 +70%/+9초 · 초월 ★6 Lv.100 +80%/+12초
            # v1.7.0 #7551 — 성급 없이 모두 Lv.1~100. 만렙(Lv.100)에서 등급 목표치에 닿는다.
            maxed = page.evaluate("""() => {
              const ids = { normal: 'char_01', rare: 'char_11', epic: 'char_21', legend: 'char_29', myth: 'char_36' };
              const out = {};
              Object.keys(ids).forEach((k) => {
                const id = ids[k];
                const r = Store.charRates(id);
                Store.state.chars[id] = { lv: 100 };
                const at = Store.charBonus(id);
                Store.state.chars[id] = { lv: 1 };
                const from = Store.charBonus(id);
                out[k] = { cap: r.cap, at: at, from: from, rates: r };
              });
              return out;
            }""")
            for key, target, tsec in [("normal", 0.20, 1), ("rare", 0.40, 3), ("epic", 0.60, 6),
                                      ("legend", 0.70, 9), ("myth", 0.80, 12)]:
                m = maxed[key]
                check(m["cap"] == 100, "모든 등급 만렙 Lv.100 — %s" % key, m["cap"])
                check(abs(m["at"]["score"] - target) < 1e-9 and abs(m["at"]["coins"] - target) < 1e-9,
                      "만렙 점수·코인 +%d%% — %s(Lv.%d)" % (round(target * 100), key, m["cap"]),
                      m["at"])
                check(abs(m["at"]["pvpTime"] - tsec) < 1e-9,
                      "만렙 추가 시간 +%d초 — %s(Lv.%d)" % (tsec, key, m["cap"]), m["at"])
                check(m["from"]["score"] < m["at"]["score"] and m["from"]["pvpTime"] <= m["at"]["pvpTime"],
                      "Lv.1 부터 등급 차이가 있다 — %s" % key, m["from"])
            check(maxed["myth"]["at"]["combo"] == 0.25 and maxed["myth"]["at"]["freeHint"] == 1,
                  "초월 만렙 콤보 25%·무료힌트 1회 유지", maxed["myth"]["at"])
            base0 = page.evaluate("""() => ({ myth: Mascot.bonus('char_36'), normal: Mascot.bonus('char_01') })""")
            check(abs(base0["myth"]["score"] - 0.22) < 1e-9 and abs(base0["myth"]["coins"] - 0.20) < 1e-9
                  and abs(base0["normal"]["score"] - 0.02) < 1e-9,
                  "등급 기본치(초월 22%/20% · 노멀 2%) — v1.5.6 그대로", base0)
            # 노멀 레벨 곡선: Lv.1 +2% → Lv.50 +11% → Lv.100 +20%
            low = page.evaluate("""() => {
              Store.state.chars['char_01'] = { lv: 1 };
              const b1 = Store.charBonus('char_01');
              Store.state.chars['char_01'] = { lv: 50 };
              const b50 = Store.charBonus('char_01');
              return { lv1: b1, lv50: b50 };
            }""")
            check(abs(low["lv1"]["score"] - 0.02) < 1e-9 and abs(low["lv50"]["score"] - 0.10909) < 1e-4,
                  "노멀 Lv.1 +2% · Lv.50 +10.9%", low)
            # 성장 화면 안내가 이 등급의 만렙 목표를 읽는다(#7551)
            page.evaluate("() => { App.state.charSel = 'char_01'; App.go('char'); }")
            page.wait_for_timeout(320)
            guide = page.inner_text(".scr.on")
            check("Lv.1~100" in guide and "만렙이면 점수·코인 +20% · 시간 +1초" in guide,
                  "성장 화면 만렙 안내(#7551)", guide[:400])
            page.evaluate("() => App.go('profile')")
            page.wait_for_timeout(280)
            page.click('[data-act="profile:nick"]')
            page.wait_for_timeout(300)
            page.fill("#nickIn", "종철")
            page.click('[data-act="profile:nickok"]')
            page.wait_for_timeout(350)
            check(page.evaluate("() => Store.state.nick") == "종철", "닉네임 수정")

            # v1.5.6 #6284 — 레벨업 코인 곡선을 더 가파르게: 240 + 150L + 12L² (Lv.1 402 · 20 8,040 · 80 89,040)
            costs = page.evaluate("""() => {
              const out = {};
              [1, 10, 20, 40, 60, 80].forEach((n) => {
                Store.state.chars['char_38'] = { lv: n, star: 6 };
                out[n] = Store.charLevelCost('char_38');
              });
              return out;
            }""")
            check(costs["1"] == 402 and costs["10"] == 2940 and costs["20"] == 8040 and costs["80"] == 89040,
                  "캐릭터 레벨업 코인 곡선(#6284)", costs)
            check(costs["80"] > costs["1"] * 100, "고레벨일수록 코인 부담이 크게 는다(#6104)", [costs["1"], costs["80"]])

            # v1.5.5 #6128 — 캐릭터 이름 짓기(도감·성장·말풍선에 반영, 빈 칸이면 기본 이름)
            page.evaluate("() => { Store.state.chars['char_13'] = { lv: 2, star: 1 }; Store.state.charNames = {}; App.state.charSel = 'char_13'; App.go('char'); }")
            page.wait_for_timeout(320)
            page.click('[data-act="char:rename"]')
            page.wait_for_timeout(300)
            page.fill("#charNameIn", "곰돌이")
            page.click('[data-act="char:renameok"]')
            page.wait_for_timeout(360)
            check(page.evaluate("() => Store.charState('char_13').name") == "곰돌이", "캐릭터 이름 짓기(#6128)",
                  page.evaluate("() => Store.charState('char_13').name"))
            check("곰돌이" in page.inner_text(".scr.on"), "성장 화면에 지은 이름(#6128)")
            page.evaluate("() => App.go('dex')")
            page.wait_for_timeout(320)
            dnames = page.evaluate("() => [].map.call(document.querySelectorAll('.dx-sec .pet-cell .pc-n'), (e) => e.innerText)")
            check("곰돌이" in dnames, "도감에 지은 이름(#6128)", dnames[:3])
            page.evaluate("() => { Store.setCharName('char_13', ''); App.go('char'); }")
            page.wait_for_timeout(300)
            check(page.evaluate("() => Store.charState('char_13').name") == "아기 코알라", "빈 칸이면 기본 이름 복원(#6128)")

            # v1.5.5 #6139 — 캐릭터 전적 카드(6지표 + 모드별)
            stats = page.evaluate("""() => {
              Store.state.charStats = {};
              Store.bumpCharStats({ plays: 2, correct: 15, total: 20, bestCombo: 5, coins: 44, bestScore: 900,
                stagePlays: 2, stageClears: 1, stageCorrect: 13, stageTotal: 20,
                catPlays: 1, catCorrect: 2, catTotal: 10, catCounts: { '역사': 1 } }, 'char_13');
              return Store.charStats('char_13');
            }""")
            check(stats["accuracy"] == 75 and stats["stageRate"] == 65 and stats["catRate"] == 20 and stats["catMain"] == "역사",
                  "캐릭터 전적 계산(정답률·레벨별·주제별·주력)(#6147)", stats)
            page.evaluate("() => { App.state.charSel = 'char_13'; App.go('char'); }")
            page.wait_for_timeout(320)
            rec = page.evaluate("() => ({ cells: [].map.call(document.querySelectorAll('.ch-rec-c'), (e) => e.innerText.replace(/\\s+/g, ' ')), modes: [].map.call(document.querySelectorAll('.ch-mode'), (e) => e.innerText.replace(/\\s+/g, ' ')) })")
            check(len(rec["cells"]) == 6, "캐릭터 성장에 전적 6지표(#6139)", rec["cells"])
            check(any("75%" in c for c in rec["cells"]) and any("900" in c for c in rec["cells"]),
                  "전적 카드 값 표시(#6139)", rec["cells"])
            check(len(rec["modes"]) == 3 and any("단계별" in m for m in rec["modes"])
                  and any("주제별" in m and "역사" in m for m in rec["modes"]) and any("1:1" in m for m in rec["modes"]),
                  "단계별·주제별·1:1 모드별 전적(#6147)", rec["modes"])
            page.evaluate("() => { Store.state.charStats = {}; App.go('home', {replace:true}); }")
            page.wait_for_timeout(260)

            print("\n[Q14] 아이템 사용 (퀴즈)")
            page.evaluate("""() => {
              Store.addItem('syll', 2); Store.addItem('meaning', 1);
              App.go('topics');
            }""")
            page.wait_for_timeout(300)
            page.click('[data-act="stage:play"][data-cat="역사"][data-n="1"]')
            page.wait_for_timeout(350)
            page.click('[data-act="booster:pick"][data-k="none"]')
            page.wait_for_timeout(280)
            told = state(page)["len"]
            page.click('[data-act="q:hint"]')
            page.wait_for_timeout(300)
            page.click('[data-act="q:item"][data-k="syll"]')
            page.wait_for_timeout(350)
            check(sum(1 for x in state(page)["tiles"] if x) >= 1, "음절 공개권으로 한 칸 채움")
            page.click('[data-act="q:hint"]')
            page.wait_for_timeout(300)
            page.click('[data-act="q:item"][data-k="meaning"]')
            page.wait_for_timeout(350)
            check(page.is_visible(".meaning"), "뜻 힌트 표시")
            page.evaluate("() => { Session.clear(); App.go('home', {replace:true}); }")
            page.wait_for_timeout(250)

            print("\n[Q10] PvP 혼잡 안내 (관리자 문구)")
            copy = page.evaluate("""() => {
              Remote.applyConfig({ pvp: { busyTitle: '지금 접속이 몰려요', busyBody: '혼자 풀기는 바로 돼요' } });
              Pvp.ghostWaitMs = 60000;
              App.go('home', { replace: true });
              return true;
            }""")
            page.wait_for_timeout(200)
            page.evaluate("() => App.go('modes')")
            page.wait_for_timeout(220)
            page.click('[data-act="pvp:start"][data-v="online"]')
            page.wait_for_timeout(250)
            page.evaluate("() => Pvp.fail('resource-exhausted')")
            page.wait_for_timeout(300)
            busy = page.inner_text(".scr.on")
            check("지금 접속이 몰려요" in busy, "관리자 제목 그대로", busy[:80])
            check("혼자 풀기는 바로 돼요" in busy, "관리자 본문 그대로")
            check(page.is_visible('[data-act="pvp:ghost"]'), "AI 대결 버튼")
            check(page.is_visible('[data-act="pvp:home"]'), "혼자 풀기 버튼")
            page.click('[data-act="pvp:home"]')
            page.wait_for_timeout(350)
            check(page.is_visible(".gscr"), "혼자 풀기로 홈 복귀")
            check(page.is_visible('[data-act="nav:modes"]'), "게임 시작(모드 선택)은 그대로 동작")

            print("\n[Q11] 인트로: 강제 업데이트 → 선택 업데이트 → 공지")
            page.evaluate("""() => {
              try { localStorage.removeItem('choseong.notice.seen.1.4.0'); } catch (e) {}
              window.__APP_VERSION_CODE = 1;   /* v1.8.2 — 업데이트 판단은 앱 versionCode(정수). 브라우저에선 시험 값으로 둔다 */
              Remote.applyConfig({ version: { minCode: 99, latestCode: 99, storeUrl: 'https://example.com' },
                                   notice: { on: true, title: '공지 제목', body: '공지 본문', version: '1.4.0' } });
              App.onRemote();
            }""")
            page.wait_for_timeout(320)
            check("업데이트가 필요해요" in page.inner_text(".sheet"), "강제 업데이트 팝업이 먼저")
            check("공지 제목" not in page.inner_text(".sheet"), "공지는 강제 업데이트 뒤로 미룸")
            page.evaluate("() => { UI.closeSheet(true); }")
            page.wait_for_timeout(260)
            page.evaluate("""() => {
              Remote.applyConfig({ version: { minCode: 0, latestCode: 99 } });
              App.onRemote();
            }""")
            page.wait_for_timeout(320)
            check("새 버전이 나왔어요" in page.inner_text(".sheet"), "선택 업데이트 팝업")
            check(page.is_visible('[data-act="upd:later"]'), "나중에 버튼")
            page.click('[data-act="upd:later"]')
            page.wait_for_timeout(420)
            check("공지 제목" in page.inner_text(".sheet"), "선택 업데이트 뒤 공지 팝업")
            check("공지 1.4.0회차" in page.inner_text(".sheet") and "적용 버전" not in page.inner_text(".sheet"),
                  "공지 팝업 표기: ‘공지 N회차’ (v1.8.3 — 적용 버전 문구 제거)")
            page.click('[data-act="notice:close"]')
            page.wait_for_timeout(300)
            page.evaluate("() => { Remote.applyConfig({ version: { minCode: 0, latestCode: 0 }, notice: { on: false } }); }")
            ucs = page.evaluate("""() => {
              var r = {};
              Remote.applyConfig({ version: { minCode: 3, latestCode: 5 } });
              r.force = Remote.updateStatus(2); r.soft = Remote.updateStatus(4); r.none = Remote.updateStatus(5);
              r.legacy = (Remote.applyConfig({ version: { min: '9.9.9', latest: '9.9.9' } }), Remote.state.version.minCode);
              window.__APP_VERSION_CODE = 0; Remote.applyConfig({ version: { minCode: 3, latestCode: 5 } });
              r.web = Remote.updateStatus();
              Remote.applyConfig({ version: { minCode: 0, latestCode: 0 } }); window.__APP_VERSION_CODE = 1;
              return r;
            }""")
            check(ucs["force"] == "force" and ucs["soft"] == "soft" and ucs["none"] == "none",
                  "업데이트 판단: 버전코드 2<최소3 강제 · 4<최신5 선택 · 5 이상 없음 (v1.8.2)", ucs)
            check(ucs["legacy"] == 0 and ucs["web"] == "none",
                  "예전 min/latest 문자열은 무시 · 앱이 아닌 웹(코드 없음)은 팝업 없음", ucs)

            print("\n[Q12] 지난 문제·점검 모드 (v1.7.3 #7827)")
            page.evaluate("""() => {
              UI.closeSheet(true);
              Store.state.dailyStage = 2;
              Store.state.dailyStageBest = { '1': 12, '2': 9 };
              Store.state.stages = { '역사:1': { best: 10, correct: 10, done: true, at: UI.date.today() } };
              Store.save();
              App.go('home', {replace:true});
            }""")
            page.wait_for_timeout(300)
            check("풀었던 단계 다시 풀기" in page.inner_text('.gpastrow'), "홈 지난 문제 부제 '풀었던 단계 다시 풀기'(#7827)", page.inner_text('.gpastrow'))
            page.click('[data-act="archive:sheet"]')
            page.wait_for_timeout(350)
            check(page.is_visible(".sheet"), "지난 문제 시트")
            check(page.locator(".cd").count() == 0, "지난 문제에 달력 없음(단계 카드 목록)(#7827)", page.locator(".cd").count())
            cards = page.evaluate("""() => [].map.call(document.querySelectorAll('.pst-card'), (e) => ({
              n: e.getAttribute('data-n'), act: e.getAttribute('data-act'), cat: e.getAttribute('data-cat'),
              txt: e.innerText.replace(/\s+/g, ' ').trim(),
              stars: e.querySelectorAll('.pst-stars b.on').length,
              off: e.querySelectorAll('.pst-stars b.off').length }))""")
            check(len(cards) >= 3, "풀었던 단계 카드(단계별 2 + 주제별 1)(#7827)", cards)
            c1 = [c for c in cards if c["act"] == "stage:replay" and c["n"] == "1"]
            c2 = [c for c in cards if c["act"] == "stage:replay" and c["n"] == "2"]
            ct = [c for c in cards if c["act"] == "stage:replaytopic" and c["cat"] == "역사"]
            check(bool(c1) and "1단계" in c1[0]["txt"] and "12" in c1[0]["txt"] and c1[0]["stars"] == 3 and c1[0]["off"] == 0,
                  "1단계 카드: 최고 12/12 · 별 3개(#7827)", c1)
            check(bool(c2) and "2단계" in c2[0]["txt"] and "9" in c2[0]["txt"] and c2[0]["stars"] == 0 and c2[0]["off"] == 3,
                  "2단계 카드: 최고 9/12 · 별 0개(#7827)", c2)
            check(bool(ct) and "역사 1단계" in ct[0]["txt"] and ct[0]["stars"] == 1, "주제별 단계 카드(#7827)", ct)
            page.click('.pst-card[data-act="stage:replay"][data-n="1"]')
            page.wait_for_timeout(500)
            rep = page.evaluate("""() => { const s = Session.get(); return s ? { kind: s.kind, stage: s.stage, n: s.items.length, scr: App.screen } : null; }""")
            check(bool(rep) and rep["kind"] == "daily" and rep["stage"] == 1 and rep["n"] == 12 and rep["scr"] == "quiz",
                  "단계 카드를 누르면 그 단계를 바로 다시 푼다(#7827)", rep)
            page.evaluate("() => { Session.clear(); App.state.stack = []; App.go('home', {replace:true}); }")
            page.wait_for_timeout(260)
            page.evaluate("""() => { Store.state.dailyStage = 0; Store.state.dailyStageBest = {}; Store.state.stages = {}; Store.save(); UI.sheet(Screens.archiveSheet()); }""")
            page.wait_for_timeout(300)
            empty = page.inner_text(".sheet")
            check("아직 풀었던 단계가 없어요" in empty and page.is_visible('[data-act="stage:replay"][data-n="1"]'),
                  "푼 단계가 없으면 안내 + 1단계 도전 버튼(#7827)", empty[:120])
            page.evaluate("() => UI.closeSheet(true)")
            page.wait_for_timeout(220)

            page.evaluate("""() => {
              Remote.applyConfig({ maintenance: { enabled: true, message: '서버 점검 중입니다', until: '' } });
              App.render();
            }""")
            page.wait_for_timeout(220)
            check(page.is_visible(".splash") and "점검 중이에요" in page.inner_text(".scr.on"), "점검 화면 표시")
            page.evaluate("() => App.go('home')")
            page.wait_for_timeout(180)
            check("점검 중이에요" in page.inner_text(".scr.on"), "점검 중에는 홈으로 못 들어간다")
            page.evaluate("""() => {
              Remote.applyConfig({ maintenance: { enabled: true, message: 'x', until: '2020-01-01T00:00:00Z' } });
              App.render();
            }""")
            page.wait_for_timeout(180)
            check(page.evaluate("() => Remote.maintenanceActive()") is False, "종료 시각이 지나면 자동 해제")
            page.evaluate("() => { Remote.applyConfig({ maintenance: { enabled: false } }); App.go('home', {replace:true}); }")

            # ── v1.6.3 전수 감사 회귀 검사 ─────────────────────────────
            print("\n[Q14] v1.6.3 동기화·출석·상자 티커·지도 노드·속도 상한")
            page.evaluate("""() => {
              UI.closeSheet(true);
              App.go('home', {replace:true});
              Store.setIdentity('u-test', '테스터');
              Store.state.charNames = { char_03: '곰돌이' };
              Store.state.charStats = { char_03: { plays: 2, correct: 10, total: 12 } };
              Store.state.dailyStage = 3;
              Store.state.dailyStageBest = { '1': 10, '2': 8 };
              Store.save();
            }""")
            payload = page.evaluate("() => Sync.payload()")
            rules = (ROOT / "firestore.rules").read_text(encoding="utf-8")
            um = re.search(r"match /users/\{uid\}.*?allow delete", rules, re.S)
            allowed = set(re.findall(r"'([A-Za-z_]+)'", um.group(0))) if um else set()
            check(payload.get("uid") == "u-test", "동기화 payload 에 uid 포함(규칙 uid==uid)", payload.get("uid"))
            check(payload.get("dailyStage") == 3, "레벨별 게임 진행도(dailyStage) 동기화", payload.get("dailyStage"))
            check(bool(payload.get("dailyStageBest")), "레벨별 최고 기록(dailyStageBest) 동기화")
            check(payload.get("charNames", {}).get("char_03") == "곰돌이", "캐릭터 이름(charNames) 동기화(#6128)")
            check(payload.get("charStats", {}).get("char_03", {}).get("plays") == 2, "캐릭터 전적(charStats) 동기화(#6139)")
            so_local = page.evaluate("() => Store.state.shopOffer.date")
            check(payload.get("shopOffer", {}).get("date") == so_local and "adProg" in payload.get("shopOffer", {}),
                  "오늘의 캐릭터 조각 상태(shopOffer)도 payload 에 포함", payload.get("shopOffer"))
            extra = sorted(set(payload.keys()) - allowed)
            check(not extra, "payload 키가 모두 firestore.rules users 허용 목록 안", extra)
            check({"uid", "dailyStage", "dailyStageBest", "charNames", "charStats", "shopOffer", "total"} <= allowed,
                  "규칙 허용 목록에 새 동기화 필드 포함", sorted({"total"} - allowed))
            kt_sync = (ROOT / "app/src/main/java/com/jclab/choseongquiz/FirebaseSync.kt").read_text(encoding="utf-8")
            check("private fun toFire(" in kt_sync and 'doc["dailyStageBest"] = toFire(it)' in kt_sync
                  and 'doc["charStats"] = toFire(it)' in kt_sync and 'doc["shopOffer"] = toFire(it)' in kt_sync,
                  "네이티브 users 쓰기: JSONObject 를 Map 으로 변환해 중첩 기록 저장", "toFire")
            check("else JSONObject())" in kt_sync,
                  "네이티브 users 읽기: 새 계정(문서 없음)은 빈 객체로 성공 알림(실패와 구분)", "loadUserState")

            att = page.evaluate("""() => {
              const y = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(UI.date.today()), -1));
              Store.state.attDate = y; Store.state.attDay = 3; Store.save();
              App.go('home', {replace:true});
              UI.sheet(Screens.attendanceSheet());
              return { done: document.querySelectorAll('.att-day.done').length,
                       today: (document.querySelector('.att-day.today') || {}).innerText || '',
                       next: Store.attendanceState().nextDay };
            }""")
            check(att["done"] == 3 and att["next"] == 4, "어제까지 3일 받음 → Day1~3 '받음' 표시", att)
            check("오늘" in att["today"], "오늘 받을 Day4 카드 강조", att["today"])

            page.evaluate("""() => {
              UI.closeSheet(true);
              window.__hr = 0;
              window.__homeOrig = Screens.home;
              Screens.home = function () { window.__hr += 1; return window.__homeOrig.apply(null, arguments); };
              Store.state.chestSlots = [{ k: 'normal', at: Date.now() - 60000, until: Date.now() - 1000,
                                          opened: false, rw: null, pieces: 1 }, null, null, null];
              Store.save();
              App.go('home', {replace:true});
            }""")
            page.wait_for_timeout(400)
            page.evaluate("() => { window.__hr = 0; }")
            page.wait_for_timeout(2400)
            renders = page.evaluate("() => window.__hr")
            page.evaluate("() => { Screens.home = window.__homeOrig; delete window.__homeOrig; }")
            check(renders <= 1, "열기 가능한 상자가 있어도 홈을 매초 다시 그리지 않음", renders)

            nodes = page.evaluate("""() => {
              Store.state.chestSlots = [null, null, null, null];
              Store.state.dailyStage = 1; Store.state.dailyStageBest = { '1': 9 };
              Store.state.days = {};                       /* 오늘 판 기록 초기화(v1.6.6 #7388) */
              Store.save();
              App.go('home', {replace:true});
              return [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n);
            }""")
            check(nodes == ["1", "2", "3"], "지도 노드 1·2·3 (완료·현재·다음)", nodes)
            page.evaluate("""() => { document.querySelector('.gnode[data-n="1"]').click(); }""")
            page.wait_for_timeout(300)
            page.click('[data-act="booster:pick"][data-k="none"]')
            page.wait_for_timeout(400)
            lv1 = page.evaluate("() => { const s = Session.get(); return s ? { stage: s.stage, kind: s.kind } : null; }")
            check(bool(lv1) and lv1["stage"] == 1 and lv1["kind"] == "daily", "1번 노드 → 1레벨 레벨별 게임", lv1)
            page.evaluate("() => { Session.clear(); App.go('home', {replace:true}); }")
            page.wait_for_timeout(240)
            page.evaluate("""() => { document.querySelector('.gnode[data-n="3"]').click(); }""")
            page.wait_for_timeout(300)
            page.click('[data-act="booster:pick"][data-k="none"]')
            page.wait_for_timeout(400)
            lv3 = page.evaluate("() => { const s = Session.get(); return s ? { stage: s.stage } : null; }")
            check(bool(lv3) and lv3["stage"] == 3, "3번 노드 → 3레벨 레벨별 게임", lv3)
            check(page.evaluate("() => Store.dailyStageCleared()") == 1,
                  "지난 레벨 다시 풀기로 진행도가 흔들리지 않음")

            # v1.6.6 #7388·#7425 — 퀴즈 상단 단계 표시는 '도전 중인 단계(n단계)'이고 프로필 Lv 가 아니다
            #   박종철 님 "레벨 2 스테이지에서 10개중 8개를 맞췄어 … 게임에 들어가면 2스테이지로 되어있어"
            xp0 = page.evaluate("() => Store.state.xp")
            page.evaluate("""() => {
              Session.clear(); UI.closeSheet(true);
              Store.state.xp = 500;                          /* 프로필 Lv.2 */
              Store.state.dailyStage = 1; Store.state.dailyStageBest = { '1': 9 };
              Store.state.days = {};
              Store.save(); App.go('home', {replace:true});
            }""")
            page.wait_for_timeout(340)
            page.evaluate("""() => { document.querySelector('.gnode[data-n="3"]').click(); }""")
            page.wait_for_timeout(300)
            page.click('[data-act="booster:pick"][data-k="none"]')
            page.wait_for_timeout(400)
            hd3 = page.evaluate("""() => { const s = Session.get();
              const b = document.querySelector('.qz-me b');
              return s ? { prof: Store.levelInfo().level, stage: s.stage, kind: s.kind,
                           badge: b ? b.textContent : '', qlv: s.items.map((q) => q.level) } : null; }""")
            check(hd3 and hd3["prof"] == 2 and hd3["badge"] == "3단계",
                  "프로필 Lv.2 여도 3단계 진입 시 퀴즈 상단은 '3단계'(#7388·#7425)", hd3)
            check(hd3 and all(1 <= q <= 4 for q in hd3["qlv"]), "3단계 문항은 1~4레벨(구간 확장 포함)", hd3 and hd3["qlv"])
            page.evaluate("() => { Session.clear(); App.go('home', {replace:true}); }")
            page.wait_for_timeout(320)
            page.evaluate("""() => { document.querySelector('.gnode[data-n="1"]').click(); }""")
            page.wait_for_timeout(300)
            page.click('[data-act="booster:pick"][data-k="none"]')
            page.wait_for_timeout(400)
            hd1 = page.evaluate("""() => { const s = Session.get();
              const b = document.querySelector('.qz-me b');
              return s ? { stage: s.stage, badge: b ? b.textContent : '',
                           qlv: s.items.map((q) => q.level) } : null; }""")
            check(hd1 and hd1["stage"] == 1 and hd1["badge"] == "1단계",
                  "1단계 재도전 시 퀴즈 상단 '1단계'(#7388·#7425)", hd1)
            check(hd1 and all(1 <= q <= 2 for q in hd1["qlv"]), "1단계 재도전은 1~2레벨 문항", hd1 and hd1["qlv"])
            page.evaluate("""() => { Session.clear(); Store.state.xp = %d; Store.state.dailyStage = 1;
              Store.state.dailyStageBest = { '1': 9 }; Store.state.days = {}; Store.save();
              App.go('home', {replace:true}); }""" % xp0)
            page.wait_for_timeout(300)

            # v1.8.4 — 마지막 세 문제 이어 풀기와 오늘 결과 재조회
            for n in (10, 11, 12):
                page.evaluate("""n => {
                  const date = UI.date.today();
                  Store.state.days = {};
                  const d = Store.beginDay(date);
                  d.stage = 1;
                  const items = Store.dailySet(date, Store.nextRun(), 1);
                  Store.saveDayProgress(date, n - 1, items.slice(0,n).map(q=>({id:q.id,ok:false})));
                  App.go('home', {replace:true});
                  document.querySelector('.gnode[data-n="1"]').click();
                }""", n)
                page.click('[data-act="booster:pick"][data-k="none"]')
                if n < 12:
                    check(page.evaluate("()=>[Session.index()+1, Session.get().results.length]") == [n+1,n],
                          f"{n}문제 채점 뒤 {n+1}번부터 이어 풀기")
                else:
                    check(page.evaluate("()=>App.screen==='result' && App.summary.results.length===12"),
                          "12번 채점 직후 중단한 판은 재채점 없이 정산")
                page.evaluate("()=>{Session.clear();App.go('home',{replace:true})}")
            for n in (9,10,11,12):
                page.evaluate("""n=>{
                  const date = UI.date.today();
                  Store.finishDay(date, n, n*160, { stage: 1, total: 12 });
                  const d = Store.day(date);
                  App.summary = { kind: 'daily', date: date, stage: 1, items: Store.dailySet(date, 0, 1),
                    results: (d && d.results) ? d.results : [], correct: n, score: n*160, total: 12, reviewing: true };
                  App.go('result');
                }""", n)
                check(page.evaluate("()=>[App.summary.total,document.querySelectorAll('.rs-stars b.on').length]")==[12,n-9],
                      f"오늘 결과 {n}/12 별 {n-9}개")
            page.evaluate("()=>{Store.state.days={};Store.state.dayResults={};Store.save();App.go('home',{replace:true})}")

            # ── v1.8.7 지난 결과: 날짜별 누적·정렬·보존·동기화·상세 ──
            print("\n[v1.8.7] 지난 결과 — 오늘·어제·그저께·날짜별 기록")
            rlog = page.evaluate("""() => {
              Store.state.days = {}; Store.state.dayResults = {};
              const t = UI.date.today();
              const key = (n) => UI.date.keyOf(UI.date.addDays(UI.date.parseKey(t), -n));
              [[0, 10, 1600], [1, 12, 2000], [2, 8, 1200], [5, 9, 1400]].forEach(([n, c, s]) => {
                Store.finishDay(key(n), c, s, { stage: n + 1, total: 12, xp: c * 40, coins: 20 });
              });
              const sum = Store.resultSummary();
              return { days: sum.days, label: sum.label, dates: sum.log.map((r) => r.date),
                       key: [0, 1, 2, 5].map(key), corrects: sum.log.map((r) => r.correct),
                       stars: sum.log.map((r) => r.stars), stages: sum.log.map((r) => r.stage),
                       xp: sum.log.map((r) => r.xp), coins: sum.log.map((r) => r.coins),
                       payload: Sync.payload().results || {}, size: Object.keys(Sync.payload().results || {}).length };
            }""")
            check(rlog["days"] == 4 and rlog["dates"] == rlog["key"],
                  "지난 결과 4일 · 최신 날짜가 위(오늘→어제→그저께→5일 전)", rlog)
            check(rlog["label"] == "오늘 10/12" and rlog["corrects"] == [10, 12, 8, 9],
                  "홈 부제 '오늘 10/12' · 날짜별 맞힌 개수", rlog)
            check(rlog["stars"] == [1, 3, 0, 0] and rlog["stages"] == [1, 2, 3, 6],
                  "날짜별 별점(10→1·12→3·8→0·9→0)과 그날 단계", rlog)
            check(rlog["xp"][0] == 400 and rlog["coins"][0] == 20 and rlog["size"] == 4
                  and rlog["payload"].get(rlog["key"][0], {}).get("correct") == 10,
                  "날짜별 XP·코인이 남고 계정 payload.results 에도 올라감", rlog)

            better = page.evaluate("""() => {
              const t = UI.date.today();
              Store.finishDay(t, 12, 1920, { stage: 1, total: 12, xp: 100, coins: 30 });
              const now = Store.resultSummary().today;
              Store.finishDay(t, 4, 640, { stage: 1, total: 12, xp: 10, coins: 5 });
              const after = Store.resultSummary().today;
              return { correct: now.correct, score: now.score, xp: now.xp, coins: now.coins,
                       sameCorrect: after.correct, sameScore: after.score, xp2: after.xp };
            }""")
            check(better["correct"] == 12 and better["score"] == 1920 and better["xp"] == 500,
                  "같은 날 더 잘 픈 기록이 남고 XP·코인은 합산", better)
            check(better["sameCorrect"] == 12 and better["sameScore"] == 1920 and better["xp2"] == 510,
                  "같은 날 더 낮은 기록으로는 맞힌 수·점수가 내려가지 않음(재풀이)", better)

            keep = page.evaluate("""() => {
              const old = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(UI.date.today()), -70));
              Store.state.dayResults[old] = { date: old, stage: 1, correct: 12, total: 12, score: 1920, xp: 1, coins: 1, stars: 3, done: true, at: 1 };
              Store.pruneDayResults();
              return { old: !!Store.state.dayResults[old], days: Store.resultSummary().days };
            }""")
            check(keep["old"] is False and keep["days"] == 4,
                  "60일이 지난 날짜 기록은 정리(최근 60일 유지)", keep)

            rules187 = (ROOT / "firestore.rules").read_text(encoding="utf-8")
            um187 = re.search(r"match /users/\{uid\}.*?allow delete", rules187, re.S)
            um187_txt = um187.group(0) if um187 else ""
            check("results" in re.findall(r"'([A-Za-z_]+)'", um187_txt)
                  and "request.resource.data.results is map" in um187_txt
                  and "request.resource.data.results.size() <= 40" in um187_txt,
                  "규칙 users 허용 목록에 results · map·40개 이하 검증", um187_txt[-160:])
            kt187 = (ROOT / "app/src/main/java/com/jclab/choseongquiz/FirebaseSync.kt").read_text(encoding="utf-8")
            check('doc["results"] = toFire(it)' in kt187, "네이티브 users 쓰기에도 results 포함")
            mer = page.evaluate("""() => {
              const y = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(UI.date.today()), -1));
              const before = Store.resultSummary().log.filter((r) => r.date === y)[0];
              Store.mergeCloudDayResults({ [y]: { date: y, stage: 2, correct: 12, total: 12, score: 2100, xp: 300, coins: 40 } });
              const after = Store.resultSummary().log.filter((r) => r.date === y)[0];
              return { before: before && before.score, after: after && after.score, correct: after && after.correct, stars: after && after.stars };
            }""")
            check(mer["after"] == 2100 and mer["correct"] == 12 and mer["stars"] == 3,
                  "계정에서 받은 날짜별 결과(mergeCloudDayResults)를 더 좋은 값으로 합침", mer)

            page.evaluate("() => { UI.closeSheet(true); App.go('home', {replace:true}); }")
            page.wait_for_timeout(300)
            page.click('[data-act="results:sheet"]')
            page.wait_for_timeout(320)
            sheet187 = page.evaluate("""() => ({ rows: [].map.call(document.querySelectorAll('.rl-row'), (e) => e.innerText.replace(/\\s+/g, ' ').trim()),
              sum: (document.querySelector('.rl-sum') || {}).innerText || '', dates: [].map.call(document.querySelectorAll('.rl-row'), (e) => e.dataset.d) })""")
            check(len(sheet187["rows"]) == 4 and "오늘" in sheet187["rows"][0] and "어제" in sheet187["rows"][1]
                  and "그저께" in sheet187["rows"][2],
                  "지난 결과 시트: 오늘·어제·그저께 순서로 날짜별 결과", sheet187)
            check("총 4일 기록" in sheet187["sum"] and "최고 12/12" in sheet187["sum"],
                  "시트 상단에 총 기록 일수·최고 기록", sheet187["sum"])
            page.click('.rl-row:nth-child(2)')
            page.wait_for_timeout(300)
            det = page.evaluate("""() => ({ txt: document.querySelector('.sheet').innerText,
              kv: [].map.call(document.querySelectorAll('.rl-kv > div'), (e) => e.innerText.replace(/\\s+/g, ' ')),
              stars: document.querySelectorAll('.rl-big .rl-stars b.on').length,
              replay: !!document.querySelector('[data-act="results:replay"]'),
              wrong: !!document.querySelector('[data-act="results:wrong"]') })""")
            check("어제 결과" in det["txt"] and det["stars"] == 3 and len(det["kv"]) == 4,
                  "어제 행 → 그날 상세(별 3·점수·XP·코인 4칸)", det)
            check(det["replay"] and "그날 문제 다시 풀기" in det["txt"],
                  "상세에서 '그날 문제 다시 풀기'(14일 이내)", det["txt"][-120:])
            page.click('[data-act="results:replay"]')
            page.wait_for_timeout(420)
            rep187 = page.evaluate("""() => { const s = Session.get(); return s ? { kind: s.kind, date: s.date, n: s.items.length, scr: App.screen } : null; }""")
            check(bool(rep187) and rep187["kind"] == "archive" and rep187["scr"] == "quiz" and rep187["n"] == 12,
                  "그날 문제 다시 풀기 → 그 날짜 세트 12문제 시작", rep187)
            page.evaluate("() => { Session.clear(); UI.closeSheet(true); App.state.stack = []; App.go('home', {replace:true}); }")
            page.wait_for_timeout(260)

            # 12문제 중 10개부터 통과
            ps = page.evaluate("""() => {
              const s = Store.stageStars;
              return { pass: Store.STAGE_PASS, stars: [9, 10, 11, 12, 8].map((n) => s(n, 12)),
                       scaled: [s(5, 5), s(4, 5)] };
            }""")
            check(ps["pass"] == 10, "스테이지 통과 기준 10문제(#7459)", ps["pass"])
            check(ps["stars"] == [0, 1, 2, 3, 0], "별 개수 12→3 · 11→2 · 10→1 · 9이하 0(#7459)", ps["stars"])
            check(ps["scaled"] == [3, 1], "12문제가 아닌 판은 12문제 기준으로 환산(#7459)", ps["scaled"])
            fs = page.evaluate("""() => {
              Store.state.dailyStage = 2; Store.state.dailyStageBest = {};
              Store.save();
              const a = Store.finishDailyStage(3, 9);        /* 9문제 → 미통과 */
              const adv7 = Store.dailyStageCleared();
              const b = Store.finishDailyStage(3, 10);       /* 10문제 → 통과 */
              return { a: a, b: b, adv7: adv7, adv8: Store.dailyStageCleared(),
                       best7: Store.dailyStageBest(3) };
            }""")
            check(fs["a"] is False and fs["adv7"] == 2, "9문제로는 그 단계 통과 못함(#7459)", fs)
            check(fs["b"] is True and fs["adv8"] == 3, "10문제면 그 단계 통과 → 다음 단계 해금(#7459)", fs)
            st2 = page.evaluate("""() => {
              Store.state.dailyStage = 3; Store.state.dailyStageBest = { '3': 10 };
              Store.save(); App.go('home', {replace:true});
              const read = (n) => { const e = document.querySelector('.gnode[data-n="' + n + '"]');
                return e ? e.querySelectorAll('.gstars b').length : -1; };
              const ten = read(3);                         /* 10문제 → 별 1 */
              Store.state.dailyStageBest = { '3': 12 }; Store.save();
              App.go('home', {replace:true});
              const twelve = read(3);                      /* 12문제 → 별 3 */
              Store.state.dailyStageBest = { '3': 9 }; Store.save();
              App.go('home', {replace:true});
              const nine = read(3);                        /* 9문제 → 별 0 */
              return { ten: ten, twelve: twelve, nine: nine };
            }""")
            page.wait_for_timeout(200)
            check(st2 == {"ten": 1, "twelve": 3, "nine": 0},
                  "홈 지도 노드 별 — 12문제 3별 · 10문제 1별 · 9문제 0별(#7459)", st2)
            page.evaluate("""() => { Store.state.dailyStage = 1; Store.state.dailyStageBest = { '1': 9 };
              Store.save(); App.go('home', {replace:true}); }""")
            page.wait_for_timeout(260)

            pg = page.evaluate("""() => {
              Session.clear();
              Store.addItem('time', 2);
              Pvp.begin('ai');
              const s = Pvp.state;
              Pvp.useItem('time');
              if (s.q.answerMode === 'choseong') {
                for (let i = 0; i < s.q.answer.length; i++) s.tiles[i] = s.q.answer[i];
                Pvp.submit();
              } else { s.chosen = s.q.answer; Pvp.submit(); }
              const g = Pvp.state.lastGrade || {};
              return { gain: g.gain || 0, speed: g.speed || 0, left: s.left, qTime: s.qTime };
            }""")
            check(pg["gain"] <= 150 and pg["speed"] <= 50, "시간 +5초 뒤에도 속도 보너스 상한 50 유지", pg)
            page.evaluate("() => { Pvp.cancel(); }")
            page.wait_for_timeout(300)

            # v1.7.8 #8513 — 강제 전면 광고 제거로 설정의 '강제 광고 제거' 줄 삭제 · 기존 removeAds 데이터 호환
            page.evaluate("() => { Store.state.removeAds = true; Store.save(); App.go('settings'); }")
            page.wait_for_timeout(260)
            row = page.evaluate("""() => ({
              rm: !!document.querySelector('[data-act="about:removeads"]'),
              txt: document.querySelector('.scr.on').innerText
            })""")
            check(row["rm"] is False and "강제 광고 제거" not in row["txt"],
                  "설정 화면에서 '강제 광고 제거' 줄 제거(기존 removeAds 데이터도 오류 없음)", row["txt"][-120:])
            page.evaluate("() => { Store.state.removeAds = false; Store.save(); App.go('home', {replace:true}); }")
            page.wait_for_timeout(240)

            print("\n[Q15] v1.6.4 편지 수령·삭제 계정 동기화(#7040-1)")
            rules_txt = (ROOT / "firestore.rules").read_text(encoding="utf-8")
            um = re.search(r"match /users/\{uid\}.*?allow delete", rules_txt, re.S)
            um_txt = um.group(0) if um else ""
            check("letters" in re.findall(r"'([A-Za-z_]+)'", um_txt), "규칙 users 허용 목록에 letters")
            check("request.resource.data.letters is map" in um_txt
                  and "request.resource.data.letters.size() <= 200" in um_txt,
                  "규칙이 letters 를 map·200개 이하로 검증", um_txt[-200:])

            pre = page.evaluate("""() => {
              Store.state.letters = { 'welcome-1': { read: true, at: 1700000000000 } };
              Store.save();
              const p = Sync.payload();
              return { ready: Sync.lettersReady(), has: 'letters' in p, keys: Object.keys(p) };
            }""")
            check(pre["ready"] is False and pre["has"] is False,
                  "클라우드 값을 받기 전에는 letters 를 올리지 않음(빈 기기가 기록을 덮어쓰지 않게)", pre)

            synced = page.evaluate("""() => {
              Remote.applyConfig({ letters: [
                { id: 'welcome-1', title: '환영', body: '본문', target: { type: 'all' },
                  reward: { chest: 'rare', coins: 100 }, at: 1700000000000 },
                { id: 'gift-2', title: '선물', body: '본문', target: { type: 'all' },
                  reward: { coins: 500 }, at: 1700000100000 },
                { id: 'note-3', title: '안내', body: '본문', target: { type: 'all' }, at: 1700000300000 }
              ] });
              /* 다른 기기에서 이미 받은 선물(gift-2)과 지운 편지(welcome-1) */
              window.ChoseongNative.onUserState(JSON.stringify({ letters: {
                'gift-2': { read: true, claimed: true, claimedAt: 1700000200000 },
                'welcome-1': { read: true, claimed: true, deleted: true }
              } }));
              const g2 = Store.letter('gift-2') || {};
              return {
                ready: Sync.lettersReady(),
                claim2: { read: g2.read, claimed: g2.claimed },
                visible: Store.lettersVisible().map((l) => l.id),
                counts: Store.letterCounts(),
                again: Store.letterClaim('gift-2'),
                payload: Sync.payload().letters || {}
              };
            }""")
            check(synced["ready"] is True, "클라우드 값을 받으면 letters 동기화 시작")
            check(synced["claim2"]["claimed"] is True and synced["claim2"]["read"] is True,
                  "다른 기기에서 받은 선물이 이 기기에서도 '받음'·'읽음'", synced["claim2"])
            check(synced["counts"]["claimable"] == 0, "다른 기기에서 받은 선물은 다시 받을 수 없음", synced["counts"])
            check(synced["again"]["ok"] is False and synced["again"]["reason"] == "done",
                  "같은 편지 다시 받기 거부(reason=done)", synced["again"])
            check("welcome-1" not in synced["visible"], "다른 기기에서 지운 편지는 이 기기에서도 숨김", synced["visible"])
            check(synced["payload"].get("gift-2", {}).get("claimed") is True
                  and synced["payload"].get("welcome-1", {}).get("deleted") is True,
                  "합친 상태가 payload 로 다시 올라감(기기 → 계정)", synced["payload"])

            local_only = page.evaluate("""() => {
              Store.letterRead('note-3');
              Sync.pushUser(true);
              return Sync.payload().letters || {};
            }""")
            check(local_only.get("note-3", {}).get("read") is True,
                  "이 기기에서 읽은 편지도 계정으로 올라감(다른 기기가 이어받음)", local_only)

            tidy = page.evaluate("""() => {
              Store.state.letters['__extra'] = {};
              Store.state.letters['bad.id'] = { read: true };
              Store.state.letters['deep-4'] = { read: true, junk: { a: 1 }, at: 1700000400000 };
              const s = Store.lettersState();
              return { extra: '__extra' in s, dot: 'bad.id' in s, deep: s['deep-4'] || null };
            }""")
            check(not tidy["extra"] and not tidy["dot"],
                  "Firestore 필드 이름에 못 쓰는 id 는 올리지 않음(쓰기 전체 거부 방지)", tidy)
            check(tidy["deep"] == {"read": True, "at": 1700000400000},
                  "편지 상태는 read·claimed·deleted·시각만 전송", tidy["deep"])

            kt = (ROOT / "app/src/main/java/com/jclab/choseongquiz/FirebaseSync.kt").read_text(encoding="utf-8")
            check('doc["letters"] = letterMap(it)' in kt and 'private fun letterMap(' in kt,
                  "네이티브(앱) users 쓰기에도 편지 상태 포함(다음 APK 빌드 반영)")
            page.evaluate("""() => {
              Store.state.letters = {};
              Store.save();
              App.go('home', {replace:true});
            }""")
            page.wait_for_timeout(220)

            # v1.6.5 — GA4 웹 스트림(초성상식 관리자 · G-RGLH4SN01M) 태그가 세 진입 HTML 의 <head> 에 한 번씩
            print("\n[GA4 웹 태그 — G-RGLH4SN01M]")
            for rel in ("index.html", "app/src/main/assets/www/index.html", "admin/index.html"):
                html = (ROOT / rel).read_text(encoding="utf-8")
                head = html.split("</head>", 1)[0]
                check(head.count("googletagmanager.com/gtag/js?id=G-RGLH4SN01M") == 1
                      and head.count("gtag('config', 'G-RGLH4SN01M')") == 1,
                      "GA4 태그가 <head> 에 한 번씩 — %s" % rel)
            screens_ver = re.search(r"var APP_VERSION = '([0-9.]+)';",
                                    (WWW / "js" / "screens.js").read_text(encoding="utf-8"))
            for rel in ("index.html", "app/src/main/assets/www/index.html"):
                html = (ROOT / rel).read_text(encoding="utf-8")
                check(screens_ver is not None
                      and "js/screens.js?v=%s" % screens_ver.group(1) in html,
                      "화면 자산 쿼리 = APP_VERSION — %s" % rel, screens_ver.group(1) if screens_ver else None)

            # v1.7.1 — 확장 팩 240문항(12주제 × 10 × 2레벨) · 스테이지 10단계 자동 프리페치
            print("\n[Q16] v1.7.1 확장 팩 240문항 · 스테이지 10단계 자동 프리페치")
            pv = page.evaluate("""() => ({
              ver: (window.Screens && Screens.APP_VERSION) || window.APP_VERSION || '',
              tag: window.APP_VERSION_TAG,
              packs: (Prefetch.PACKS || []).map((p) => ({ lv: p.lv, file: p.file, levels: p.levels, count: p.count }))
            })""")
            check(pv["ver"] == "1.8.10", "APP_VERSION 1.8.10", pv)
            check(pv["tag"] == "1.8.10", "문제 팩 캐시 태그 APP_VERSION_TAG = 1.8.10", pv)
            check(bool(pv["packs"]) and pv["packs"][0]["count"] == 240
                  and pv["packs"][0]["levels"] == [11, 12]
                  and pv["packs"][0]["file"] == "data/packs/lv11.json",
                  "PACKS 메타 240문항 · Lv.11~12", pv["packs"])
            for rel in ("index.html", "app/src/main/assets/www/index.html"):
                html = (ROOT / rel).read_text(encoding="utf-8")
                check("prefetch.js?v=1.8.10" in html and "APP_VERSION_TAG = '1.8.10'" in html,
                      "프리페치 자산·태그 쿼리 1.8.10 — %s" % rel)

            # 10단계 진입 전(프로필 Lv.1 · 8단계 클리어 = 9단계)에는 팩이 필요 없고 받지 않는다
            pre = page.evaluate("""() => {
              const keep = {
                xp: Store.state.xp, dailyStage: Store.state.dailyStage,
                dailyStageBest: JSON.parse(JSON.stringify(Store.state.dailyStageBest || {})),
                days: JSON.parse(JSON.stringify(Store.state.days || {})),
                stages: JSON.parse(JSON.stringify(Store.state.stages || {})),
                packNeed: Store.state.packNeed
              };
              window.__packKeep = keep;
              Store.state.xp = 0; Store.state.dailyStage = 8;
              Store.state.dailyStageBest = {}; Store.state.days = {}; Store.state.stages = {};
              Store.state.packNeed = 0; Store.save();
              Prefetch.reset();
              const lvl = Store.dailyStageLevel();
              const need = Store.needsPack();
              const maybe = Prefetch.maybe();
              App.go('home', {replace: true});
              return { lvl: lvl, need: need, maybe: maybe, loaded: Prefetch.status().loaded,
                       nodes: [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n) };
            }""")
            check(pre["lvl"] == 9 and pre["need"] is False and pre["maybe"] is False and not pre["loaded"],
                  "9단계(프로필 Lv.1)에서는 아직 팩을 받지 않는다", pre)
            check("10" in pre["nodes"], "지도에 다음 10단계 노드 표시", pre["nodes"])
            page.wait_for_timeout(120)
            page.evaluate("""() => { const n = document.querySelector('.gnode[data-n="10"]'); if (n) n.click(); }""")
            page.wait_for_timeout(250)
            page.click('[data-act="booster:pick"][data-k="none"]')
            page.wait_for_timeout(120)
            at10 = page.evaluate("""async () => {
              const s = Session.get();
              const t0 = Date.now();
              while (Prefetch.status().loading && Date.now() - t0 < 4000) await new Promise((r) => setTimeout(r, 30));
              const st = Prefetch.status();
              const b = window.QUESTIONS_BANK ? window.QUESTIONS_BANK.items : [];
              return { stage: s ? s.stage : null, kind: s ? s.kind : null,
                       need: Store.needsPack(), asked: st.asked, loaded: st.loaded.slice(), count: st.count,
                       lv11: b.filter((q) => q.level === 11).length, lv12: b.filter((q) => q.level === 12).length };
            }""")
            check(at10["stage"] == 10 and at10["kind"] == "daily", "10단계 노드 → 10단계 시작", at10)
            check(at10["need"] is True, "10단계 진입 시 needsPack() = true", at10)
            check("data/packs/lv11.json" in at10["loaded"] and at10["count"] == 240,
                  "10단계 진입 → lv11.json 240문항 자동 프리페치", at10)
            check(at10["lv11"] == 120 and at10["lv12"] == 120,
                  "프리페치 후 문제은행에 Lv.11 120 · Lv.12 120 합쳐짐", [at10["lv11"], at10["lv12"]])

            cleared = page.evaluate("""() => {
              Session.clear(); UI.closeSheet(true);
              Store.state.packNeed = 0; Store.state.dailyStage = 8; Store.save();
              const before = Store.needsPack();
              const ok = Store.finishDailyStage(9, 12);
              return { before: before, ok: ok, stage: Store.dailyStageLevel(), need: Store.needsPack(),
                       packLv: Store.packLevel() };
            }""")
            check(cleared["before"] is False and cleared["ok"] is True
                  and cleared["stage"] == 10 and cleared["need"] is True and cleared["packLv"] >= 10,
                  "9단계 클리어 → 10단계 진입 시 needsPack()·packLevel 10", cleared)
            cat10 = page.evaluate("""() => {
              Store.state.dailyStage = 1; Store.state.packNeed = 0; Store.state.stages = {};
              for (let n = 1; n <= 9; n++) Store.state.stages['역사:' + n] = { best: 12, correct: 12, done: true, at: '2026-12-16' };
              Store.save();
              return { frontier: Store.frontier('역사'), need: Store.needsPack(), packLv: Store.packLevel() };
            }""")
            check(cat10["frontier"] == 10 and cat10["need"] is True and cat10["packLv"] >= 10,
                  "주제별 스테이지 10단계 클리어 후에도 needsPack() = true", cat10)
            page.evaluate("""() => {
              const k = window.__packKeep;
              Store.state.xp = k.xp; Store.state.dailyStage = k.dailyStage;
              Store.state.dailyStageBest = k.dailyStageBest; Store.state.days = k.days;
              Store.state.stages = k.stages; Store.state.packNeed = k.packNeed;
              Store.save(); delete window.__packKeep;
              Session.clear(); UI.closeSheet(true); App.go('home', {replace: true});
            }""")
            page.wait_for_timeout(200)

            # ── v1.7.3 통합 회귀 검사 ────────────────────────────────
            print("\n[Q17] v1.7.3 지난문제·전화면배너·보상형광고·7917·7951·7964·7980·7991 · v1.7.8 강제 전면 광고 제거")
            page.evaluate("""() => {
              UI.closeSheet(true); Session.clear(); App.state.stack = [];
              App.go('home', {replace:true});
            }""")
            page.wait_for_timeout(260)
            rd = page.evaluate("() => ({ i: Remote.state.ads.interstitial, iv: Remote.state.ads.interstitialInterval, on: Remote.interstitialInterval(), ab: Remote.state.flags.abTest.on, banner: Remote.adsOn('banner'), iOn: Remote.adsOn('interstitial'), reward: Remote.adsOn('rewarded') })")
            check(rd["i"] is False and rd["iv"] == 0 and rd["on"] == 0 and rd["ab"] is False
                  and rd["banner"] is True and rd["iOn"] is False and rd["reward"] is True,
                  "v1.7.8 기본값: 강제 전면 광고 OFF(간격 0) · 배너·보상형 ON(#8513)", rd)

            # v1.7.8 #8513 — 예전 Firestore 값(interstitial:true · 4/2/3판마다 · A/B 켜짐)이 남아 있어도 항상 OFF로 읽는다
            mig = page.evaluate("""() => {
              const keep = JSON.parse(JSON.stringify({ ads: Remote.state.ads, flags: Remote.state.flags }));
              const out = {};
              Remote.applyConfig({ ads: { interstitial: true, interstitialInterval: 5 }, flags: { abTest: { on: false, everyA: 2, everyB: 4 } } });
              out.v177 = { i: Remote.state.ads.interstitial, iv: Remote.interstitialInterval(), on: Remote.adsOn('interstitial') };
              Remote.applyConfig({ ads: { interstitial: true, interstitialInterval: 4 }, flags: { abTest: { on: false, everyA: 2, everyB: 4 } } });
              out.v173 = { i: Remote.state.ads.interstitial, iv: Remote.interstitialInterval() };
              Remote.applyConfig({ ads: { interstitial: true, interstitialInterval: 2 }, flags: { abTest: { on: true, everyA: 2, everyB: 4 } } });
              out.v172 = { i: Remote.state.ads.interstitial, iv: Remote.interstitialInterval(), ab: Remote.state.flags.abTest.on };
              Remote.applyConfig({ ads: { interstitial: true, interstitialInterval: 3 }, flags: { abTest: { on: false, everyA: 2, everyB: 4 } } });
              out.custom = { i: Remote.state.ads.interstitial, iv: Remote.interstitialInterval() };
              Remote.applyConfig({ ads: keep.ads, flags: keep.flags });
              return out;
            }""")
            check(all(mig[k]["i"] is False and mig[k]["iv"] == 0 for k in ("v177", "v173", "v172", "custom"))
                  and mig["v177"]["on"] is False and mig["v172"]["ab"] is False,
                  "v1.7.8 마이그레이션: 예전 Firestore 전면 값(5/4/2/3판·A/B)이 남아 있어도 항상 OFF · 간격 0(#8513)", mig)

            # v1.7.8 — 결과 화면에서 홈으로 갈 때 강제 전면 광고 호출 0 · UI.bridge.interstitial 은 no-op
            inter = page.evaluate("""() => {
              window.__ic = 0;
              if (!window.__origInter) window.__origInter = UI.bridge.interstitial;
              UI.bridge.interstitial = function (done) { window.__ic++; if (done) done(); };
              function fakeHome() {
                let b = document.getElementById('__fakeHome');
                if (!b) { b = document.createElement('button'); b.id = '__fakeHome'; b.setAttribute('data-act', 'result:home'); b.style.display = 'none'; document.body.appendChild(b); }
                b.click();
              }
              const out = {};
              const save = (o) => { Store.state.plays = o.plays; Store.state.removeAds = !!o.rm; Store.state.skipAllAds = !!o.sk; Store.save(); };
              save({ plays: 4 }); window.__ic = 0; fakeHome(); out.p4 = window.__ic;
              save({ plays: 5 }); window.__ic = 0; fakeHome(); out.p5 = window.__ic;
              save({ plays: 10 }); window.__ic = 0; fakeHome(); out.p10 = window.__ic;
              save({ plays: 5, rm: true }); window.__ic = 0; fakeHome(); out.rm5 = window.__ic;
              save({ plays: 5, sk: true }); window.__ic = 0; fakeHome(); out.sk5 = window.__ic;
              save({ plays: 0 });
              UI.bridge.interstitial = window.__origInter;
              let doneCalled = false;
              UI.bridge.interstitial(function () { doneCalled = true; });
              out.noop = doneCalled;
              return out;
            }""")
            check(inter["p4"] == 0 and inter["p5"] == 0 and inter["p10"] == 0 and inter["rm5"] == 0 and inter["sk5"] == 0,
                  "v1.7.8 결과→홈 강제 전면 광고 호출 0 (모든 판 수에서)(#8513)", inter)
            check(inter["noop"] is True, "UI.bridge.interstitial 은 호환용 no-op로 done()만 호출(#8513)", inter)

            # 상점 상품명·가격·설명 — v1.7.8 #8513 강제 광고 제거 패스 제외 · 올인원 스킵 설명 정리
            shop_products = page.evaluate("""() => {
              const m = {}; Store.shopItems().forEach(p => { m[p.id] = p; });
              return { ids: Object.keys(m), rm: !!m.removeads, sk: m.skipallads, speed: m.chestspeed, auto: m.chestauto7 };
            }""")
            check(shop_products["rm"] is False and "removeads" not in shop_products["ids"],
                  "v1.7.8 상점 목록에서 강제 광고 제거 패스 제외(#8513)", shop_products["ids"])
            check(bool(shop_products["sk"]) and shop_products["sk"]["name"] == "올인원 광고 스킵 패스" and shop_products["sk"]["krw"] == 25000
                  and shop_products["sk"]["desc"] == "보상형 광고 시간당 10회 즉시 스킵 (1시간마다 충전)",
                  "v1.7.8 올인원 광고 스킵 패스 ₩25,000 · 설명 '보상형 광고 시간당 10회 즉시 스킵 (1시간마다 충전)'(#8513)", shop_products["sk"])
            check(bool(shop_products["speed"]) and shop_products["speed"]["coin"] == 400 and shop_products["speed"]["item"] == "chestspeed",
                  "상점 보물상자 시간 가속권(#7917)", shop_products["speed"])
            check(bool(shop_products["auto"]) and shop_products["auto"]["coin"] == 1200 and shop_products["auto"]["krw"] == 1900,
                  "상점 보물상자 자동 열기 7일(#7917)", shop_products["auto"])
            icons = page.evaluate("""() => {
              const s = ItemIcon.pic('chestspeed', 40), a = ItemIcon.pic('chestauto', 40);
              return { s: s.indexOf('<svg') >= 0 && s !== ItemIcon.pic('chest', 40), a: a.indexOf('<svg') >= 0 && a !== s,
                       ts: ItemIcon.tone('chestspeed'), ta: ItemIcon.tone('chestauto') };
            }""")
            check(icons["s"] and icons["a"], "상자 가속·자동 열기 전용 SVG 아이콘(#7917)", icons)

            # v1.7.8 — removeads 는 더 이상 판매하지 않지만 기존 구매 데이터 호환 · skipallads 구매는 그대로
            buys = page.evaluate("""() => {
              Store.state.removeAds = false; Store.state.skipAllAds = false; Store.state.coins = 0; Store.save();
              const r1 = Store.buyProduct('removeads', 'krw');
              const a = { ok: r1.ok, reason: r1.reason, rm: Store.state.removeAds, sk: Store.state.skipAllAds };
              const r2 = Store.buyProduct('skipallads', 'krw');
              const b = { ok: r2.ok, krw: r2.krw, rm: Store.state.removeAds, sk: Store.state.skipAllAds, skip: Store.adSkipState() };
              /* 예전에 구매한 테스트 데이터(removeAds:true)가 있어도 홈·프로필·설정·상점이 오류 없이 그려진다 */
              Store.state.removeAds = true; Store.save();
              let err = '', foot = '';
              for (const scr of ['home', 'profile', 'settings', 'shop']) {
                try { App.go(scr); } catch (e) { err += scr + ':' + (e.message || e) + ';'; }
                if (scr === 'profile') { const f = document.querySelector('.pf-foot'); foot = f ? f.innerText : '__nofoot__'; }
              }
              App.go('home');
              return { a: a, b: b, err: err, foot: foot };
            }""")
            check(buys["a"]["ok"] is False and buys["a"]["rm"] is False,
                  "v1.7.8 강제 광고 제거 패스는 판매하지 않음(buyProduct ok:false)", buys["a"])
            check(buys["b"]["ok"] and buys["b"]["krw"] == 25000 and buys["b"]["sk"] is True and buys["b"]["skip"]["left"] == 10,
                  "올인원 광고 스킵 패스 구매 ₩25,000 → skipAllAds · 스킵 10회 충전(#7951·#7980)", buys["b"])
            check(buys["err"] == "" and "강제 광고 제거 사용 중" not in buys["foot"],
                  "v1.7.8 기존 removeAds 구매 데이터 호환: 홈·프로필·설정·상점 오류 없음 · 프로필 문구 정리(#8513)", {"err": buys["err"], "foot": buys["foot"]})

            # 올인원 스킵: 10회 즉시 스킵 → 1시간 쿨다운 → 일반 보상형 광고 폴백
            skiprun = page.evaluate("""() => {
              Store.state.skipAllAds = true; Store.state.adSkip = { left: 10, cooldownUntil: 0 };
              Store.state.adDaily = { date: UI.date.today(), count: 0 }; Store.save();
              UI.closeSheet(true);
              const out = { oks: [], sheets: [] };
              for (let i = 0; i < 10; i++) {
                let got = null;
                UI.bridge.rewarded('skip' + i, (ok) => { got = ok; });
                out.oks.push(got);
                out.sheets.push(!!document.querySelector('#layer.on .sheet'));
              }
              out.skipAfter10 = Store.adSkipState();
              out.dailyAfter10 = Store.adDailyState();
              window.__fb = null;
              UI.bridge.rewarded('fallback', (ok) => { window.__fb = ok; });
              out.sheetOnFallback = !!(document.querySelector('#layer.on .sheet'));
              out.grantBtn = !!document.querySelector('[data-act="ad:grant"]');
              return out;
            }""")
            check(all(x is True for x in skiprun["oks"]) and all(x is False for x in skiprun["sheets"]),
                  "올인원 스킵: 보상형 10회 광고 없이 즉시 보상(#7980)", skiprun["oks"])
            check(skiprun["skipAfter10"]["left"] == 0 and skiprun["skipAfter10"]["canSkip"] is False
                  and 3500 <= skiprun["skipAfter10"]["cooldownLeft"] <= 3600,
                  "10회 스킵 후 1시간(3,600초) 쿨다운 진입(#7980)", skiprun["skipAfter10"])
            check(skiprun["dailyAfter10"]["count"] == 10, "무료 스킵도 하루 50회에 합산(#7991)", skiprun["dailyAfter10"])
            check(skiprun["sheetOnFallback"] and skiprun["grantBtn"], "쿨다운 중에는 일반 보상형 광고로 폴백(#7980)", skiprun)
            page.click('[data-act="ad:grant"]')
            page.wait_for_timeout(250)
            fb = page.evaluate("() => ({ ok: window.__fb, daily: Store.adDailyState(), skip: Store.adSkipState() })")
            check(fb["ok"] is True and fb["daily"]["count"] == 11 and fb["skip"]["left"] == 0,
                  "쿨다운 중 일반 광고 시청 성공 → 보상 지급·하루 횟수 증가(#7980)", fb)
            page.evaluate("() => UI.closeSheet(true)")

            # 하루 50회 상한
            cap = page.evaluate("""() => {
              Store.state.adDaily = { date: UI.date.today(), count: 50 }; Store.save();
              window.__cap = 'unset';
              UI.bridge.rewarded('cap', (ok) => { window.__cap = ok; });
              return { sheet: !!document.querySelector('#layer.on .sheet') };
            }""")
            page.wait_for_timeout(120)
            cap_r = page.evaluate("() => ({ r: window.__cap, daily: Store.adDailyState() })")
            toast_txt = page.inner_text('#toasts') if page.locator('#toasts').count() else ''
            check(cap_r["r"] is False and cap["sheet"] is False and "50회" in toast_txt and "내일" in toast_txt,
                  "보상형 광고 하루 50회 상한: 호출 없이 안내(#7991)", {"cap": cap_r, "toast": toast_txt[:80]})
            page.evaluate("() => { Store.state.adDaily = { date: UI.date.today(), count: 0 }; Store.state.skipAllAds = false; Store.state.removeAds = false; Store.save(); }")

            # 상점 일일 무료 보상 3회
            page.evaluate("""() => {
              UI.closeSheet(true); Store.state.coins = 0; Store.state.shopAdDate = ''; Store.state.shopAdUsed = 0;
              Store.state.chars = {}; Store.state.shards = {}; Store.save(); App.go('shop', {replace:true});
            }""")
            page.wait_for_timeout(300)
            check(page.is_visible('[data-act="shop:adfree"]') and "광고 보고 무료 보상 받기" in page.inner_text('.shop-adfree')
                  and "0 / 3" in page.inner_text('.shop-adfree'), "상점 맨 위 일일 무료 보상 배너(하루 3회)", page.inner_text('.shop-adfree'))
            for i in range(3):
                page.click('[data-act="shop:adfree"]')
                page.wait_for_timeout(180)
                page.click('[data-act="ad:grant"]')
                page.wait_for_timeout(260)
            sf = page.evaluate("""() => ({ coins: Store.coins(), st: Store.shopAdState(), done: !!document.querySelector('.shop-adfree.done'),
              btn: !!document.querySelector('[data-act=\"shop:adfree\"]'), txt: document.querySelector('.shop-adfree').innerText })""")
            check(sf["coins"] == 240 and sf["st"]["used"] == 3 and sf["st"]["left"] == 0 and sf["done"] and not sf["btn"],
                  "상점 무료 보상 3회: 코인 +80×3 · 랜덤 조각 · 4번째는 완료 표시(#7851)", sf)
            page.evaluate("() => { Store.state.coins = 0; Store.save(); }")
            page.evaluate("() => Store.buyProduct('chestspeed', 'coin')") if False else None
            # 출석 2배 + 연속 출석 복구 + 퀵메뉴 배지
            page.evaluate("""() => {
              UI.closeSheet(true);
              const t = UI.date.today();
              const y1 = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(t), -1));
              const y3 = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(t), -3));
              Store.state.coins = 0; Store.state.attDate = y1; Store.state.attDay = 3; Store.state.attAdDate = '';
              Store.state.adDaily = { date: t, count: 0 };
              Store.state.streak = { count: 5, best: 5, last: y3 };
              Store.state.items.shield = 0; Store.state.items.remove = 0; Store.save();
              App.go('home', {replace:true});
            }""")
            page.wait_for_timeout(280)
            ab = page.evaluate("() => { const b = document.querySelector('[data-act=\"att:open\"] .gqbadge'); return b ? b.innerText : null; }")
            check(ab == "1", "홈 출석보상 배지: 오늘 받을 보상 개수 1(#7917)", ab)
            page.click('[data-act="att:open"]'); page.wait_for_timeout(280)
            check(page.is_visible('[data-act="att:claimad"]') and page.is_visible('[data-act="att:restore"]'),
                  "출석 시트: 광고 보고 2배 받기 + 연속 기록 이어가기 버튼(#7917)", page.inner_text('.sheet')[:120])
            page.click('[data-act="att:claimad"]'); page.wait_for_timeout(180); page.click('[data-act="ad:grant"]'); page.wait_for_timeout(320)
            att2 = page.evaluate("() => ({ coins: Store.coins(), items: Store.itemCount('remove'), claimed: Store.attendanceState().claimed, adUsed: Store.attendanceAdUsed(), streak: Store.streak() })")
            check(att2["items"] == 2 and att2["claimed"] is True and att2["adUsed"] is True,
                  "출석 보상 2배: Day4 오답 절반 제거권 1 → 2개(#7851)", att2)
            page.evaluate("() => UI.closeSheet(true)"); page.wait_for_timeout(150)
            page.evaluate("() => App.go('home', {replace:true})"); page.wait_for_timeout(200)
            ab2 = page.evaluate("() => document.querySelector('[data-act=\"att:open\"] .gqbadge') ? document.querySelector('[data-act=\"att:open\"] .gqbadge').innerText : null")
            check(ab2 is None, "출석 받은 뒤 홈 배지 사라짐(#7917)", ab2)
            # 연속 출석 복구
            page.evaluate("""() => { const t = UI.date.today();
              Store.state.attDate = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(t), -3)); Store.state.attDay = 5;
              Store.state.streak = { count: 5, best: 5, last: UI.date.keyOf(UI.date.addDays(UI.date.parseKey(t), -3)) };
              Store.save(); UI.sheet(Screens.attendanceSheet()); }""")
            page.wait_for_timeout(250)
            sb = page.evaluate("() => ({ live: Store.streak(), rs: Store.streakRestoreState() })")
            check(sb["live"] == 0 and sb["rs"]["available"] is True and sb["rs"]["count"] == 5,
                  "하루 이상 빠지면 연속 출석 끊김 → 복구 가능(#7917)", sb)
            page.click('[data-act="att:restore"]'); page.wait_for_timeout(180); page.click('[data-act="ad:grant"]'); page.wait_for_timeout(400)
            sr = page.evaluate("""() => ({ live: Store.streak(), rs: Store.streakRestoreState(), next: Store.attendanceState().nextDay,
              sheet: !!document.querySelector('#layer.on .sheet') })""")
            check(sr["live"] == 5 and sr["rs"]["available"] is False and sr["next"] == 6 and sr["sheet"],
                  "광고 보고 연속 기록 이어가기: 5일 유지 · 오늘 출석 Day6(#7917)", sr)
            page.evaluate("() => UI.closeSheet(true)"); page.wait_for_timeout(150)

            # 홈 상단 트로피·패스 포인트
            page.evaluate("""() => { Store.state.trophies = 7; Store.state.wins = 2; Store.state.stages = { '역사:1': { done: true, best: 12, correct: 12 } };
              Store.state.passSeason = ''; Store.state.passPts = 0; Store.save(); App.go('home', {replace:true}); }""")
            page.wait_for_timeout(300)
            gs = page.evaluate("""() => {
              const t = document.querySelector('.gstats .gst.tr b'), p = document.querySelector('.gstats .gst.pp b');
              const map = document.querySelector('.gmapwrap').getBoundingClientRect();
              const q = document.querySelector('.gquick').getBoundingClientRect();
              const g = document.querySelector('.gstats').getBoundingClientRect();
              return { tr: t ? t.innerText : null, pp: p ? p.innerText : null, wantTr: Store.trophyCount(), wantPp: Store.passState().pts,
                       overlapQuick: !(g.left >= q.right || g.right <= q.left || g.bottom <= q.top || g.top >= q.bottom), inside: g.right <= map.right + 1 };
            }""")
            check(gs["tr"] == f'{gs["wantTr"]:,}' and gs["pp"] == f'{gs["wantPp"]:,}' and not gs["overlapQuick"] and gs["inside"],
                  "홈 상단 트로피·패스 포인트 표시 · 퀵메뉴와 겹침 없음(#7917)", gs)

            # v1.7.5 #8181 · v1.7.7 #8362·#8378·#8393·#8433 — 40px 버튼, 트로피→1:1 대결 패스(pass:pvpopen) ·
            #   패스 P→퀴즈 패스(pass:normalopen) · 각 버튼에 패스 단계와 받을 수 있는 보상 개수 배지
            chips = page.evaluate("""() => {
              const tr = document.querySelector('.gstats .gst.tr'), pp = document.querySelector('.gstats .gst.pp');
              if (!tr || !pp) return null;
              const R = (e) => e.getBoundingClientRect();
              const hit = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
              const q = R(document.querySelector('.gquick'));
              const map = R(document.querySelector('.gmapwrap'));
              const nodes = [].map.call(document.querySelectorAll('.gnode'), R);
              const a = R(tr), b = R(pp);
              const badge = (btn) => {
                const e = btn.querySelector('.gsbadge');
                if (!e) return null;
                const bb = R(e), br = R(btn);
                return { txt: e.innerText.trim(), right: Math.round(bb.right - br.right), top: Math.round(br.top - bb.top),
                         bg: getComputedStyle(e).backgroundColor };
              };
              return { trTag: tr.tagName, ppTag: pp.tagName, trAct: tr.dataset.act || '', ppAct: pp.dataset.act || '',
                       trH: +a.height.toFixed(1), ppH: +b.height.toFixed(1), trW: +a.width.toFixed(1), ppW: +b.width.toFixed(1),
                       trTxt: tr.innerText, ppTxt: pp.innerText,
                       trLv: (tr.querySelector('.gslv') || {}).innerText || '', ppLv: (pp.querySelector('.gslv') || {}).innerText || '',
                       wantTrLv: Store.pvpPassState().tier + '단계', wantPpLv: Store.passState().level + '단계',
                       trBadge: badge(tr), ppBadge: badge(pp),
                       wantTrClaim: Store.pvpPassClaimable(), wantPassClaim: Store.passClaimable(),
                       trAria: tr.getAttribute('aria-label') || '', ppAria: pp.getAttribute('aria-label') || '',
                       overlapQuick: hit(a, q) || hit(b, q), overlapNodes: nodes.filter((n) => hit(a, n) || hit(b, n)).length,
                       inside: a.right <= map.right + 1 && b.right <= map.right + 1 && a.left >= map.left - 1,
                       sameRow: Math.abs(a.top - b.top) < 2 };
            }""")
            check(bool(chips) and chips["trTag"] == "BUTTON" and chips["ppTag"] == "BUTTON"
                  and chips["trAct"] == "pass:pvpopen" and chips["ppAct"] == "pass:normalopen" and chips["sameRow"],
                  "홈 트로피·패스 P 버튼 — 트로피→pass:pvpopen · 패스→pass:normalopen(#8378·#8393)", chips)
            check(bool(chips) and chips["trH"] >= 40 and chips["ppH"] >= 40 and chips["trW"] >= 88 and chips["ppW"] >= 72,
                  "홈 트로피·패스 P 칩 40px 터치 높이로 확대(#8181)", chips)
            check(bool(chips) and not chips["overlapQuick"] and chips["overlapNodes"] == 0 and chips["inside"],
                  "홈 트로피·패스 P 칩 — 퀵메뉴·지도 노드와 겹침 없음·지도 안(#8181)", chips)
            check(bool(chips) and "트로피" in chips["trTxt"] and "패스" in chips["ppTxt"]
                  and "1:1 대결" in chips["trAria"] and "퀴즈 패스" in chips["ppAria"],
                  "홈 트로피·패스 P 칩 — 화면 낭독기 이름(1:1 대결 패스 열기 · 퀴즈 패스 열기)(#8181·#8378)", chips)
            check(bool(chips) and chips["trLv"] == chips["wantTrLv"] and chips["ppLv"] == chips["wantPpLv"]
                  and chips["wantTrLv"] in chips["trTxt"] and chips["wantPpLv"] in chips["ppTxt"],
                  "홈 트로피 버튼=1:1 대결 패스 단계 · 패스 P 버튼=퀴즈 패스 단계 표시(#8433)", chips)
            check(bool(chips) and ((chips["wantTrClaim"] > 0 and chips["trBadge"] and chips["trBadge"]["txt"] == str(chips["wantTrClaim"])
                                    and chips["trBadge"]["right"] >= 2 and chips["trBadge"]["top"] >= 2)
                                   or (chips["wantTrClaim"] == 0 and chips["trBadge"] is None))
                  and ((chips["wantPassClaim"] > 0 and chips["ppBadge"] and chips["ppBadge"]["txt"] == str(chips["wantPassClaim"])
                        and chips["ppBadge"]["right"] >= 2 and chips["ppBadge"]["top"] >= 2)
                       or (chips["wantPassClaim"] == 0 and chips["ppBadge"] is None))
                  and (chips["trBadge"] is None or chips["trBadge"]["bg"] == "rgb(224, 113, 90)"),
                  "홈 패스 버튼 모서리 강조 배지 = 받을 수 있는 보상 개수(0이면 없음)(#8433)", chips)
            # 보상 0개일 때는 배지가 사라진다 — 수령 가능 개수를 0으로 둔 상태를 잠깐 만들어 확인(상태는 되돌린다)
            nobadge = page.evaluate("""() => {
              const kp = Store.passClaimable, kv = Store.pvpPassClaimable;
              Store.passClaimable = function () { return 0; };
              Store.pvpPassClaimable = function () { return 0; };
              App.go('home', {replace:true});
              const r = { tr: !!document.querySelector('.gst.tr .gsbadge'), pp: !!document.querySelector('.gst.pp .gsbadge'),
                          trLv: (document.querySelector('.gst.tr .gslv') || {}).innerText || '',
                          ppLv: (document.querySelector('.gst.pp .gslv') || {}).innerText || '' };
              Store.passClaimable = kp; Store.pvpPassClaimable = kv;
              return r;
            }""")
            check(not nobadge["tr"] and not nobadge["pp"] and nobadge["trLv"] != "" and nobadge["ppLv"] != "",
                  "받을 수 있는 보상이 0개면 버튼 배지 미표시(단계는 그대로 표시)(#8433)", nobadge)
            page.evaluate("() => App.go('home', {replace:true})"); page.wait_for_timeout(240)
            page.click(".gstats .gst.tr"); page.wait_for_timeout(420)
            tro = page.evaluate("""() => ({ screen: App.state.screen, tabs: !!document.querySelector('[data-act="pass:tab"]'),
              on: (document.querySelector('.passtab.on') || {}).dataset ? document.querySelector('.passtab.on').dataset.v : '',
              ttl: (document.querySelector('.nav .ttl') || {}).innerText || '' })""")
            check(tro["screen"] == "pass" and tro["tabs"] and tro["on"] == "pvp" and "퀴즈 패스" in tro["ttl"],
                  "홈 트로피 버튼 탭 → 1:1 대결 패스 화면(pass:pvpopen)(#8378)", tro)
            page.click('.nav .iconbtn[data-act="back"]'); page.wait_for_timeout(380)
            check(page.evaluate("() => App.state.screen") == "home", "1:1 대결 패스에서 뒤로 → 홈", page.evaluate("() => App.state.screen"))
            page.click(".gstats .gst.pp"); page.wait_for_timeout(420)
            pas = page.evaluate("""() => ({ screen: App.state.screen, tabs: !!document.querySelector('[data-act="pass:tab"]'),
              on: (document.querySelector('.passtab.on') || {}).dataset ? document.querySelector('.passtab.on').dataset.v : '',
              ttl: (document.querySelector('.nav .ttl') || {}).innerText || '' })""")
            check(pas["screen"] == "pass" and pas["tabs"] and pas["on"] == "normal" and "퀴즈 패스" in pas["ttl"],
                  "홈 패스 P 버튼 탭 → 퀴즈 패스 화면(pass:normalopen)(#8393)", pas)
            page.evaluate("() => App.go('home', {replace:true})"); page.wait_for_timeout(300)

            # 홈 지도 좌우 드래그(#7964)
            page.evaluate("""() => { Store.state.dailyStage = 2; Store.state.dailyStageBest = { '1': 12, '2': 10 };
              Store.state.days = {}; Store.save(); App.go('home', {replace:true}); }""")
            page.wait_for_timeout(280)
            nd0 = page.evaluate("() => [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n)")
            box = page.locator('.gmapwrap').bounding_box()
            # v1.7.8 #8567 — 드래그 방향 반전: 오른쪽(dx>0) → 과거(1단계) 쪽, 왼쪽(dx<0) → 현재 쪽
            # v1.8.6 — 40px 짧은 스와이프는 1단계씩(44px당 1단계 · 28px 이상)
            _sx = box["x"] + box["width"] * 0.25; _sy = box["y"] + box["height"] * 0.5
            page.mouse.move(_sx, _sy); page.mouse.down(); page.mouse.move(_sx + 40, _sy, steps=6); page.mouse.up()
            page.wait_for_timeout(320)
            nd1 = page.evaluate("() => ({ nodes: [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n), off: App.mapOffset })")
            page.mouse.move(_sx, _sy); page.mouse.down(); page.mouse.move(_sx + 40, _sy, steps=6); page.mouse.up()
            page.wait_for_timeout(320)
            nd1b = page.evaluate("""() => ({ nodes: [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n), off: App.mapOffset,
              left1: (document.querySelector('.gnode[data-n="1"]') || { style: {} }).style.left || '' })""")
            page.mouse.move(_sx + 40, _sy); page.mouse.down(); page.mouse.move(_sx, _sy, steps=6); page.mouse.up()
            page.wait_for_timeout(320)
            nd2 = page.evaluate("() => ({ nodes: [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n), off: App.mapOffset })")
            check(nd0 == ["2", "3", "4"], "홈 지도 기본 노드: 현재 도전 단계 가운데(2·3·4)(#7964)", nd0)
            check(nd1["nodes"] == ["1", "2", "3"] and nd1["off"] == 1, "지도 오른쪽 드래그(dx>0) → 과거 단계 1·2·3(#8567)", nd1)
            check(nd1b["nodes"] == ["1", "2"] and nd1b["off"] == 2 and nd1b["left1"] == "47%",
                  "지도 오른쪽 드래그 한 번 더 → 1단계가 지도 가운데(POS[1])까지 이동 · n<1 빈 노드 없음(#8567)", nd1b)
            check(nd2["nodes"] == ["1", "2", "3"] and nd2["off"] == 1, "지도 왼쪽 드래그(dx<0) → 현재 쪽으로 한 칸 복귀(#8567)", nd2)
            # v1.7.7 #8378·#8475 — touch-action:pan-y · 28px 스와이프 · 터치 이벤트 폴백 · 버튼(.gst) 위에서는 드래그 시작 안 함
            ta = page.evaluate("""() => { const cs = getComputedStyle(document.querySelector('.gmapwrap'));
              return { touchAction: cs.touchAction, userSelect: cs.userSelect || cs.webkitUserSelect }; }""")
            check(ta["touchAction"] == "none" and ta["userSelect"] == "none",
                  "지도 .gmapwrap touch-action:none(대각선 터치 취소 방지 v1.8.6) · user-select:none(#8475)", ta)
            # 28px 이상이면 이동 — 현재 off=1에서 왼쪽 32px 스와이프(dx<0) → 현재 쪽 복귀
            cy = box["y"] + box["height"] * 0.5
            x0 = box["x"] + box["width"] * 0.5
            # 28px 미만(20px) 오른쪽 스와이프는 이동하지 않는다(off 1 유지)
            page.mouse.move(x0, cy); page.mouse.down(); page.mouse.move(x0 + 20, cy, steps=4); page.mouse.up()
            page.wait_for_timeout(300)
            sw0 = page.evaluate("() => App.mapOffset")
            check(sw0 == 1, "20px 스와이프는 이동하지 않음(28px 미만)(#8475)", sw0)
            page.mouse.move(x0 + 30, cy); page.mouse.down(); page.mouse.move(x0 - 2, cy, steps=6); page.mouse.up()
            page.wait_for_timeout(300)
            sw1 = page.evaluate("() => ({ off: App.mapOffset, nodes: [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n) })")
            check(sw1["off"] == 0 and sw1["nodes"] == ["2", "3", "4"],
                  "지도 왼쪽 32px 스와이프(28px 기준 · dx<0) → 2·3·4 복귀(#8475·#8567)", sw1)
            # 오른쪽 32px 스와이프(dx>0) → 1·2·3
            page.mouse.move(x0 - 30, cy); page.mouse.down(); page.mouse.move(x0 + 2, cy, steps=6); page.mouse.up()
            page.wait_for_timeout(300)
            sw2 = page.evaluate("() => ({ off: App.mapOffset, nodes: [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n) })")
            check(sw2["off"] == 1 and sw2["nodes"] == ["1", "2", "3"],
                  "지도 오른쪽 32px 스와이프(28px 기준 · dx>0) → 1·2·3(#8475·#8567)", sw2)
            # v1.8.6 — 5단계 이상에서 연속 드래그: 5→4→3→2→1, 다시 2→3→4→5 · 캐릭터가 현재 노드 위
            page.evaluate("""() => { UI.closeSheet(true); Store.state.dailyStage = 4;
              Store.state.dailyStageBest = { '1': 12, '2': 10, '3': 11, '4': 10 }; Store.state.days = {};
              Store.save(); App.go('home', {replace:true}); }""")
            page.wait_for_timeout(280)
            cbox = page.locator('.gmapwrap').bounding_box(); ccx = cbox["x"] + cbox["width"] * 0.5; ccy = cbox["y"] + cbox["height"] * 0.5
            trace = []
            for _i in range(4):
                page.mouse.move(ccx, ccy); page.mouse.down(); page.mouse.move(ccx + 40, ccy, steps=5); page.mouse.up()
                page.wait_for_timeout(260)
                trace.append(page.evaluate("""() => ({ off: App.mapOffset, nodes: [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n),
                  hero: (document.querySelector('.ghero') || { style: {} }).style.left + ',' + (document.querySelector('.ghero') || { style: {} }).style.top,
                  n1: (document.querySelector('.gnode[data-n=\"1\"]') || { style: {} }).style.left + ',' + (document.querySelector('.gnode[data-n=\"1\"]') || { style: {} }).style.top })"""))
            backtrace = []
            for _i in range(4):
                page.mouse.move(ccx, ccy); page.mouse.down(); page.mouse.move(ccx - 40, ccy, steps=5); page.mouse.up()
                page.wait_for_timeout(260)
                backtrace.append(page.evaluate("() => ({ off: App.mapOffset, nodes: [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n) })"))
            check([t["off"] for t in trace] == [1, 2, 3, 4] and trace[3]["nodes"] == ["1", "2"],
                  "v1.8.6 연속 드래그 4회 오른쪽 → 5→4→3→2→1단계까지 막힘없이 이동", trace)
            check(trace[3]["hero"] == trace[3]["n1"] and trace[3]["n1"] == "47%,66%",
                  "v1.8.6 1단계 도달 시 캐릭터가 1단계 노드 위에 자연스럽게 올라감", trace[3])
            check([t["off"] for t in backtrace] == [3, 2, 1, 0] and backtrace[3]["nodes"] == ["4", "5", "6"],
                  "v1.8.6 연속 드래그 4회 왼쪽 → 2→3→4→5단계로 복귀", backtrace)
            # 거리만큼 한 번에: 현재(off0)에서 오른쪽으로 100px 한 번 → 100/44=2단계 과거(off 0→2)
            page.mouse.move(ccx - 50, ccy); page.mouse.down(); page.mouse.move(ccx + 50, ccy, steps=6); page.mouse.up()
            page.wait_for_timeout(300)
            longsw = page.evaluate("() => ({ off: App.mapOffset, nodes: [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n) })")
            check(longsw["off"] == 2 and longsw["nodes"] == ["2", "3", "4"],
                  "v1.8.6 100px 스와이프 한 번 → 거리만큼 2단계 이동(44px당 1단계)", longsw)
            # touch 이벤트만으로 연속 두 번 → 두 칸 더 이동(다시 현재 쪽으로)
            # (렌더로 DOM이 바뀌므로 두 번째 스와이프는 새 .gmapwrap 에서 시작 — 실기기와 같은 경로)
            tsw = page.evaluate("""() => {
              const swipe = (id) => {
                const el = document.querySelector('.gmapwrap'); const r = el.getBoundingClientRect();
                const y = r.top + r.height * 0.5, x0 = r.left + r.width * 0.62;
                const fire = (type, x) => {
                  const t = new Touch({ identifier: id, target: el, clientX: x, clientY: y });
                  const end = type === 'touchend';
                  el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true,
                    touches: end ? [] : [t], targetTouches: end ? [] : [t], changedTouches: [t] }));
                };
                fire('touchstart', x0); fire('touchmove', x0 - 20); fire('touchmove', x0 - 50); fire('touchend', x0 - 50);
                return App.mapOffset;
              };
              const first = swipe(71);
              const second = swipe(72);
              return { first, second, nodes: [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n) };
            }""")
            page.wait_for_timeout(300)
            check(tsw["first"] == 1 and tsw["second"] == 0 and page.evaluate("() => App.mapOffset") == 0,
                  "v1.8.6 터치 이벤트만으로도 연속 두 번 드래그 → 두 칸 이동해 현재 단계 복귀", tsw)
            page.evaluate("() => { UI.closeSheet(true); Store.state.dailyStage = 2; Store.state.dailyStageBest = { '1': 12, '2': 10 }; Store.save(); App.go('home', {replace:true}); }")
            page.wait_for_timeout(250)
            # 기존 터치 폴백 검사는 off=1 에서 시작한다
            page.mouse.move(ccx, ccy); page.mouse.down(); page.mouse.move(ccx + 40, ccy, steps=5); page.mouse.up()
            page.wait_for_timeout(280)
            # 터치 이벤트(TouchEvent)만으로도 스와이프 — WebView 폴백 경로(현재 off=1에서 왼쪽 스와이프 → 2·3·4)
            ts = page.evaluate("""() => {
              const el = document.querySelector('.gmapwrap');
              const r = el.getBoundingClientRect();
              const y = r.top + r.height * 0.5, x0 = r.left + r.width * 0.62;
              const fire = (type, x) => {
                const t = new Touch({ identifier: 77, target: el, clientX: x, clientY: y });
                const end = type === 'touchend';
                el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true,
                  touches: end ? [] : [t], targetTouches: end ? [] : [t], changedTouches: [t] }));
              };
              fire('touchstart', x0); fire('touchmove', x0 - 20); fire('touchmove', x0 - 50); fire('touchend', x0 - 50);
              return { off: App.mapOffset, nodes: [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n) };
            }""")
            page.wait_for_timeout(280)
            ts_after = page.evaluate("() => ({ off: App.mapOffset, nodes: [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n) })")
            check(ts_after["off"] == 0 and ts_after["nodes"] == ["2", "3", "4"],
                  "터치 이벤트 폴백(touchstart/move/end)으로도 지도 스와이프(dx<0 → 현재 쪽)(#8475·#8567)", ts_after)
            page.evaluate("() => App.go('home', {replace:true})"); page.wait_for_timeout(240)
            # .gst 버튼 위에서 시작한 가로 드래그는 지도 드래그로 먹지 않는다
            gb = page.locator('.gstats .gst.tr').bounding_box()
            page.mouse.move(gb["x"] + gb["width"] * 0.5, gb["y"] + gb["height"] * 0.5)
            page.mouse.down(); page.mouse.move(gb["x"] + gb["width"] * 0.5 + 80, gb["y"] + gb["height"] * 0.5, steps=6); page.mouse.up()
            page.wait_for_timeout(300)
            gstChk = page.evaluate("""() => ({ screen: App.state.screen, off: App.mapOffset,
              nodes: [].map.call(document.querySelectorAll('.gnode'), (e) => e.nodeName === 'BUTTON' ? e.dataset.n : null).filter(Boolean) })""")
            check(gstChk["off"] == 0 and (gstChk["screen"] == "home" or gstChk["screen"] == "pass"),
                  ".gst 버튼 위에서 시작한 드래그는 지도 드래그를 시작하지 않음(#8378·#8475)", gstChk)
            page.evaluate("() => App.go('home', {replace:true})"); page.wait_for_timeout(260)
            box = page.locator('.gmapwrap').bounding_box()
            # 지도 오른쪽 드래그(dx>0) 후 1단계(클리어) 탭 → 그 단계 시작 (#8567)
            page.mouse.move(box["x"] + box["width"] * 0.25, box["y"] + box["height"] * 0.5)
            page.mouse.down(); page.mouse.move(box["x"] + box["width"] * 0.62, box["y"] + box["height"] * 0.5, steps=8); page.mouse.up()
            page.wait_for_timeout(380)
            page.click('.gnode[data-n="1"]'); page.wait_for_timeout(300)
            check(page.is_visible('[data-act="booster:pick"]'), "지도 노드 탭 → 부스터 선택(#7964·#7917)")
            page.click('[data-act="booster:pick"][data-k="none"]'); page.wait_for_timeout(400)
            nd3 = page.evaluate("() => { const s = Session.get(); return s ? { kind: s.kind, stage: s.stage, n: s.items.length } : null; }")
            check(bool(nd3) and nd3["kind"] == "daily" and nd3["stage"] == 1 and nd3["n"] == 12,
                  "지도에서 과거 1단계 노드 탭 → 1단계 다시 풀기(#7964)", nd3)
            page.evaluate("() => { Session.clear(); App.state.stack = []; App.go('home', {replace:true}); }")
            page.wait_for_timeout(240)

            # 시작 전 부스터 2종(#7917)
            page.evaluate("""() => { Store.state.dailyStage = 1; Store.state.dailyStageBest = { '1': 9 }; Store.state.days = {};
              Store.state.xp = 0; Store.save(); App.go('home', {replace:true}); App.render(); }""")
            page.wait_for_timeout(260)
            page.evaluate("() => { document.querySelector('.gnode[data-n=\"2\"]').click(); }"); page.wait_for_timeout(300)
            bs = page.inner_text('.sheet')
            check("이번 판 시간 +10초" in bs and "이번 판 음절 힌트 5개" in bs and page.is_visible('[data-act="booster:pick"][data-k="none"]'),
                  "시작 전 부스터 시트: 시간 +10초 · 음절 힌트 5개 · 부스터 없이 시작(#7917)", bs[:100])
            page.click('[data-act="booster:pick"][data-k="time"]'); page.wait_for_timeout(180); page.click('[data-act="ad:grant"]'); page.wait_for_timeout(400)
            bt = page.evaluate("""() => { const s = Session.get(); return s ? { stage: s.stage, base: s.timerBase, total: s.timerTotal, bst: s.booster,
              want: Store.stageTimeFor(2) } : null; }""")
            check(bt and bt["stage"] == 2 and bt["base"] == bt["want"] + 10 and bt["total"] >= bt["want"] + 10 and bt["bst"]["time"] == 10,
                  "광고 보고 이번 판 시간 +10초: 2단계 제한시간 25→35초(#7917)", bt)
            page.evaluate("() => { Session.clear(); App.go('home', {replace:true}); }"); page.wait_for_timeout(250)
            page.evaluate("() => { document.querySelector('.gnode[data-n=\"2\"]').click(); }"); page.wait_for_timeout(280)
            page.click('[data-act="booster:pick"][data-k="hint"]'); page.wait_for_timeout(180); page.click('[data-act="ad:grant"]'); page.wait_for_timeout(400)
            bh = page.evaluate("() => { const s = Session.get(); return s ? { freeHint: s.freeHint, bst: s.booster } : null; }")
            check(bh and bh["freeHint"] >= 5 and bh["bst"]["hint"] == 5, "광고 보고 이번 판 음절 힌트 5개(#7917)", bh)
            page.evaluate("() => { Session.clear(); App.state.stack = []; App.go('home', {replace:true}); }"); page.wait_for_timeout(240)

            # 결과 화면: 코인 2배 · 1문제 더 풀기 · 상자 만땅
            page.evaluate("""() => {
              UI.closeSheet(true); Store.state.coins = 0; Store.state.skipAllAds = false; Store.state.adDaily = { date: UI.date.today(), count: 0 };
              Store.save();
              App.summary = { kind: 'daily', date: UI.date.today(), stage: 1, items: [], results: [], correct: 9, score: 0,
                total: 12, title: '1단계', chest: null, chestFull: false, shardPieces: 0, xp: 0, coins: 10 };
              App.go('result', {replace:true});
            }""")
            page.wait_for_timeout(350)
            check(page.is_visible('[data-act="result:coindouble"]') and page.is_visible('[data-act="result:extraad"]'),
                  "결과 화면: 광고 보고 코인 2배 · 광고 보고 1문제 더 풀기(#7851)", page.inner_text('.rsz')[:160])
            page.click('[data-act="result:coindouble"]'); page.wait_for_timeout(180); page.click('[data-act="ad:grant"]'); page.wait_for_timeout(300)
            cd = page.evaluate("() => ({ coins: Store.coins(), doubled: !!App.summary.coinDoubled, btn: !!document.querySelector('[data-act=\"result:coindouble\"]'), txt: (document.querySelector('.rsz-ads')||{}).innerText || '' })")
            check(cd["coins"] == 10 and cd["doubled"] and not cd["btn"] and "2배" in cd["txt"],
                  "광고 보고 코인 2배: 이번 판 획득 10코인 추가 지급 · 판당 1회(#7851)", cd)
            page.click('[data-act="result:extraad"]'); page.wait_for_timeout(180); page.click('[data-act="ad:grant"]'); page.wait_for_timeout(400)
            eq = page.evaluate("() => { const s = Session.get(); return { scr: App.screen, kind: s ? s.kind : null, n: s ? s.items.length : 0, q: s && s.q ? { mode: s.q.answerMode, ans: s.q.answer, chips: s.q.chips, choices: s.q.choices } : null }; }")
            check(eq["scr"] == "quiz" and eq["kind"] == "bonus" and eq["n"] == 1, "1문제 더 풀기 → 보너스 문제 1개 시작(#7851)", eq)
            qq = eq["q"]
            if qq["mode"] == "choseong":
                used = [False] * len(qq["chips"])
                for ch in qq["ans"]:
                    i = next(k for k, c in enumerate(qq["chips"]) if c == ch and not used[k]); used[i] = True
                    page.click('[data-act="q:chip"][data-i="%d"]' % i); page.wait_for_timeout(15)
                page.wait_for_timeout(420)
            else:
                page.click('[data-act="q:opt"][data-v="%s"]' % qq["ans"].replace('"', '\\"')); page.wait_for_timeout(380)
            page.evaluate("() => { const b = document.querySelector('.sheet [data-act=\"q:next\"]'); if (b) b.click(); }")
            page.wait_for_timeout(450)
            exr = page.evaluate("() => { const s = App.summary; return { scr: App.screen, correct: s.correct, total: s.total, extraUsed: s.extraUsed, extraResult: s.extraResult, btn: !!document.querySelector('[data-act=\"result:extraad\"]') }; }")
            check(exr["scr"] == "result" and exr["correct"] == 10 and exr["total"] == 12 and exr["extraUsed"] and exr["extraResult"] and not exr["btn"],
                  "보너스 문제 정답 → 9/12 → 10/12 통과 · 판당 1회(#7851)", exr)
            # 결과 화면 오답 다시 풀기 버튼(#7856)은 퀴즈에서 확인 — 여기서는 상자 만땅 결과 버튼
            page.evaluate("""() => {
              Store.state.chestSlots = [0,1,2,3].map(() => ({ k: 'normal', at: Date.now(), until: Date.now()+600000, opened: false, rw: null, pieces: 1 }));
              Store.state.coins = 0; Store.save();
              App.summary = { kind: 'daily', date: UI.date.today(), stage: 1, items: [], results: [], correct: 8, score: 0,
                total: 12, title: '1단계', chest: null, chestFull: true, shardPieces: 1, xp: 0, coins: 0, extraUsed: true };
              App.go('result', {replace:true});
            }""")
            page.wait_for_timeout(350)
            check(page.is_visible('[data-act="result:chestfull"]') and "광고 보고 상자 하나 바로 열기" in page.inner_text('.rsz'),
                  "상자 4칸 만땅 결과: 광고 보고 상자 하나 바로 열기(#7917)")
            page.click('[data-act="result:chestfull"]'); page.wait_for_timeout(180); page.click('[data-act="ad:grant"]'); page.wait_for_timeout(400)
            cf = page.evaluate("() => { const s = App.summary; const c = Store.chests(); return { used: s.chestAdUsed, chest: s.chest, filled: c.filled, btn: !!document.querySelector('[data-act=\"result:chestfull\"]') }; }")
            check(cf["used"] and cf["chest"] and cf["filled"] == 4 and not cf["btn"],
                  "광고로 한 칸 열어 비우고 이번 판 상자 새로 받음(#7917)", cf)
            page.evaluate("() => { Store.state.chestSlots = [null, null, null, null]; Store.save(); App.state.summary = null; App.go('home', {replace:true}); }")
            page.wait_for_timeout(240)

            # 오답 다시 풀기(#7856) · 상자 시간/가속/자동(#7917)
            page.evaluate("""() => {
              UI.closeSheet(true); Session.clear(); App.state.stack = [];
              Store.state.dailyStage = 1; Store.state.dailyStageBest = {}; Store.state.days = {};
              Store.state.xp = 0; Store.state.timerSkip = true; Store.save();
              App.go('modes'); 
            }""")
            page.wait_for_timeout(240)
            page.click('[data-act="daily:start"]'); page.wait_for_timeout(280)
            page.click('[data-act="booster:pick"][data-k="none"]'); page.wait_for_timeout(360)
            page.click('[data-act="q:giveup"]'); page.wait_for_timeout(420)
            rb = page.evaluate("""() => ({
              sheet: !!document.querySelector('#layer.on [data-act="q:retryad"]'),
              bar: !!document.querySelector('.gradedbar [data-act="q:retryad"]'),
              graded: Session.get().graded, res: Session.get().results.length })""")
            check(rb["sheet"] and rb["bar"], "오답 채점 시 '광고 보고 다시 풀기' 버튼(채점 시트+하단 바)(#7856)", rb)
            page.click('#layer.on [data-act="q:retryad"]'); page.wait_for_timeout(180); page.click('[data-act="ad:grant"]'); page.wait_for_timeout(420)
            re1 = page.evaluate("""() => { const s = Session.get(); return { graded: s.graded, retryUsed: s.retryUsed, res: s.results.length,
              same: s.q.id, i: s.i, sheet: !!document.querySelector('#layer.on .sheet'), bar: !!document.querySelector('.gradedbar [data-act="q:retryad"]') }; }""")
            check(re1["graded"] is False and re1["retryUsed"] is True and re1["res"] == 0 and not re1["sheet"] and not re1["bar"],
                  "광고 보고 다시 풀기: 오답 되돌리고 같은 문제 재도전 · 문제당 1회(#7856)", re1)
            page.click('[data-act="q:giveup"]'); page.wait_for_timeout(420)
            re2 = page.evaluate("() => ({ sheet: !!document.querySelector('#layer.on [data-act=\"q:retryad\"]'), bar: !!document.querySelector('.gradedbar [data-act=\"q:retryad\"]') })")
            check(not re2["sheet"] and not re2["bar"], "다시 풀기 기회를 쓴 문제는 버튼이 다시 나오지 않는다(#7856)", re2)
            page.evaluate("() => { UI.closeSheet(true); Session.clear(); App.state.stack = []; App.go('home', {replace:true}); }")
            page.wait_for_timeout(240)

            wt = page.evaluate("() => Store.chestTiers().map(t => [t.key, t.wait])")
            check(wt == [["normal", 600], ["rare", 3600], ["epic", 7200], ["legend", 10800], ["myth", 14400]],
                  "보물상자 5종 해금 시간: 10분·1시간·2시간·3시간·4시간(#7917·#7933)", wt)
            spd = page.evaluate("""() => {
              Store.state.items.chestspeed = 1; Store.state.coins = 0;
              Store.state.chestSlots = [{ k: 'epic', at: Date.now(), until: Date.now() + 7200000, opened: false, rw: null, pieces: 1 }, null, null, null];
              Store.save(); App.go('home', {replace:true});
              return Store.chests().slots[0].left;
            }""")
            page.wait_for_timeout(260)
            page.click('[data-act="chest:tap"][data-i="0"]'); page.wait_for_timeout(280)
            check(page.is_visible('[data-act="chest:adnow"]') and page.is_visible('[data-act="chest:speed"]')
                  and "광고 보고 바로 열기" in page.inner_text('.sheet'),
                  "타이머 도는 상자 시트: 광고 보고 바로 열기 + 시간 가속권 사용(#7851·#7917)")
            page.click('[data-act="chest:speed"]'); page.wait_for_timeout(350)
            sp = page.evaluate("() => ({ left: Store.chests().slots[0].left, items: Store.itemCount('chestspeed') })")
            check(sp["items"] == 0 and sp["left"] <= spd - 3598 and sp["left"] > 0,
                  "시간 가속권 사용: 남은 시간 1시간 단축(#7917)", {"before": spd, "after": sp})
            # 광고 보고 바로 열기
            page.evaluate("""() => { Store.state.chestSlots = [{ k: 'rare', at: Date.now(), until: Date.now() + 1800000, opened: false, rw: null, pieces: 1 }, null, null, null]; Store.save(); App.go('home', {replace:true}); }""")
            page.wait_for_timeout(260)
            page.click('[data-act="chest:tap"][data-i="0"]'); page.wait_for_timeout(250)
            page.click('[data-act="chest:adnow"]'); page.wait_for_timeout(180); page.click('[data-act="ad:grant"]'); page.wait_for_timeout(650)
            page.evaluate("() => { if (window.ChestUI && ChestUI.isOpen()) ChestUI.close(); UI.closeSheet(true); }")
            page.wait_for_timeout(200)
            an = page.evaluate("() => Store.chests().slots[0].status")
            check(an in ("opened", "ready"), "광고 보고 바로 열기: 타이머 무시하고 즉시 열기(#7851)", an)
            # 자동 열기
            page.evaluate("""() => {
              Store.state.chestAutoUntil = 0; Store.buyProduct('chestauto7', 'krw');
              Store.state.chestSlots = [
                { k: 'normal', at: Date.now(), until: Date.now() - 1000, opened: false, rw: null, pieces: 1 },
                { k: 'normal', at: Date.now(), until: Date.now() + 600000, opened: false, rw: null, pieces: 1 }, null, null];
              Store.state.coins = 0; Store.save(); App.go('home', {replace:true}); App.render();
            }""")
            page.wait_for_timeout(350)
            au = page.evaluate("() => ({ active: Store.chestAutoActive(), days: Store.chestAutoDaysLeft(), statuses: Store.chests().slots.map(s => s.status), coins: Store.coins() })")
            check(au["active"] and au["days"] == 7 and au["statuses"][0] == "empty" and au["coins"] > 0,
                  "보물상자 자동 열기 7일: 홈 진입 시 끝난 상자 자동 개봉·수령(#7917)", au)
            page.evaluate("""() => { Store.state.chestAutoUntil = 0; Store.state.chestSlots = [null, null, null, null];
              Store.state.items.chestspeed = 0; Store.state.coins = 0; Store.save(); App.go('home', {replace:true}); }""")
            page.wait_for_timeout(220)

            print("\n[Q18] v1.7.6 실시간 동시 접속(presence) · 누적 설치(첫 실행) · lastSeen 갱신")
            ins = page.evaluate("""() => {
              const st = Remote.localStats() || { counts: {} };
              return { tracked: Store.state.installedTracked === true,
                       count: (st.counts || {}).first_install || 0,
                       interval: WebAuth.PRESENCE_INTERVAL,
                       hasStart: typeof WebAuth.startPresence === 'function',
                       hasBeat: typeof WebAuth.presenceBeat === 'function',
                       hasSyncDay: typeof WebAuth.presenceSyncUserDay === 'function' };
            }""")
            check(ins["tracked"] is True and ins["count"] == 1,
                  "첫 실행 1회만 first_install 기록(installedTracked)", ins)
            check(ins["interval"] == 120000 and ins["hasStart"] and ins["hasBeat"] and ins["hasSyncDay"],
                  "presence 하트비트 2분(120000ms) · startPresence/presenceBeat 노출", ins)
            src_wa = (WWW / "js" / "webauth.js").read_text(encoding="utf-8")
            src_app = (WWW / "js" / "app.js").read_text(encoding="utf-8")
            src_rm = (WWW / "js" / "remote.js").read_text(encoding="utf-8")
            check("'presence'" in src_wa and "serverTimestamp()" in src_wa and "merge: true" in src_wa
                  and "pagehide" in src_wa and "beforeunload" in src_wa and "deleteDoc" in src_wa,
                  "presence/{sessionId} lastSeen 서버 시각 · ver · platform · pagehide 정리",
                  src_wa[:80])
            check("Remote.stat('first_install', {})" in src_app and "installedTracked" in src_app
                  and "WebAuth.startPresence()" in src_app,
                  "app.js 부팅 시 first_install 1회 · WebAuth.startPresence 시작")
            check("function trackFirstInstall()" in src_wa and "m.db.increment(1)" in src_wa
                  and "WebAuth.trackFirstInstall" in src_rm,
                  "first_install: 웹 SDK(stats_daily.increment) 직접 기록 경로 — APK 재빌드 없이 적용")
            fi = page.evaluate("""() => {
              const keep = WebAuth.trackFirstInstall; let calls = 0;
              WebAuth.trackFirstInstall = () => { calls += 1; return true; };
              const before = ((Remote.localStats() || {}).counts || {}).first_install || 0;
              Remote.stat('first_install', {});
              const after = ((Remote.localStats() || {}).counts || {}).first_install || 0;
              WebAuth.trackFirstInstall = keep;
              return { calls, before, after };
            }""")
            check(fi["calls"] == 1 and fi["before"] == fi["after"],
                  "first_install: 웹 SDK 경로가 처리하면 로컬/브리지로 중복 기록하지 않음", fi)

            ls = page.evaluate("""() => {
              Store.setIdentity('u-test', '테스터');
              const keepCur = WebAuth.current, keepPush = WebAuth.pushUser;
              const cap = [];
              WebAuth.current = () => ({ uid: 'u-test' });
              WebAuth.pushUser = (p) => { cap.push(p); return Promise.resolve(true); };
              Auth.applyUser({ uid: 'u-test', nick: '테스터', email: 't@example.com' });
              const first = WebAuth.presenceSyncUserDay();
              const second = WebAuth.presenceSyncUserDay();
              const today = UI.date.today();
              WebAuth.current = keepCur; WebAuth.pushUser = keepPush;
              return { today, pushed: cap.length, lastSeen: cap.length ? cap[cap.length - 1].lastSeen : '',
                       first, second, uid: cap.length ? cap[cap.length - 1].uid : '' };
            }""")
            check(ls["pushed"] >= 2 and ls["lastSeen"] == ls["today"] and ls["uid"] == "u-test",
                  "웹 로그인(Auth.applyUser) → Sync.pushUser payload.lastSeen = 오늘", ls)
            check(ls["first"] is True and ls["second"] is False,
                  "presenceSyncUserDay: 날짜가 바뀐 첫 하트비트에만 lastSeen 1회 갱신", ls)

            page.reload(wait_until="domcontentloaded")
            page.wait_for_timeout(140)
            page.evaluate("""() => {
              if (window.WebAuth) {
                if (WebAuth.startPresence) WebAuth.startPresence = function () { return false; }; if (window.WebAuth && WebAuth.trackFirstInstall) WebAuth.trackFirstInstall = function () { return false; };
                if (WebAuth.refreshLetters) WebAuth.refreshLetters = function (cb) { if (cb) cb(null); return true; };
              }
            }""")
            page.wait_for_timeout(260)
            ins2 = page.evaluate("""() => {
              const st = Remote.localStats() || { counts: {} };
              return { tracked: Store.state.installedTracked === true,
                       count: (st.counts || {}).first_install || 0 };
            }""")
            check(ins2["tracked"] is True and ins2["count"] == 1,
                  "같은 기기에서 다시 열어도 first_install 은 1회만", ins2)

            print("\n[v1.7.8 홈 레이아웃 — Lv·편지함 간격 · 배너 포함 실기기 무스크롤 · 게임 시작 아래 간격]", flush=True)
            for (vw, vh) in [(412, 749), (360, 680), (412, 915)]:
                page.set_viewport_size({"width": vw, "height": vh})
                page.wait_for_timeout(220)
                page.evaluate("() => { UI.closeSheet(true); Session.clear(); App.go('home', {replace:true}); }")
                page.wait_for_timeout(240)
                hm = page.evaluate("""() => {
                  const g = document.querySelector('.gscroll');
                  const q = document.querySelector('.gquick').getBoundingClientRect();
                  const lv = document.querySelector('.glvl').getBoundingClientRect();
                  const chest = document.querySelector('.gchestzone').getBoundingClientRect();
                  const play = document.querySelector('.gplay').getBoundingClientRect();
                  const duo = document.querySelector('.gduo').getBoundingClientRect();
                  const map = document.querySelector('.gmapwrap');
                  const cs = getComputedStyle(map);
                  return { scroll: g.scrollHeight, client: g.clientHeight,
                           lvl: Math.round(q.top - lv.bottom), chestGap: Math.round(chest.top - q.bottom),
                           playGap: Math.round(duo.top - play.bottom),
                           flex: cs.flexGrow + ' ' + cs.flexShrink + ' ' + cs.flexBasis,
                           overflow: getComputedStyle(g).overflowY };
                }""")
                check(hm["scroll"] <= hm["client"], "v1.7.8 %d×%d 홈 세로 스크롤 0px (scrollHeight %d <= clientHeight %d)" % (vw, vh, hm["scroll"], hm["client"]), hm)
                check(hm["lvl"] >= 12, "v1.7.8 %d×%d Lv 배지–편지함 이격 %dpx (>=12)" % (vw, vh, hm["lvl"]), hm)
                check(hm["chestGap"] >= 4, "v1.7.8 %d×%d 편지함 아래–보물상자 여유 %dpx" % (vw, vh, hm["chestGap"]), hm)
                check(10 <= hm["playGap"] <= 24, "v1.7.8 %d×%d 게임 시작–3칸 줄 간격 %dpx (10~24)" % (vw, vh, hm["playGap"]), hm)
                check(hm["flex"].startswith("1 1 0") and hm["overflow"] in ("hidden", "clip"),
                      "v1.7.8 %d×%d 지도 flex:1 1 0 · 홈 스크롤 숨김(#8581)" % (vw, vh), hm)
            page.set_viewport_size({"width": 412, "height": 915})
            page.wait_for_timeout(220)

            print("\n[레이아웃·오류]")
            page.wait_for_timeout(200)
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
