#!/usr/bin/env python3
"""tests/test_design.py — v1.3.1 토스 블루 디자인 레이아웃 자동 검증

    python3 tests/test_design.py            # 360×780 · 378×800 두 뷰포트에서 검증
    python3 tests/test_design.py --shots    # downloads/초성상식-1.3.1-*.png 캡처까지

검증 항목(모든 화면)
  · 가로 넘침 없음 (documentElement.scrollWidth ≤ innerWidth)
  · 글자끼리 겹침 0건 (부모-자손 관계 제외)
  · 글자 잘림 0건 (overflow hidden 요소에서 scroll > client)
  · 풀이 화면: 키패드·보기·하단 버튼이 화면 안에 들어온다(스크롤 없이 한 화면)
  · 하단 탭바·배너 자리가 화면 안에 있다
  · 폰트: Pretendard 로컬 번들 로드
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
  /* 글자 상자 — 텍스트 노드만 재서 실제 글자 폭을 얻는다(블록 폭이 아니다) */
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
  /* 스크롤 영역 안에서 실제로 보이는 부분만 남긴다 */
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
      if (!r) return;   // 스크롤 아래라 지금 화면에 보이지 않는 글자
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
          out.overlaps.push({ a: texts[i].txt, b: texts[j].txt, area: Math.round(w * h),
            ra: [a.left, a.top, a.right, a.bottom].map((v) => +v.toFixed(1)),
            rb: [b.left, b.top, b.right, b.bottom].map((v) => +v.toFixed(1)) });
        }
      }
    }
  });

  const scr = document.querySelector('.scr.on');
  if (scr && scr.querySelector('.qbody')) {
    const keys = scr.querySelector('.keypad, .opts');
    const foot = scr.querySelector('.footbar');
    const sr = scr.getBoundingClientRect();
    if (keys && keys.getBoundingClientRect().bottom > sr.bottom + 1) out.hidden.push('keypad/opts 아래로 잘림');
    if (foot && foot.getBoundingClientRect().bottom > sr.bottom + 1) out.hidden.push('footbar 아래로 잘림');
    if (scr.scrollHeight > scr.clientHeight + 1) out.hidden.push('풀이 화면 세로 넘침 ' + scr.scrollHeight + '>' + scr.clientHeight);
  }
  const dock = document.querySelector('.scr.on .dock');
  if (dock) {
    const dr = dock.getBoundingClientRect();
    if (dr.bottom > vh + 1 || dr.top < 0) out.hidden.push('dock 이 화면 밖 ' + dr.bottom.toFixed(1) + '/' + vh);
  }
  return out;
}
"""


def state(page):
    return page.evaluate("""() => {
      const s = Session.get();
      if (!s) return null;
      return {id:s.q.id, mode:s.q.answerMode, answer:s.q.answer, choices:s.q.choices,
              chips:s.q.chips, len:s.q.answerLength, i:s.i, graded:s.graded,
              tiles:s.tiles.slice(), freeHint:s.freeHint};
    }""")


def chip_used(page):
    return page.evaluate("() => Array.from(document.querySelectorAll('.chipkey')).map(b => b.classList.contains('used'))")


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
            page.wait_for_timeout(10)
    else:
        target = s["answer"] if correct else next(c for c in s["choices"] if c != s["answer"])
        page.click('[data-act="q:opt"][data-v="%s"]' % target)
    page.wait_for_timeout(300)


def advance(page):
    if page.is_visible(".sheet"):
        page.click('#layer [data-act="q:next"]')
        page.wait_for_timeout(220)


def finish_set(page, correct_flagger=lambda i: i < 6, limit=40):
    for _ in range(limit):
        if page.is_visible(".scr.on .ring"):
            return True
        if page.is_visible(".sheet"):
            advance(page)
            continue
        if not page.is_visible(".chipkey") and not page.is_visible(".opt"):
            page.wait_for_timeout(140)
            continue
        idx = state(page)["i"] if state(page) else 0
        play_current(page, correct_flagger(idx))
    return page.is_visible(".scr.on .ring")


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
                                          locale="ko-KR", timezone_id="Asia/Seoul",
                                          reduced_motion="reduce")
                page = ctx.new_page()
                console = []
                page.on("console", lambda m: console.append(m.text) if m.type == "error" else None)
                page.on("pageerror", lambda e: console.append(str(e)))
                page.goto(url)
                page.wait_for_timeout(220)
                fonts = page.evaluate("""async () => {
                  await document.fonts.load('400 16px Pretendard');
                  await document.fonts.load('700 16px Pretendard');
                  await document.fonts.load('900 16px Pretendard');
                  await document.fonts.ready;
                  return {
                    regular: document.fonts.check('400 16px Pretendard'),
                    bold: document.fonts.check('700 16px Pretendard'),
                    black: document.fonts.check('900 16px Pretendard')
                  };
                }""")
                check(fonts["regular"] and fonts["bold"] and fonts["black"],
                      "Pretendard 로컬 번들 3종 로드", fonts)

                review(page, "splash", "[%d] 스플래시" % w)
                page.wait_for_timeout(1200)
                review(page, "home", "[%d] 홈" % w)
                if SHOT and w == 378:
                    DOWNLOADS.mkdir(parents=True, exist_ok=True)
                    page.screenshot(path=str(DOWNLOADS / "초성상식-1.3.1-홈.png"))

                page.click('[data-act="daily:start"]')
                page.wait_for_timeout(240)
                review(page, "quiz", "[%d] 초성 퀴즈" % w)
                if SHOT and w == 378:
                    page.screenshot(path=str(DOWNLOADS / "초성상식-1.3.1-초성퀴즈.png"))

                # 채점 시트
                play_current(page, True)
                review(page, "grade", "[%d] 채점 시트" % w)
                advance(page)

                # 4지선다 칸까지 (5번 칸 = index 4)
                guard = 0
                while state(page) and state(page)["i"] < 4 and guard < 8:
                    play_current(page, True)
                    advance(page)
                    guard += 1
                s = state(page)
                check(s is not None and s["mode"] == "choice", "[%d] 4지선다 화면" % w, s and s["mode"])
                review(page, "choice", "[%d] 4지선다" % w)
                if SHOT and w == 378:
                    page.screenshot(path=str(DOWNLOADS / "초성상식-1.3.1-4지선다.png"))

                play_current(page, False)
                review(page, "choice-graded", "[%d] 4지선다 오답 피드백" % w)
                checks_now = page.evaluate("() => ({ok: !!document.querySelector('.opt.ok'), no: !!document.querySelector('.opt.no')})")
                check(checks_now["ok"] and checks_now["no"], "[%d] 오답 시 정답 초록·내 답 빨강" % w, checks_now)
                # v1.3.2 — 채점 시트를 닫은 뒤 남는 '채점 완료 바' 레이아웃
                page.evaluate("() => UI.closeSheet(true)")
                page.wait_for_timeout(320)
                review(page, "graded-bar", "[%d] 채점 완료 바" % w)
                page.click('.gradedbar [data-act="q:next"]')
                page.wait_for_timeout(260)

                finish_set(page)
                review(page, "result", "[%d] 결과" % w)
                if SHOT and w == 378:
                    page.screenshot(path=str(DOWNLOADS / "초성상식-1.3.1-결과.png"))

                page.click('[data-act="result:home"]')
                page.wait_for_timeout(300)
                for act, name in [("nav:topics", "주제별"), ("nav:wrong", "오답노트"),
                                  ("nav:rank", "등급·기록")]:
                    page.click('[data-act="%s"]' % act)
                    page.wait_for_timeout(220)
                    review(page, act, "[%d] %s" % (w, name))
                review(page, "rank", "[%d] 등급·기록(홈 아바타)" % w)
                page.click('[data-act="nav:home"]')
                page.wait_for_timeout(200)
                page.click('[data-act="nav:settings"]')
                page.wait_for_timeout(240)
                review(page, "settings", "[%d] 설정" % w)
                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(220)
                page.click('[data-act="archive:sheet"]')
                page.wait_for_timeout(220)
                review(page, "archive", "[%d] 지난 문제 시트" % w)
                page.evaluate("() => UI.closeSheet(true)")
                page.wait_for_timeout(200)

                page.evaluate("""() => {
                  Remote.applyConfig({ maintenance: { enabled: true, message: '서버 점검 중입니다', until: '' } });
                  App.render();
                }""")
                page.wait_for_timeout(200)
                review(page, "maintenance", "[%d] 긴급 점검 화면" % w)
                page.evaluate("() => { Remote.applyConfig({ maintenance: { enabled: false } }); App.go('home', {replace:true}); }")
                page.wait_for_timeout(180)

                page.evaluate("""() => {
                  Remote.applyConfig({ version: { min: '9.9.9', latest: '9.9.9', storeUrl: 'https://example.com' } });
                  App.showUpdate('force');
                }""")
                page.wait_for_timeout(300)
                review(page, "update", "[%d] 업데이트 팝업" % w)
                page.evaluate("() => { UI.closeSheet(true); Remote.applyConfig({ version: { min: '', latest: '' } }); }")
                page.wait_for_timeout(200)

                # 12칩(긴 정답)·직접 입력·큰 글씨도 화면 안에 들어오는지
                page.evaluate("""() => {
                  const q = Store.q('HIS-0007');
                  Session.start({ kind:'stage', cat:'역사', stage:1, items:[q], freeHint:1, title:'테스트' });
                  App.go('quiz', { replace:true });
                }""")
                page.wait_for_timeout(240)
                check(page.locator(".chipkey").count() == 12, "[%d] 12칩 키패드" % w,
                      page.locator(".chipkey").count())
                review(page, "quiz12", "[%d] 12칩 초성 퀴즈" % w)

                page.evaluate("() => { Session.setMode('keyboard'); App.render(); }")
                page.wait_for_timeout(200)
                check(page.is_visible("#kbd"), "[%d] 직접 입력 칸(시트 안)" % w)
                review(page, "quizkbd", "[%d] 직접 입력 모드" % w)

                page.evaluate("() => { Store.setSetting('big', true); App.render(); }")
                page.wait_for_timeout(240)
                review(page, "quizbig", "[%d] 큰 글씨 모드" % w)
                page.evaluate("() => { Store.setSetting('big', false); Store.setSetting('input','chips'); App.go('home',{replace:true}); }")
                page.wait_for_timeout(240)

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
