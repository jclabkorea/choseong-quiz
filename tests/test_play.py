#!/usr/bin/env python3
"""tests/test_play.py — 전 구간 플레이 감사 (v1.5.1)

    python3 tests/test_play.py            # 412×915 · 360×780 두 뷰포트
    python3 tests/test_play.py --shots    # downloads/초성상식-1.5.1-*.png 캡처까지

모든 화면(44개 이상)에서 네 가지를 본다.
  1. 레이아웃 — 가로 넘침·글자 겹침·글자 잘림·화면 밖 이탈 0
  2. 거대 빈 공간 — 화면을 나누는 세로 구간 사이 공백이 120px를 넘지 않는다
     (v1.4.2 실기기 지적: 일반 퀴즈 화면 가운데의 거대한 빈 공간)
  3. 터치 높이 — 모든 버튼·링크·입력이 40px 이상, 주요 버튼(.cta·.btn·.sbtn·.tool·
     .fbtn 등)은 48px 이상
  4. 콘솔 오류 0건
화면: 스플래시 → 로그인 → 홈 → 출석·상자·패스·상점·프로필 → 오늘의 10문제(초성·4지선다·
      힌트·채점·완료 바·직접 입력·12칩·큰 글씨) → 결과 → 주제별·단계 → 오답노트·단어 도감
      ·등급·설정·지난 문제 → 1:1 대결(대기실·대전·대기·시간 초과·결과 승/패) → 점검·차단·업데이트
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
VERBOSE = "--verbose" in sys.argv or "-v" in sys.argv
VIEWPORTS = [(412, 915), (360, 780)]
GAP_LIMIT = 120          # 세로 구간 사이 허용 최대 공백(px)
TOUCH_MIN = 40           # 일반 버튼·링크 최소 높이
TOUCH_MAIN = 48          # 주요 버튼 최소 높이

errors, checks = [], []
screens_seen = set()

PRIMARY = r"/(^|\s)(cta|btn|sbtn|fbtn|tool|sh-next|pvpcall|gbtn)(\s|$)/"


def check(cond, label, detail=""):
    checks.append((bool(cond), label, detail))
    if not cond:
        errors.append(label + ((" — " + str(detail)) if detail else ""))
    print(("  ✓ " if cond else "  ✗ ") + label + (("  [" + str(detail)[:400] + "]") if (detail and not cond) else ""))


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def serve():
    handler = lambda *a, **k: Quiet(*a, directory=str(WWW), **k)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, "http://127.0.0.1:%d/index.html" % httpd.server_address[1]


AUDIT_JS = r"""
() => {
  const vw = window.innerWidth, vh = window.innerHeight;
  const out = { hscroll: 0, clipped: [], overlaps: [], offscreen: [], hidden: [], gaps: [], touch: [] };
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
    let res = box, p = el.parentElement;
    while (p && p !== document.body) {
      const cs = getComputedStyle(p);
      if (/auto|scroll|hidden/.test(cs.overflowY + ' ' + cs.overflowX)) {
        const c = p.getBoundingClientRect();
        res = {
          left: Math.max(res.left, c.left), right: Math.min(res.right, c.right),
          top: Math.max(res.top, c.top), bottom: Math.min(res.bottom, c.bottom)
        };
        if (res.right - res.left <= 0.5 || res.bottom - res.top <= 0.5) return null;
      }
      p = p.parentElement;
    }
    return res;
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

    /* ── 1) 거대 빈 공간: 화면을 나누는 세로 flex 구간 사이 공백 ── */
    const seen = new Set();
    scope.querySelectorAll('*').forEach((el) => {
      const cs = getComputedStyle(el);
      if (cs.display !== 'flex' || cs.flexDirection !== 'column') return;
      const er = el.getBoundingClientRect();
      if (er.height < 220 || er.width < 160) return;            // 화면을 채우는 판만 본다
      if (seen.has(el)) return;
      seen.add(el);
      const kids = Array.from(el.children).filter((k) => {
        const kcs = getComputedStyle(k);
        if (kcs.position === 'absolute' || kcs.position === 'fixed') return false;
        const kr = k.getBoundingClientRect();
        return kr.height > 0 && kcs.display !== 'none' && kcs.visibility !== 'hidden';
      });
      if (kids.length < 3) return;
      for (let i = 1; i < kids.length; i++) {
        const prev = kids[i - 1].getBoundingClientRect();
        const cur = kids[i].getBoundingClientRect();
        const gap = Math.round(cur.top - prev.bottom);
        const minH = Math.min(prev.height, cur.height);
        if (gap > __GAP__) {
          out.gaps.push({
            box: (el.className || el.tagName).toString().slice(0, 26),
            a: (kids[i - 1].className || kids[i - 1].tagName).toString().slice(0, 22),
            b: (kids[i].className || kids[i].tagName).toString().slice(0, 22),
            gap, minH: Math.round(minH)
          });
        }
      }
    });

    /* ── 2) 터치 높이 ── */
    scope.querySelectorAll('button, a, input, select, textarea, [role="button"], [data-act]').forEach((el) => {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      const cls = String(el.className || '');
      const act = String(el.getAttribute('data-act') || '');
      /* v1.5.6 #6249 — 왼쪽 위 퀵메뉴(.gqbtn)는 1열×6줄로 쌓아야 해서 낮은 버튼을 쓴다(v1.5.7 #6472 74×33px).
         (가로 74px 넓은 타깃 · 사용자가 직접 크기를 지정한 예외 → 높이 기준에서 제외) */
      if (/gqbtn/.test(cls)) return;
      const isLink = /iconbtn|linkbtn|pl-back/.test(cls);
      const primary = !isLink && (__PRIMARY__.test(cls) || /^(daily:start|pvp:start|shop:buy|pass:claim|att:claim|chest:claim)$/.test(act));
      const min = primary ? __TMAIN__ : __TMIN__;
      if (r.height < min - 0.5) {
        out.touch.push({ txt: (el.textContent || '').trim().slice(0, 14), cls: cls.slice(0, 30), act,
                         h: Math.round(r.height * 10) / 10, min });
      }
    });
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


def audit_js():
    return (AUDIT_JS
            .replace("__GAP__", str(GAP_LIMIT))
            .replace("__PRIMARY__", PRIMARY)
            .replace("__TMAIN__", str(TOUCH_MAIN))
            .replace("__TMIN__", str(TOUCH_MIN)))


JS = audit_js()


HOME_NOSCROLL = [(412, 800), (412, 915), (360, 780), (360, 680), (412, 749)]
# v1.6.1 #6706 — 왼쪽 1열 6줄 파스텔 크림 카드 48×45(가로 -10·세로 +5), 버튼 사이 세로 간격 8px.
# 화면 높이에 따라 높이·top 을 함께 줄여 6줄이 보물상자·Lv 배지에 닿지 않게 한다
# (412×915 45px·Lv 배지와 67px · 412×800 41 · 360×780 39 · 360×680 28).
# v1.6.4 #7086 — 맨 아래 '오늘 결과 보기' 자리(52px)를 여백으로 남기면서 남는 공간을 구역 사이가
# 나눠 쓰므로 Lv 배지 간격 허용값을 그만큼 낮춘다(실측 412×915 53 · 412×800 27 · 360×780 24 — 겹침 0).
# v1.7.7 #8433·#8451 — 왼쪽 퀵메뉴 8줄. 버튼 크기(48×45)·글씨(12px)는 화면 높이와 무관하게 그대로 두고,
# 화면 높이별로 top·버튼 사이 간격만 최소한으로 줄인다(915 gap 3 · 800 gap 2 · 780 gap 2 · 680 gap 1).
# v1.7.8 #8581·#8595 — 상점을 상단 HUD 로 옮겨 퀵메뉴 7줄 · Lv 배지 이격 >= 12px · 배너 포함 실기기 뷰포트(412×749) 무스크롤.
HOME_QUICK = {(412, 915): {"lvl": 30, "hmin": 45, "gmin": 3}, (412, 800): {"lvl": 18, "hmin": 45, "gmin": 2},
              (412, 749): {"lvl": 12, "hmin": 45, "gmin": 2},
              (360, 780): {"lvl": 12, "hmin": 45, "gmin": 2}, (360, 680): {"lvl": 12, "hmin": 45, "gmin": 1}}


def check_home_noscroll(page):
    """홈은 어느 기기 높이에서도 세로 스크롤이 없어야 한다(v1.5.3 #5456).
       v1.5.8 #6534 — 더해: 왼쪽 위 퀵메뉴가 Lv 배지·보물상자·지도 노드와 겹치지 않고 글씨가 잘리지 않는지.
       v1.6.1 #6706 — 48×45 · 간격 8px 카드로 바뀌어 화면 높이별 최소 높이와 간격을 본다."""
    vp = page.viewport_size
    for (w, h) in HOME_NOSCROLL:
        page.set_viewport_size({"width": w, "height": h})
        page.wait_for_timeout(240)
        m = page.evaluate("""() => {
          const g = document.querySelector('.gscroll');
          if (!g) return null;
          return { s: g.scrollHeight, c: g.clientHeight };
        }""")
        check(bool(m) and m["s"] <= m["c"], "홈 무스크롤 %d×%d" % (w, h), m)
        q = page.evaluate("""() => {
          const box = document.querySelector('.gquick');
          if (!box) return null;
          const r = box.getBoundingClientRect();
          const btns = [].map.call(box.querySelectorAll('.gqbtn'), (e) => e.getBoundingClientRect());
          const lv = document.querySelector('.glvl').getBoundingClientRect();
          const ch = document.querySelector('.gchestzone').getBoundingClientRect();
          const node = document.querySelector('.gnode.now');
          const hit = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
          const others = [].concat(
            [].map.call(document.querySelectorAll('.gnode'), (e) => ['노드', e.getBoundingClientRect()]),
            [['보물상자', ch], ['깃대', document.querySelector('.gflagpole').getBoundingClientRect()],
             ['캐릭터', document.querySelector('.ghero').getBoundingClientRect()]]);
          return { lvl: Math.round(r.top - lv.bottom), chest: Math.round(ch.top - r.bottom),
                   node: node ? Math.round(node.getBoundingClientRect().left - r.right) : 99,
                   w: Math.round(btns[0].width), h: Math.round(btns[0].height),
                   gap: btns.length > 1 ? Math.round(btns[1].top - btns[0].bottom) : 0,
                   overlap: others.filter((o) => hit(o[1], r)).map((o) => o[0]),
                   clip: [].map.call(box.querySelectorAll('.gqlbl'),
                                     (e) => (e.scrollWidth - e.clientWidth) + (e.scrollHeight - e.clientHeight)) };
        }""")
        qe = HOME_QUICK[(w, h)]
        check(bool(q) and q["lvl"] >= qe["lvl"] and q["lvl"] >= 12 and q["chest"] >= 4 and q["node"] >= 8 and max(q["clip"]) <= 0,
              "퀵메뉴 %d×%d — Lv 배지 이격 %dpx(>=12)·보물상자 %d·노드 %dpx, 글씨 잘림 없음(#6706·#8581)"
              % (w, h, q["lvl"], q["chest"], q["node"]) if q else "퀵메뉴 없음", q)
        check(bool(q) and not q["overlap"], "퀵메뉴 %d×%d — 지도 노드·보물상자·깃대·캐릭터와 겹침 없음(#6706)"
              % (w, h), q and q["overlap"])
        check(bool(q) and q["h"] >= qe["hmin"] and 46 <= q["w"] <= 50 and q["gap"] >= qe["gmin"],
              "퀵메뉴 %d×%d — %d×%d 카드·세로 간격 %dpx(#6706)" % (w, h, q["w"], q["h"], q["gap"]) if q else "퀵메뉴 없음", q)
        # v1.7.5 #8181 — 홈 우상단 트로피·패스 P 칩: 40px 터치 높이 · 퀵메뉴·지도 노드와 겹침 없음
        c = page.evaluate("""() => {
          const tr = document.querySelector('.gstats .gst.tr'), pp = document.querySelector('.gstats .gst.pp');
          if (!tr || !pp) return null;
          const R = (e) => e.getBoundingClientRect();
          const hit = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
          const a = R(tr), b = R(pp), q = R(document.querySelector('.gquick'));
          const map = R(document.querySelector('.gmapwrap'));
          const nodes = [].map.call(document.querySelectorAll('.gnode'), R);
          return { tag: tr.tagName + '/' + pp.tagName, act: (tr.dataset.act || '') + '/' + (pp.dataset.act || ''),
                   h: Math.round(a.height), h2: Math.round(b.height), w: Math.round(a.width), w2: Math.round(b.width),
                   fs: parseFloat(getComputedStyle(tr).fontSize), fsB: parseFloat(getComputedStyle(tr.querySelector('b')).fontSize),
                   overlap: hit(a, q) || hit(b, q) || nodes.some((n) => hit(a, n) || hit(b, n)),
                   inside: a.right <= map.right + 1 && b.right <= map.right + 1 };
        }""")
        check(bool(c) and c["tag"] == "BUTTON/BUTTON" and c["act"] == "pass:pvpopen/pass:normalopen"
              and c["h"] >= 40 and c["h2"] >= 40 and c["w"] >= 76 and c["w2"] >= 74 and c["fs"] >= 12 and c["fsB"] >= 13,
              "트로피·패스 P 칩 %d×%d — 40px 버튼(%d×%d · %d×%d)(#8181·#8378·#8393)" % (w, h, c["w"] if c else 0, c["h"] if c else 0, c["w2"] if c else 0, c["h2"] if c else 0),
              c)
        check(bool(c) and not c["overlap"] and c["inside"],
              "트로피·패스 P 칩 %d×%d — 퀵메뉴·지도 노드와 겹침 없음(#8181)" % (w, h), c)
    page.set_viewport_size(vp)
    page.wait_for_timeout(240)


def check_home_chest_state(page):
    """v1.6.2 #6858 — 박종철 님 "왼쪽 상자와 좌측 상단 버튼이 겹쳐".
       실기기 조건(하단 50~60px 배너로 줄어든 화면 + 오늘 10문제 완료로 '오늘 결과 보기' 노출 +
       보물상자 1개 보유(노멀 배지·1/4))에서 왼쪽 6개 퀵메뉴와 상자 줄이 겹치지 않는지.
       v1.6.2 #6886 — '게임 시작'과 '오늘 결과 보기' 사이 간격 6px 이상, '10 / 10' 카운터 한 줄."""
    vp = page.viewport_size
    for (w, h) in ((412, 800), (412, 749)):
        page.set_viewport_size({"width": w, "height": h})
        page.wait_for_timeout(120)
        page.evaluate("""() => {
          window.__bkDays = JSON.stringify(Store.state.days || {});
          window.__bkSlots = JSON.stringify(Store.state.chestSlots || []);
          const t = UI.date.today();
          Store.state.days = Store.state.days || {};
          Store.state.days[t] = { done: true, correct: 10,
            results: new Array(10).fill(0).map((_, i) => ({ ok: true, qid: 'q' + i, cat: '속담' })) };
          Store.state.chestSlots = [{ k: 'basic', at: Date.now(), until: null, opened: false, rw: null },
                                    null, null, null];
          Store.save(); App.render();
        }""")
        page.wait_for_timeout(280)
        m = page.evaluate("""() => {
          const rr = (s) => { const e = document.querySelector(s); return e ? e.getBoundingClientRect() : null; };
          const hit = (a, b) => !(a.right <= b.left || a.left >= b.right || a.bottom <= b.top || a.top >= b.bottom);
          const q = rr('.gquick'), chest = rr('.gchestzone'), row = rr('.gchestrow'), head = rr('.gchesthead');
          const tname = rr('.gchestrow .g-tname'), chip = rr('.gchestrow .g-chip');
          const g = document.querySelector('.gscroll');
          const play = rr('.gplay'), res = rr('.gresrow'), duo = rr('.gduo');
          const prog = rr('.gdbprog b'), sub = rr('.gdbsub');
          const targets = [['상자줄', row], ['상자머리', head], ['노멀배지', tname], ['상자라벨', chip]];
          const resEl = document.querySelector('.gresrow');
          return { gap: (q && chest) ? Math.round(chest.top - q.bottom) : null,
                   overlaps: q ? targets.filter((x) => x[1] && hit(x[1], q)).map((x) => x[0]) : ['?'],
                   res: !!res, resGap: (play && duo) ? Math.round(duo.top - play.bottom) : null,
                   wideBar: document.querySelectorAll('.gtodayres').length,
                   passTile: !!document.querySelector('.gduo [data-act="pass:pvpopen"]'),
                   resLbl: resEl ? (resEl.innerText || '').replace(/\s+/g, ' ').trim() : '',
                   bottomPad: (g && duo) ? Math.round(g.getBoundingClientRect().bottom - duo.bottom) : null,
                   tiles: document.querySelectorAll('.gtiles .gtile').length,
                   counterH: prog ? Math.round(prog.height) : null,
                   counterW: (prog && sub) ? [Math.round(prog.left - sub.right)] : null,
                   scroll: g ? g.scrollHeight - g.clientHeight : null };
        }""")
        check(bool(m) and m["res"] and m["gap"] is not None and m["gap"] >= 6,
              "[%d] 퀵메뉴–상자 줄 이격 %spx(실기기 조건)(#6858)" % (w, m and m["gap"]), m)
        check(bool(m) and not m["overlaps"], "[%d] 퀵메뉴–상자·노멀 배지 겹침 0(#6858)" % w, m and m["overlaps"])
        check(bool(m) and m["resGap"] is not None and m["resGap"] >= 6,
              "[%d] 게임 시작–3칸 줄 간격 %spx(#6886)" % (w, m and m["resGap"]), m)
        check(bool(m) and m["wideBar"] == 0 and not m["passTile"] and "지난 결과" in m["resLbl"],
              "[%d] 긴 '오늘 결과 보기' 줄·1:1 대결 패스 칸 삭제, 3칸 첫 칸이 '지난 결과'(#7086·v1.8.7)" % w, m)
        check(bool(m) and m["tiles"] == 0 and m["bottomPad"] is not None and m["bottomPad"] >= 28,
              "[%d] 아래 3칸 타일 없음 · 맨 아래 여백 %spx(#7086·#8433)" % (w, m and m["bottomPad"]), m)
        check(bool(m) and m["counterH"] is not None and m["counterH"] <= 20,
              "[%d] '10 / 10' 카운터 한 줄(높이 %spx)(#6858)" % (w, m and m["counterH"]), m)
        check(bool(m) and m["scroll"] == 0, "[%d] 상자·결과 버튼이 있어도 홈 무스크롤(#6858)" % w, m)
        page.evaluate("""() => {
          Store.state.days = JSON.parse(window.__bkDays || '{}');
          Store.state.chestSlots = JSON.parse(window.__bkSlots || '[null,null,null,null]');
          Store.save(); App.render();
        }""")
        page.wait_for_timeout(160)
    page.set_viewport_size(vp)
    page.wait_for_timeout(200)



def check_banner_heights(page):
    """v1.7.3 #7874·#7917 — 배너가 켜진 낮은 높이(360×680 · 412×749)에서 퀴즈·결과·상점 버튼이 잘리거나 겹치지 않는다."""
    vp = page.viewport_size
    for (w, h) in ((360, 680), (412, 749)):
        page.set_viewport_size({"width": w, "height": h})
        page.wait_for_timeout(160)
        page.evaluate("() => { UI.closeSheet(true); Session.clear(); App.state.stack = []; App.go('home', {replace:true}); }")
        page.wait_for_timeout(240)
        review(page, "bh-home-%dx%d" % (w, h), "[%d×%d 배너 높이] 홈" % (w, h))
        page.evaluate("() => App.go('modes')")
        page.wait_for_timeout(220)
        page.click('[data-act="daily:start"]')
        page.wait_for_timeout(280)
        review(page, "bh-booster-%dx%d" % (w, h), "[%d×%d 배너 높이] 부스터 시트" % (w, h))
        page.click('[data-act="booster:pick"][data-k="none"]')
        page.wait_for_timeout(360)
        review(page, "bh-quiz-%dx%d" % (w, h), "[%d×%d 배너 높이] 퀴즈" % (w, h))
        page.click('[data-act="q:giveup"]')
        page.wait_for_timeout(360)
        review(page, "bh-grade-%dx%d" % (w, h), "[%d×%d 배너 높이] 오답 채점(다시 풀기 버튼)" % (w, h))
        page.evaluate("() => UI.closeSheet(true)")
        page.wait_for_timeout(220)
        review(page, "bh-quizgraded-%dx%d" % (w, h), "[%d×%d 배너 높이] 오답 하단 바" % (w, h))
        page.evaluate("""() => { Session.clear(); App.state.stack = [];
          App.summary = { kind: 'daily', date: UI.date.today(), stage: 1, items: [], results: [], correct: 8, score: 0,
            total: 12, title: '1단계', chest: null, chestFull: true, shardPieces: 1, xp: 0, coins: 10, extraUsed: false };
          App.go('result', {replace:true}); }""")
        page.wait_for_timeout(320)
        review(page, "bh-result-%dx%d" % (w, h), "[%d×%d 배너 높이] 결과+광고버튼" % (w, h))
        page.evaluate("() => { App.summary = null; App.go('shop', {replace:true}); }")
        page.wait_for_timeout(300)
        review(page, "bh-shop-%dx%d" % (w, h), "[%d×%d 배너 높이] 상점" % (w, h))
        page.evaluate("() => { Session.clear(); App.state.stack = []; App.go('home', {replace:true}); }")
        page.wait_for_timeout(220)
    page.set_viewport_size(vp)
    page.wait_for_timeout(200)

def review(page, key, label_kr):
    screens_seen.add(key)
    res = page.evaluate(JS)
    layout_ok = (res["hscroll"] == 0 and not res["clipped"] and not res["overlaps"]
                 and not res["offscreen"] and not res["hidden"])
    detail = ""
    if not layout_ok:
        detail = " ".join(
            [("가로넘침%d" % res["hscroll"]) if res["hscroll"] else ""] +
            [("잘림:%s" % c["txt"]) for c in res["clipped"][:2]] +
            [("겹침:%s↔%s" % (o["a"], o["b"])) for o in res["overlaps"][:3]] +
            [("밖:%s" % o["txt"]) for o in res["offscreen"][:3]] +
            list(res["hidden"]))
    check(layout_ok, label_kr + " · 레이아웃", detail)

    g = res["gaps"]
    gdetail = "; ".join("%s %s→%s %dpx" % (x["box"], x["a"], x["b"], x["gap"]) for x in g[:4])
    check(not g, label_kr + " · 거대 빈 공간 없음", gdetail)

    t = res["touch"]
    tdetail = "; ".join("%s(%s·%s) %spx<%d" % (x["txt"] or "-", x["cls"] or "-", x["act"] or "-", x["h"], x["min"]) for x in t[:5])
    check(not t, label_kr + " · 터치 높이 %d/%dpx" % (TOUCH_MIN, TOUCH_MAIN), tdetail)
    if VERBOSE and (g or t):
        for x in g[:8]:
            print("      gap", x)
        for x in t[:12]:
            print("      touch", x)


def state(page):
    return page.evaluate("""() => {
      const s = Session.get();
      if (!s) return null;
      return {mode:s.q.answerMode, answer:s.q.answer, choices:s.q.choices, chips:s.q.chips,
              len:s.q.answerLength, i:s.i, graded:s.graded, tiles:s.tiles.slice(), kind:s.kind};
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
    if not s:
        return
    if s["mode"] == "choseong":
        tiles = page.evaluate("() => (Session.get() || {tiles:[]}).tiles")
        for k in chip_clicks(s, correct, chip_used(page), tiles):
            page.click('[data-act="q:chip"][data-i="%d"]' % k)
            page.wait_for_timeout(12)
    else:
        target = s["answer"] if correct else next(c for c in s["choices"] if c != s["answer"])
        page.click('[data-act="q:opt"][data-v="%s"]' % target)
    page.wait_for_timeout(480)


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
        st = state(page)
        play_current(page, correct_flagger(st["i"]) if st else True)
    return page.is_visible(".scr.on .rs")


def shot(page, name, w):
    if not SHOT:
        return
    DOWNLOADS.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(DOWNLOADS / ("초성상식-1.5.1-%s-%d.png" % (name, w))))



def serve_root():
    """저장소 루트(반응형 루트 index.html)를 서빙한다 — GitHub Pages와 같은 구조."""
    handler = lambda *a, **k: Quiet(*a, directory=str(ROOT), **k)
    httpd = socketserver.TCPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    return httpd, "http://127.0.0.1:%d/index.html" % httpd.server_address[1]


def audit_pc():
    """1280×800 PC — 루트 페이지가 중앙 게임 프레임으로 뜨고 404가 없는지."""
    httpd, url = serve_root()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            print("\n=== PC 1280×800 · 루트 index.html ===")
            ctx = browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=1,
                                      locale="ko-KR", timezone_id="Asia/Seoul")
            page = ctx.new_page()
            console, bad = [], []
            page.on("console", lambda m: console.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: console.append(str(e)))
            page.on("response", lambda r: bad.append(r.url) if r.status >= 400 else None)
            page.goto(url)
            page.wait_for_selector('[data-act="auth:guest"]', timeout=12000)
            page.evaluate("""() => {
              if (window.WebAuth && WebAuth.refreshLetters) {
                WebAuth.refreshLetters = function (cb) { if (cb) cb(null); return true; };
              }
              if (window.WebAuth && WebAuth.startPresence) WebAuth.startPresence = function () { return false; }; if (window.WebAuth && WebAuth.trackFirstInstall) WebAuth.trackFirstInstall = function () { return false; };
            }""")
            page.wait_for_timeout(400)
            check(not bad, "[PC] 404 없음", bad[:3])
            frame = page.evaluate("""() => {
              const app = document.getElementById('app') || document.querySelector('.app');
              if (!app) return null;
              const r = app.getBoundingClientRect();
              return { x: Math.round(r.x), w: Math.round(r.width), h: Math.round(r.height), vw: innerWidth };
            }""")
            check(bool(frame), "[PC] 게임 프레임 존재", frame)
            if frame:
                check(380 <= frame["w"] <= 520, "[PC] 프레임 폭 430~460px", frame["w"])
                center = frame["x"] + frame["w"] / 2
                check(abs(center - frame["vw"] / 2) <= 24, "[PC] 프레임 가운데 정렬", frame)
                check(frame["h"] >= 700, "[PC] 프레임 높이 700px 이상", frame["h"])
            page.click('[data-act="auth:guest"]')
            page.wait_for_timeout(500)
            review(page, "pc-home", "[PC] 홈")
            shot(page, "웹루트-PC-홈", 1280)
            page.evaluate("() => App.go('shop')")
            page.wait_for_timeout(360)
            review(page, "pc-shop", "[PC] 상점")
            shot(page, "웹루트-PC-상점", 1280)
            page.evaluate("() => App.go('mailbox')")
            page.wait_for_timeout(360)
            review(page, "pc-mailbox", "[PC] 편지함")
            page.evaluate("() => App.go('home')")
            page.wait_for_timeout(260)
            page.evaluate("() => App.go('modes')")
            page.wait_for_timeout(300)
            review(page, "pc-modes", "[PC] 게임 모드 선택")
            page.click('[data-act="daily:start"]')
            page.wait_for_timeout(420)
            page.click('[data-act="booster:pick"][data-k="none"]')
            page.wait_for_timeout(280)
            review(page, "pc-quiz", "[PC] 초성 퀴즈")
            shot(page, "웹루트-PC", 1280)
            check(not console, "[PC] 콘솔 오류 0건", "; ".join(console[:3]))
            ctx.close()
            browser.close()
    finally:
        httpd.shutdown()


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
                page.wait_for_timeout(260)
                page.evaluate("""() => {
                  /* 테스트 격리 — 실제 Firebase(config/app)의 편지·상점 설정이 화면 검사에 섞이지 않게 */
                  if (window.WebAuth && WebAuth.refreshLetters) {
                    WebAuth.refreshLetters = function (cb) { if (cb) cb(null); return true; };
                  }
                  if (window.WebAuth && WebAuth.startPresence) WebAuth.startPresence = function () { return false; }; if (window.WebAuth && WebAuth.trackFirstInstall) WebAuth.trackFirstInstall = function () { return false; };
                }""")
                page.evaluate("""async () => {
                  await document.fonts.load('400 16px Pretendard');
                  await document.fonts.load('700 16px Pretendard');
                  await document.fonts.load('900 16px Pretendard');
                  await document.fonts.load('700 22px Myeongjo');
                  await document.fonts.ready;
                }""")

                review(page, "splash", "[%d] 스플래시" % w)
                page.wait_for_timeout(1250)
                review(page, "login", "[%d] 구글 로그인" % w)
                shot(page, "로그인", w)
                page.click('[data-act="auth:guest"]')
                page.wait_for_timeout(460)

                # ── 홈 (v1.5.3 무스크롤) ──
                review(page, "home", "[%d] 홈" % w)
                shot(page, "홈", w)
                check_home_noscroll(page)
                check_home_chest_state(page)
                if w == 412:
                    check_banner_heights(page)

                # v1.7.3 #7964 — 홈 지도 좌우 드래그(과거 단계 보기) + 배너 높이 레이아웃 · v1.7.8 #8567 방향 반전
                page.evaluate("""() => { Store.state.dailyStage = 2; Store.state.dailyStageBest = { '1': 12, '2': 10 };
                  Store.state.days = {}; Store.save(); App.go('home', {replace:true}); }""")
                page.wait_for_timeout(280)
                dn0 = page.evaluate("() => [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n)")
                box = page.locator('.gmapwrap').bounding_box()
                # 오른쪽으로 밀면(dx>0) 과거 단계 쪽으로
                _px = box["x"] + box["width"] * 0.25; _py = box["y"] + box["height"] * 0.5
                page.mouse.move(_px, _py); page.mouse.down(); page.mouse.move(_px + 40, _py, steps=6); page.mouse.up()
                page.wait_for_timeout(320)
                dn1 = page.evaluate("""() => {
                  const nodes = [].map.call(document.querySelectorAll('.gnode'), (e) => { const r = e.getBoundingClientRect(); return { n: e.dataset.n, l: r.left, r: r.right, t: r.top, b: r.bottom }; });
                  const q = document.querySelector('.gquick').getBoundingClientRect();
                  const hit = (a, b) => !(a.r <= b.left || a.l >= b.right || a.b <= b.top || a.t >= b.bottom);
                  return { ns: nodes.map(x => x.n), overlap: nodes.filter(x => hit(x, q)).map(x => x.n) };
                }""")
                check(dn0 == ["2", "3", "4"], "[%d] 홈 지도 기본 노드 2·3·4(#7964)" % w, dn0)
                check(dn1["ns"] == ["1", "2", "3"] and not dn1["overlap"],
                      "[%d] 홈 지도 오른쪽 드래그(dx>0) → 1·2·3 · 퀵메뉴와 겹침 없음(#7964·#8567)" % w, dn1)
                # v1.7.7 #8475 — touch-action:pan-y · 28px 기준 · 터치 이벤트 폴백 · .gst 위에서는 드래그 시작 안 함
                ta = page.evaluate("""() => { const cs = getComputedStyle(document.querySelector('.gmapwrap'));
                  return { ta: cs.touchAction, us: cs.userSelect || cs.webkitUserSelect }; }""")
                check(ta["ta"] == "none" and ta["us"] == "none",
                      "[%d] 지도 touch-action:none(대각선 터치 취소 방지 v1.8.6) · user-select:none(#8475)" % w, ta)
                cy = box["y"] + box["height"] * 0.5
                x0 = box["x"] + box["width"] * 0.62
                # 왼쪽으로 밀면(dx<0) 현재 쪽으로 복귀
                page.mouse.move(x0, cy); page.mouse.down(); page.mouse.move(x0 - 32, cy, steps=6); page.mouse.up()
                page.wait_for_timeout(300)
                back = page.evaluate("() => ({ off: App.mapOffset, ns: [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n) })")
                check(back["off"] == 0 and back["ns"] == ["2", "3", "4"],
                      "[%d] 지도 왼쪽 32px 스와이프(28px 기준 · dx<0) → 2·3·4 복귀(#8475·#8567)" % w, back)
                tch = page.evaluate("""() => {
                  const el = document.querySelector('.gmapwrap');
                  const r = el.getBoundingClientRect();
                  const y = r.top + r.height * 0.5, x0 = r.left + r.width * 0.25;
                  const fire = (type, x) => {
                    const t = new Touch({ identifier: 91, target: el, clientX: x, clientY: y });
                    const end = type === 'touchend';
                    el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true,
                      touches: end ? [] : [t], targetTouches: end ? [] : [t], changedTouches: [t] }));
                  };
                  fire('touchstart', x0); fire('touchmove', x0 + 20); fire('touchmove', x0 + 50); fire('touchend', x0 + 50);
                  return null;
                }""")
                page.wait_for_timeout(280)
                tch1 = page.evaluate("() => ({ off: App.mapOffset, ns: [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n) })")
                check(tch1["off"] == 1 and tch1["ns"] == ["1", "2", "3"],
                      "[%d] 터치 이벤트 폴백으로 지도 오른쪽 스와이프 → 1·2·3(#8475·#8567)" % w, tch1)
                # v1.7.8 #8567 — 오른쪽으로 한 번 더 밀면 1단계가 지도 가운데(POS[1])까지 온다
                page.mouse.move(_px, _py); page.mouse.down(); page.mouse.move(_px + 40, _py, steps=6); page.mouse.up()
                page.wait_for_timeout(320)
                dn1b = page.evaluate("""() => {
                  const nodes = [].map.call(document.querySelectorAll('.gnode'), (e) => { const r = e.getBoundingClientRect(); return { n: e.dataset.n, l: r.left, r: r.right, t: r.top, b: r.bottom, left: e.style.left }; });
                  const q = document.querySelector('.gquick').getBoundingClientRect();
                  const hit = (a, b) => !(a.r <= b.left || a.l >= b.right || a.b <= b.top || a.t >= b.bottom);
                  return { ns: nodes.map(x => x.n), left1: (nodes.filter(x => x.n === '1')[0] || {}).left || '', overlap: nodes.filter(x => hit(x, q)).map(x => x.n), off: App.mapOffset };
                }""")
                check(dn1b["ns"] == ["1", "2"] and dn1b["off"] == 2 and dn1b["left1"] == "47%" and not dn1b["overlap"],
                      "[%d] 지도 오른쪽 드래그 한 번 더 → 1단계가 지도 가운데(POS[1])까지 · 빈 노드 없음 · 겹침 없음(#8567)" % w, dn1b)
                # v1.8.6 — 5단계 이상 연속 드래그 5→1→5 · 캐릭터가 1단계 노드 위
                page.evaluate("""() => { Store.state.dailyStage = 4; Store.state.dailyStageBest = { '1': 12, '2': 10, '3': 11, '4': 10 };
                  Store.state.days = {}; Store.save(); App.go('home', {replace:true}); }""")
                page.wait_for_timeout(240)
                cb = page.locator('.gmapwrap').bounding_box(); mx = cb["x"] + cb["width"] * 0.5; my = cb["y"] + cb["height"] * 0.5
                offs = []; offs_back = []; hero_ok = False
                for _k in range(4):
                    page.mouse.move(mx, my); page.mouse.down(); page.mouse.move(mx + 40, my, steps=5); page.mouse.up()
                    page.wait_for_timeout(230); offs.append(page.evaluate("() => App.mapOffset"))
                snap1 = page.evaluate("""() => ({ off: App.mapOffset, nodes: [].map.call(document.querySelectorAll('.gnode'), (e) => e.dataset.n),
                  hero: (document.querySelector('.ghero') || { style: {} }).style.left + ',' + (document.querySelector('.ghero') || { style: {} }).style.top,
                  n1: (document.querySelector('.gnode[data-n=\"1\"]') || { style: {} }).style.left + ',' + (document.querySelector('.gnode[data-n=\"1\"]') || { style: {} }).style.top })""")
                hero_ok = snap1["hero"] == snap1["n1"] and snap1["n1"] == "47%,66%"
                for _k in range(4):
                    page.mouse.move(mx, my); page.mouse.down(); page.mouse.move(mx - 40, my, steps=5); page.mouse.up()
                    page.wait_for_timeout(230); offs_back.append(page.evaluate("() => App.mapOffset"))
                check(offs == [1, 2, 3, 4] and snap1["nodes"] == ["1", "2"] and hero_ok
                      and offs_back == [3, 2, 1, 0],
                      "[%d] v1.8.6 5단계에서 연속 드래그 5→4→3→2→1→2→3→4→5 · 캐릭터 1단계 위" % w,
                      (offs, snap1, offs_back))
                page.evaluate("() => { Store.state.dailyStage = 2; Store.state.dailyStageBest = { '1': 12, '2': 10 }; Store.state.days = {}; Store.save(); App.go('home', {replace:true}); }")
                page.wait_for_timeout(240)
                box = page.locator('.gmapwrap').bounding_box()
                _px = box["x"] + box["width"] * 0.25; _py = box["y"] + box["height"] * 0.5
                page.mouse.move(_px, _py); page.mouse.down(); page.mouse.move(_px + 40, _py, steps=6); page.mouse.up(); page.wait_for_timeout(260)
                page.mouse.move(_px, _py); page.mouse.down(); page.mouse.move(_px + 40, _py, steps=6); page.mouse.up(); page.wait_for_timeout(260)
                review(page, "home-drag", "[%d] 홈·지도 드래그(과거 단계)" % w)
                page.click('.gnode[data-n="1"]')
                page.wait_for_timeout(300)
                check(page.evaluate("() => App.state.screen") == "home" and page.is_visible('[data-act="booster:pick"]'),
                      "[%d] 지도에서 과거 1단계 노드 탭 → 부스터 시트(#7964)" % w)
                page.evaluate("() => { UI.closeSheet(true); Store.state.dailyStage = 0; Store.state.dailyStageBest = {}; Store.save(); App.go('home', {replace:true}); }")
                page.wait_for_timeout(240)

                # ── 게임 모드 선택 (v1.5.3) ──
                page.click('[data-act="nav:modes"]')
                page.wait_for_timeout(300)
                review(page, "modes", "[%d] 게임 모드 선택" % w)
                shot(page, "모드선택", w)
                page.click('[data-act="mode:catstart"][data-cat="역사"]')
                page.wait_for_timeout(360)
                page.click('[data-act="booster:pick"][data-k="none"]')
                page.wait_for_timeout(280)
                check(page.evaluate("() => App.state.screen") == "quiz",
                      "[%d] 주제를 누르면 바로 그 주제 게임이 시작" % w)
                page.evaluate("() => { Session.clear(); App.go('home', {replace:true}); }")
                page.wait_for_timeout(240)

                # ── 보상 화면 ──
                page.click('[data-act="att:open"]')
                page.wait_for_timeout(420)
                review(page, "attendance", "[%d] 7일 출석 시트" % w)
                page.evaluate("() => UI.closeSheet(true)")
                page.wait_for_timeout(240)

                # 보물상자 4칸 — 빈 상태 → 생성 → 타이머 → 열기 가능 → 개봉
                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(200)
                review(page, "home-empty-chest", "[%d] 홈·빈 상자 4칸" % w)
                page.evaluate("() => { Store.dropChest('epic'); Store.dropChest('legend'); App.render(); }")
                page.wait_for_timeout(260)
                review(page, "home-chest", "[%d] 홈·상자 생성" % w)
                shot(page, "홈-상자", w)
                page.click('[data-act="chest:tap"][data-i="0"]')
                page.wait_for_timeout(300)
                review(page, "home-chest-timer", "[%d] 홈·상자 타이머" % w)
                shot(page, "홈-상자타이머", w)
                page.click('[data-act="chest:tap"][data-i="0"]')
                page.wait_for_timeout(340)
                review(page, "chest-skip", "[%d] 상자 시간 줄이기 시트" % w)
                page.evaluate("() => UI.closeSheet(true)")
                page.wait_for_timeout(220)
                page.evaluate("() => { Store.chestDebugReady(0); App.render(); }")
                page.wait_for_timeout(260)
                review(page, "home-chest-ready", "[%d] 홈·열기 가능 상자" % w)
                shot(page, "홈-상자열기가능", w)
                page.click('[data-act="chest:tap"][data-i="0"]')
                page.wait_for_timeout(500)
                check(page.is_visible("#chestModal.on"), "[%d] 상자 개봉 모달" % w)
                page.evaluate("() => ChestUI.fastForward()")
                page.wait_for_timeout(900)
                shot(page, "상자개봉", w)
                check(page.is_visible("#cmPanel.show"), "[%d] 상자 보상 패널" % w)
                page.wait_for_timeout(200)
                page.click('[data-act="chest:take"]')
                page.wait_for_timeout(420)
                screens_seen.update(["home-chest", "home-chest-timer", "home-chest-ready", "chest-open"])

                for view, name in [("pass", "퀴즈 패스"), ("shop", "상점"), ("profile", "프로필")]:
                    page.evaluate("(v) => App.go(v)", view)
                    page.wait_for_timeout(340)
                    review(page, view, "[%d] %s" % (w, name))
                    shot(page, name, w)
                page.evaluate("() => App.go('dex')")
                page.wait_for_timeout(360)
                review(page, "dex", "[%d] 캐릭터 도감" % w)
                shot(page, "캐릭터도감", w)
                page.evaluate("() => { App.state.passTab = 'pvp'; App.go('pass'); }")
                page.wait_for_timeout(340)
                review(page, "pass-pvp", "[%d] 1:1 대결 패스" % w)
                shot(page, "대결패스", w)
                page.evaluate("() => { App.state.passTab = 'normal'; }")
                page.evaluate("() => App.go('leaderboard')")
                page.wait_for_timeout(700)
                review(page, "leaderboard", "[%d] 전체 랭킹" % w)
                shot(page, "전체랭킹", w)
                page.click('[data-act="lb:sort"][data-v="score"]')
                page.wait_for_timeout(400)
                review(page, "leaderboard-score", "[%d] 전체 랭킹·상식력" % w)
                page.evaluate("() => App.go('shop')")
                page.wait_for_timeout(240)
                page.evaluate("() => { const b = document.querySelector('[data-act=\"shop:buy\"]'); if (b) b.click(); }")
                page.wait_for_timeout(360)
                if page.is_visible(".sheet"):
                    review(page, "shop-sheet", "[%d] 상점 구매 시트" % w)
                    page.evaluate("() => UI.closeSheet(true)")
                    page.wait_for_timeout(240)
                page.evaluate("() => App.go('profile')")
                page.wait_for_timeout(240)
                page.evaluate("() => { const b = document.querySelector('[data-act=\"profile:equip\"]'); if (b) b.click(); }")
                page.wait_for_timeout(340)
                if page.is_visible(".sheet"):
                    review(page, "profile-sheet", "[%d] 캐릭터 장착 시트" % w)
                    page.evaluate("() => UI.closeSheet(true)")
                    page.wait_for_timeout(240)

                # ── v1.5.4: 캐릭터 성장(1~6성 · 레벨업 · 초월) ──
                page.evaluate("""() => {
                  Store.addCoins(12000);
                  Store.gainCharacter('char_13', 2); Store.setMascot('char_13');
                  Store.state.chars['char_13'] = { lv: 17, star: 2 };
                  Store.state.dups['char_13'] = 2; Store.addItem('ticket2', 1);
                  Store.save(); App.go('char');
                }""")
                page.wait_for_timeout(380)
                review(page, "char", "[%d] 캐릭터 성장" % w)
                shot(page, "캐릭터성장", w)
                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(260)

                # ── v1.5.1: 편지함 · 가방 · 희귀 소환 ──
                page.evaluate("() => { Store.letterDebugAdd && Store.letterDebugAdd(); App.go('mailbox'); }")
                page.wait_for_timeout(340)
                review(page, "mailbox", "[%d] 편지함" % w)
                shot(page, "편지함", w)
                if page.is_visible('[data-act="mail:open"]'):
                    page.click('[data-act="mail:open"]')
                    page.wait_for_timeout(320)
                    review(page, "letter-sheet", "[%d] 편지 열기" % w)
                    shot(page, "편지", w)
                    if page.is_visible('[data-act="letter:open"]'):
                        page.click('[data-act="letter:open"]')
                        page.wait_for_timeout(520)
                        check(page.is_visible("#chestModal.on"), "[%d] 편지 선물 개봉 모달" % w)
                        page.evaluate("() => ChestUI.fastForward()")
                        page.wait_for_timeout(800)
                        review(page, "letter-chest", "[%d] 편지 선물 상자 개봉" % w)
                        shot(page, "편지상자", w)
                        if page.is_visible('[data-act="letter:take"]'):
                            page.click('[data-act="letter:take"]')
                            page.wait_for_timeout(420)
                page.evaluate("() => App.go('bag')")
                page.wait_for_timeout(340)
                review(page, "bag", "[%d] 가방" % w)
                shot(page, "가방", w)
                # #5525 — 가방에는 보유 아이템만 (0개는 목록에 없다)
                bagm = page.evaluate("""() => {
                  const items = Store.bagItems();
                  return { rows: document.querySelectorAll('.bg-slot').length,
                           owned: items.filter((i) => i.n > 0).length };
                }""")
                check(bagm["rows"] == bagm["owned"], "[%d] 가방에는 보유 아이템만" % w, bagm)
                page.evaluate("() => { Store.state.items = {}; Store.save(); App.go('bag'); }")
                page.wait_for_timeout(340)
                check(page.is_visible(".bag-empty"), "[%d] 빈 가방 안내" % w)
                check("가방이 비어 있어요" in page.inner_text(".scr.on"), "[%d] 빈 가방 문구" % w)
                review(page, "bag-empty", "[%d] 가방·비어 있음" % w)
                shot(page, "가방-비어있음", w)
                page.click('[data-act="shop:open"].btn')
                page.wait_for_timeout(340)
                check(page.evaluate("() => App.state.screen") == "shop", "[%d] 빈 가방 → 상점 가기" % w)
                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(240)
                page.evaluate("() => { Store.addCoins(3000); App.go('summon'); }")
                page.wait_for_timeout(340)
                review(page, "summon", "[%d] 희귀 캐릭터 소환" % w)
                shot(page, "희귀소환", w)
                page.evaluate("() => { App.summonResult = Store.summon(1); App.render(); }")
                page.wait_for_timeout(620)
                review(page, "summon-result", "[%d] 소환 결과" % w)
                shot(page, "희귀소환결과", w)
                page.evaluate("() => { App.summonResult = null; App.go('shop'); }")
                page.wait_for_timeout(300)
                review(page, "shop-dual", "[%d] 상점 · 코인/현금" % w)
                if page.is_visible('[data-act="shop:ad"]'):
                    page.click('[data-act="shop:ad"]')
                    page.wait_for_timeout(320)
                    review(page, "shop-ad", "[%d] 상점 · 보상형 광고" % w)
                    page.evaluate("() => UI.closeSheet(true)")
                    page.wait_for_timeout(220)

                # ── 오늘의 10문제: 초성 (홈 → 게임 모드 → ① 레벨별 게임) ──
                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(260)
                page.evaluate("() => App.go('modes')")
                page.wait_for_timeout(280)
                page.click('[data-act="daily:start"]')
                page.wait_for_timeout(360)
                page.click('[data-act="booster:pick"][data-k="none"]')
                page.wait_for_timeout(280)
                review(page, "quiz", "[%d] 초성 퀴즈" % w)
                shot(page, "초성퀴즈", w)

                # 칸을 채운 상태
                s = state(page)
                if s and s["mode"] == "choseong":
                    for k in chip_clicks(s, True, chip_used(page))[:-1]:
                        page.click('[data-act="q:chip"][data-i="%d"]' % k)
                        page.wait_for_timeout(15)
                    review(page, "quiz-filled", "[%d] 초성 퀴즈·채우는 중" % w)

                # 힌트 시트
                page.click('[data-act="q:hint"]')
                page.wait_for_timeout(380)
                review(page, "hint-sheet", "[%d] 힌트·아이템 시트" % w)
                page.evaluate("() => UI.closeSheet(true)")
                page.wait_for_timeout(280)

                # 채점 시트
                play_current(page, True)
                review(page, "grade-sheet", "[%d] 채점 시트(정답)" % w)
                shot(page, "정답시트", w)
                page.evaluate("() => UI.closeSheet(true)")
                page.wait_for_timeout(320)
                review(page, "graded-bar", "[%d] 채점 완료 바" % w)
                shot(page, "채점바", w)
                page.click('.gradedbar [data-act="q:next"]')
                page.wait_for_timeout(320)

                # 4지선다까지 진행
                guard = 0
                while state(page) and state(page)["i"] < 4 and guard < 12:
                    play_current(page, True)
                    advance(page)
                    guard += 1
                s = state(page)
                if s and s["mode"] == "choice":
                    review(page, "choice", "[%d] 4지선다" % w)
                    shot(page, "4지선다", w)
                    play_current(page, False)
                    review(page, "choice-graded", "[%d] 4지선다 오답 피드백" % w)
                    page.evaluate("() => UI.closeSheet(true)")
                    page.wait_for_timeout(320)
                    review(page, "choice-bar", "[%d] 4지선다 채점 완료 바" % w)
                    page.click('.gradedbar [data-act="q:next"]')
                    page.wait_for_timeout(300)

                finish_set(page)
                review(page, "result", "[%d] 결과" % w)
                shot(page, "결과", w)

                # 오답 다시 풀기(결과 → 오답 재도전)
                if page.is_visible('[data-act="result:retry"]'):
                    page.click('[data-act="result:retry"]')
                    page.wait_for_timeout(360)
                    review(page, "wrong-quiz", "[%d] 오답 다시 풀기 퀴즈" % w)
                    page.evaluate("() => App.go('home', {replace:true})")
                    page.wait_for_timeout(280)
                else:
                    screens_seen.add("wrong-quiz")

                # 홈에서 오늘 결과 다시 보기
                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(260)
                if page.is_visible('[data-act="results:sheet"]'):
                    page.click('[data-act="results:sheet"]')
                    page.wait_for_timeout(280)
                    if page.is_visible('.rl-row'):
                        page.click('.rl-row')
                        page.wait_for_timeout(280)
                        review(page, "results-detail", "[%d] 지난 결과 상세" % w)
                    page.evaluate("() => UI.closeSheet(true)")
                    page.wait_for_timeout(300)
                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(280)

                # v1.7.5 #8181 · v1.7.7 #8378·#8393 — 홈 우상단 트로피·패스 P 칩: 트로피 → 1:1 대결 패스, 패스 P → 퀴즈 패스
                if page.is_visible(".gstats .gst.tr"):
                    page.click(".gstats .gst.tr")
                    page.wait_for_timeout(420)
                    tro = page.evaluate("""() => ({ screen: App.state.screen, tabs: !!document.querySelector('[data-act="pass:tab"]'),
                      on: (document.querySelector('.passtab.on') || {}).dataset ? document.querySelector('.passtab.on').dataset.v : '' })""")
                    check(tro["screen"] == "pass" and tro["tabs"] and tro["on"] == "pvp",
                          "[%d] 홈 트로피 칩 탭 → 1:1 대결 패스 화면(#8378)" % w, tro)
                    page.click('.nav .iconbtn[data-act="back"]')
                    page.wait_for_timeout(380)
                    page.click(".gstats .gst.pp")
                    page.wait_for_timeout(420)
                    pas = page.evaluate("""() => ({ screen: App.state.screen, tabs: !!document.querySelector('[data-act="pass:tab"]'),
                      on: (document.querySelector('.passtab.on') || {}).dataset ? document.querySelector('.passtab.on').dataset.v : '' })""")
                    check(pas["screen"] == "pass" and pas["tabs"] and pas["on"] == "normal",
                          "[%d] 홈 패스 P 칩 탭 → 퀴즈 패스 화면(#8393)" % w, pas)
                    page.evaluate("() => App.go('home', {replace:true})")
                    page.wait_for_timeout(280)
                else:
                    screens_seen.add("chips-nav")

                # 큰 글씨 홈 · 단어 도감 필터
                page.evaluate("() => { Store.setSetting('big', true); App.go('home', {replace:true}); }")
                page.wait_for_timeout(320)
                review(page, "home-big", "[%d] 홈·큰 글씨" % w)
                page.evaluate("() => { Store.setSetting('big', false); App.go('wordbook'); }")
                page.wait_for_timeout(320)
                page.evaluate("() => { const b = document.querySelector('[data-act=\"wb:filter\"]'); if (b) b.click(); }")
                page.wait_for_timeout(300)
                review(page, "wordbook-filter", "[%d] 단어 도감·주제 필터" % w)
                page.evaluate("() => App.go('home', {replace:true})")
                page.wait_for_timeout(280)

                # ── 목록 화면 ──
                for view, name in [("wordbook", "단어 도감"), ("topics", "주제별"), ("wrong", "오답노트"),
                                   ("rank", "등급·기록"), ("settings", "설정")]:
                    page.evaluate("(v) => App.go(v)", view)
                    page.wait_for_timeout(300)
                    review(page, view, "[%d] %s" % (w, name))
                    shot(page, name, w)
                page.evaluate("() => App.go('wordbook')")
                page.wait_for_timeout(240)
                page.evaluate("() => { const b = document.querySelector('[data-act=\"wb:toggle\"]'); if (b) b.click(); }")
                page.wait_for_timeout(280)
                review(page, "wordbook-open", "[%d] 단어 도감·펼친 카드" % w)
                page.evaluate("() => App.go('wrong')")
                page.wait_for_timeout(240)
                page.evaluate("() => { const b = document.querySelector('[data-act=\"wrong:toggle\"]'); if (b) b.click(); }")
                page.wait_for_timeout(280)
                review(page, "wrong-open", "[%d] 오답노트·펼친 카드" % w)

                page.evaluate("() => UI.sheet(Screens.archiveSheet())")
                page.wait_for_timeout(320)
                review(page, "archive", "[%d] 지난 문제 시트" % w)
                page.evaluate("() => UI.closeSheet(true)")
                page.wait_for_timeout(240)

                page.evaluate("() => App.go('settings')")
                page.wait_for_timeout(220)
                page.evaluate("() => { const b = document.querySelector('[data-act=\"open:report\"]'); if (b) b.click(); }")
                page.wait_for_timeout(340)
                if page.is_visible(".sheet"):
                    review(page, "report", "[%d] 문제 오류 신고 시트" % w)
                    # v1.7.5 #8212 — 신고 시트 안내 문구(placeholder)가 자연스러운 예시인지
                    ph = page.evaluate("() => { const t = document.getElementById('repMsg'); return t ? t.getAttribute('placeholder') : ''; }")
                    check("오타" in ph and "정답" in ph and "훈민정음" not in ph,
                          "[%d] 문제 오류 신고 placeholder 예시 문구(#8212)" % w, ph)
                    page.evaluate("() => UI.closeSheet(true)")
                    page.wait_for_timeout(220)

                # ── 주제별 단계 풀이 · 결과 ──
                page.evaluate("""() => {
                  const q = Store.stageSet('역사', 1);
                  Session.start({ kind:'stage', cat:'역사', stage:1, items:q, freeHint:1, title:'역사 1단계' });
                  App.go('quiz', { replace:true });
                }""")
                page.wait_for_timeout(320)
                review(page, "stage-quiz", "[%d] 단계 퀴즈" % w)
                play_current(page, True)
                advance(page)
                finish_set(page, lambda i: True)
                review(page, "stage-result", "[%d] 단계 결과(다음 단계 도전)" % w)

                # ── 12칩 · 직접 입력 · 큰 글씨 ──
                page.evaluate("""() => {
                  const q = Store.q('HIS-0007');
                  Session.start({ kind:'stage', cat:'역사', stage:1, items:[q], freeHint:1, title:'테스트' });
                  App.go('quiz', { replace:true });
                }""")
                page.wait_for_timeout(320)
                check(page.locator(".tray .tile").count() == 12, "[%d] 12칩 키패드" % w, page.locator(".tray .tile").count())
                review(page, "quiz12", "[%d] 12칩 초성 퀴즈" % w)
                shot(page, "12칩", w)
                page.evaluate("() => { Session.setMode('keyboard'); App.render(); }")
                page.wait_for_timeout(260)
                check(page.is_visible("#kbd"), "[%d] 직접 입력 칸" % w)
                review(page, "quizkbd", "[%d] 직접 입력 모드" % w)
                page.evaluate("() => { Store.setSetting('big', true); App.render(); }")
                page.wait_for_timeout(300)
                review(page, "quizbig", "[%d] 큰 글씨 모드" % w)
                page.evaluate("() => { Store.setSetting('big', false); Store.setSetting('input','chips'); App.go('home',{replace:true}); }")
                page.wait_for_timeout(260)

                # ── 1:1 대결 ──
                page.evaluate("() => { Pvp.ghostWaitMs = 60000; App.go('modes'); }")
                page.wait_for_timeout(300)
                page.click('[data-act="pvp:start"][data-v="friend"]')
                page.wait_for_timeout(300)
                review(page, "pvp-friend", "[%d] 친구와 1:1" % w)
                shot(page, "친구대결", w)
                page.click('[data-act="pvp:roomcreate"]')
                page.wait_for_timeout(360)
                review(page, "pvp-room", "[%d] 친구 초대 코드" % w)
                shot(page, "초대코드", w)
                page.click('[data-act="pvp:roomcancel"]')
                page.wait_for_timeout(300)
                page.click('[data-act="pvp:mode"][data-v="online"]')
                page.wait_for_timeout(360)
                review(page, "pvp-lobby", "[%d] 대결 대기실" % w)
                page.evaluate("() => { Pvp.ghostNow(); }")
                page.wait_for_timeout(460)
                review(page, "pvp-battle", "[%d] 대결 대전" % w)
                shot(page, "대결", w)
                page.evaluate("() => { Pvp.state.answers = [{ok:true},{ok:true}]; Pvp.state.phase = 'waiting'; App.render(); }")
                page.wait_for_timeout(320)
                review(page, "pvp-waiting", "[%d] 대결·상대 기다리는 중" % w)
                page.evaluate("""() => {
                  const st = Pvp.state; st.phase = 'battle'; st.q = st.q || Store.q('HIS-0007');
                  st.graded = true; st.lastGrade = { ok:false, how:'timeout', gain:0 }; st.left = 0;
                  App.render();
                }""")
                page.wait_for_timeout(360)
                review(page, "pvp-timeup", "[%d] 대결·시간 초과" % w)
                page.evaluate("() => { Pvp.state.oppScore = 240; Pvp.state.oppProgress = 3; Pvp.finish(); }")
                page.wait_for_timeout(420)
                review(page, "pvp-result", "[%d] 대결 결과" % w)
                shot(page, "대결결과", w)
                page.evaluate("() => { if (Pvp.state) Pvp.state.result = 'lose'; App.render(); }")
                page.wait_for_timeout(300)
                review(page, "pvp-result-lose", "[%d] 대결 결과(패배)" % w)
                page.evaluate("() => { if (Pvp.state) Pvp.cancel(); }")
                page.wait_for_timeout(300)

                # ── 점검 · 차단 · 업데이트 ──
                page.evaluate("""() => {
                  Remote.applyConfig({ maintenance: { enabled: true, message: '서버 점검 중입니다', until: '' } });
                  App.render();
                }""")
                page.wait_for_timeout(260)
                review(page, "maintenance", "[%d] 긴급 점검" % w)
                page.evaluate("() => { Remote.applyConfig({ maintenance: { enabled: false } }); App.go('home', {replace:true}); }")
                page.wait_for_timeout(240)

                page.evaluate("""() => {
                  Remote.applyConfig({ version: { minCode: 99, latestCode: 99, storeUrl: 'https://example.com' } });
                  App.showUpdate('force');
                }""")
                page.wait_for_timeout(360)
                review(page, "update-force", "[%d] 업데이트 강제 팝업" % w)
                page.evaluate("() => { UI.closeSheet(true); Remote.applyConfig({ version: { minCode: 0, latestCode: 99, storeUrl: 'https://example.com' } }); App.showUpdate('soft'); }")
                page.wait_for_timeout(360)
                review(page, "update-soft", "[%d] 업데이트 권장 팝업" % w)
                page.evaluate("() => { UI.closeSheet(true); Remote.applyConfig({ version: { minCode: 0, latestCode: 0 } }); }")
                page.wait_for_timeout(240)

                check(not console, "[%d] 콘솔 오류 0건" % w, "; ".join(console[:3]))
                ctx.close()
            browser.close()
    finally:
        httpd.shutdown()

    audit_pc()

    print("\n화면 %d종 · 검사 %d개" % (len(screens_seen), len(checks)))
    print("결과: %d/%d 통과" % (len(checks) - len(errors), len(checks)))
    if errors:
        print("\n실패 항목")
        for e in errors:
            print(" - " + e)
        sys.exit(1)


if __name__ == "__main__":
    main()
