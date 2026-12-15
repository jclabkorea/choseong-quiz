/* ============================================================
   analytics.js — v1.5.0 Firebase Analytics 단일 창구
   ------------------------------------------------------------
   · 앱(안드로이드)에서는 AndroidBridge.logEvent / setUserId / setUserProperty 로
     네이티브 FirebaseAnalytics 에 그대로 전달된다(MainActivity.WebAppInterface).
   · 웹 미리보기·테스트에서는 같은 이름의 이벤트를 메모리 + localStorage 에 남겨
     "무엇이 언제 불렸는지" 확인할 수 있다(최근 120건).
   · 모든 화면 이동(App.go)과 주요 게임 행동이 이 모듈 하나를 거친다.
   ============================================================ */
var Analytics = (function () {
  'use strict';

  var KEY = 'choseong.analytics.v1';
  var MAX = 120;
  var buf = [];
  var uid = '';
  var props = {};
  var startedAt = Date.now();
  var sessionId = 's' + startedAt.toString(36);

  function native() {
    var b = window.AndroidBridge;
    return (b && typeof b.logEvent === 'function') ? b : null;
  }
  function isNative() { return !!native(); }

  function readBuf() {
    try {
      var raw = localStorage.getItem(KEY);
      if (raw) { var o = JSON.parse(raw); if (Array.isArray(o)) buf = o; }
    } catch (e) {}
    return buf;
  }
  function writeBuf() {
    try { localStorage.setItem(KEY, JSON.stringify(buf.slice(-MAX))); } catch (e) {}
  }
  readBuf();

  /** 이벤트 한 건 — name 은 영문 소문자·숫자·밑줄 40자 이내 */
  function event(name, params) {
    var n = String(name || '').toLowerCase().replace(/[^a-z0-9_]/g, '_').slice(0, 40) || 'event';
    var p = params && typeof params === 'object' ? params : {};
    p.session = sessionId;
    buf.push({ t: Date.now(), name: n, params: p });
    if (buf.length > MAX) buf = buf.slice(-MAX);
    writeBuf();
    var b = native();
    if (b) { try { b.logEvent(n, JSON.stringify(p)); } catch (e) {} }
    if (window.Remote && Remote.stat) {
      /* 앱·어드민이 같은 지표를 보도록 경량 통계에도 같은 이름을 남긴다(허용 목록은 remote.js) */
      try { Remote.stat(n, p); } catch (e) {}
    }
    return n;
  }

  /** 화면 이동 — Firebase 의 표준 screen_view 로 남긴다 */
  function screen(name, params) {
    var p = { screen_name: String(name || ''), firebase_screen: String(name || '') };
    if (params && typeof params === 'object') Object.keys(params).forEach(function (k) { p[k] = params[k]; });
    return event('screen_view', p);
  }

  function setUser(id) {
    if (!id) return;
    uid = String(id);
    var b = native();
    if (b && typeof b.setUserId === 'function') { try { b.setUserId(uid); } catch (e) {} }
  }
  function setProp(key, value) {
    if (!key) return;
    props[String(key)] = value;
    var b = native();
    if (b && typeof b.setUserProperty === 'function') {
      try { b.setUserProperty(String(key), String(value == null ? '' : value)); } catch (e) {}
    }
  }
  /** 레벨·레이팅·로그인 방식 등 사용자 속성을 한 번에 */
  function syncUserProps(loginType) {
    try {
      var lv = Store.levelInfo().level;
      var rec = Store.pvpRecord();
      setProp('level', lv);
      setProp('rating', rec.rating);
      setProp('login_type', loginType || (Store.state.uid ? 'google' : 'guest'));
    } catch (e) {}
  }

  function login(type, extra) {
    var p = { method: type || 'guest' };
    if (extra && typeof extra === 'object') Object.keys(extra).forEach(function (k) { p[k] = extra[k]; });
    setProp('login_type', p.method);
    return event('login', p);
  }

  function all() { return buf.slice(); }
  function last(n) { return buf.slice(-(n || 10)); }
  function count(name) { return buf.filter(function (e) { return e.name === name; }).length; }
  function clear() { buf = []; writeBuf(); }

  return {
    event: event, screen: screen, login: login,
    setUser: setUser, setProp: setProp, syncUserProps: syncUserProps,
    all: all, last: last, count: count, clear: clear,
    sessionId: function () { return sessionId; }, isNative: isNative
  };
})();
