/* ============================================================
   remote.js — Firebase 원격 설정 (관리자 사이트 admin/ 과 1:1 계약)
   ------------------------------------------------------------
   네이티브 앱(MainActivity)이 페이지 로드 후
       window.ChoseongRemote.applyAll(payload)
   를 호출한다. payload 모양:

     {
       "config":   { "ads":{banner,interstitial,rewarded,interstitialInterval,
                            bannerUnitId,interstitialUnitId,rewardedUnitId},
                     "hints":{dailyRewardCount,rewardPerAd},
                     "notice":{on,title,body,version},
                     "version":{latestCode,minCode,storeUrl},   // 앱 versionCode(정수)와 비교
                     "maintenance":{enabled,message,until},
                     "flags":{directInput,bigText,infiniteVariation,
                              abTest:{on,everyA,everyB}} },
       "schedule": { "2026-12-15": ["HIS-0001", ...] },
       "questions":[ {id, category, answerMode, ...}, ... ]
     }

   네트워크가 없으면 아무 일도 일어나지 않고 번들 문항/기본값으로 동작한다.
   ============================================================ */
var Remote = (function () {
  'use strict';

  var state = {
    loaded: false,
    ads: {
      /* v1.7.8 #8513 — 강제 전면 광고 완전 제거(배너·보상형 유지). 간격 0 = 노출 없음 */
      banner: true, interstitial: false, rewarded: true, interstitialInterval: 0,
      bannerUnitId: '', interstitialUnitId: '', rewardedUnitId: ''
    },
    hints: { dailyRewardCount: 5, rewardPerAd: 1 },
    notice: { on: false, title: '', body: '', version: '' },
    pvp: {
      busyTitle: '현재 접속자가 많아 온라인 대결이 잠시 대기 중이에요',
      busyBody: '혼자 푸는 스테이지·오늘의 12문제는 바로 이용하실 수 있어요',
      waitMs: 5000, aiSpeed: 1, aiAccuracy: 55, levelRange: 2
    },
    shop: [],
    /* v1.8.2 — 강제/선택 업데이트는 앱 versionCode(정수)로 판단한다 */
    version: { latestCode: 0, minCode: 0, storeUrl: '' },
    maintenance: { enabled: false, message: '', until: '' },
    flags: { directInput: true, bigText: true, infiniteVariation: true, abTest: { on: false, everyA: 2, everyB: 4 } },
    letters: [],
    schedule: {}
  };

  var NOTICE_KEY = 'choseong.notice.seen';
  var HINT_KEY = 'choseong.hints.ad';
  var AB_KEY = 'choseong.ab.bucket';
  var STAT_KEY = 'choseong.stats.local';

  function bool(v, d) { return (v === undefined || v === null) ? d : (v === true || v === 'true' || v === 1); }
  function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
  function str(v, d) { return (v === undefined || v === null) ? d : String(v); }

  /* ---------- 설정 반영 ---------- */
  function applyConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    var ads = cfg.ads || {};
    state.ads.banner = bool(ads.banner, state.ads.banner);
    state.ads.rewarded = bool(ads.rewarded, state.ads.rewarded);
    /* v1.7.8 #8513 — 강제 전면 광고 완전 OFF.
       예전 Firestore 기본값(interstitial:true · interstitialInterval:5, 4, 2 등)이
       저장된 채로 남아 있어도 항상 꺼진 값으로 읽는다(마이그레이션). */
    state.ads.interstitial = false;
    state.ads.interstitialInterval = 0;
    state.ads.bannerUnitId = str(ads.bannerUnitId, state.ads.bannerUnitId);
    state.ads.interstitialUnitId = str(ads.interstitialUnitId, state.ads.interstitialUnitId);
    state.ads.rewardedUnitId = str(ads.rewardedUnitId, state.ads.rewardedUnitId);

    var hints = cfg.hints || {};
    state.hints.dailyRewardCount = Math.max(0, num(hints.dailyRewardCount, state.hints.dailyRewardCount));
    state.hints.rewardPerAd = Math.max(1, num(hints.rewardPerAd, state.hints.rewardPerAd));

    if (cfg.notice) {
      var notice = cfg.notice;
      state.notice.on = bool(notice.on, false);
      state.notice.title = str(notice.title, '');
      state.notice.body = str(notice.body, '');
      state.notice.version = str(notice.version, '');
    }

    var pvp = cfg.pvp || {};
    if (pvp.busyTitle) state.pvp.busyTitle = str(pvp.busyTitle, state.pvp.busyTitle);
    if (pvp.busyBody) state.pvp.busyBody = str(pvp.busyBody, state.pvp.busyBody);
    state.pvp.waitMs = Math.max(1000, Math.min(30000, num(pvp.waitMs, state.pvp.waitMs)));
    state.pvp.aiSpeed = Math.max(0.2, Math.min(3, num(pvp.aiSpeed, state.pvp.aiSpeed)));
    state.pvp.aiAccuracy = Math.max(10, Math.min(95, num(pvp.aiAccuracy, state.pvp.aiAccuracy)));
    state.pvp.levelRange = Math.max(1, Math.min(10, num(pvp.levelRange, state.pvp.levelRange)));

    if (Array.isArray(cfg.shop)) state.shop = cfg.shop.slice(0, 30);

    if (cfg.version) {
      var ver = cfg.version;
      state.version.latestCode = codeOf(ver.latestCode);
      state.version.minCode = codeOf(ver.minCode);
      state.version.storeUrl = str(ver.storeUrl, '');
      /* v1.5.1 — 어드민 버전 통제에서 입력한 팝업 제목·내용 */
      state.version.title = str(ver.title || ver.verTitle, '');
      state.version.message = str(ver.message || ver.verMessage, '');
    }

    /* v1.5.1 — 어드민이 보낸 편지/선물 목록 */
    if (Array.isArray(cfg.letters)) state.letters = cfg.letters.slice(0, 200);

    if (cfg.maintenance) {
      var mt = cfg.maintenance;
      state.maintenance.enabled = bool(mt.enabled, false);
      state.maintenance.message = str(mt.message, '');
      state.maintenance.until = str(mt.until, '');
    }

    var fl = cfg.flags || {};
    state.flags.directInput = bool(fl.directInput, state.flags.directInput);
    state.flags.bigText = bool(fl.bigText, state.flags.bigText);
    state.flags.infiniteVariation = bool(fl.infiniteVariation, state.flags.infiniteVariation);
    var ab = fl.abTest || {};
    state.flags.abTest.on = bool(ab.on, state.flags.abTest.on);
    state.flags.abTest.everyA = Math.max(0, num(ab.everyA, state.flags.abTest.everyA));
    state.flags.abTest.everyB = Math.max(0, num(ab.everyB, state.flags.abTest.everyB));
    /* v1.7.8 #8513 — 전면 광고 A/B는 강제 전면 광고와 함께 폐지. 저장값은 호환용으로만 읽는다. */
    state.flags.abTest.on = false;

    state.loaded = true;
  }

  function applySchedule(map) {
    var out = {};
    if (map && typeof map === 'object') {
      Object.keys(map).forEach(function (k) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(k) && Array.isArray(map[k]) && map[k].length) out[k] = map[k].slice(0, 10);
      });
    }
    state.schedule = out;
  }

  function mergeQuestions(items) {
    if (!Array.isArray(items) || !items.length) return 0;
    if (!window.Store || !Store.mergeRemote) return 0;
    return Store.mergeRemote(items);
  }

  /* ---------- 조회 ---------- */
  function adsOn(kind) { return state.ads[kind] !== false; }
  function scheduleFor(dateKey) { return state.schedule[dateKey] || null; }
  function isLoaded() { return state.loaded; }
  function config() { return state; }
  function flagsOn(name) {
    if (!name) return true;
    return state.flags[name] !== false;
  }

  /* ---------- A/B 버킷 ---------- */
  function bucket() {
    var b = null;
    try { b = localStorage.getItem(AB_KEY); } catch (e) {}
    if (b !== 'A' && b !== 'B') {
      b = Math.random() < 0.5 ? 'A' : 'B';
      try { localStorage.setItem(AB_KEY, b); } catch (e) {}
    }
    return b;
  }
  /** 전면 광고 노출 간격 — v1.7.8 #8513 강제 전면 광고 제거로 항상 0(노출 안 함) */
  function interstitialInterval() { return 0; }
  function abInfo() {
    return { bucket: bucket(), on: !!state.flags.abTest.on, everyA: state.flags.abTest.everyA, everyB: state.flags.abTest.everyB, interval: interstitialInterval() };
  }

  /* ---------- 광고 단위 ID (비어 있으면 strings.xml 기본값) ---------- */
  function adUnit(kind) {
    var map = { banner: 'bannerUnitId', interstitial: 'interstitialUnitId', rewarded: 'rewardedUnitId' };
    var v = state.ads[map[kind]];
    return (v && /^ca-app-pub-/.test(v)) ? v : '';
  }

  /* ---------- 버전 ---------- */
  function parts(v) {
    return String(v || '').replace(/^v/i, '').split(/[.\-+]/).map(function (x) { return parseInt(x, 10) || 0; });
  }
  function cmpVersion(a, b) {
    var A = parts(a), B = parts(b);
    for (var i = 0; i < Math.max(A.length, B.length); i++) {
      var x = A[i] || 0, y = B[i] || 0;
      if (x !== y) return x < y ? -1 : 1;
    }
    return 0;
  }
  function appVersion() {
    try {
      if (window.AndroidBridge && window.AndroidBridge.appVersion) return String(window.AndroidBridge.appVersion());
    } catch (e) {}
    return (window.APP_VERSION || '1.4.3');
  }
  /* 버전코드 — 정수만 인정한다(문자열 '2'도 2). 그 밖의 값은 0(= 판단 안 함) */
  function codeOf(v) {
    var n = parseInt(v, 10);
    return isFinite(n) && n > 0 ? n : 0;
  }
  /** 설치된 앱의 versionCode. 앱이 아닌 웹이거나 예전 앱(브리지 없음)이면 0 → 업데이트 판단을 하지 않는다.
   *  window.__APP_VERSION_CODE 는 브라우저 테스트용 값이다. */
  function appVersionCode() {
    try {
      if (window.AndroidBridge && window.AndroidBridge.appVersionCode) return codeOf(window.AndroidBridge.appVersionCode());
    } catch (e) {}
    return codeOf(window.__APP_VERSION_CODE);
  }
  /** 'force' | 'soft' | 'none' */
  function updateStatus(code) {
    var cur = code || appVersionCode();
    if (maintenanceActive()) return 'none';   /* v1.6.3 — 없던 state.maintenanceActive 대신 실제 함수 */
    if (!cur) return 'none';
    if (state.version.minCode && cur < state.version.minCode) return 'force';
    if (state.version.latestCode && cur < state.version.latestCode) return 'soft';
    return 'none';
  }
  function storeUrl() {
    return state.version.storeUrl || 'https://jclabkorea.github.io/choseong-quiz/releases/';
  }

  /* ---------- 점검 모드 ---------- */
  function maintenanceActive(now) {
    if (!state.maintenance.enabled) return false;
    var until = state.maintenance.until;
    if (!until) return true;
    var t = now ? new Date(now) : new Date();
    var end = new Date(until);
    if (isNaN(end.getTime())) return true;
    /* 종료 시각이 지났으면 자동 해제 */
    return t.getTime() < end.getTime();
  }
  function maintenanceMessage() {
    return state.maintenance.message ||
      '지금은 서버 점검 중이에요.\n조금 뒤에 다시 열어 주세요.';
  }
  function maintenanceUntil() { return state.maintenance.until; }

  /* ---------- 광고 힌트 일일 한도 ---------- */
  function todayKey() { return (window.UI && UI.date) ? UI.date.today() : new Date().toISOString().slice(0, 10); }
  function readHint() {
    try {
      var raw = localStorage.getItem(HINT_KEY);
      var o = raw ? JSON.parse(raw) : null;
      if (o && o.date === todayKey()) return o;
    } catch (e) {}
    return { date: todayKey(), count: 0 };
  }
  function adHintsLeft() {
    var used = readHint().count;
    return Math.max(0, state.hints.dailyRewardCount - used);
  }
  function canRewardHint() { return state.ads.rewarded !== false && adHintsLeft() > 0; }
  function markRewardHint() {
    var o = readHint();
    o.count = (o.count || 0) + 1;
    try { localStorage.setItem(HINT_KEY, JSON.stringify(o)); } catch (e) {}
    return adHintsLeft();
  }

  /* ---------- 공지 팝업(회차별 1회) — notice.version 은 앱 버전이 아니라 ‘공지 회차 번호’다 ---------- */
  function noticeSeenKey() { return NOTICE_KEY + '.' + (state.notice.version || 'all'); }
  function showNoticeOnce(after) {
    if (!state.notice.on || !state.notice.title) { if (after) after(); return false; }
    var seen = null;
    try { seen = localStorage.getItem(noticeSeenKey()); } catch (e) {}
    if (seen) { if (after) after(); return false; }
    if (!window.UI) { if (after) after(); return false; }
    var body = String(state.notice.body || '').replace(/\n/g, '<br>');
    UI.sheet(
      '<div class="sh-t">' + UI.esc(state.notice.title) + '</div>' +
      '<div class="explain" style="margin-top:8px">' + body + '</div>' +
      (state.notice.version ? '<div class="cap" style="margin-top:8px">공지 ' + UI.esc(state.notice.version) + '회차</div>' : '') +
      '<div style="margin-top:16px"><button class="btn" data-act="notice:close">확인</button></div>',
      { onClose: function () { try { localStorage.setItem(noticeSeenKey(), '1'); } catch (e) {} if (after) after(); } }
    );
    return true;
  }

  /* ---------- PvP 혼잡 안내 문구 (관리자 config/app.pvp) ---------- */
  function pvpBusyTitle() { return state.pvp.busyTitle; }
  function pvpBusyBody() { return state.pvp.busyBody; }
  function pvpParams() {
    return {
      waitMs: state.pvp.waitMs, aiSpeed: state.pvp.aiSpeed,
      aiAccuracy: state.pvp.aiAccuracy, levelRange: state.pvp.levelRange
    };
  }
  function shopConfig() { return state.shop; }
  /** 어드민이 보낸 편지 목록(대상별 거르기는 Store 가 한다) */
  function letters() { return state.letters || []; }
  /** 버전 팝업 제목·내용 (비어 있으면 화면 기본 문구) */
  function versionText() {
    return { title: state.version.title || '', message: state.version.message || '' };
  }

  /* ---------- 경량 일일 통계 (stats_daily / stats_questions) ----------
     네이티브에서는 AndroidBridge.logStat → Firestore increment.
     웹 미리보기에서는 localStorage에만 쌓아 테스트에서 확인한다. */
  function stat(name, params) {
    var data = params || {};
    /* v1.7.6 — 누적 설치(첫 실행): 앱(이전 APK 포함)에서도 기록되도록 웹 SDK로 stats_daily.first_install 직접 증가.
       (웹 SDK를 쓸 수 없으면 아래 로컬/브리지 경로로 떨어진다) */
    if (name === 'first_install' && window.WebAuth && WebAuth.trackFirstInstall && WebAuth.trackFirstInstall()) return;
    var handled = false;
    if (window.UI && UI.bridge && UI.bridge.logStat) handled = UI.bridge.logStat(name, data) === true;
    if (handled) return;
    try {
      var raw = localStorage.getItem(STAT_KEY);
      var o = raw ? JSON.parse(raw) : { date: todayKey(), counts: {}, questions: {} };
      if (o.date !== todayKey()) o = { date: todayKey(), counts: {}, questions: {} };
      o.counts[name] = (o.counts[name] || 0) + 1;
      if (data.qid) {
        var qq = o.questions[data.qid] = o.questions[data.qid] || { shown: 0, correct: 0, wrong: 0, giveup: 0 };
        if (name === 'answer') {
          if (data.ok) qq.correct += 1; else if (data.how === 'giveup') qq.giveup += 1; else qq.wrong += 1;
        }
      }
      localStorage.setItem(STAT_KEY, JSON.stringify(o));
    } catch (e) {}
  }
  function localStats() {
    try { return JSON.parse(localStorage.getItem(STAT_KEY) || 'null'); } catch (e) { return null; }
  }

  /* ---------- 진입점 ---------- */
  function applyAll(payload) {
    if (typeof payload === 'string') {
      try { payload = JSON.parse(payload); } catch (e) { return; }
    }
    if (!payload || typeof payload !== 'object') return;
    applyConfig(payload.config);
    applySchedule(payload.schedule);
    mergeQuestions(payload.questions);
    if (window.App && App.render) App.render();
    if (window.App && App.onRemote) App.onRemote();
    else setTimeout(function () { showNoticeOnce(); }, 450);
  }

  return {
    get state() { return state; },
    applyAll: applyAll,
    applyConfig: applyConfig,
    applySchedule: applySchedule,
    mergeQuestions: mergeQuestions,
    adsOn: adsOn,
    interstitialInterval: interstitialInterval,
    abInfo: abInfo,
    bucket: bucket,
    adUnit: adUnit,
    scheduleFor: scheduleFor,
    isLoaded: isLoaded,
    config: config,
    flagsOn: flagsOn,
    maintenanceActive: maintenanceActive,
    maintenanceMessage: maintenanceMessage,
    maintenanceUntil: maintenanceUntil,
    appVersion: appVersion,
    appVersionCode: appVersionCode,
    cmpVersion: cmpVersion,
    updateStatus: updateStatus,
    storeUrl: storeUrl,
    adHintsLeft: adHintsLeft,
    canRewardHint: canRewardHint,
    markRewardHint: markRewardHint,
    showNoticeOnce: showNoticeOnce,
    pvpBusyTitle: pvpBusyTitle,
    pvpBusyBody: pvpBusyBody,
    pvpParams: pvpParams,
    shopConfig: shopConfig,
    letters: letters,
    versionText: versionText,
    stat: stat,
    localStats: localStats
  };
})();

window.ChoseongRemote = Remote;
