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
import re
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
        check(bundle.get("ok") and bundle.get("count") == 1700, "문제은행 1,700문항", bundle)

        print("[v1.4.0] 15개 메뉴·RBAC")
        nav = page.evaluate("() => Array.from(document.querySelectorAll('#nav button')).map(b => b.dataset.view)")
        check(len(nav) == 19, "메뉴 19개(기획·개발 히스토리·릴리즈 히스토리 3개 추가)", nav)
        for v in ["content", "audit", "ops", "analytics", "pvp", "users", "shopcfg", "system"]:
            check(v in nav, f"{v} 메뉴 존재")

        print("[v1.7.4] 메뉴 3개 — 초성상식 기획 · 개발 히스토리 · 릴리즈 히스토리 (좌측 목차 + 우측 본문)")
        check(all(v in nav for v in ["plan", "devhist", "relhist"]),
              "초성상식 기획·개발 히스토리·릴리즈 히스토리 메뉴 존재", nav)
        # 로그인 전에는 #main 이 hidden 이라 레이아웃(layout)을 잴 수 없다 — 잠시 관리자 화면을 보이게 한다(끝나면 되돌림)
        page.evaluate("() => { document.querySelector('#login').hidden = true; document.querySelector('#main').hidden = false; }")
        docs = page.evaluate("""() => {
            const A = window.__choseongAdmin;
            A.state.role = 'super_admin';
            A.state.config = A.test.defaultConfig();
            A.state.questions = []; A.state.reports = []; A.state.campaigns = []; A.state.audit = [];
            A.state.schedule = {}; A.state.statsDays = []; A.state.statsQuestions = []; A.state.admins = [];
            const out = {};
            for (const v of ['plan', 'devhist', 'relhist']) {
              window.scrollTo(0, 0);
              A.go(v);
              const view = document.querySelector('#view');
              const toc = Array.from(view.querySelectorAll('.doctoc-i'));
              const secs = Array.from(view.querySelectorAll('[data-docsec]'));
              const wrap = view.querySelector('.docwrap');
              const tc = view.querySelector('.doctoc');
              const txt = view.querySelector('.docbody').innerText;
              out[v] = {
                title: document.querySelector('#viewTitle').textContent,
                toc: toc.length, secs: secs.length,
                sameIds: toc.map(b => b.dataset.target).join('|') === secs.map(s => s.id).join('|'),
                uniqueIds: new Set(secs.map(s => s.id)).size === secs.length,
                firstOn: toc.findIndex(b => b.classList.contains('on')),
                tocPos: getComputedStyle(tc).position,
                cols: getComputedStyle(wrap).gridTemplateColumns.split(' ').length,
                chars: txt.length,
                badges: toc.map(b => { const n = b.querySelector('.doctoc-n'); return n ? n.textContent : ''; }),
                all: txt
              };
            }
            out.planHas = ['1,700문항','240문항','12개 주제','10분','Lv.1~100','40단계','강제 전면 광고 없음','시간당 10회','₩1,500','₩25,000','1.0.1','1.1.3','D-U-N-S','AdMob','strings.xml','실제 광고 ID'].filter(p => out.plan.all.indexOf(p) >= 0);
            out.devHas = ['v1.7.9','v1.7.8','v1.7.7','v1.7.6','v1.0.0','1,700문항','240문항','SDK 37','GA4','지난 문제','5판마다','₩1,500'].filter(p => out.devhist.all.indexOf(p) >= 0);
            out.relHas = ['아직 스토어 정식 배포 전','1.0.1','1.1.3','versionCode','1.0.0'].filter(p => out.relhist.all.indexOf(p) >= 0);
            for (const v of ['plan','devhist','relhist']) delete out[v].all;
            return out;
        }""")
        check(docs["plan"]["title"] == "초성상식 기획" and docs["plan"]["toc"] == 11 and docs["plan"]["secs"] == 11
              and docs["plan"]["sameIds"] and docs["plan"]["uniqueIds"],
              "초성상식 기획: 섹션 11개 · 좌측 목차 항목 = 우측 섹션 id 일치", {k: docs["plan"][k] for k in ("title","toc","secs","sameIds")})
        check(docs["plan"]["tocPos"] == "sticky" and docs["plan"]["cols"] == 2 and docs["plan"]["firstOn"] == 0
              and docs["plan"]["chars"] > 3000,
              "초성상식 기획: 좌측 목차(sticky) + 우측 본문 2단 · 첫 항목 활성", {k: docs["plan"][k] for k in ("tocPos","cols","firstOn","chars")})
        check(len(docs["planHas"]) == 16, "초성상식 기획 본문에 핵심 기획 16개 키워드", docs["planHas"])
        check(docs["devhist"]["title"] == "개발 히스토리" and docs["devhist"]["toc"] == 51 and docs["devhist"]["secs"] == 51
              and docs["devhist"]["sameIds"] and docs["devhist"]["badges"][0] == "v1.8.12" and docs["devhist"]["badges"][1] == "v1.8.11" and docs["devhist"]["badges"][2] == "v1.8.10" and docs["devhist"]["badges"][3] == "v1.8.9" and docs["devhist"]["badges"][4] == "v1.8.8" and docs["devhist"]["badges"][-1] == "v1.0.0",
              "개발 히스토리: v1.8.12~v1.0.0 버전 51개 · 목차가 버전 목록", {k: docs["devhist"][k] for k in ("toc","secs","badges")})
        check(len(docs["devHas"]) == 12, "개발 히스토리 본문 키워드", docs["devHas"])
        check(docs["relhist"]["title"] == "릴리즈 히스토리" and docs["relhist"]["toc"] == 3 and docs["relhist"]["secs"] == 3
              and docs["relhist"]["sameIds"] and len(docs["relHas"]) == 5,
              "릴리즈 히스토리: 출시 대기 안내 + 버전 규칙(1.0.1 / 1.1.3 · versionCode +1)", {k: docs["relhist"][k] for k in ("toc","secs")})

        # 목차 클릭 → 해당 섹션으로 스크롤 + 활성 항목 교체
        page.evaluate("() => { window.__choseongAdmin.go('plan'); window.scrollTo(0, 0); }")
        page.wait_for_timeout(160)
        jump = page.evaluate("""async () => {
            const view = document.querySelector('#view');
            const btns = view.querySelectorAll('.doctoc-i');
            const btn = btns[4];
            const target = btn.dataset.target;
            btn.click();
            /* v1.7.7 — 기획 본문이 길어져 smooth 스크롤이 1초 안에 끝나지 않을 수 있어 멈출 때까지 기다린다 */
            let lastY = -1, stable = 0;
            for (let i = 0; i < 40; i++) {
              await new Promise(r => setTimeout(r, 100));
              const y = Math.round(window.scrollY);
              if (y === lastY) { stable++; if (stable >= 3 && y > 100) break; } else { stable = 0; lastY = y; }
            }
            await new Promise(r => setTimeout(r, 200));
            const rect = document.getElementById(target).getBoundingClientRect();
            const tb = document.querySelector('.topbar').getBoundingClientRect().height;
            const on = view.querySelectorAll('.doctoc-i.on');
            return { target, top: Math.round(rect.top), tb: Math.round(tb), scrollY: Math.round(window.scrollY),
                     onCount: on.length, active: on[0] ? on[0].dataset.target : null };
        }""")
        check(jump["scrollY"] > 100 and (jump["tb"] - 3) <= jump["top"] <= (jump["tb"] + 70)
              and jump["onCount"] == 1 and jump["active"] == jump["target"],
              "기획 목차 클릭 → 우측 해당 섹션으로 스크롤 + 활성 표시", jump)

        js2 = page.evaluate("""async () => {
            const A = window.__choseongAdmin;
            A.go('devhist'); window.scrollTo(0, 0);
            await new Promise(r => setTimeout(r, 80));
            const view = document.querySelector('#view');
            const btns = view.querySelectorAll('.doctoc-i');
            const btn = btns[btns.length - 1];
            const target = btn.dataset.target;
            btn.click();
            // smooth 스크롤이 멈출 때까지 기다린다(마지막 섹션은 페이지 끝에 닿아 top 이 0 보다 크다)
            let last = -1, stable = 0;
            for (let i = 0; i < 100; i++) {
              await new Promise(r => setTimeout(r, 100));
              const y = Math.round(scrollY);
              if (y === last) { stable++; if (stable >= 3 && y > 100) break; } else { stable = 0; last = y; }
            }
            await new Promise(r => setTimeout(r, 250));
            const rect = document.getElementById(target).getBoundingClientRect();
            const on = view.querySelectorAll('.doctoc-i.on');
            return { target, ver: btn.querySelector('.doctoc-n').textContent, top: Math.round(rect.top),
                     scrollY: Math.round(window.scrollY), active: on[0] ? on[0].dataset.target : null, n: on.length };
        }""")
        check(js2["ver"] == "v1.0.0" and js2["scrollY"] > 100 and js2["active"] == js2["target"] and js2["n"] == 1
              and 0 <= js2["top"] < 900,
              "개발 히스토리 버전 목차(v1.0.0) 클릭 → 해당 버전 섹션으로 스크롤", js2)

        # 좁은 화면(600px): 목차가 위쪽 가로 칩 줄로 반응형 전환
        page.set_viewport_size({"width": 600, "height": 900})
        page.wait_for_timeout(150)
        mob = page.evaluate("""() => {
            const A = window.__choseongAdmin; window.scrollTo(0, 0); A.go('plan');
            const wrap = document.querySelector('#view .docwrap');
            const list = document.querySelector('#view .doctoc-list');
            const toc = document.querySelector('#view .doctoc');
            return { cols: getComputedStyle(wrap).gridTemplateColumns.split(' ').length,
                     dir: getComputedStyle(list).flexDirection, pos: getComputedStyle(toc).position,
                     pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth };
        }""")
        check(mob["cols"] == 1 and mob["dir"] == "row" and mob["pos"] == "sticky" and mob["pageOverflow"] <= 1,
              "좁은 화면(600px): 목차가 위쪽 가로 칩 줄로 바뀌고 가로 넘침 없음", mob)
        page.set_viewport_size({"width": 1280, "height": 900})
        page.wait_for_timeout(150)
        page.evaluate("""() => {
            const A = window.__choseongAdmin;
            A.state.role = 'viewer';
            A.go('dash');
            document.querySelector('#main').hidden = true;
            document.querySelector('#login').hidden = false;
            window.scrollTo(0, 0);
        }""")
        rbac = page.evaluate("""() => {
            const A = window.__choseongAdmin;
            A.state.role = 'viewer';
            const viewer = { editor: A.can('editor'), super: A.can('super_admin'), reader: A.can('viewer') };
            A.state.role = 'editor';
            const editor = { editor: A.can('editor'), super: A.can('super_admin') };
            A.state.role = 'super_admin';
            const sup = { editor: A.can('editor'), super: A.can('super_admin') };
            return { viewer, editor, sup };
        }""")
        check(rbac["viewer"] == {"editor": False, "super": False, "reader": True}, "조회자는 읽기만", rbac["viewer"])
        check(rbac["editor"] == {"editor": True, "super": False}, "편집자는 쓰기 가능·시스템 제외", rbac["editor"])
        check(rbac["sup"] == {"editor": True, "super": True}, "총괄은 전부 가능", rbac["sup"])

        print("[v1.2.0] 5대 영역 화면")
        views = page.evaluate("""async () => {
            const A = window.__choseongAdmin;
            const res = await fetch('../app/src/main/assets/www/data/questions.json');
            const bank = await res.json();
            A.state.config = A.test.defaultConfig();
            A.state.config.maintenance = { enabled: true, message: '점검', until: '' };
            A.state.questions = bank.items.map(q => ({ ...q, status: 'published', _remote: false }));
            A.state.questions[0].status = 'draft';
            A.state.schedule = {};
            A.state.audit = [{ id: 'a1', at: new Date(), action: 'config.flags', target: 'config/app', docPath: 'config/app', label: '플래그 저장', by: 'admin@example.com', role: 'super_admin', before: { x: 1 }, after: { x: 2 }, undoable: true }];
            A.state.statsDays = [
              { id: '2026-12-13', date: '2026-12-13', app_open: 120, home_view: 110, quiz_start: 80, q1_done: 75, q10_done: 40, set_complete: 38, answer: 380, correct: 260, wrong: 120, giveup: 20, hint_free: 25, hint_ad: 45, ad_interstitial: 12, ad_rewarded: 15 }
            ];
            A.state.statsQuestions = [{ id: bank.items[0].id, shown: 50, correct: 20, wrong: 25, giveup: 5 }];
            A.state.campaigns = [{ id: 'c1', title: 'A', titleB: 'B', body: '본문', segment: 'inactive', topic: 'inactive_users', scheduledAt: '2026-12-15T09:00', status: 'scheduled', createdAt: new Date() }];
            A.state.admins = [{ id: 'admin@example.com', email: 'admin@example.com', role: 'super_admin', virtual: true }];
            A.state.role = 'super_admin';
            const out = {};
            A.state.users = [{ uid: 'uid-1', nick: '테스터', email: 'user@example.com', level: 3, coins: 120, rating: 1000 }];
            for (const v of ['dash', 'quiz', 'content', 'audit', 'daily', 'ops', 'analytics', 'config', 'notice', 'pvp', 'users', 'shopcfg', 'letters', 'reports', 'push', 'plan', 'devhist', 'relhist', 'system']) {
                A.go(v);
                out[v] = document.querySelector('#view').innerText;
            }
            return out;
        }""")
        check("긴급 점검 모드가 켜져 있습니다" in views["dash"], "대시보드 점검 경고")
        check("검수 대기 문항" in views["content"], "콘텐츠 검수 화면")
        check("전체 레벨" in views["quiz"] and "Lv.1" in views["quiz"], "퀴즈 관리 레벨 필터(Lv.1~10)", views["quiz"][:80])
        check("Lv." in views["quiz"], "문항 목록에 레벨 표시")
        check("이 시점으로 복원" in views["audit"], "감사 로그 원클릭 롤백 버튼")
        check("긴급 점검 모드" in views["ops"] and "피처 플래그" in views["ops"], "배포·점검 화면")
        check("광고 단위 ID 원격 교체" in views["ops"], "광고 단위 원격 교체 UI")
        check("이탈 퍼널" in views["analytics"] and "10번 완료" in views["analytics"], "이탈 퍼널")
        check("힌트 사용" in views["analytics"] and "광고 힌트" in views["analytics"], "무료 vs 광고 힌트 비율")
        check("오답률" in views["analytics"], "문항별 오답률 랭킹")
        check("세그먼트" in views["push"] and "예약 시각" in views["push"], "푸시·CRM 예약·세그먼트")
        check("권한 분리 (RBAC)" in views["system"] and "전체 DB 백업" in views["system"], "보안·권한·백업 화면")
        check("AI 매칭" in views["pvp"] and "레벨 매칭 범위" in views["pvp"], "PvP 매칭·AI 설정 화면")
        check("혼잡·한도 초과 안내 문구" in views["pvp"], "PvP 혼잡 문구 설정")
        check("유저 CS" in views["users"] and ("이용 차단" in views["users"] or "차단" in views["users"]), "유저 CS·지급·제재 화면")
        check("구글 이메일" in views["users"], "유저 표에 구글 이메일 열")
        check("편지" in views["letters"] and "선물 상자" in views["letters"], "편지·선물 발송 화면")
        print("[v1.5.3] 편지·선물 발송 폼 (#5571 · #5579)")
        form = page.evaluate("""() => {
            const A = window.__choseongAdmin;
            A.go('letters');
            const v = document.querySelector('#view');
            const q = (sel) => v.querySelector(sel);
            const chestSel = q('#ltChest');
            return {
              from: q('#ltFrom').value,
              level: q('#ltLevel').value,
              levelPh: q('#ltLevel').placeholder,
              coins: q('#ltCoins').value,
              coinsPh: q('#ltCoins').placeholder,
              chest: chestSel.value,
              chestLabel: chestSel.options[chestSel.selectedIndex].textContent,
              appSend: !!v.querySelector('.sendbox.app [data-act="letters:send"]'),
              mailSend: !!v.querySelector('.sendbox.mail [data-act="letters:gmailNew"]'),
              mailEmail: !!v.querySelector('.sendbox.mail #ltEmail'),
              hint: v.innerText.indexOf('비워 두면 모든 레벨에 발송') >= 0,
              note: v.innerText.indexOf('게임 편지함으로 보내기') >= 0 && v.innerText.indexOf('구글 이메일로 안내 메일') >= 0,
              lvEmpty: A.test.letterTarget('level', '', ''),
              lvFive: A.test.letterTarget('level', '', '5'),
              all: A.test.letterTarget('all', '', '')
            };
        }""")
        check(form["from"] == "운영자", "보내는 사람 기본값 '운영자'", form["from"])
        check(form["level"] == "" and form["levelPh"], "레벨 기준 기본값 비움 + 예시 안내", [form["level"], form["levelPh"]])
        check(form["hint"], "레벨 기준 힌트 '비워 두면 모든 레벨에 발송'")
        check(form["coins"] == "" and form["coinsPh"] == "0", "코인 기본값 비움", [form["coins"], form["coinsPh"]])
        check(form["chest"] == "" and "상자 없음" in form["chestLabel"], "선물 상자 기본 '상자 없음'", form["chestLabel"])
        check(form["appSend"] and form["mailSend"], "발송 버튼 2종이 서로 다른 영역에 분리", form)
        check(form["mailEmail"], "Gmail 영역에 받는 이메일 입력")
        check(form["note"], "두 영역 설명 문구 구분")
        check(form["lvEmpty"] == {"type": "level", "level": 1}, "레벨 기준 비면 모든 레벨(Lv.1 이상)", form["lvEmpty"])
        check(form["lvFive"] == {"type": "level", "level": 5}, "레벨 기준 5 → Lv.5 이상", form["lvFive"])
        check(form["all"] == {"type": "all"}, "전체 사용자 대상", form["all"])

        check("Gmail" in views["letters"], "Gmail 안내 메일 버튼")
        check("전체 사용자" in views["letters"] and "특정 구글 이메일" in views["letters"], "발송 대상 4종")
        check("매출" in views["analytics"] and "eCPM" in views["analytics"], "결제 매출·광고 수익 카드")
        check("상점·가격" in views["shopcfg"] and "현금(₩)" in views["shopcfg"], "상점·가격 제어 화면")
        check("현금 전용" in views["shopcfg"], "코인·현금 이중 가격 편집")
        # v1.7.3 #7951·#7980·#7991 — 광고 정책 기본값·상품·문구가 앱/어드민 소스에 반영
        _remote = (ROOT / "app/src/main/assets/www/js/remote.js").read_text(encoding="utf-8")
        _store = (ROOT / "app/src/main/assets/www/js/store.js").read_text(encoding="utf-8")
        _adminjs = (ROOT / "admin/admin.js").read_text(encoding="utf-8")
        _ui = (ROOT / "app/src/main/assets/www/js/ui.js").read_text(encoding="utf-8")
        _sync = (ROOT / "app/src/main/java/com/jclab/choseongquiz/FirebaseSync.kt").read_text(encoding="utf-8")
        _kt = (ROOT / "app/src/main/java/com/jclab/choseongquiz/MainActivity.kt").read_text(encoding="utf-8")
        _strings = (ROOT / "app/src/main/res/values/strings.xml").read_text(encoding="utf-8")
        check("banner: true, rewarded: true," in _remote and "abTest" not in _remote and "interstitial" not in _remote.lower()
              and "banner: true, rewarded: true," in _adminjs and "interstitial" not in _adminjs.lower() and "abTest" not in _adminjs,
              "v1.8.11 웹·어드민: 전면 광고·전면 A/B 코드·설정·단가 입력 완전 삭제(배너·보상형만)")
        check("interstitial" not in _kt.lower() and "interstitial" not in _sync.lower() and "interstitial" not in _strings.lower()
              and "abTest" not in _sync,
              "v1.8.11 네이티브: MainActivity·FirebaseSync·strings.xml 전면 광고 코드 완전 삭제")
        check("id: 'removeads'" not in _store and "id: 'skipallads', name: '올인원 광고 스킵 패스', desc: '보상형 광고 시간당 10회 즉시 스킵 (1시간마다 충전)', krw: 25000" in _store,
              "v1.7.8 상점: 강제 광고 제거 패스 제외 · 올인원 스킵 설명 정리(#8513)")
        check('id: "removeads"' not in _adminjs and 'id: "skipallads", name: "올인원 광고 스킵 패스", desc: "보상형 광고 시간당 10회 즉시 스킵 (1시간마다 충전)"' in _adminjs,
              "v1.7.8 어드민 상점 기본값: removeads 제외 · skipallads 추가(#8513)")
        check("공지 회차(번호)" in _adminjs and "적용 버전</span>" not in _adminjs and 'name="version"' in _adminjs and 'placeholder="1"' in _adminjs,
              "v1.8.3 공지·업데이트: ‘적용 버전’ → ‘공지 회차(번호)’ · 예시 1 · 저장 필드 version 유지")
        _docs = (ROOT / "admin/js/docs-data.js").read_text(encoding="utf-8")
        check("export const DOCS_DATA" in _docs and _docs.count('"id": "plan-0') >= 9 and '"version": "v1.7.9"' in _docs and '"version": "v1.7.8"' in _docs,
              "문서 데이터 파일 admin/js/docs-data.js 분리(기획 9섹션 이상 · v1.7.9)")
        _adminhtml = (ROOT / "admin/index.html").read_text(encoding="utf-8")
        check('data-view="plan"' in _adminhtml and 'data-view="devhist"' in _adminhtml and 'data-view="relhist"' in _adminhtml
              and "admin.css?v=1.8.12" in _adminhtml and "admin.js?v=1.8.12" in _adminhtml,
              "admin/index.html: 새 메뉴 3개 + 자산 쿼리 1.8.12")
        # v1.7.7 — 홈 우상단 패스 버튼 이동/단계·보상 배지 · 왼쪽 퀵메뉴 8종 · 하단 타일 제거 · 지도 드래그 보강
        _screens = (ROOT / "app/src/main/assets/www/js/screens.js").read_text(encoding="utf-8")
        _gamecss = (ROOT / "app/src/main/assets/www/css/home-game.css").read_text(encoding="utf-8")
        _storejs = (ROOT / "app/src/main/assets/www/js/store.js").read_text(encoding="utf-8")
        _appjs = (ROOT / "app/src/main/assets/www/js/app.js").read_text(encoding="utf-8")
        check("pvpPassClaimable" in _storejs and "data-act=\"pass:pvpopen\"" in _screens and "data-act=\"pass:normalopen\"" in _screens
              and "case 'pass:normalopen': state.passTab = 'normal'; go('pass'); break;" in _appjs,
              "v1.7.7: 트로피→1:1 대결 패스(pass:pvpopen) · 패스 P→퀴즈 패스(pass:normalopen) · 대결 패스 보상 개수")
        check("'nav:wrong', lbl: '오답노트'" in _screens and "'nav:wordbook', lbl: '단어 도감'" in _screens
              and "'nav:rank', lbl: '내 등급'" in _screens and "gtiles" not in _screens
              and _screens.count("gqbtn") >= 1,
              "v1.7.7: 왼쪽 퀵메뉴 8종(오답노트·단어 도감·내 등급 통합) · 하단 3칸 타일 제거")
        check("touch-action:none" in _gamecss and "user-select:none" in _gamecss and "MAP_SWIPE_MIN = 28" in _appjs
              and "MAP_SWIPE_STEP = 44" in _appjs and "t.closest('.gst')" in _appjs
              and "touchstart" in _appjs and "touchmove" in _appjs and "touchend" in _appjs,
              "v1.7.7·v1.8.6: 지도 드래그 touch-action:none · 28px 기준·44px당 1단계 · .gst 제외 · 터치 폴백(#8475)")
        check("퀵메뉴 8종" in _docs and "pass:pvpopen" in _docs and "pass:normalopen" in _docs and "받을 수 있는 보상 개수" in _docs,
              "v1.7.7: 관리자 기획 02절에 퀵메뉴 8종·우상단 패스 버튼 이동/배지 반영(#8014·#8060)")
        check("id: 'skipallads', name: '올인원 광고 스킵 패스'" in _store and "krw: 25000" in _store
              and "보상형 광고 시간당 10회 즉시 스킵 (1시간마다 충전)" in _store,
              "상점: 올인원 광고 스킵 패스 ₩25,000 · 시간당 10회 즉시 스킵 설명(#8513)")
        check("Remote.stat('ad_interstitial'" not in _appjs and "UI.bridge.interstitial" not in _appjs
              and "AndroidBridge.showInterstitial" not in _ui
              and "about:removeads" not in _screens and "강제 광고 제거" not in _screens,
              "v1.7.8: 결과→홈 전면 광고 호출 제거 · UI.bridge.interstitial no-op · 설정의 강제 광고 제거 줄 제거(#8513)")
        check("강제 전면 광고 없음" in _docs and "보상형 광고 시간당 10회 즉시 스킵 (1시간마다 충전)" in _docs
              and "강제 광고 제거 패스 (removeads)" not in _docs.split('"dev":')[0],
              "v1.7.8: 관리자 기획 07절 강제 전면 광고·₩1,500 패스 제거 · 배너+보상형+₩25,000 스킵 중심(#8014·#8060)")
        # v1.7.9 #8651·#8691·#8702·#8720 — 오늘의 조각 등급별 가격·광고 1/3/5회·타일 병기·조각 상세 설명·하단 여백·기획서 최신화·HANDOFF
        check("SHOP_OFFER_TIERS" in _store and "normal: { coin: [600, 1100],  krw: [900, 1600],   ad: 1 }" in _store
              and "rare:   { coin: [1500, 2800], krw: [1900, 3400],  ad: 3 }" in _store
              and "epic:   { coin: [3200, 6000], krw: [3300, 5900],  ad: 5 }" in _store
              and "legend: { coin: [5000, 9500], krw: [4900, 8900],  ad: 0 }" in _store
              and "myth:   { coin: [8500, 16000], krw: [6900, 12900], ad: 0 }" in _store,
              "v1.7.9: 오늘의 캐릭터 조각 등급별 차등 가격 표(SHOP_OFFER_TIERS) · 전설≠초월 · 광고 1/3/5회(#8651)")
        check("case 'shop:offerad'" in _appjs and "buyShopOffer(d.i, 'ad')" in _appjs
              and "shopOfferAdNeed" in _store and "adProg" in _store,
              "v1.7.9: 오늘의 조각 광고 구매 핸들러·진행도 저장(adProg)(#8651)")
        check("캐릭터 조각은 이렇게 쓰여요" in _screens and "미보유 캐릭터" in _screens and "Lv.1~100 레벨업" in _screens
              and "shardGuide" in _screens and "of-prices" in _screens and "st-ad" in _screens,
              "v1.7.9: 조각 상세 설명(해금·Lv.1~100 레벨업) · 타일 코인+현금 병기 · 광고 배지(#8651)")
        check(".body.shopv2{ padding-bottom:calc(96px + env(safe-area-inset-bottom)) }" in _gamecss
              and "html.web-root .body.shopv2" in (ROOT / "index.html").read_text(encoding="utf-8"),
              "v1.7.9: 상점 하단 여백 96px(배너에 안내 문구 안 가림)(#8651)")
        check("등급별 가격 · 광고" in _docs and "진행도 N/3 저장" in _docs and "전설" in _docs and "#8651" in _docs
              and '"version": "v1.7.9"' in _docs and "#8720" in _docs,
              "v1.7.9: 관리자 기획 06절 등급별 가격·광고 표 + 개발 히스토리 v1.7.9(#8651·#8014·#8060)")
        _doc = (ROOT / "doc/choseong-quiz-doc.html").read_text(encoding="utf-8")
        _olddoc = ROOT / "doc/quiz10-기획서-화면설계서.html"
        check(not _olddoc.exists() and "초성상식" in _doc and "v1.7.9" in _doc and "12문제" in _doc
              and "40종" in _doc and "노멀 600" in _doc and "8,500" in _doc
              and "1,700" in _doc and "관리자" in _doc and "1.1.3" in _doc
              and "오늘의 10문제" not in _doc and "상식 한 스푼 —" not in _doc,
              "v1.7.9: 기획서 파일명 변경(choseong-quiz-doc.html) + v1.7.9 현재 사양 최신화(#8691·#8702)")
        _ho = (ROOT / "doc/HANDOFF.md")
        _ho_txt = _ho.read_text(encoding="utf-8") if _ho.exists() else ""
        check(_ho.exists() and "choseong-quiz-doc.html" in _ho_txt and "docs-data.js" in _ho_txt
              and "test_web.py" in _ho_txt and "D-U-N-S" in _ho_txt and "AdMob" in _ho_txt
              and "doc/HANDOFF.md" in (ROOT / "README.md").read_text(encoding="utf-8"),
              "v1.7.9: 작업 안내 문서 doc/HANDOFF.md + README 상단 링크(#8720)")
        check("AD_DAILY_MAX = 50" in _store and "AD_SKIP_MAX = 10" in _store and "AD_SKIP_COOLDOWN_MS = 3600000" in _store,
              "보상형 하루 50회 상한 · 스킵 10회/3,600초 상수(#7980·#7991)")
        check("오늘의 무료 광고 50회를 모두 사용했어요" in _ui and "Store.state.skipAllAds" in _ui,
              "보상형 광고 50회 안내 · 올인원 스킵 분기(#7980·#7991)")
        check('"skipallads"' in _sync, "FirebaseSync IAP_PRODUCTS에 skipallads(#7951)")

        print("[v1.5.4] 이탈·수익화 — 기간·단위(일별·월별·연도별) · 전환율 · 리텐션 · 스테이지 · 성장 · 앱 삭제")
        an = page.evaluate("""() => {
            const A = window.__choseongAdmin;
            const days = [];
            for (let d = 1; d <= 20; d++) {
              const day = '2026-11-' + String(d).padStart(2, '0');
              days.push({ id: day, date: day, app_open: 100 + d, home_view: 90 + d, quiz_start: 70 + d,
                q1_done: 60 + d, q10_done: 40, set_complete: 30, answer: 300, correct: 200, wrong: 90, giveup: 10,
                hint_free: 20, hint_ad: 30, ad_banner: 50, ad_interstitial: 10, ad_rewarded: 12,
                iap_count: d % 2 ? 2 : 0, iap_krw: d % 2 ? 5800 : 0, iap_ticket2: d % 2 ? 1 : 0,
                stage_start: 40, stage_complete: 30, stage_timeout: 6,
                char_level_coin: 12, char_level_cash: 2, char_level_ad: 5,
                char_transcend_dup: 1, char_transcend_ticket: 1, char_drop: 9,
                chest_normal: 5, chest_rare: 3, chest_epic: 2, chest_legend: 1, chest_myth: 0,
                app_remove: d % 5 === 0 ? 3 : 0 });
            }
            days.push({ id: '2026-12-01', date: '2026-12-01', app_open: 200, home_view: 180, quiz_start: 150,
              q1_done: 140, q10_done: 90, set_complete: 80, answer: 800, correct: 600, wrong: 180, giveup: 20,
              hint_free: 40, hint_ad: 60, ad_banner: 70, ad_interstitial: 20, ad_rewarded: 25,
              iap_count: 3, iap_krw: 9900, stage_start: 80, stage_complete: 60, stage_timeout: 10,
              char_level_ad: 7, chest_rare: 4, app_remove: 2 });
            A.state.statsDays = days;
            A.state.statsStages = [
              { id: '2', level: 2, start: 100, complete: 80, timeout: 5 },
              { id: '5', level: 5, start: 80, complete: 40, timeout: 20 }
            ];
            A.state.purchases = [
              { id: 'p1', uid: 'u1', product: 'ticket2', krw: 3900, at: new Date('2026-11-19T10:00:00') },
              { id: 'p2', uid: 'u2', product: 'pass', krw: 3500, at: new Date('2026-11-20T10:00:00') }
            ];
            A.state.users = [
              { uid: 'u1', nick: '가', level: 3, firstSeen: '2026-11-01', lastSeen: '2026-11-05', activeDays: 3 },
              { uid: 'u2', nick: '나', level: 5, firstSeen: '2026-11-02', lastSeen: '2026-11-02', activeDays: 1 },
              { uid: 'u3', nick: '다', level: 1, firstSeen: '2026-11-03', lastSeen: '2026-11-12', activeDays: 2 }
            ];
            A.state.usersLoaded = true;
            A.state.analytics = { unit: 'day', preset: 14, from: '', to: '', appRemove: '' };
            A.go('analytics');
            const v = document.querySelector('#view');
            const period = A.test.analyticsPeriod();
            const rows = A.test.statsIn(period);
            const month = A.test.groupStats(rows, 'month');
            const year = A.test.groupStats(rows, 'year');
            return {
              text: v.innerText,
              period, n: rows.length,
              monthKeys: month.map((b) => b.key), monthLabel: month[0] && month[0].label,
              yearKeys: year.map((b) => b.key),
              conv: A.test.conversionOf(rows, period),
              ret: A.test.retentionOf(period, rows),
              rm: A.test.appRemoveOf(rows, period),
              g: A.test.growthStats(rows),
              st: A.test.stageStats(),
              unitBtns: Array.from(v.querySelectorAll('[data-act="an:unit"]')).map((b) => b.textContent),
              presetBtns: Array.from(v.querySelectorAll('[data-act="an:preset"]')).map((b) => b.textContent),
              hasFrom: !!v.querySelector('#anFrom'), hasTo: !!v.querySelector('#anTo'),
              links: Array.from(v.querySelectorAll('a')).map((a) => a.getAttribute('href')),
              ledgerTitle: (v.querySelectorAll('.card h2')[v.querySelectorAll('.card h2').length - 1] || {}).textContent
            };
        }""")
        check(an["unitBtns"] == ["일별", "월별", "연도별"], "단위 전환 3종(일별·월별·연도별)", an["unitBtns"])
        check(an["presetBtns"] == ["7일", "14일", "30일", "전체"], "기간 프리셋 7·14·30·전체", an["presetBtns"])
        check(an["hasFrom"] and an["hasTo"], "직접 시작일~종료일 선택기")
        check(an["period"]["days"] == 14, "기본 14일 기간", an["period"])
        check(an["n"] == 4, "기간 안 stats_daily 만 집계(11.18~12.01 중 4일)", an["n"])
        check(an["monthKeys"] == ["2026-11", "2026-12"] or an["monthKeys"] == ["2026-12"],
              "월별 묶기(2026-11·2026-12)", an["monthKeys"])
        check(an["monthLabel"] and "년" in an["monthLabel"] and "월" in an["monthLabel"],
              "월별 라벨", an["monthLabel"])
        check(an["yearKeys"] == ["2026"], "연도별 묶기", an["yearKeys"])
        check(an["conv"]["payers"] == 2 and an["conv"]["convRate"] == 67,
              "과금 전환율 = 결제자/사용자", an["conv"])
        check(an["conv"]["iapKrw"] == 15700, "기간 결제 매출 합계(11.19·12.01)", an["conv"]["iapKrw"])
        check(an["conv"]["arpu"] == 5233 and an["conv"]["arppu"] == 7850, "ARPU·ARPPU", an["conv"])
        check(an["ret"]["d1"] == 67 and an["ret"]["d7"] == 33, "D+1·D+7 재방문율", an["ret"])
        check(an["ret"]["dau"] == 40, "DAU(일 평균 앱 열기)", an["ret"])
        check(an["rm"]["total"] == 5 and an["rm"]["rate"] == 1, "앱 삭제 합계·삭제율", an["rm"])
        check(an["g"]["lvl"] == {"coin": 36, "cash": 6, "ad": 22}, "캐릭터 레벨업 3수단 집계", an["g"]["lvl"])
        check(an["g"]["tr"] == {"dup": 3, "ticket": 3} and an["g"]["chestAll"] == 37,
              "초월·상자 개봉 집계", an["g"])
        check(len(an["st"]) == 2 and an["st"][0]["clearRate"] == 80 and an["st"][1]["timeoutRate"] == 25,
              "스테이지별 클리어율·시간초과율", an["st"])
        for label in ["과금 전환율", "ARPU", "ARPPU", "DAU(일 평균)", "D+1 재방문율", "D+7 재방문율",
                      "스테이지별 클리어율", "캐릭터 성장", "앱 삭제", "app_remove", "일별 원장"]:
            check(label in an["text"], "이탈·수익화 화면에 '%s'" % label)
        check(any("firebase.google.com" in (h or "") for h in an["links"])
              and any("play.google.com/console" in (h or "") for h in an["links"]),
              "Firebase Analytics · Play Console 바로가기", an["links"][:3])

        # 로그인 전에는 #main 이 숨겨져 있어 클릭 대신 DOM click() 으로 같은 핸들러를 돌린다
        page.evaluate("() => document.querySelector('[data-act=\"an:unit\"][data-v=\"month\"]').click()")
        page.wait_for_timeout(280)
        check("월별 원장" in page.evaluate("() => document.querySelector('#view').innerText"), "월별 단위로 원장 전환")
        page.evaluate("() => document.querySelector('[data-act=\"an:unit\"][data-v=\"year\"]').click()")
        page.wait_for_timeout(280)
        check("연도별 원장" in page.evaluate("() => document.querySelector('#view').innerText"), "연도별 단위로 원장 전환")
        page.evaluate("() => document.querySelector('[data-act=\"an:unit\"][data-v=\"day\"]').click()")
        page.wait_for_timeout(280)
        page.evaluate("() => document.querySelector('[data-act=\"an:preset\"][data-v=\"30\"]').click()")
        page.wait_for_timeout(320)
        wide = page.evaluate("() => window.__choseongAdmin.test.analyticsPeriod()")
        check(wide["days"] == 30, "30일 프리셋이 기간을 30일로", wide)
        page.evaluate("""() => {
            const f = document.querySelector('#anFrom'), t = document.querySelector('#anTo');
            f.value = '2026-11-05'; f.dispatchEvent(new Event('input', { bubbles: true }));
            t.value = '2026-11-10'; t.dispatchEvent(new Event('input', { bubbles: true }));
            document.querySelector('[data-act="an:apply"]').click();
        }""")
        page.wait_for_timeout(320)
        custom = page.evaluate("() => window.__choseongAdmin.test.analyticsPeriod()")
        check(custom["from"] == "2026-11-05" and custom["to"] == "2026-11-10" and custom["days"] == 6,
              "직접 기간 적용(시작~종료)", custom)
        check("6일" in page.evaluate("() => document.querySelector('#view').innerText"),
              "선택 기간이 화면에 반영")
        page.evaluate("() => document.querySelector('[data-act=\"an:preset\"][data-v=\"14\"]').click()")
        page.wait_for_timeout(260)
        page.evaluate("""() => {
            const A = window.__choseongAdmin;
            A.state.statsDays = [{ id: '2026-12-13', date: '2026-12-13', app_open: 120, home_view: 110, quiz_start: 80,
              q1_done: 75, q10_done: 40, set_complete: 38, answer: 380, correct: 260, wrong: 120, giveup: 20,
              hint_free: 25, hint_ad: 45, ad_interstitial: 12, ad_rewarded: 15 }];
            A.state.purchases = []; A.state.statsStages = [];
            A.state.users = [{ uid: 'uid-1', nick: '테스터', email: 'user@example.com', level: 3, coins: 120, rating: 1000 }];
            A.state.analytics = { unit: 'day', preset: 14, from: '', to: '', appRemove: '' };
        }""")

        print("[v1.7.6] 실시간 동시 접속 · 누적 설치(첫 실행) · 미접속 14개 구간 · 규칙")
        _rules = (ROOT / "firestore.rules").read_text(encoding="utf-8")
        _pm = re.search(r"match /presence/\{sid\}.*?allow delete: if true;", _rules, re.S)
        _pt = _pm.group(0) if _pm else ""
        check("allow read: if isReader()" in _pt
              and "hasOnly(['lastSeen', 'ver', 'platform'])" in _pt
              and "lastSeen is timestamp" in _pt and "allow delete: if true" in _pt,
              "firestore.rules: presence 클라이언트 쓰기·삭제 / 관리자 읽기 / lastSeen timestamp 검증", _pt[:160])
        _sm = re.search(r"match /stats_daily/\{day\}.*?allow delete", _rules, re.S)
        _st = _sm.group(0) if _sm else ""
        check("'first_install'" in _st and "'iap_skipallads'" in _st
              and "badStat(request.resource.data.get('first_install', 0))" in _st,
              "firestore.rules: stats_daily 에 first_install · iap_skipallads 허용", _st[:120])
        _webauth = (ROOT / "app/src/main/assets/www/js/webauth.js").read_text(encoding="utf-8")
        _appjs = (ROOT / "app/src/main/assets/www/js/app.js").read_text(encoding="utf-8")
        _storejs = (ROOT / "app/src/main/assets/www/js/store.js").read_text(encoding="utf-8")
        _sync2 = (ROOT / "app/src/main/java/com/jclab/choseongquiz/FirebaseSync.kt").read_text(encoding="utf-8")
        check("var PRESENCE_INTERVAL = 120000;" in _webauth and "'presence'" in _webauth
              and "serverTimestamp()" in _webauth and "pagehide" in _webauth and "beforeunload" in _webauth,
              "웹 앱: presence 2분(120000ms) 하트비트 · serverTimestamp · pagehide/beforeunload 정리")
        check("WebAuth.startPresence()" in _appjs and "installedTracked" in _appjs
              and "Remote.stat('first_install', {})" in _appjs and "installedTracked: false" in _storejs,
              "app.js: 첫 실행 1회 first_install 기록 · presence 시작")
        _dfl_at = _sync2.find("private val DAILY_FIELDS = setOf(")
        _dfl = _sync2[_dfl_at:_dfl_at + 600] if _dfl_at >= 0 else ""
        check('"first_install"' in _dfl, "FirebaseSync.kt DAILY_FIELDS 에 first_install", _dfl[-100:])

        dorm = page.evaluate("""() => {
          const A = window.__choseongAdmin;
          const now = Date.now();
          A.state.presence = [
            { id: 's1', lastSeen: new Date(now - 30 * 1000), ver: '1.7.6', platform: 'android' },
            { id: 's2', lastSeen: { seconds: Math.floor((now - 150 * 1000) / 1000) }, ver: '1.7.6', platform: 'web' },
            { id: 's3', lastSeen: new Date(now - 179 * 1000) },
            { id: 's4', lastSeen: new Date(now - 181 * 1000) },
            { id: 's5', lastSeen: new Date(now - 60 * 60 * 1000) }
          ];
          const online = A.test.presenceOnline(now);
          const local = new Date(now);
          const base = Date.UTC(local.getFullYear(), local.getMonth(), local.getDate());
          const mk = (d) => new Date(base - d * 86400000).toISOString().slice(0, 10);
          const today = mk(0);
          const days = [0, 9, 10, 19, 20, 29, 30, 59, 60, 89, 90, 119, 120, 149, 150, 179, 180, 209,
                        210, 239, 240, 269, 270, 299, 300, 329, 330, 364, 365, 999];
          A.state.users = days.map((d) => ({ uid: 'u' + d, lastSeen: mk(d) })).concat([{ uid: 'unone' }]);
          const d = A.test.dormantOf(A.state.users, today);
          A.state.statsDays = [
            { id: '2026-12-15', date: '2026-12-15', first_install: 4 },
            { id: '2026-12-16', date: '2026-12-16', first_install: 3, app_open: 2 }
          ];
          A.state.purchases = []; A.state.statsStages = []; A.state.statsQuestions = []; A.state.statsStages = [];
          A.state.analytics = { unit: 'day', preset: 14, from: '', to: '', appRemove: '' };
          A.go('analytics');
          const v = document.querySelector('#view');
          const vt = v.innerText;
          const links = Array.from(v.querySelectorAll('a')).map((a) => a.getAttribute('href'));
          A.go('dash');
          const dv = document.querySelector('#view');
          const dt = dv.innerText;
          const dlinks = Array.from(dv.querySelectorAll('a')).map((a) => a.getAttribute('href'));
          const live = dv.querySelector('[data-live="online"]');
          const installs = A.test.installTotal();
          A.state.statsDays = [{ id: '2026-12-13', date: '2026-12-13', app_open: 120, home_view: 110, quiz_start: 80,
            q1_done: 75, q10_done: 40, set_complete: 38, answer: 380, correct: 260, wrong: 120, giveup: 20,
            hint_free: 25, hint_ad: 45, ad_interstitial: 12, ad_rewarded: 15 }];
          return {
            online, total: d.total, known: d.known, noSeen: d.noSeen, users: d.users,
            buckets: d.buckets.map((b) => ({ label: b.label, sub: b.sub, count: b.count })),
            installs, vt, dt, links, dlinks,
            liveText: live ? live.textContent : null
          };
        }""")
        labels14 = ["10일 이상", "20일 이상", "1개월 이상", "2개월 이상", "3개월 이상", "4개월 이상", "5개월 이상",
                    "6개월 이상", "7개월 이상", "8개월 이상", "9개월 이상", "10개월 이상", "11개월 이상", "1년 이상"]
        check(dorm["online"] == 3, "presenceOnline: 최근 3분 이내 3명만(181초·1시간 전 제외)", dorm["online"])
        check([b["label"] for b in dorm["buckets"]] == labels14,
              "미접속 14개 구간 라벨·순서", [b["label"] for b in dorm["buckets"]])
        check(all(b["count"] == 2 for b in dorm["buckets"]) and dorm["total"] == 28,
              "14개 구간 경계값: 각 구간 2명(최소·최대 일수) · 10일 미만 제외 · 합계 28명",
              (dorm["total"], [b["count"] for b in dorm["buckets"]]))
        check(dorm["known"] == 30 and dorm["noSeen"] == 1 and dorm["users"] == 31,
              "known 30명 · 날짜 기록 없음 1명", (dorm["known"], dorm["noSeen"], dorm["users"]))
        check(dorm["installs"] == 7, "누적 설치 = stats_daily.first_install 전체 합산(4+3=7)", dorm["installs"])
        check("현재 동시 접속" in dorm["vt"] and "누적 설치(첫 실행)" in dorm["vt"] and "7명" in dorm["vt"]
              and "미접속 사용자 14개 구간" in dorm["vt"] and "28명" in dorm["vt"]
              and all(lbl in dorm["vt"] for lbl in labels14),
              "이탈·수익화: 동시 접속 · 누적 설치 7명 · 미접속 14구간 28명 카드", dorm["vt"][:120])
        check(any("play.google.com/console" in (h or "") for h in dorm["links"]),
              "이탈·수익화 누적 설치 카드에 Play Console 바로가기", dorm["links"][:3])
        check("현재 동시 접속" in dorm["dt"] and "누적 설치(첫 실행)" in dorm["dt"] and "7명" in dorm["dt"]
              and any("play.google.com/console" in (h or "") for h in dorm["dlinks"]),
              "대시보드: 동시 접속 · 누적 설치 7명 + Play Console 바로가기", dorm["dt"][:120])
        check(dorm["liveText"] == "3", "대시보드 동시 접속 실시간 숫자 노드 = 3", dorm["liveText"])

        print("[v1.2.0] 대량 업로드 검사")
        bulk = page.evaluate("""async () => {
            const A = window.__choseongAdmin;
            const csv = [
              'id,category,question,answer,answerMode,difficulty,choices,explanation',
              'HIS-9101,역사,"세종대왕이 만든 글자의 이름은 무엇인가요?",훈민정음,choseong,2,,1443년 창제되었다.',
              'HIS-0001,역사,"중복되는 문항입니다",중복,choseong,2,,설명',
              'SCI-9101,과학·자연,물의 화학식은 무엇인가요?,H2O,choice,1,CO2|H2O|O2|NaCl,산소와 수소로 이루어진다.',
              'SOC-9101,사회·상식,대한민국의 수도는 어디인가요?,서울,choseong,1,,'
            ].join('\\n');
            const parsed = A.test.parseBulk(csv);
            const rows = A.test.analyzeBulk(parsed.rows, 'reviewed');
            const backup = A.test.buildBackupSync();
            return {
              errors: parsed.errors,
              count: parsed.rows.length,
              levels: rows.map(r => r.level),
              ids: rows.map(r => r.id),
              okCount: rows.filter(r => r.level === 'ok').length,
              reasons: rows.map(r => r.issues.join('|')),
              colls: Object.keys(backup.collections),
              funnel: A.test.funnelOf(A.state.statsDays)
            };
        }""")
        check(not bulk["errors"] and bulk["count"] == 4, "CSV 4행 파싱(따옴표 쉼표 포함)", bulk)
        check(bulk["levels"][0] == "warn", "기존 문항과 유사하면 확인 필요", bulk["reasons"][0])
        check(bulk["levels"][1] == "bad", "중복 ID는 등록 불가", bulk["reasons"][1])
        check(bulk["levels"][2] == "ok" and bulk["levels"][3] == "ok", "정상 문항은 등록 가능", bulk["levels"])
        check(bulk["okCount"] == 2, "등록 가능 건수", bulk["okCount"])
        check(len(bulk["colls"]) == 8, "백업 컬렉션 8개", bulk["colls"])
        check(bulk["funnel"][0]["value"] == 110 and bulk["funnel"][3]["value"] == 40, "퍼널 합산", bulk["funnel"])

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
