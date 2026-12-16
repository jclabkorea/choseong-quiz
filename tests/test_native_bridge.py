#!/usr/bin/env python3
"""tests/test_native_bridge.py — 안드로이드 WebView 상황 흉내 검사

    python3 tests/test_native_bridge.py

앱 안에서는 window.AndroidBridge 가 있고 navigator.vibrate 가 없다.
이 스크립트는 그 조건을 만들고 다음을 확인한다.
  · 구글 로그인 브리지(signInGoogle) → onAuthResult → 홈 + users/{uid} 동기화(syncUser)
  · 로그인된 상태로 다시 열면 로그인 화면 없이 홈
  · 부팅·홈·풀이·채점·결과가 오류 없이 돈다
  · 웹 광고 자리(placeholder)는 숨고, 네이티브 배너 호출이 화면별로 맞게 들어온다
  · 보상형 광고 콜백(window.__onRewarded)으로 지난 문제가 열린다
  · PvP: pvpJoin/pvpSubmit/pvpLeave 브리지 호출과 onPvpMatched 로 대전 시작
  · onUserState(blocked) 로 이용 제한 화면
  · 하드웨어 뒤로가기(window.AndroidBack)가 시트→화면→홈 순서로 처리된다
"""
import http.server
import json
import pathlib
import socketserver
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
WWW = ROOT / "app" / "src" / "main" / "assets" / "www"

errors, checks = [], []


def check(cond, label, detail=""):
    checks.append(bool(cond))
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


FAKE_BRIDGE = """
window.__calls = [];
window.AndroidBridge = {
  showBanner: function (v) { window.__calls.push(['banner', v]); },
  hideBanner: function () { window.__calls.push(['banner', false]); },
  showInterstitial: function () {
    window.__calls.push(['interstitial']);
    setTimeout(function () { window.__onInterstitialClosed && window.__onInterstitialClosed(); }, 30);
  },
  showRewarded: function (t) {
    window.__calls.push(['rewarded', t]);
    setTimeout(function () { window.__onRewarded && window.__onRewarded(); }, 30);
  },
  vibrate: function (ms) { window.__calls.push(['vibrate', ms]); },
  shareText: function (t) { window.__calls.push(['share', t]); },
  openExternal: function (u) { window.__calls.push(['open', u]); },
  notificationOptedIn: () => !!window.__notify,
  requestNotificationPermission: () => window.__calls.push(['notifyRequest']),
  setNotificationTopics: enabled => { window.__notify = enabled; window.__calls.push(['topics', enabled]); },
  appVersion: function () { return '1.4.0'; },
  appVersionCode: function () { return 1; },
  authState: function () { return window.__auth || '{}'; },
  signInGoogle: function () { window.__calls.push(['signin']); },
  signOutGoogle: function () { window.__auth = '{}'; window.__calls.push(['signout']); },
  syncUser: function (json) { window.__calls.push(['sync', json]); },
  pvpJoin: function (level, nick, rating, ids) { window.__calls.push(['pvpjoin', level, ids]); },
  pvpSubmit: function (matchId, score, progress, done) { window.__calls.push(['pvpsubmit', score, progress, done]); },
  pvpLeave: function (matchId) { window.__calls.push(['pvpleave']); },
  pvpCreateRoom: function (code, level, nick, rating, ids) { window.__calls.push(['pvpcreate', code]); },
  pvpJoinRoom: function (code, level, nick, rating, ids) { window.__calls.push(['pvpjoinroom', code]); },
  logEvent: function (name, params) { window.__calls.push(['event', name]); },
  setUserId: function (uid) { window.__calls.push(['uid', uid]); },
  setUserProperty: function (k, v) { window.__calls.push(['prop', k, v]); },
  leaderboard: function (sort) {
    window.__calls.push(['leaderboard', sort]);
    setTimeout(function () {
      window.ChoseongNative = window.ChoseongNative || {};
      window.ChoseongNative.onLeaderboard(JSON.stringify([
        { uid: 'u-remote-1', nick: '원격일등', level: 9, rating: 1500, score: 5000, trophies: 9 },
        { uid: 'u-test-1', nick: '테스터', level: 3, rating: 1010, score: 320, trophies: 2 }
      ]));
    }, 40);
  },
  copyText: function (t) { window.__calls.push(['copy', t]); }
};
navigator.vibrate = undefined;
window.__auth = '{"uid":"u-test-1","nick":"테스터","email":"tester@example.com"}';
"""


def state(page):
    return page.evaluate("""() => { const s = Session.get(); return s ? {mode:s.q.answerMode, answer:s.q.answer,
      chips:s.q.chips, choices:s.q.choices, len:s.q.answerLength, i:s.i} : null; }""")


def main():
    httpd, url = serve()
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch()
            ctx = browser.new_context(viewport={"width": 360, "height": 740},
                                      device_scale_factor=2, locale="ko-KR", timezone_id="Asia/Seoul")
            page = ctx.new_page()
            console = []
            page.on("console", lambda m: console.append(m.text) if m.type == "error" else None)
            page.on("pageerror", lambda e: console.append(str(e)))
            page.add_init_script(FAKE_BRIDGE)
            page.goto(url)
            page.wait_for_timeout(600)
            vc = page.evaluate("""() => {
              Remote.applyConfig({ version: { minCode: 2, latestCode: 3 } });
              var r = { code: Remote.appVersionCode(), status: Remote.updateStatus() };
              Remote.applyConfig({ version: { minCode: 0, latestCode: 0 } });
              r.after = Remote.updateStatus();
              return r;
            }""")
            check(vc["code"] == 1 and vc["status"] == "force" and vc["after"] == "none",
                  "브리지 appVersionCode()(1)로 업데이트 판단 — 최소 2 → 강제, 0이면 없음", vc)
            page.evaluate("""() => {
              /* 앱 WebView 에서도 편지 읽기는 웹 Firebase SDK 로 — 테스트에서는 네트워크 대신 스텁 */
              if (window.WebAuth && WebAuth.refreshLetters) {
                WebAuth.refreshLetters = function (cb) { if (cb) cb(null); return true; };
              }
              if (window.WebAuth && WebAuth.startPresence) WebAuth.startPresence = function () { return false; }; if (window.WebAuth && WebAuth.trackFirstInstall) WebAuth.trackFirstInstall = function () { return false; };
            }""")
            page.wait_for_timeout(1200)

            print("\n[앱 모드] 로그인된 사용자")
            check(page.is_visible(".gscr"), "로그인된 상태면 홈으로 바로")
            notification = page.evaluate("""() => {
              App.go('settings');
              const toggle = () => document.querySelector('[data-act="set:notify"]').click();
              const current = () => Store.state.settings.notify;
              toggle();
              const pending = !current() && __calls.some(c => c[0] === 'notifyRequest') &&
                !__calls.some(c => c[0] === 'topics');
              ChoseongNative.onNotificationPermission(false);
              const denied = !current();
              toggle();
              window.__notify = true;
              ChoseongNative.onNotificationPermission(true);
              const allowed = current();
              toggle();
              const disabled = !current() && __calls.some(c => c[0] === 'topics' && !c[1]);
              App.go('home', {replace:true});
              return [pending, denied, allowed, disabled];
            }""")
            check(all(notification), "알림 요청 대기·거부·허용·구독 해제", notification)
            calls = page.evaluate("() => window.__calls")
            check(any(c[0] == "banner" and c[1] is True for c in calls), "홈에서 네이티브 배너 표시 요청", calls[:3])
            check(not page.is_visible(".adslot"), "웹 광고 자리(placeholder)는 숨는다")

            print("\n[앱 모드] 편지 동기화 — WebView 에서도 웹 Firebase 로 읽는다 (#5535)")
            page.evaluate("""() => {
              window.__mailWeb = 0;
              window.__mailBridge = 0;
              AndroidBridge.refreshRemote = function () { window.__mailBridge += 1; };
              WebAuth.refreshLetters = function (cb) { window.__mailWeb += 1; if (cb) cb(null); return true; };
              App.go('home', {replace: true});
            }""")
            page.wait_for_timeout(260)
            page.evaluate("() => App.go('mailbox')")
            page.wait_for_timeout(420)
            check(page.evaluate("() => window.__mailWeb") >= 1, "편지함 진입 → 웹 SDK로 config/app 읽기",
                  page.evaluate("() => window.__mailWeb"))
            check(page.evaluate("() => window.__mailBridge") == 0, "웹 SDK가 읽으면 브리지 중복 호출 없음",
                  page.evaluate("() => window.__mailBridge"))
            check(page.evaluate("() => WebAuth.canRead()") is True, "WebView(https)에서도 공개 읽기 허용")
            page.evaluate("() => { App.state.stack = []; App.go('home', {replace: true}); }")
            page.wait_for_timeout(240)

            print("\n[앱 모드] 풀이")
            page.evaluate("() => App.go('modes')")
            page.wait_for_timeout(280)
            page.click('[data-act="daily:start"]')
            page.wait_for_timeout(320)
            page.click('[data-act="booster:pick"][data-k="none"]')
            page.wait_for_timeout(280)
            lastb = page.evaluate("() => window.__calls.filter(c => c[0] == 'banner').slice(-1)[0]")
            check(bool(lastb) and lastb[1] is True, "풀이 화면에서도 네이티브 배너 표시(#7874)", lastb)
            s = state(page)
            ans, chips = s["answer"], s["chips"]
            used = [False] * len(chips)
            for ch in ans:
                i = next(k for k, c in enumerate(chips) if c == ch and not used[k])
                used[i] = True
                page.click('[data-act="q:chip"][data-i="%d"]' % i)
                page.wait_for_timeout(15)
            page.wait_for_timeout(500)
            check(page.is_visible(".sheet"), "채점 시트")
            calls = page.evaluate("() => window.__calls")
            check(any(c[0] == "vibrate" for c in calls), "정답에 진동 요청")

            print("\n[앱 모드] 뒤로가기")
            r1 = page.evaluate("() => window.AndroidBack()")
            page.wait_for_timeout(340)
            check(r1 is True and not page.is_visible(".layer.on"), "뒤로가기 → 시트 닫힘")
            r2 = page.evaluate("() => window.AndroidBack()")
            check(r2 is True and page.evaluate("() => App.screen") == "home", "뒤로가기 → 홈")
            r3 = page.evaluate("() => window.AndroidBack()")
            check(r3 is False, "홈에서는 false를 돌려 앱이 종료되게 한다")

            print("\n[앱 모드] 보상형 광고 · 전 화면 배너(v1.7.3)")
            page.evaluate("""() => { window.__calls.length = 0; Store.state.coins = 100; Store.state.shopAdDate = ''; Store.state.shopAdUsed = 0; Store.save(); App.go('shop', {replace:true}); }""")
            page.wait_for_timeout(300)
            page.click('[data-act="shop:adfree"]')
            page.wait_for_timeout(600)
            calls = page.evaluate("() => window.__calls")
            check(any(c[0] == "rewarded" and c[1] == "shop_free" for c in calls), "보상형 광고 요청(상점 무료 보상)", [c for c in calls if c[0] == 'rewarded'])
            check(page.evaluate("() => Store.coins()") == 180, "상점 무료 보상 코인 +80(#7851)", page.evaluate("() => Store.coins()"))
            lastb = page.evaluate("() => window.__calls.filter(c => c[0] == 'banner').slice(-1)[0]")
            check(bool(lastb) and lastb[1] is True, "상점 화면에도 네이티브 배너 표시(#7874)", lastb)
            page.evaluate("() => { Store.state.removeAds = true; Store.state.skipAllAds = true; Store.save(); App.go('home', {replace:true}); }")
            page.wait_for_timeout(250)
            lastb = page.evaluate("() => window.__calls.filter(c => c[0] == 'banner').slice(-1)[0]")
            check(bool(lastb) and lastb[1] is True, "광고 제거·올인원 패스 구매자도 배너는 항상 표시(#7951)", lastb)
            # v1.7.8 #8513 — 판 종료 후 강제 전면 광고 완전 제거: AndroidBridge.showInterstitial 호출 0
            page.evaluate("""() => {
              Store.state.plays = 5; Store.state.removeAds = false; Store.state.skipAllAds = false; Store.save();
              window.__calls.length = 0;
              let b = document.getElementById('__nbFakeHome');
              if (!b) { b = document.createElement('button'); b.id = '__nbFakeHome'; b.setAttribute('data-act', 'result:home'); b.style.display = 'none'; document.body.appendChild(b); }
              b.click();
            }""")
            page.wait_for_timeout(260)
            calls = page.evaluate("() => window.__calls")
            check(not any(c[0] == "interstitial" for c in calls), "v1.7.8 판 종료 후 강제 전면 광고 호출 없음(#8513)", calls)
            page.evaluate("() => { Store.state.plays = 0; Store.save(); Store.state.removeAds = false; Store.state.skipAllAds = false; Store.save(); App.go('splash', {replace:true}) }")
            page.wait_for_timeout(200)
            lastb = page.evaluate("() => window.__calls.filter(c => c[0] == 'banner').slice(-1)[0]")
            check(bool(lastb) and lastb[1] is False, "splash 화면 배너 숨김(#7874)", lastb)
            page.evaluate("() => App.go('home', {replace:true})")
            page.wait_for_timeout(250)

            print("\n[앱 모드] 1:1 대결 브리지")
            page.evaluate("() => { Session.clear(); App.go('modes', {replace:true}); Pvp.ghostWaitMs = 30000; }")
            page.wait_for_timeout(320)
            check(page.locator(".modecard").count() == 6, "게임 모드 카드 6개", page.locator(".modecard").count())
            page.click('[data-act="pvp:start"][data-v="online"]')
            page.wait_for_timeout(400)
            calls = page.evaluate("() => window.__calls")
            joined = [c for c in calls if c[0] == "pvpjoin"]
            check(bool(joined), "pvpJoin 브리지 호출", calls[-3:])
            check(page.is_visible(".lobby"), "대기실 표시")
            page.evaluate("""() => {
              const ids = Store.pvpSet(5).map(q => q.id);
              window.ChoseongNative.onPvpMatched(JSON.stringify({
                matchId: 'u-test-1_u-other', ghost: false,
                opponent: { nick: '상대', level: 2, rating: 1010 }, questions: ids
              }));
              window.ChoseongNative.onPvpOpponent(JSON.stringify({ score: 180, progress: 2, done: false }));
            }""")
            page.wait_for_timeout(400)
            check(page.is_visible(".pvp-head"), "onPvpMatched 로 대전 시작")
            check(page.evaluate("() => Pvp.state.ghost") is False, "실제 상대(ghost=false)")
            page.evaluate("() => Pvp.giveup()")
            page.wait_for_timeout(300)
            calls = page.evaluate("() => window.__calls")
            check(any(c[0] == "pvpsubmit" for c in calls), "점수 제출(pvpSubmit)")
            page.evaluate("() => Pvp.cancel()")
            page.wait_for_timeout(300)
            calls = page.evaluate("() => window.__calls")
            check(any(c[0] == "pvpleave" for c in calls), "나가면 pvpLeave")

            print("\n[앱 모드] 로그인 브리지")
            page.evaluate("() => { App.go('home', {replace:true}); }")
            page.wait_for_timeout(200)
            page.evaluate("() => { localStorage.removeItem('choseong.v1'); App.go('home', {replace:true}); }")
            page.evaluate("() => Auth.signIn()")
            page.wait_for_timeout(150)
            calls = page.evaluate("() => window.__calls")
            check(any(c[0] == "signin" for c in calls), "Google로 시작하기 → signInGoogle 브리지")
            # v1.8.5 — 새 기기(로컬 0단계)로 로그인해도 클라우드 값을 받기 전에는 올리지 않는다
            page.evaluate("""() => {
              Store.state.dailyStage = 0; Store.state.dailyStageBest = {}; Store.save();
              window.__calls.length = 0;
              window.__auth = '{}';
              window.ChoseongNative.onAuthResult(JSON.stringify({ ok: true, uid: 'u-2', nick: '새사용자', email: 'a@b.c' }));
            }""")
            page.wait_for_timeout(250)
            calls = page.evaluate("() => window.__calls")
            check(not any(c[0] == "sync" for c in calls),
                  "로그인 직후 클라우드 확인 전에는 올리지 않음(빈 0단계가 3단계를 덮지 않게)", calls)
            page.evaluate("""() => {
              window.ChoseongNative.onUserState(JSON.stringify({ uid: 'u-2', dailyStage: 3, dailyStageBest: { '1': 12, '2': 10, '3': 11 } }));
            }""")
            page.wait_for_timeout(300)
            calls = page.evaluate("() => window.__calls")
            check(any(c[0] == "sync" for c in calls), "클라우드 값을 합친 뒤에 users 동기화(syncUser)")
            gate = page.evaluate("() => ({ stage: Store.dailyStageCleared(), synced: Sync.cloudSynced(), payload: Sync.payload() })")
            check(gate["stage"] == 3 and gate["synced"] is True and gate["payload"].get("dailyStage") == 3,
                  "재설치 직후 로그인: 클라우드 3단계 복원 후 3단계로 동기화(0으로 덮지 않음)", gate)
            # v1.6.3 — 네이티브 동기화 payload 도 규칙·웹과 같은 필드를 실어야 한다
            sync_payload = next((c[1] for c in reversed(calls) if c[0] == "sync"), None)
            try:
                sp = json.loads(sync_payload) if sync_payload else {}
            except Exception:
                sp = {}
            check(sp.get("uid") == "u-2" and "dailyStage" in sp,
                  "syncUser payload 에 uid·dailyStage 포함", sorted(sp.keys())[:8])
            named = page.evaluate("""() => {
              Store.state.charNames = { char_03: '곰돌이' };
              Store.state.charStats = { char_03: { plays: 1 } };
              Store.save();
              Sync.pushUser(true);
              return (window.__calls.filter((c) => c[0] === 'sync').slice(-1)[0] || [])[1];
            }""")
            try:
                np_ = json.loads(named) if named else {}
            except Exception:
                np_ = {}
            check(np_.get("charNames", {}).get("char_03") == "곰돌이" and "charStats" in np_,
                  "캐릭터 이름·전적이 native syncUser payload 로 나간다(#6128·#6139)", sorted(np_.keys())[-4:])
            # v1.8.5 — 클라우드 값을 받아 합친 뒤에는 letters·진행도가 함께 올라간다
            check("letters" in np_ and "dailyStage" in np_,
                  "클라우드 값을 받은 뒤에는 letters·진행도를 함께 올림", sorted(np_.keys()))

            # v1.6.3 — 새 기기에서 클라우드 값(레벨별 진행도·캐릭터 성장·조각)을 이어받는다
            page.evaluate("""() => {
              Store.state.dailyStage = 1; Store.state.dailyStageBest = { '1': 7 };
              Store.state.chars = { char_03: { lv: 5, star: 1 } };
              Store.state.shards = { char_13: 3 };
              Store.save();
              window.ChoseongNative.onUserState(JSON.stringify({
                coins: 0, dailyStage: 4, dailyStageBest: { '1': 10, '3': 8 },
                chars: { char_13: { lv: 9, star: 2 }, char_22: { lv: 1, star: 1 } },
                shards: { char_13: 12 }, charNames: { char_03: '곰돌이' }
              }));
            }""")
            page.wait_for_timeout(250)
            restored = page.evaluate("""() => ({ stage: Store.dailyStageCleared(),
              best1: Store.dailyStageBest(1), best3: Store.dailyStageBest(3),
              lv: Store.charState('char_13').lv, star: Store.charState('char_13').star,
              shard: Store.shardCount('char_13'), name: Store.charName('char_03') })""")
            check(restored["stage"] == 4 and restored["best1"] == 10 and restored["best3"] == 8,
                  "onUserState → 레벨별 게임 진행도·기록 복원", restored)
            check(restored["lv"] == 9 and restored["shard"] == 12 and restored["name"] == "곰돌이",
                  "onUserState → 캐릭터 레벨·조각·이름 복원", restored)

            # v1.8.7 — 날짜별 지난 결과도 계정에서 이어받는다
            page.evaluate("""() => {
              const y = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(UI.date.today()), -1));
              window.__y = y;
              window.ChoseongNative.onUserState(JSON.stringify({ results: {
                [y]: { date: y, stage: 2, correct: 11, total: 12, score: 1760, xp: 320, coins: 40, stars: 2, done: true }
              } }));
            }""")
            page.wait_for_timeout(250)
            rl = page.evaluate("""() => { const y = window.__y; const r = Store.resultLog(10).filter((x) => x.date === y)[0] || null;
              const p = Sync.payload().results || {}; return { row: r, payload: p[y] || null }; }""")
            check(bool(rl["row"]) and rl["row"]["correct"] == 11 and rl["row"]["stars"] == 2,
                  "onUserState → 다른 기기의 날짜별 결과(어제 11/12)를 이어받음", rl)
            check(bool(rl["payload"]) and rl["payload"].get("correct") == 11,
                  "합친 날짜별 결과가 syncUser payload.results 로 다시 올라감", rl["payload"])

            # v1.6.4 #7040-1 — 편지 읽음·수령·삭제도 계정 값으로 이어진다
            print("\n[앱 모드] 편지 수령·삭제 계정 동기화")
            page.evaluate("""() => {
              Remote.applyConfig({ letters: [
                { id: 'welcome-1', title: '환영', body: '본문', target: { type: 'all' },
                  reward: { chest: 'rare', coins: 100 }, at: 1700000000000 },
                { id: 'gift-2', title: '선물', body: '본문', target: { type: 'all' },
                  reward: { coins: 500 }, at: 1700000100000 }
              ] });
              Store.state.letters = {};
              Store.save();
              window.__calls.length = 0;
              /* 다른 기기에서 이미 받은 선물 */
              window.ChoseongNative.onUserState(JSON.stringify({ letters: {
                'gift-2': { read: true, claimed: true, claimedAt: 1700000200000 } } }));
            }""")
            page.wait_for_timeout(320)
            ml = page.evaluate("""() => {
              const g = Store.letter('gift-2') || {};
              const calls = window.__calls.filter((c) => c[0] === 'sync');
              let p = {};
              try { p = JSON.parse((calls.slice(-1)[0] || [])[1] || '{}'); } catch (e) {}
              return { claimed: g.claimed, claimable: Store.letterCounts().claimable,
                       again: Store.letterClaim('gift-2'), letters: p.letters || null };
            }""")
            check(ml["claimed"] is True and ml["claimable"] == 1,
                  "onUserState → 다른 기기에서 받은 선물은 이 기기에서도 '받음'(남은 선물은 환영 편지 1개)", ml)
            check(ml["again"]["ok"] is False and ml["again"]["reason"] == "done",
                  "이 기기에서 같은 선물을 다시 받을 수 없음", ml["again"])
            check(bool(ml["letters"]) and ml["letters"].get("gift-2", {}).get("claimed") is True,
                  "합친 뒤 syncUser payload 에 letters 포함(계정에 남김)", ml["letters"])
            page.evaluate("() => { Store.state.letters = {}; Store.save(); App.go('home', {replace:true}); }")
            page.wait_for_timeout(200)

            print("\n[앱 모드] 이용 제한")
            page.evaluate("() => window.ChoseongNative.onUserState(JSON.stringify({ blocked: true }))")
            page.wait_for_timeout(300)
            check("이용이 제한" in page.inner_text(".scr.on"), "차단된 사용자는 제한 화면")
            page.evaluate("() => { window.ChoseongNative.onUserState(JSON.stringify({ blocked: false })); App.state.blocked = false; App.go('home', {replace:true}); }")
            page.wait_for_timeout(250)

            print("\n[앱 모드] 설정 링크·좁은 화면")
            page.evaluate("() => App.go('settings')")
            page.wait_for_timeout(250)
            page.click('[data-act="open:privacy"]')
            page.wait_for_timeout(150)
            calls = page.evaluate("() => window.__calls")
            opened = [c[1] for c in calls if c[0] == "open"]
            check(opened and opened[-1].rstrip("/").endswith("/choseong-quiz/privacy"), "방침 링크가 앱 전용 주소", opened[-1:])
            check(not page.evaluate("() => document.documentElement.scrollWidth > window.innerWidth + 1"),
                  "360px 폭에서 가로 넘침 없음")
            check(not console, "콘솔 오류 0건", "; ".join(console[:3]))

            browser.close()
    finally:
        httpd.shutdown()

    ok = sum(1 for c in checks if c)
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
