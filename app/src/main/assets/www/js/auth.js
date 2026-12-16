/* ============================================================
   auth.js — 구글 로그인(Firebase Auth) + users/{uid} 동기화
   ------------------------------------------------------------
   · 앱(안드로이드): MainActivity 의 GoogleSignIn → FirebaseAuth 결과를
     window.ChoseongNative.onAuthResult(json) 로 받는다.
   · 웹 미리보기(브리지 없음): 로그인 버튼은 안내만 하고 '둘러보기'로 진행한다.
   · 로그인하면 닉네임·레벨·XP·레이팅·전적을 Firestore users/{uid} 에 올린다.
   ============================================================ */
var Auth = (function () {
  'use strict';

  var user = null;

  function bridge() { return window.AndroidBridge; }
  function available() {
    var b = bridge();
    if (b && typeof b.signInGoogle === 'function') return true;
    /* v1.5.1 — 브라우저에서도 구글 로그인(Firebase Auth Web) */
    return !!(window.WebAuth && WebAuth.available && WebAuth.available());
  }
  function isWeb() {
    var b = bridge();
    return !(b && typeof b.signInGoogle === 'function') && !!(window.WebAuth && WebAuth.available && WebAuth.available());
  }
  function applyUser(o) {
    if (!o || !o.uid) return null;
    user = {
      uid: String(o.uid),
      nick: String(o.nick || o.name || o.email || '이용자').slice(0, 20),
      email: String(o.email || ''),
      photo: String(o.photo || '')
    };
    Store.setIdentity(user.uid, user.nick);
    Store.setEmail(user.email);
    Store.setGuest(false);
    if (window.Analytics) {
      Analytics.setUser(user.uid);
      Analytics.syncUserProps('google');
    }
    if (window.Sync && Sync.pushUser) Sync.pushUser(true);
    return user;
  }
  function restore() {
    var b = bridge();
    if (!b || typeof b.authState !== 'function') return null;
    try {
      var raw = b.authState();
      var o = raw ? JSON.parse(raw) : null;
      if (o && o.uid) return applyUser(o);
    } catch (e) {}
    return user;
  }
  function signIn() {
    if (isWeb()) {
      if (window.Analytics) Analytics.login('google_web', {});
      return WebAuth.signIn();
    }
    if (!available()) {
      UI.toast('앱에서 구글 로그인을 쓸 수 있어요. 지금은 둘러보기로 시작합니다');
      return false;
    }
    window.ChoseongNative = window.ChoseongNative || {};
    window.ChoseongNative.onAuthResult = function (json) {
      var o = null;
      try { o = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { o = null; }
      if (o && o.ok && o.uid) {
        applyUser(o);
        if (window.Analytics) Analytics.login('google', { nick: user.nick });
        UI.toast((user.nick || '이용자') + '님, 환영해요');
        App.go('home', { replace: true });
      } else if (o && o.canceled) {
        UI.toast('로그인을 취소했어요');
      } else {
        UI.toast('로그인에 실패했어요. 잠시 뒤 다시 시도해 주세요');
      }
    };
    try { bridge().signInGoogle(); } catch (e) { UI.toast('로그인을 열 수 없어요'); }
    return true;
  }
  function signOut() {
    var b = bridge();
    if (b && typeof b.signOutGoogle === 'function') { try { b.signOutGoogle(); } catch (e) {} }
    if (window.WebAuth && WebAuth.current && WebAuth.current()) WebAuth.signOut();
    user = null;
    Store.setIdentity('', '');
    Store.setEmail('');
    Store.setGuest(true);
    UI.toast('로그아웃했어요');
    App.go('home', { replace: true });
  }
  function guest() {
    Store.setGuest(true);
    if (window.Analytics) { Analytics.login('guest', {}); Analytics.syncUserProps('guest'); }
    App.go('home', { replace: true });
  }
  function current() { return user; }

  return { available: available, restore: restore, signIn: signIn, signOut: signOut, guest: guest, current: current, applyUser: applyUser, isWeb: isWeb };
})();

/* ---------- users/{uid} 동기화 ---------- */
var Sync = (function () {
  'use strict';
  var last = 0;
  /* v1.6.4 — 편지 상태(letters)는 클라우드 값을 한 번 받아 합치기 전에는 올리지 않는다.
     새 기기의 빈 편지함({})을 그대로 쓰면 다른 기기에서 받은 선물 기록이 지워진다. */
  var lettersSynced = false;
  /* v1.8.5 — 앱 데이터를 지우고 다시 로그인하면 로컬 빈 상태(dailyStage 0 등)가 먼저 올라가
     클라우드의 3단계 기록을 덮어쓰던 문제. 클라우드 users/{uid} 를 한 번 받아 합치기 전에는
     어떤 사용자 상태도 올리지 않고 보류(pendingPush)했다가, 합친 뒤에 한 번 올린다. */
  var cloudReady = false;
  var pendingPush = false;

  /* v1.6.3 — payload 는 firestore.rules users 의 hasOnly 목록과 **정확히** 맞춰야 한다.
     (목록에 없는 키가 하나라도 있으면 문서 쓰기 전체가 거부된다 — 웹 로그인 동기화가
      조용히 실패하던 원인. 여기에 필드를 늘리면 규칙도 같이 늘려야 한다.) */
  function payload() {
    var id = Store.identity();
    var lv = Store.levelInfo();
    var rec = Store.pvpRecord();
    var p = {
      uid: id.uid, nick: id.nick || '이용자', email: id.email || '',
      level: lv.level, xp: lv.xp, rating: rec.rating,
      wins: rec.wins, losses: rec.losses, draws: rec.draws,
      solved: Store.state.stats.c, total: Store.state.stats.a,
      coins: Store.coins(),
      items: Store.state.items || {},
      /* v1.5.4 #6017 — 캐릭터 조각 진행률도 기기를 이어서 유지한다 */
      chars: Store.state.chars || {},
      shards: Store.state.shards || {},
      /* v1.5.4 — 재방문율(D+1·D+7) 계산용 방문 기록 */
      firstSeen: Store.state.first || '',
      lastSeen: (window.UI && UI.date) ? UI.date.today() : '',
      activeDays: Object.keys(Store.state.playsByDay || {}).length || 1,
      removeAds: !!Store.state.removeAds,
      passPremium: !!Store.state.passPremium,
      trophies: (Store.state.trophies || 0) + Store.pvpRecord().wins,
      /* 네이티브 FirebaseSync.upsertLeaderboard 가 이 값으로 leaderboard/{uid}.score 를 갱신한다 */
      score: Store.score(),
      /* v1.6.3 — 단계별 게임 진행도도 기기·웹을 이어서 유지한다 */
      dailyStage: (Store.dailyStageCleared ? Store.dailyStageCleared() : 0),
      dailyStageBest: Store.state.dailyStageBest || {}
    };
    /* v1.5.5 #6128·#6139 — 내가 지은 캐릭터 이름과 캐릭터별 전적.
       값이 있을 때만 실어 보낸다(비어 있으면 예전 문서를 덮어쓰지 않게). */
    if (Store.state.charNames && Object.keys(Store.state.charNames).length) p.charNames = Store.state.charNames;
    if (Store.state.charStats && Object.keys(Store.state.charStats).length) p.charStats = Store.state.charStats;
    /* v1.8.7 — 날짜별 지난 결과(최근 40일)도 계정에 올려 기기를 바꿔도 남는다 */
    if (Store.dayResultsState) {
      var dr = Store.dayResultsState();
      if (dr && Object.keys(dr).length) p.results = dr;
    }
    /* v1.8.5 — 오늘의 캐릭터 조각 상태도 기기를 이어 오늘 소진·진행도를 유지한다 */
    if (Store.state.shopOffer && typeof Store.state.shopOffer === 'object' && !Array.isArray(Store.state.shopOffer)) {
      var so = Store.state.shopOffer;
      p.shopOffer = {
        date: String(so.date || ''), ids: (so.ids || []).slice(0, 3), packs: (so.packs || []).slice(0, 3),
        sold: so.sold || {}, refreshes: Number(so.refreshes) || 0,
        cooldownUntil: Number(so.cooldownUntil) || 0, adProg: so.adProg || {}
      };
    }
    /* v1.6.4 — 편지 읽음·수령·삭제는 계정 값이 원본. 클라우드 값을 받아 합친 뒤에만 싣는다 */
    if (lettersSynced && Store.lettersState) p.letters = Store.lettersState();
    return p;
  }

  /** 클라우드 users/{uid} 를 받았을 때 — 편지 상태를 합집합으로 합치고 이제부터 letters 를 올린다 */
  function mergeCloudLetters(o) {
    var res = (o && Store.letterMerge) ? Store.letterMerge(o.letters) : { ok: false, changed: 0 };
    lettersSynced = true;
    return res;
  }
  function lettersReady() { return lettersSynced; }
  /** 클라우드 users/{uid} 를 받아 로컬과 합친 직후 App.onUserState 가 부른다.
      받기 전에 요청된 push 는 여기서 한 번만 실제로 내보낸다. */
  function markCloudSynced() {
    cloudReady = true;
    var pending = pendingPush;
    pendingPush = false;
    return pending;
  }
  function cloudSynced() { return cloudReady; }
  function pushUser(force) {
    /* 새 기기·재설치 직후처럼 클라우드 값을 아직 받지 않았으면 절대 올리지 않는다.
       빈 dailyStage(0)·빈 전적이 계정의 기존 기록을 덮어쓰는 것을 막는다. */
    if (!cloudReady) { pendingPush = true; return false; }
    var t = Date.now();
    if (!force && t - last < 1500) return false;      /* 과도한 쓰기 방지 */
    last = t;
    var p = payload();
    if (!p.uid) return false;
    /* 웹 로그인이면 Firebase Web SDK 로, 앱이면 네이티브 브리지로 */
    if (window.WebAuth && WebAuth.current && WebAuth.current()) {
      WebAuth.pushUser(p);
      return true;
    }
    var b = window.AndroidBridge;
    if (!b || typeof b.syncUser !== 'function') return false;
    try { b.syncUser(JSON.stringify(p)); return true; } catch (e) { return false; }
  }
  return { pushUser: pushUser, payload: payload, mergeCloudLetters: mergeCloudLetters, lettersReady: lettersReady,
    markCloudSynced: markCloudSynced, cloudSynced: cloudSynced };
})();
