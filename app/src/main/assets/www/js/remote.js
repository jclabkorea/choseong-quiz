/* ============================================================
   remote.js — Firebase 원격 설정 (관리자 사이트 admin/ 과 1:1 계약)
   ------------------------------------------------------------
   네이티브 앱(MainActivity)이 페이지 로드 후
       window.ChoseongRemote.applyAll(payload)
   를 호출한다. payload 모양:

     {
       "config":   { "ads":{banner,interstitial,rewarded,interstitialInterval},
                     "hints":{dailyRewardCount,rewardPerAd},
                     "notice":{on,title,body,version},
                     "version":{latest,min,storeUrl} },
       "schedule": { "2026-12-15": ["HIS-0001", ...] },
       "questions":[ {id, category, answerMode, ...}, ... ]
     }

   네트워크가 없으면 아무 일도 일어나지 않고 번들 문항/기본값으로 동작한다.
   ============================================================ */
var Remote = (function () {
  'use strict';

  var state = {
    loaded: false,
    ads: { banner: true, interstitial: true, rewarded: true, interstitialInterval: 2 },
    hints: { dailyRewardCount: 5, rewardPerAd: 1 },
    notice: { on: false, title: '', body: '', version: '' },
    version: { latest: '', min: '', storeUrl: '' },
    schedule: {}
  };

  var NOTICE_KEY = 'choseong.notice.seen';
  var HINT_KEY = 'choseong.hints.ad';

  function bool(v, d) { return (v === undefined || v === null) ? d : (v === true || v === 'true' || v === 1); }
  function num(v, d) { var n = Number(v); return isFinite(n) ? n : d; }
  function str(v, d) { return (v === undefined || v === null) ? d : String(v); }

  /* ---------- 설정 반영 ---------- */
  function applyConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    var ads = cfg.ads || {};
    state.ads.banner = bool(ads.banner, state.ads.banner);
    state.ads.interstitial = bool(ads.interstitial, state.ads.interstitial);
    state.ads.rewarded = bool(ads.rewarded, state.ads.rewarded);
    state.ads.interstitialInterval = Math.max(0, num(ads.interstitialInterval, state.ads.interstitialInterval));

    var hints = cfg.hints || {};
    state.hints.dailyRewardCount = Math.max(0, num(hints.dailyRewardCount, state.hints.dailyRewardCount));
    state.hints.rewardPerAd = Math.max(1, num(hints.rewardPerAd, state.hints.rewardPerAd));

    var notice = cfg.notice || {};
    state.notice.on = bool(notice.on, false);
    state.notice.title = str(notice.title, '');
    state.notice.body = str(notice.body, '');
    state.notice.version = str(notice.version, '');

    var ver = cfg.version || {};
    state.version.latest = str(ver.latest, '');
    state.version.min = str(ver.min, '');
    state.version.storeUrl = str(ver.storeUrl, '');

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
  function interstitialInterval() { return state.ads.interstitialInterval; }
  function scheduleFor(dateKey) { return state.schedule[dateKey] || null; }
  function isLoaded() { return state.loaded; }
  function config() { return state; }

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

  /* ---------- 공지 팝업(버전별 1회) ---------- */
  function noticeSeenKey() { return NOTICE_KEY + '.' + (state.notice.version || 'all'); }
  function showNoticeOnce() {
    if (!state.notice.on || !state.notice.title) return false;
    var seen = null;
    try { seen = localStorage.getItem(noticeSeenKey()); } catch (e) {}
    if (seen) return false;
    if (!window.UI) return false;
    var body = String(state.notice.body || '').replace(/\n/g, '<br>');
    UI.sheet(
      '<div class="sh-t">' + UI.esc(state.notice.title) + '</div>' +
      '<div class="explain" style="margin-top:8px">' + body + '</div>' +
      (state.notice.version ? '<div class="cap" style="margin-top:8px">적용 버전 v' + UI.esc(state.notice.version) + '</div>' : '') +
      '<div style="margin-top:16px"><button class="btn" data-act="notice:close">확인</button></div>',
      { onClose: function () { try { localStorage.setItem(noticeSeenKey(), '1'); } catch (e) {} } }
    );
    return true;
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
    if (window.App && App.render && App.screen) App.render();
    setTimeout(showNoticeOnce, 450);
  }

  return {
    get state() { return state; },
    applyAll: applyAll,
    applyConfig: applyConfig,
    applySchedule: applySchedule,
    mergeQuestions: mergeQuestions,
    adsOn: adsOn,
    interstitialInterval: interstitialInterval,
    scheduleFor: scheduleFor,
    isLoaded: isLoaded,
    config: config,
    adHintsLeft: adHintsLeft,
    canRewardHint: canRewardHint,
    markRewardHint: markRewardHint,
    showNoticeOnce: showNoticeOnce
  };
})();

window.ChoseongRemote = Remote;
