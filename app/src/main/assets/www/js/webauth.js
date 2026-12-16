/* ============================================================
   webauth.js — v1.5.1 웹용 구글 로그인 (Firebase Auth Web)
   ------------------------------------------------------------
   안드로이드 앱은 네이티브 GoogleSignIn 을 쓴다(js/auth.js → AndroidBridge).
   브라우저(https://jclabkorea.github.io/choseong-quiz)에서는 이 파일이
   Firebase JS SDK 를 그때그때 불러와 signInWithPopup → 실패하면
   signInWithRedirect 로 폴백한다. 로그인하면 users/{uid} 에 XP·레벨·코인·
   트로피·가방·편지 상태를 올리고, 반대로 계정에 남은 값(편지 읽음·수령·삭제 등)을
   pullUser() 로 받아와 기기를 바꿔도 이어지게 한다(v1.6.4).

   · SDK 는 로그인을 누를 때 처음 받는다(첫 화면을 느리게 하지 않는다).
   · 네트워크·SDK 로드 실패는 조용히 안내만 하고 게임은 그대로 돈다.
   ============================================================ */
var WebAuth = (function () {
  'use strict';

  var SDK = 'https://www.gstatic.com/firebasejs/12.5.0/';
  var CONFIG = {
    apiKey: 'AIzaSyAfPpsA-On5gfnmXVNV4korMd9yFhWBKIE',
    authDomain: 'choseong-quiz.firebaseapp.com',
    projectId: 'choseong-quiz',
    storageBucket: 'choseong-quiz.firebasestorage.app',
    messagingSenderId: '741927787357',
    appId: '1:741927787357:web:choseongquiz1'
  };

  var mods = null;
  var app = null, auth = null, db = null;
  var loading = null;
  var user = null;
  var lastError = '';

  function native() {
    return !!(window.AndroidBridge && typeof window.AndroidBridge.signInGoogle === 'function');
  }
  /** config/app 공개 읽기(Firestore)를 할 수 있는 환경인가 — 앱 WebView(https://appassets… 또는 원격 URL)도 포함 */
  function canRead() {
    return /^https?:/.test(String(location.protocol));
  }
  /** 웹 로그인을 쓸 수 있는 환경인가(http/https 이고 네이티브 브리지가 없음) */
  function available() {
    if (native()) return false;
    return canRead();
  }

  function load() {
    if (mods) return Promise.resolve(mods);
    if (loading) return loading;
    loading = Promise.all([
      import(SDK + 'firebase-app.js'),
      import(SDK + 'firebase-auth.js'),
      import(SDK + 'firebase-firestore.js')
    ]).then(function (list) {
      var appMod = list[0], authMod = list[1], dbMod = list[2];
      app = appMod.getApps().length ? appMod.getApp() : appMod.initializeApp(CONFIG);
      auth = authMod.getAuth(app);
      db = dbMod.getFirestore(app);
      mods = { app: appMod, auth: authMod, db: dbMod };
      /* 이미 로그인돼 있었으면 조용히 이어 받는다 */
      authMod.onAuthStateChanged(auth, function (u) {
        user = u ? { uid: u.uid, email: u.email || '', nick: u.displayName || '', photo: u.photoURL || '' } : null;
        if (user && window.Auth && Auth.applyUser) Auth.applyUser(user);
        /* v1.6.4 — 웹에서도 계정에 남은 편지 수령·삭제 상태를 받아 온다(전에는 올리기만 했다) */
        if (user) pullUser();
      });
      return mods;
    }).catch(function (e) {
      loading = null;
      lastError = String((e && e.message) || e || 'sdk');
      throw e;
    });
    return loading;
  }

  /** 로그인 — 팝업 우선, 막히면 리다이렉트 */
  function signIn() {
    if (!available()) {
      UI.toast('이 환경에서는 구글 로그인을 쓸 수 없어요');
      return false;
    }
    UI.toast('구글 로그인을 여는 중이에요');
    load().then(function (m) {
      var provider = new m.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      return m.auth.signInWithPopup(auth, provider);
    }).then(function (res) {
      var u = res && res.user;
      if (!u) throw new Error('no_user');
      user = { uid: u.uid, email: u.email || '', nick: u.displayName || '', photo: u.photoURL || '' };
      if (window.Auth && Auth.applyUser) Auth.applyUser(user);
      UI.toast((user.nick || '이용자') + '님, 환영해요');
      if (window.App) App.go('home', { replace: true });
      pushUser(true);
      pullUser();
    }).catch(function (e) {
      var code = String((e && e.code) || '');
      lastError = code || String((e && e.message) || e);
      if (/popup-blocked|popup-closed-by-user|cancelled-popup-request|operation-not-supported/.test(code)) {
        /* 팝업이 막히면 리다이렉트로 한 번 더 */
        if (!/closed-by-user|cancelled/.test(code)) {
          load().then(function (m) {
            return m.auth.signInWithRedirect(auth, new m.auth.GoogleAuthProvider());
          }).catch(function (e2) {
            lastError = String((e2 && e2.code) || (e2 && e2.message) || e2);
            UI.toast('로그인을 열 수 없어요. 잠시 뒤 다시 시도해 주세요');
          });
          return;
        }
        UI.toast('로그인을 취소했어요');
        return;
      }
      UI.toast('로그인에 실패했어요. 잠시 뒤 다시 시도해 주세요');
    });
    return true;
  }

  function signOut() {
    if (!mods) return false;
    mods.auth.signOut(auth).catch(function () {});
    user = null;
    return true;
  }

  function current() { return user; }

  /** users/{uid} 쓰기 — 이메일을 함께 남긴다(어드민이 이메일로 찾고 보낼 수 있게)
      v1.6.3 — firestore.rules users 는 `request.resource.data.uid == uid` 를 요구하므로 uid 를 지우지 않는다.
      (지우면 문서 쓰기 전체가 권한 거부되고, 그 오류를 조용히 삼켜 로그인 동기화가 안 되고 있었다) */
  function pushUser(payload) {
    if (!mods || !user) return Promise.resolve(false);
    var data = Object.assign({}, payload || {}, { uid: user.uid, email: user.email || '', updatedAt: Date.now() });
    var ref = mods.db.doc(db, 'users', user.uid);
    return mods.db.setDoc(ref, data, { merge: true })
      .then(function () { return true; })
      .catch(function () {
        /* v1.8.7 — Firestore 규칙이 아직 새 필드(shopOffer·results)를 모르면 문서 쓰기 전체가
           거부되어 진행도까지 못 올라간다. 기본 필드만으로 한 번 더 시도해 핵심 동기화를 지킨다. */
        var core = Object.assign({}, data);
        delete core.shopOffer; delete core.results; delete core.letters;
        return mods.db.setDoc(ref, core, { merge: true })
          .then(function () { return true; }).catch(function () { return false; });
      });
  }

  /** 로그인 사용자의 users/{uid} 를 읽어 앱 상태에 반영 */
  function pullUser(cb) {
    if (!mods || !user) { if (cb) cb(null); return; }
    mods.db.getDoc(mods.db.doc(db, 'users', user.uid)).then(function (snap) {
      var d = snap.exists() ? snap.data() : null;
      /* v1.6.4 — 문서가 아직 없어도 빈 상태로 한 번 알린다. 그래야 이 기기의 편지 수령 기록을
         올릴 준비(Sync 가 클라우드 값을 받은 상태)가 되고, 다음 동기화부터 계정에 남는다. */
      if (window.ChoseongNative && window.ChoseongNative.onUserState) {
        window.ChoseongNative.onUserState(JSON.stringify(d || {}));
      }
      if (cb) cb(d);
    }).catch(function () { if (cb) cb(null); });
  }

  /** 편지함 새로 고침 — 공개 설정 문서(config/app)의 letters 를 다시 읽는다 */
  /* #5535 — 편지(config/app.letters) 읽기는 로그인 여부·네이티브 브리지와 무관하게 항상 동작해야 한다.
     안드로이드 WebView 도 https 출처라 여기서 바로 Firestore 공개 문서를 읽는다. */
  function refreshLetters(cb) {
    if (!canRead()) { if (cb) cb(null); return false; }
    load().then(function (m) {
      return m.db.getDoc(m.db.doc(db, 'config', 'app'));
    }).then(function (snap) {
      var cfg = snap.exists() ? snap.data() : null;
      if (cfg && window.Remote && Remote.applyConfig) {
        Remote.applyConfig(cfg);
        if (window.App) App.render();
      }
      if (cb) cb(cfg);
    }).catch(function () { if (cb) cb(null); });
    return true;
  }

  function status() {
    return { available: available(), native: native(), signedIn: !!user, uid: user ? user.uid : '', email: user ? user.email : '', error: lastError, loaded: !!mods };
  }

  /* ---------- v1.7.6 — 실시간 동시 접속(presence) 하트비트 ----------
     앱이 열려 있는 동안 2분마다 presence/{sessionId} 에 { lastSeen(서버 시각), ver, platform } 만 갱신한다.
     관리자만 읽고(규칙 isReader), 어드민은 최근 3분 이내 lastSeen 만 '현재 동시 접속'으로 센다.
     페이지를 닫을 때(pagehide/beforeunload) 문서를 지우려고 시도하고, 실패해도 3분 뒤 자동으로 빠진다. */
  var PRESENCE_INTERVAL = 120000;
  var PRESENCE_KEY = 'choseong.presence.sid';
  var presence = { sid: '', started: false, timer: null, last: 0, day: '', bound: false };

  function presenceSid() {
    if (presence.sid) return presence.sid;
    var sid = '';
    try { sid = sessionStorage.getItem(PRESENCE_KEY) || ''; } catch (e) {}
    if (!sid) {
      sid = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
      try { sessionStorage.setItem(PRESENCE_KEY, sid); } catch (e) {}
    }
    presence.sid = sid;
    return sid;
  }
  function presencePlatform() {
    return (window.AndroidBridge && typeof window.AndroidBridge.appVersion === 'function') ? 'android' : 'web';
  }
  function presenceVer() {
    return String(window.APP_VERSION_TAG || (window.Screens && window.Screens.APP_VERSION) || window.APP_VERSION || '0');
  }
  function presencePayload(m) {
    return { lastSeen: m.db.serverTimestamp(), ver: presenceVer(), platform: presencePlatform() };
  }
  /** 지금 바로 하트비트 1회(숨김 탭이면 force 없이는 건너뜀) */
  function presenceBeat(force) {
    if (!mods || !db) return Promise.resolve(false);
    if (!force && typeof document !== 'undefined' && document.hidden) return Promise.resolve(false);
    if (!presence.sid) presenceSid();
    presence.last = Date.now();
    return mods.db.setDoc(mods.db.doc(db, 'presence', presence.sid), presencePayload(mods), { merge: true })
      .then(function () { return true; }).catch(function () { return false; });
  }
  /** 로그인 사용자가 날짜를 넘겨 앱을 열어 두었을 때도 users/{uid}.lastSeen 을 오늘로 갱신 */
  function presenceSyncUserDay() {
    try {
      var today = (window.UI && UI.date && UI.date.today) ? UI.date.today() : new Date().toISOString().slice(0, 10);
      var id = (window.Store && Store.identity) ? Store.identity() : null;
      if (!id || !id.uid) { presence.day = ''; return false; }
      if (presence.day === today) return false;
      presence.day = today;
      if (window.Sync && Sync.pushUser) Sync.pushUser(true);
      return true;
    } catch (e) { return false; }
  }
  /** 앱이 열린 뒤 한 번만 호출 — 2분 간격 하트비트 시작 */
  function startPresence() {
    if (!canRead() || presence.started) return presence.started;
    presence.started = true;
    load().then(function (m) {
      presenceSid();
      presenceBeat(true);
      presenceSyncUserDay();
      presence.timer = setInterval(function () {
        if (document.hidden) return;
        presenceBeat();
        presenceSyncUserDay();
      }, PRESENCE_INTERVAL);
      if (!presence.bound && typeof document !== 'undefined') {
        presence.bound = true;
        document.addEventListener('visibilitychange', function () {
          if (!document.hidden && Date.now() - presence.last > 60000) { presenceBeat(true); presenceSyncUserDay(); }
        });
        var bye = function () {
          try { if (presence.sid && db) m.db.deleteDoc(m.db.doc(db, 'presence', presence.sid)).catch(function () {}); } catch (e) {}
        };
        window.addEventListener('pagehide', bye);
        window.addEventListener('beforeunload', bye);
      }
    }).catch(function () { presence.started = false; });
    return true;
  }
  function stopPresence() {
    if (presence.timer) clearInterval(presence.timer);
    presence.timer = null;
    presence.started = false;
  }

  /** v1.7.6 — 누적 설치(첫 실행): APK 재빌드 없이도 기록되도록 웹 SDK로 stats_daily.first_install 을 1 증가 */
  function trackFirstInstall() {
    if (!canRead()) return false;
    load().then(function (m) {
      var day = (window.UI && UI.date && UI.date.today) ? UI.date.today() : new Date().toISOString().slice(0, 10);
      return m.db.setDoc(m.db.doc(db, 'stats_daily', day),
        { date: day, first_install: m.db.increment(1) }, { merge: true });
    }).catch(function () {});
    return true;
  }

  return {
    available: available,
    signIn: signIn,
    signOut: signOut,
    current: current,
    pushUser: pushUser,
    pullUser: pullUser,
    refreshLetters: refreshLetters,
    canRead: canRead,
    status: status,
    load: load,
    startPresence: startPresence,
    stopPresence: stopPresence,
    presenceBeat: presenceBeat,
    presenceSyncUserDay: presenceSyncUserDay,
    presenceSid: presenceSid,
    trackFirstInstall: trackFirstInstall,
    PRESENCE_INTERVAL: PRESENCE_INTERVAL,
    CONFIG: CONFIG
  };
})();
