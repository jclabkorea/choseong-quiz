/* ============================================================
   ui.js — 아이콘·토스트·시트·네이티브 브리지·날짜 도우미
   ============================================================ */
var UI = (function () {
  'use strict';

  /* ---------- 아이콘 (1.6~2px 선, 24 그리드) ---------- */
  var P = {
    back: '<path d="M14.5 5.5 8 12l6.5 6.5"/>',
    close: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
    chev: '<path d="M9 5.5 16 12l-7 6.5"/>',
    arrow: '<path d="M4.6 12h13.2M12.4 6.4 18 12l-5.6 5.6"/>',
    clock: '<circle cx="12" cy="12" r="8.4"/><path d="M12 7.4V12l3.2 2"/>',
    grid: '<rect x="3.6" y="3.6" width="7" height="7" rx="2.2"/><rect x="13.4" y="3.6" width="7" height="7" rx="2.2"/><rect x="3.6" y="13.4" width="7" height="7" rx="2.2"/><rect x="13.4" y="13.4" width="7" height="7" rx="2.2"/>',
    note: '<path d="M6 3.6h8.4L19 8.2V20.4H6z"/><path d="M14 3.7v4.8h4.8"/><path d="M9 12.6h7M9 16.2h4.4"/>',
    medal: '<circle cx="12" cy="12" r="8.2"/><circle cx="12" cy="12" r="3.6"/>',
    sliders: '<path d="M4 7h8M16.5 7H20M4 12h3.5M11 12h9M4 17h9.5M18 17h2"/><circle cx="14.2" cy="7" r="2.2"/><circle cx="9.2" cy="12" r="2.2"/><circle cx="15.8" cy="17" r="2.2"/>',
    home: '<path d="M4 11.2 12 4.4l8 6.8V20a1 1 0 0 1-1 1h-4.7v-5.9H9.7V21H5a1 1 0 0 1-1-1z" fill="currentColor" stroke="none"/>',
    homeL: '<path d="M4 11.2 12 4.4l8 6.8V20a1 1 0 0 1-1 1h-4.7v-5.9H9.7V21H5a1 1 0 0 1-1-1z"/>',
    chart: '<path d="M5 20.2v-8.4M12 20.2V4.4M19 20.2v-5.4"/>',
    fire: '<path d="M12 3.2c3.2 3.7 5.1 6.1 5.1 9.1a5.1 5.1 0 1 1-10.2 0c0-1.7.6-3.1 1.8-4.6.3 1.5 1 2.3 2.1 2.7-.3-2.5.5-5.1 1.2-7.2z"/>',
    check: '<path d="M5 12.6l4.4 4.4L19 6.6"/>',
    share: '<path d="M12 15.6V4.4M7.6 8.6 12 4.2l4.4 4.4"/><path d="M5.4 13.4v5.2a1.2 1.2 0 0 0 1.2 1.2h10.8a1.2 1.2 0 0 0 1.2-1.2v-5.2"/>',
    lock: '<rect x="5.2" y="10.4" width="13.6" height="9.4" rx="2.4"/><path d="M8.4 10.4V8a3.6 3.6 0 0 1 7.2 0v2.4"/>',
    bulb: '<path d="M9.2 17.6h5.6M10 20.2h4"/><path d="M12 3.6a5.6 5.6 0 0 0-3.3 10.1c.5.4.8 1 .8 1.6v.5h5v-.5c0-.6.3-1.2.8-1.6A5.6 5.6 0 0 0 12 3.6z"/>',
    keyboard: '<rect x="2.8" y="6.6" width="18.4" height="10.8" rx="2.4"/><path d="M6.4 10h.02M9.6 10h.02M12.8 10h.02M16 10h.02M8 13.8h8"/>',
    eraser: '<path d="M8.4 19.2H19M4.8 14.4l5-5a2 2 0 0 1 2.8 0l4.4 4.4a2 2 0 0 1 0 2.8l-3 3H8.6l-3.8-3.8a2 2 0 0 1 0-2.8z"/>',
    speaker: '<path d="M4.6 9.6h3l4.2-3.4v11.6l-4.2-3.4h-3z"/><path d="M15.6 9.2a4 4 0 0 1 0 5.6"/>',
    mail: '<rect x="3.4" y="5.4" width="17.2" height="13.2" rx="2.4"/><path d="M4 7l8 5.6L20 7"/>',
    shield: '<path d="M12 3.6 5 6.2v5.6c0 4.2 2.9 7.4 7 8.6 4.1-1.2 7-4.4 7-8.6V6.2z"/>',
    info: '<circle cx="12" cy="12" r="8.4"/><path d="M12 11v5.4M12 7.8h.02"/>',
    trash: '<path d="M5.4 7.2h13.2M9.4 7.2V5.4h5.2v1.8M6.8 7.2l.9 12h8.6l.9-12"/>',
    refresh: '<path d="M19 12a7 7 0 1 1-2.1-5"/><path d="M19.4 4.6v4.2h-4.2"/>',
    sparkle: '<path d="M12 3.8l1.9 5.1 5.1 1.9-5.1 1.9L12 17.8l-1.9-5.1L5 10.8l5.1-1.9z"/>',
    swords: '<path d="M4.6 4.6 12 12M19.4 4.6 12 12"/><path d="M6.4 15.4 4.4 19.6l4.2-2M17.6 15.4l2 4.2-4.2-2"/>',
    crown: '<path d="M3.8 17.6 2.9 8.2l4.8 3.1L12 5.2l4.3 6.1 4.8-3.1-.9 9.4z" fill="currentColor" stroke="none"/><path d="M5.2 20.4h13.6"/>',
    gift: '<rect x="3.6" y="8.6" width="16.8" height="4" rx="1.4"/><path d="M5.2 12.6v7.4h13.6v-7.4M12 8.6v11.4"/><path d="M12 8.4c-1.2-3-5.4-2.6-4.4.2.6 1.6 4.4.2 4.4.2zM12 8.4c1.2-3 5.4-2.6 4.4.2-.6 1.6-4.4.2-4.4.2z"/>',
    coin: '<circle cx="12" cy="12" r="8"/><path d="M14.2 9.2c-.6-.8-3.6-1-3.6.8 0 1.8 3.6.8 3.6 2.6 0 1.8-3.2 1.6-3.9.8"/>',
    cal: '<rect x="3.6" y="5.6" width="16.8" height="14.8" rx="2.4"/><path d="M8 3.6v4M16 3.6v4M3.8 10.4h16.4"/>',
    ticket: '<path d="M4 8.4h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4z"/><path d="M13.4 9.4v8.2"/>',
    bag: '<path d="M5 8.4h14l-1.2 11.2H6.2z"/><path d="M9 8.4V6.8a3 3 0 0 1 6 0v1.6"/>',
    key: '<circle cx="7.6" cy="12" r="3.6"/><path d="M11.2 12h9.4M17 12v3.2M19.6 12v2.2"/>',
    copy: '<rect x="8.4" y="8.4" width="11.2" height="11.2" rx="2"/><path d="M15.6 8.2V6.4a2 2 0 0 0-2-2H6.4a2 2 0 0 0-2 2v7.2a2 2 0 0 0 2 2h1.8"/>',
    pencil: '<path d="M4.6 19.4l4.2-1 9.4-9.4-3.2-3.2-9.4 9.4z"/><path d="M13.6 7.2l3.2 3.2"/>',
    user: '<circle cx="12" cy="8.6" r="3.8"/><path d="M4.8 20.4c0-3.6 3.2-5.6 7.2-5.6s7.2 2 7.2 5.6"/>',
    xp: '<path d="M12 3.6 14.6 9l5.9.8-4.3 4.1 1 5.9-5.2-2.8-5.2 2.8 1-5.9L3.5 9.8 9.4 9z"/>',
    /* 불꽃(연속 출석) — 채움형 */
    flame: '<path d="M12 2.6c3.5 4 5.5 6.6 5.5 9.8a5.5 5.5 0 1 1-11 0c0-1.9.7-3.4 2-5.1.3 1.7 1.1 2.5 2.3 3-.3-2.8.5-5.6 1.2-7.7z" fill="currentColor" stroke="none"/>'
  };

  /* ---------- ㅊ·ㅅ 캐릭터 (인라인 SVG) ---------- */
  var MASCOT = {
    ch:    { body: '#FFC800', belly: '#FFDE4D', ring: '#F0B400', txt: '#C58F00', mouth: '#D18A00', letter: 'ㅊ' },
    si:    { body: '#1CB0F6', belly: '#55C7FF', ring: '#22A7E8', txt: '#0C86C4', mouth: '#0A79B4', letter: 'ㅅ' },
    green: { body: '#58CC02', belly: '#7EDB37', ring: '#4CA800', txt: '#4CA800', mouth: '#3C8C00', letter: 'ㅅ' },
    red:   { body: '#FF6B6B', belly: '#FFA3A3', ring: '#E23B3B', txt: '#C0392B', mouth: '#C0392B', letter: 'ㅊ', sad: true }
  };
  function mascot(kind, size, cls) {
    var c = MASCOT[kind] || MASCOT.ch;
    var s = size || 60;
    var h = Math.round(s * 58 / 60);
    var mouth = c.sad
      ? '<path d="M26.4 33.4c1.5-2.2 2.6-3 3.6-3s2.1.8 3.6 3" fill="none" stroke="' + c.mouth + '" stroke-width="2.1" stroke-linecap="round"/>'
      : (c.letter === 'ㅅ'
        ? '<path d="M26.4 29.6c1.5 2.2 2.6 3 3.6 3s2.1-.8 3.6-3" fill="none" stroke="' + c.mouth + '" stroke-width="2.1" stroke-linecap="round"/>'
        : '<path d="M26.4 29.6c1.5 2.2 2.6 3 3.6 3s2.1-.8 3.6-3" fill="none" stroke="' + c.mouth + '" stroke-width="2.1" stroke-linecap="round"/>');
    return '<svg class="mascot ' + (cls || '') + '" width="' + s + '" height="' + h + '" viewBox="0 0 60 58" aria-hidden="true">' +
      '<ellipse cx="30" cy="54.4" rx="16" ry="3.2" fill="rgba(0,0,0,.10)"/>' +
      '<path d="M6 27C6 14.3 16.7 4.5 30 4.5S54 14.3 54 27s-10.7 22.5-24 22.5S6 39.7 6 27z" fill="' + c.body + '"/>' +
      '<path d="M13 33c0 7.6 7.6 13 17 13s17-5.4 17-13c0-1.6-1.3-2.5-2.9-2.5H15.9c-1.6 0-2.9.9-2.9 2.5z" fill="' + c.belly + '"/>' +
      '<ellipse cx="22" cy="22" rx="7.2" ry="7.6" fill="#fff"/><ellipse cx="38" cy="22" rx="7.2" ry="7.6" fill="#fff"/>' +
      '<ellipse cx="23" cy="23" rx="3.3" ry="3.8" fill="#3C3C3C"/><ellipse cx="39" cy="23" rx="3.3" ry="3.8" fill="#3C3C3C"/>' +
      '<circle cx="24.3" cy="21.3" r="1.15" fill="#fff"/><circle cx="40.3" cy="21.3" r="1.15" fill="#fff"/>' +
      mouth +
      '<ellipse cx="12.6" cy="30" rx="4.2" ry="2.8" fill="#FF9E9E" opacity=".5"/>' +
      '<ellipse cx="47.4" cy="30" rx="4.2" ry="2.8" fill="#FF9E9E" opacity=".45"/>' +
      '<circle cx="30" cy="44.5" r="8.6" fill="#fff" stroke="' + c.ring + '" stroke-width="1.6"/>' +
      '<text x="30" y="48.9" text-anchor="middle" font-family="Pretendard,sans-serif" font-weight="800" font-size="11.6" fill="' + c.txt + '">' + c.letter + '</text>' +
      '</svg>';
  }

  function icon(name, size, w) {
    var d = P[name] || '';
    return '<svg width="' + (size || 18) + '" height="' + (size || 18) + '" viewBox="0 0 24 24" fill="none" ' +
      'stroke="currentColor" stroke-width="' + (w || 2) + '" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      d + '</svg>';
  }

  /* ---------- 날짜 ---------- */
  function pad(n) { return n < 10 ? '0' + n : '' + n; }
  function keyOf(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function parseKey(k) { var p = String(k).split('-'); return new Date(+p[0], +p[1] - 1, +p[2]); }
  function todayKey() { return keyOf(new Date()); }
  function addDays(d, n) { var x = new Date(d.getTime()); x.setDate(x.getDate() + n); return x; }
  var WD = ['일', '월', '화', '수', '목', '금', '토'];
  function weekday(k) { return WD[parseKey(k).getDay()]; }
  function labelDate(k) {
    var d = parseKey(k);
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' + WD[d.getDay()] + '요일';
  }
  function shortDate(k) {
    var d = parseKey(k);
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }
  function daysBetween(a, b) { return Math.round((parseKey(b) - parseKey(a)) / 86400000); }

  /* ---------- 토스트 ---------- */
  var toastTimer = null;
  function toast(msg, ms) {
    var box = document.getElementById('toasts');
    if (!box) return;
    box.innerHTML = '<div class="toast">' + esc(msg) + '</div>';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { box.innerHTML = ''; }, ms || 1900);
  }

  /* ---------- 시트 ---------- */
  var sheetState = { onClose: null };
  function sheet(html, opts) {
    opts = opts || {};
    var layer = document.getElementById('layer');
    layer.classList.toggle('plain', !!opts.plain);
    layer.innerHTML = '<div class="scrim" data-act="sheet:close"></div><div class="sheet" role="dialog" aria-modal="true">' +
      '<div class="grab"></div>' + html + '</div>';
    sheetState.onClose = opts.onClose || null;
    void layer.offsetHeight;      // 트랜지션 시작점 강제
    layer.classList.add('on');
    var first = layer.querySelector('[data-focus]');
    if (first) { try { first.focus({ preventScroll: true }); } catch (e) {} }
  }
  function closeSheet(silent) {
    var layer = document.getElementById('layer');
    if (!layer || !layer.classList.contains('on')) return false;
    layer.classList.remove('on');
    var cb = sheetState.onClose; sheetState.onClose = null;
    setTimeout(function () { if (!layer.classList.contains('on')) { layer.innerHTML = ''; layer.classList.remove('plain'); } }, 220);
    if (!silent && cb) cb();
    return true;
  }
  function sheetOpen() {
    var layer = document.getElementById('layer');
    return !!(layer && layer.classList.contains('on'));
  }

  /* ---------- 네이티브 브리지 ---------- */
  var bridge = {
    native: !!(window.AndroidBridge && window.AndroidBridge.showBanner),
    showBanner: function (v) {
      if (bridge.native) { try { window.AndroidBridge.showBanner(!!v); } catch (e) {} }
    },
    vibrate: function (ms) {
      if (!Store.state.settings.vibrate) return;
      if (bridge.native) { try { window.AndroidBridge.vibrate(ms || 20); return; } catch (e) {} }
      if (navigator.vibrate) { try { navigator.vibrate(ms || 20); } catch (e) {} }
    },
    share: function (text, onDone) {
      if (bridge.native) {
        try { window.AndroidBridge.shareText(text); if (onDone) onDone(true); return; } catch (e) {}
      }
      if (navigator.share) {
        navigator.share({ text: text }).then(function () { if (onDone) onDone(true); })
          .catch(function () { if (onDone) onDone(false); });
        return;
      }
      if (onDone) onDone(false);
    },
    openExternal: function (url) {
      if (bridge.native) { try { window.AndroidBridge.openExternal(url); return; } catch (e) {} }
      window.open(url, '_blank', 'noopener');
    },
    /* Firebase Analytics 이벤트 — 앱에서만 전송하고 웹 미리보기에서는 조용히 넘어간다 */
    logEvent: function (name, params) {
      if (!bridge.native || !window.AndroidBridge.logEvent) return;
      try { window.AndroidBridge.logEvent(String(name), JSON.stringify(params || {})); } catch (e) {}
    },
    /* 경량 일일 통계 — 앱에서는 Firestore increment, 웹에서는 false를 돌려 Remote가 localStorage에 쌓게 한다 */
    logStat: function (name, params) {
      if (bridge.native && window.AndroidBridge.logStat) {
        try { window.AndroidBridge.logStat(String(name), JSON.stringify(params || {})); return true; } catch (e) {}
      }
      return false;
    },
    /* 문제 오류 제보 → Firestore reports (앱) */
    submitReport: function (data, done) {
      if (bridge.native && window.AndroidBridge.submitReport) {
        window.__onReportDone = done || null;
        try { window.AndroidBridge.submitReport(JSON.stringify(data || {})); return; } catch (e) {}
      }
      if (done) done(false, '앱에서만 전송할 수 있어요');
    },
    /* Android 13+ 알림 권한 요청 */
    requestNotify: function () {
      if (bridge.native && window.AndroidBridge.requestNotificationPermission) {
        try { window.AndroidBridge.requestNotificationPermission(); } catch (e) {}
      }
    },
    notifyEnabled: function () {
      if (bridge.native && window.AndroidBridge.notificationEnabled) {
        try { return !!window.AndroidBridge.notificationEnabled(); } catch (e) {}
      }
      return false;
    },
    /* FCM 토픽 구독 on/off (all_users, daily_quiz) */
    setTopics: function (enabled) {
      if (bridge.native && window.AndroidBridge.setNotificationTopics) {
        try { window.AndroidBridge.setNotificationTopics(!!enabled); } catch (e) {}
      }
    },
    /* 전면 광고: 닫히면 done() */
    interstitial: function (done) {
      /* v1.7.3 #7951 — 강제 광고 제거 패스·올인원 스킵 패스면 띄우지 않는다 */
      if (window.Store && (Store.state.removeAds || Store.state.skipAllAds)) { if (done) done(); return; }
      if (window.Analytics) Analytics.event('ad_watch', { type: 'interstitial', format: 'interstitial' });
      if (bridge.native) {
        window.__onInterstitialClosed = function () { window.__onInterstitialClosed = null; if (done) done(); };
        try { window.AndroidBridge.showInterstitial(); } catch (e) { if (done) done(); }
        return;
      }
      if (done) done();
    },
    /* 보상형 광고: 보상을 받았으면 done(true) */
    rewarded: function (type, done) {
      var AD_LIMIT_MSG = '오늘의 무료 광고 50회를 모두 사용했어요 · 내일 다시 이용할 수 있어요';
      /* v1.7.3 #7991 — 하루 보상형 광고 + 무료 스킵 합산 50회 상한 */
      if (window.Store && Store.adDailyState) {
        var dd = Store.adDailyState();
        if (dd.reached) {
          /* 핸들러가 자기 안내 토스트를 건 뒤에 상한 안내가 남도록 한 박자 뒤에 */
          setTimeout(function () { if (window.UI && UI.toast) UI.toast(AD_LIMIT_MSG, 2800); }, 0);
          if (done) done(false);
          return;
        }
        /* v1.7.3 #7980 — 올인원 광고 스킵 패스: 잔여 10회 안이면 광고 없이 즉시 보상 */
        if (Store.state.skipAllAds && Store.adSkipState) {
          var sk = Store.adSkipState();
          if (sk.canSkip) {
            Store.adSkipUse();
            Store.adDailyUse();
            if (window.Analytics) Analytics.event('ad_watch', { type: String(type || ''), format: 'rewarded', skipped: 1 });
            if (done) done(true);
            return;
          }
          /* 쿨다운 중에는 일반 보상형 광고를 그대로 시청할 수 있다 */
        }
      }
      if (window.Analytics) Analytics.event('ad_watch', { type: String(type || ''), format: 'rewarded' });
      var settled = false;
      function once(v) { if (settled) return; settled = true; done(v); }
      function granted() {
        if (window.Store && Store.adDailyUse) Store.adDailyUse();
        once(true);
      }
      if (bridge.native) {
        window.__onRewarded = function () { window.__onRewarded = null; granted(); };
        window.__onAdClosed = function (kind) {
          window.__onAdClosed = null;
          if (kind === 'rewarded') once(false);
        };
        try { window.AndroidBridge.showRewarded(type); } catch (e) { once(false); }
        return;
      }
      /* 웹 미리보기: 광고 자리를 흉내 낸 시트 */
      sheet(
        '<div class="sh-t">광고를 보고 열기</div>' +
        '<div class="sh-s">앱에서는 보상형 광고가 재생돼요. 웹 미리보기에서는 광고 없이 바로 열립니다.</div>' +
        '<div class="adslot" style="margin:14px 0 4px"><span class="adt">AD</span><span class="adx">보상형 광고 자리</span></div>' +
        '<div style="margin-top:14px"><button class="btn" data-act="ad:grant">확인하고 열기</button></div>',
        { onClose: function () { once(false); } }
      );
      window.__adGrant = function () { closeSheet(true); granted(); };
    }
  };

  /* ---------- 레벨 업 배지 ---------- */
  function levelUp(from, to) {
    var app = document.getElementById('app');
    if (!app) return;
    var el = document.createElement('div');
    el.className = 'lvlup';
    el.innerHTML = '<div class="lvcard">' +
      '<div class="lvk">LEVEL UP</div>' +
      '<div class="lvn">Lv.' + esc(to) + '</div>' +
      '<div class="lvs">Lv.' + esc(from) + ' → 더 어려운 문제가 나와요</div>' +
      '</div>';
    app.appendChild(el);
    setTimeout(function () { el.classList.add('out'); }, 1500);
    setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 1950);
  }

  /* ---------- 문자열 ---------- */
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function dots(n, total) {
    var out = '';
    for (var i = 0; i < (total || 5); i++) {
      out += '<span style="display:inline-block;width:5px;height:5px;border-radius:50%;margin-right:3px;background:' +
        (i < n ? '#8B95A5' : '#E2E8F0') + '"></span>';
    }
    return '<span aria-label="난이도 ' + n + '">' + out + '</span>';
  }

  return {
    icon: icon, mascot: mascot, toast: toast, sheet: sheet, closeSheet: closeSheet, sheetOpen: sheetOpen,
    esc: esc, dots: dots, levelUp: levelUp,
    date: { pad: pad, keyOf: keyOf, parseKey: parseKey, today: todayKey, addDays: addDays, weekday: weekday, labelDate: labelDate, shortDate: shortDate, daysBetween: daysBetween },
    bridge: bridge
  };
})();
