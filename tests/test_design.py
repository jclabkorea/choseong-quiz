#!/usr/bin/env python3
"""tests/test_design.py — v1.4.0 담백한 파스텔 레이아웃 자동 검증

    python3 tests/test_design.py            # 360×780 · 378×800 두 뷰포트에서 검증
    python3 tests/test_design.py --shots    # downloads/초성상식-1.4.0-*.png 캡처까지

검증 항목(모든 화면)
  · 가로 넘침 없음 (documentElement.scrollWidth ≤ innerWidth)
  · 글자끼리 겹침 0건 (부모-자손 관계 제외)
  · 글자 잘림 0건 (overflow hidden 요소에서 scroll > client)
  · 글자가 화면 밖으로 나가지 않음
  · 풀이 화면: 타일·보기·하단 버튼이 화면 안에 들어온다(스크롤 없이 한 화면)
  · 폰트: Pretendard 로컬 번들 + 나눔명조(정답 단어) 로드
화면: 스플래시 · 로그인 · 홈 · 출석 · 퀴즈 패스 · 상점 · 프로필 · 풀이 · 힌트 시트
      · 채점 시트 · 4지선다 · 채점 완료 바 · 결과 · 단어 도감 · 주제별 · 오답노트
      · 등급 · 설정 · 지난 문제 · 점검 · 업데이트 · PvP 대기실/대전/결과 · 12칩/직접 입력/큰 글씨
"""
import http.server
import pathlib
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
WWW = ROOT / "app" / "src" / "main" / "assets" / "www"
DOWNLOADS = ROOT.parent / "downloads"
SHOT = "--shots" in sys.argv
VIEWPORTS = [(360, 780), (378, 800)]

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


LAYOUT_JS = r"""
() => {
  const vw = window.innerWidth, vh = window.innerHeight;
  const out = { hscroll: 0, clipped: [], overlaps: [], offscreen: [], hidden: [] };
  out.hscroll = Math.max(0, document.documentElement.scrollWidth - vw);

  const leaf = (el) => {
    if (!el.textContent || !el.textContent.trim()) return false;
    for (const c of el.children) if (c.textContent && c.textContent.trim()) return false;
    return true;
  };
  const shown = (el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  };
  const textBox = (el) => {
    let box = null;
    el.childNodes.forEach((n) => {
      if (n.nodeType !== 3 || !n.textContent.trim()) return;
      const rg = document.createRange();
      rg.selectNodeContents(n);
      for (const r of rg.getClientRects()) {
        if (!r.width && !r.height) continue;
        box = box
          ? { left: Math.min(box.left, r.left), right: Math.max(box.right, r.right),
              top: Math.min(box.top, r.top), bottom: Math.max(box.bottom, r.bottom) }
          : { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      }
    });
    return box;
  };
  const clipBox = (el, box) => {
    if (!box) return null;
    let out = box, p = el.parentElement;
    while (p && p !== document.body) {
      const cs = getComputedStyle(p);
      if (/auto|scroll|hidden/.test(cs.overflowY + ' ' + cs.overflowX)) {
        const c = p.getBoundingClientRect();
        out = {
          left: Math.max(out.left, c.left), right: Math.min(out.right, c.right),
          top: Math.max(out.top, c.top), bottom: Math.min(out.bottom, c.bottom)
        };
        if (out.right - out.left <= 0.5 || out.bottom - out.top <= 0.5) return null;
      }
      p = p.parentElement;
    }
    return out;
  };

  const scopes = [document.querySelector('.scr.on')].filter(Boolean);
  const layer = document.querySelector('#layer.on .sheet');
  if (layer) scopes.push(layer);
  if (!scopes.length) return out;

  scopes.forEach((scope) => {
    const sr = scope.getBoundingClientRect();
    const texts = [];
    scope.querySelectorAll('*').forEach((el) => {
      if (!shown(el) || !leaf(el)) return;
      const cs = getComputedStyle(el);
      if (cs.overflow === 'hidden' || cs.overflowX === 'hidden' || cs.overflowY === 'hidden') {
        if (el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1) {
          out.clipped.push({ txt: el.textContent.trim().slice(0, 24), sw: el.scrollWidth, cw: el.clientWidth });
        }
      }
      const r = clipBox(el, textBox(el));
      if (!r) return;
      if (r.left < sr.left - 1 || r.right > sr.right + 1 || r.top < sr.top - 1 || r.bottom > sr.bottom + 1) {
        out.offscreen.push({ txt: el.textContent.trim().slice(0, 24),
          l: +(r.left - sr.left).toFixed(1), r: +(r.right - sr.right).toFixed(1),
          t: +(r.top - sr.top).toFixed(1), b: +(r.bottom - sr.bottom).toFixed(1) });
      }
      texts.push({ el, r, txt: el.textContent.trim().slice(0, 20) });
    });
    for (let i = 0; i < texts.length; i++) {
      for (let j = i + 1; j < texts.length; j++) {
        const a = texts[i].r, b = texts[j].r;
        const w = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (w > 1.5 && h > 1.5 && w * h > 8) {
          if (texts[i].el.contains(texts[j].el) || texts[j].el.contains(texts[i].el)) continue;
          out.overlaps.push({ a: texts[i].txt, b: texts[j].txt, area: Math.round(w * h) });
        }
      }
    }
  });

  const scr = document.querySelector('.scr.on');
  if (scr && scr.querySelector('.pl')) {
    const sr = scr.getBoundingClientRect();
    const tools = scr.querySelector('.pl-tools, .pvpflash, .gradedbar');
    if (tools && tools.getBoundingClientRect().bottom > sr.bottom + 1) out.hidden.push('하단 버튼이 아래로 잘림');
    if (scr.querySelector('.pl').scrollHeight > scr.querySelector('.pl').clientHeight + 1) out.hidden.push('풀이 화면 세로 넘침');
  }
  return out;
}
"""


def state(page):
    return page.evaluate("""() => {
      const s = Session.get();
      if (!s) return null;
      return {mode:s.q.answerMode, answer:s.q.answer, choices:s.q.choices, chips:s.q.chips,
              len:s.q.answerLength, i:s.i, graded:s.graded, tiles:s.tiles.slice()};
    }""")


def chip_used(page):
    return page.evaluate("() => Array.from(document.querySelectorAll('.tray .tile')).map(b => b.classList.contains('used'))")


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
    page.wait_for_timeout(520)


def advance(page):
    if page.is_visible(".sheet"):
        page.click("#layer [data-act='q:next']")
        page.wait_for_timeout(320)


def finish_set(page, correct_flagger=lambda i: i < 6, limit=60):
    for _ in range(limit):
        if page.is_visible(".scr.on .rs"):
            return True
        if page.is_visible(".sheet"):
            advance(page)
            continue
        if not page.is_visible(".tray .tile") and not page.is_visible(".opt"):
            page.wait_for_timeout(140)
            continue
        idx = state(page)["i"] if state(page) else 0
        play_current(page, correct_flagger(idx))
    return page.is_visible(".scr.on .rs")


def review(page, label, label_kr):
    res = page.evaluate(LAYOUT_JS)
    ok = (res["hscroll"] == 0 and not res["clipped"] and not res["overlaps"]
          and not res["offscreen"] and not res["hidden"])
    detail = ""
    if not ok:
        detail = " ".join(
            [("가로넘침%d" % res["hscroll"]) if res["hscroll"] else ""] +
            [("잘림:%s" % c["txt"]) for c in res["clipped"][:2]] +
            [("겹침:%s↔%s" % (o["a"], o["b"])) for o in res["overlaps"][:3]] +
            [("밖:%s" % o["txt"]) for o in res["offscreen"][:3]] +
            list(res["hidden"]))
    check(ok, label_kr, detail)


def main():
    httpd, url = serve()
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
                page.goto(url)
                page.wait_for_timeout(250)
                page.evaluate("() => { if (window.WebAuth && WebAuth.startPresence) WebAuth.startPresence = function () { return false; }; if (window.WebAuth && WebAuth.trackFirstInstall) WebAuth.trackFirstInstall = function () { return false; }; }")
                fonts = page.evaluate("""async () => {
                  await document.fonts.load('400 16px Pretendard');
                  await document.fonts.load('700 16px Pretendard');
                  await document.fonts.load('900 16px Pretendard');
                  await document.fonts.load('700 22px Myeongjo');
                  await document.fonts.ready;
                  return {
                    regular: document.fonts.check('400 16px Pretendard'),
                    bold: document.fonts.check('700 16px Pretendard'),
                    black: document.fonts.check('900 16px Pretendard'),
                    myeongjo: document.fonts.check('700 22px Myeongjo')
                  };
                }""")
                check(all(fonts.values()), "Pretendard 3종 + 나눔명조 로드", fonts)

                review(page, "splash", "[%d] 스플래시" % w)
                page.wait_for_timeout(1200)
                review(page, "login", "[%d] 구글 로그인" % w)
                if SHOT and w == 378:
                    DOWNLOADS.mkdir(parents=True, exist_ok=True)
                    page.screenshot(path=str(DOWNLOADS / "초성상식-1.4.0-로그인.png"))
                page.click('[data-act="auth:guest"]')
                page.wait_for_timeout(420)
                review(page, "home", "[%d] 홈" % w)
                if SHOT and w == 378:
                    page.screenshot(path=str(DOWNLOADS / "초성상식-1.4.0-홈.png"))

                # 보상 화면들
                page.click('[data-act="att:open"]')
                page.wait_for_timeout(420)
                review(page, "attendance", "[%d] 7일 출석" % w)
                page.evaluate("() => UI.closeSheet(true)")
                page.wait_for_timeout(260)

                for view, name in [("pass", "퀴즈 패스"), ("shop", "상점"), ("profile", "프로필"), ("dex", "캐릭터 도감")]:
                    page.evaluate("(v) => App.go(v)", view)
                    page.wait_for_timeout(320)
                    review(page, view, "[%d] %s" % (w, name))
                    if SHOT and w == 378:
                        page.screenshot(path=str(DOWNLOADS / ("초성상식-1.4.0-%s.png" % name)))

                # v1.5.4 캐릭터 성장
                page.evaluate("""() => {
                  Store.addCoins(12000); Store.gainCharacter('char_13', 2); Store.setMascot('char_13');
                  Store.state.chars['char_13'] = { lv: 17, star: 2 };
                  Store.state.dups['char_13'] = 2; Store.addItem('ticket2', 1);
                  Store.save(); App.go('char');
                }""")
                page.wait_for_timeout(360)
                review(page, "char", "[%d] 캐릭터 성장" % w)

                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(300)
                page.evaluate("() => App.go('modes')")
                page.wait_for_timeout(300)
                review(page, "modes", "[%d] 게임 모드 선택" % w)
                page.click('[data-act="daily:start"]')
                page.wait_for_timeout(350)
                page.click('[data-act="booster:pick"][data-k="none"]')
                page.wait_for_timeout(280)
                review(page, "quiz", "[%d] 초성 퀴즈" % w)
                if SHOT and w == 378:
                    page.screenshot(path=str(DOWNLOADS / "초성상식-1.4.0-초성퀴즈.png"))

                page.click('[data-act="q:hint"]')
                page.wait_for_timeout(360)
                review(page, "hint", "[%d] 힌트·아이템 시트" % w)
                page.evaluate("() => UI.closeSheet(true)")
                page.wait_for_timeout(280)

                play_current(page, True)
                review(page, "grade", "[%d] 채점 시트" % w)
                if SHOT and w == 378:
                    page.screenshot(path=str(DOWNLOADS / "초성상식-1.4.0-정답.png"))
                advance(page)

                guard = 0
                while state(page) and state(page)["mode"] != "choice" and guard < 12:
                    play_current(page, True)
                    advance(page)
                    guard += 1
                s = state(page)
                check(s is not None and s["mode"] == "choice", "[%d] 4지선다 화면" % w, s and s["mode"])
                review(page, "choice", "[%d] 4지선다" % w)
                play_current(page, False)
                review(page, "choice-graded", "[%d] 4지선다 오답 피드백" % w)
                page.evaluate("() => UI.closeSheet(true)")
                page.wait_for_timeout(320)
                review(page, "graded-bar", "[%d] 채점 완료 바" % w)
                page.click('.gradedbar [data-act="q:next"]')
                page.wait_for_timeout(300)

                finish_set(page)
                review(page, "result", "[%d] 결과" % w)
                if SHOT and w == 378:
                    page.screenshot(path=str(DOWNLOADS / "초성상식-1.4.0-결과.png"))

                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(300)
                for view, name in [("wordbook", "단어 도감"), ("topics", "주제별"), ("wrong", "오답노트"),
                                   ("rank", "등급·기록"), ("settings", "설정")]:
                    page.evaluate("(v) => App.go(v)", view)
                    page.wait_for_timeout(260)
                    review(page, view, "[%d] %s" % (w, name))

                page.evaluate("() => UI.sheet(Screens.archiveSheet())")
                page.wait_for_timeout(300)
                review(page, "archive", "[%d] 지난 문제 시트" % w)
                page.evaluate("() => UI.closeSheet(true)")
                page.wait_for_timeout(240)

                # PvP 대기실 · 대전
                page.evaluate("() => { App.go('modes', {replace:true}); Pvp.ghostWaitMs = 60000; }")
                page.wait_for_timeout(300)
                page.click('[data-act="pvp:start"][data-v="online"]')
                page.wait_for_timeout(320)
                review(page, "pvp-lobby", "[%d] PvP 대기실" % w)
                page.evaluate("() => { Pvp.ghostNow(); }")
                page.wait_for_timeout(420)
                review(page, "pvp-battle", "[%d] PvP 대전" % w)
                if SHOT and w == 378:
                    page.screenshot(path=str(DOWNLOADS / "초성상식-1.4.0-PvP.png"))
                page.evaluate("() => { Pvp.state.oppScore = 240; Pvp.state.oppProgress = 3; App.render(); Pvp.finish(); }")
                page.wait_for_timeout(400)
                review(page, "pvp-result", "[%d] PvP 결과" % w)
                page.evaluate("() => { if (Pvp.state) Pvp.cancel(); }")
                page.wait_for_timeout(300)

                # 점검·업데이트
                page.evaluate("""() => {
                  Remote.applyConfig({ maintenance: { enabled: true, message: '서버 점검 중입니다', until: '' } });
                  App.render();
                }""")
                page.wait_for_timeout(240)
                review(page, "maintenance", "[%d] 긴급 점검 화면" % w)
                page.evaluate("() => { Remote.applyConfig({ maintenance: { enabled: false } }); App.go('home', {replace:true}); }")
                page.wait_for_timeout(220)

                page.evaluate("""() => {
                  Remote.applyConfig({ version: { minCode: 99, latestCode: 99, storeUrl: 'https://example.com' } });
                  App.showUpdate('force');
                }""")
                page.wait_for_timeout(340)
                review(page, "update", "[%d] 업데이트 팝업" % w)
                page.evaluate("() => { UI.closeSheet(true); Remote.applyConfig({ version: { minCode: 0, latestCode: 0 } }); }")
                page.wait_for_timeout(240)

                # 12칩 · 직접 입력 · 큰 글씨
                page.evaluate("""() => {
                  const q = Store.q('HIS-0007');
                  Session.start({ kind:'stage', cat:'역사', stage:1, items:[q], freeHint:1, title:'테스트' });
                  App.go('quiz', { replace:true });
                }""")
                page.wait_for_timeout(300)
                check(page.locator(".tray .tile").count() == 12, "[%d] 12칩 키패드" % w,
                      page.locator(".tray .tile").count())
                review(page, "quiz12", "[%d] 12칩 초성 퀴즈" % w)

                page.evaluate("() => { Session.setMode('keyboard'); App.render(); }")
                page.wait_for_timeout(240)
                check(page.is_visible("#kbd"), "[%d] 직접 입력 칸" % w)
                review(page, "quizkbd", "[%d] 직접 입력 모드" % w)

                page.evaluate("() => { Store.setSetting('big', true); App.render(); }")
                page.wait_for_timeout(280)
                review(page, "quizbig", "[%d] 큰 글씨 모드" % w)
                page.evaluate("() => { Store.setSetting('big', false); Store.setSetting('input','chips'); App.go('home',{replace:true}); }")
                page.wait_for_timeout(260)

                check(not console, "[%d] 콘솔 오류 0건" % w, "; ".join(console[:3]))
                ctx.close()
            browser.close()
    finally:
        httpd.shutdown()

    print("\n결과: %d/%d 통과" % (len(checks) - len(errors), len(checks)))
    if errors:
        print("\n실패 항목")
        for e in errors:
            print(" - " + e)
        sys.exit(1)


if __name__ == "__main__":
    main()
