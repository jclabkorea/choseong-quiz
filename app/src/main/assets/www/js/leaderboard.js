/* ============================================================
   leaderboard.js — v1.5.0 전체 랭킹 보드
   ------------------------------------------------------------
   · 앱(안드로이드)에서는 AndroidBridge.leaderboard(sort) 로 Firestore
     `leaderboard` 문서 상위 50명을 받아 온다(없으면 조용히 로컬로 대체).
   · 웹 미리보기·오프라인·로그아웃 상태에서도 화면이 비지 않도록
     결정적인 시드 선수 48명을 늘 깔고, 내 기록을 그 사이에 끼워 넣는다.
   · 정렬: rating(레이팅) · score(상식력) · trophies(트로피)
   ============================================================ */
var Leaderboard = (function () {
  'use strict';

  var SORTS = [
    { key: 'rating', label: '레이팅', unit: '' },
    { key: 'score', label: '상식력', unit: '점' },
    { key: 'trophies', label: '트로피', unit: '' }
  ];
  var NICKS = [
    '초성고수', '상식왕', '낱말친구', '퀴즈달인', '한걸음', '명조체', '파스텔', '담백한',
    '사자성어맨', '속담수집가', '역사박사', '과학소년', '달인되기', '오늘도한판', '새벽퀴즈',
    '한글사랑', '초성마스터', '상식충전', '두뇌풀가동', '퀴즈요정', '낱말사냥꾼', '조용한달인',
    '미소천사', '민트초코', '살구빛', '버터쿠키', '종이비행기', '연필심', '잉크방울', '모눈종이',
    '호기심왕', '궁금증', '오답정복', '만점도전', '연속정답', '콤보장인', '별의별퀴즈', '달빛상식',
    '책벌레', '단어장', '스무고개', '수수께끼', '힌트없이', '첫문제부터', '끝까지간다', '한판만더',
    '조용한승부', '상식한스푼'
  ];

  var CACHE_KEY = 'choseong.leaderboard.v1';
  var state = { sort: 'rating', rows: [], remote: [], loading: false, at: 0, offline: false };

  /* --- 결정적 시드(내 기록이 없어도 보드가 비지 않게) --- */
  function seed() {
    var out = [];
    var n = NICKS.length;
    for (var i = 0; i < n; i++) {
      var k = (i * 37) % 97;                         /* 고정 난수 */
      var rating = 1480 - i * 9 - (k % 7);
      var level = Math.max(2, 32 - Math.floor(i / 2));
      var score = 9800 - i * 168 - (k % 40) * 3;
      var trophies = Math.max(1, 64 - i - (k % 4));
      out.push({
        uid: 'seed-' + (i + 1), nick: NICKS[i], level: level,
        rating: rating, score: Math.max(120, score), trophies: trophies, seed: true
      });
    }
    return out;
  }

  function me() {
    var p = (window.Store && Store.profileStats) ? Store.profileStats() : null;
    if (!p) return null;
    return {
      uid: Store.identity().uid || 'me',
      nick: p.nick || '나',
      level: p.level,
      rating: Store.pvpRecord().rating,
      score: p.score,
      trophies: p.trophies,
      me: true
    };
  }

  function merge(remote) {
    var list = (remote && remote.length) ? remote.slice() : [];
    var seen = {};
    list.forEach(function (r) { if (r && r.uid) seen[r.uid] = 1; });
    seed().forEach(function (r) { if (!seen[r.uid]) list.push(r); });
    var mine = me();
    if (mine) {
      var hit = false;
      list = list.map(function (r) {
        /* 같은 uid 가 원격에 있으면 내 최신 값으로 덮는다 */
        if (mine.uid !== 'me' && r.uid === mine.uid) { hit = true; return mine; }
        return r;
      });
      if (!hit) list.push(mine);
    }
    return list;
  }

  function sortRows(list, key) {
    var arr = list.slice();
    arr.sort(function (a, b) {
      var d = (b[key] || 0) - (a[key] || 0);
      if (d) return d;
      return (a.nick || '') < (b.nick || '') ? -1 : 1;
    });
    return arr;
  }

  function apply(remote, offline) {
    state.remote = remote || [];
    state.offline = !!offline;
    state.rows = sortRows(merge(state.remote), state.sort);
    state.at = Date.now();
    try { localStorage.setItem(CACHE_KEY, JSON.stringify({ remote: state.remote, at: state.at })); } catch (e) {}
    return state.rows;
  }

  /* 화면이 처음 열릴 때: 캐시 → 즉시 렌더, 그다음 원격을 시도 */
  function hydrate() {
    if (state.rows.length) return state.rows;
    try {
      var raw = localStorage.getItem(CACHE_KEY);
      if (raw) { var o = JSON.parse(raw); if (o && Array.isArray(o.remote)) state.remote = o.remote; }
    } catch (e) {}
    state.rows = sortRows(merge(state.remote), state.sort);
    return state.rows;
  }

  function fetch(sort, done) {
    sort = SORTS.some(function (s) { return s.key === sort; }) ? sort : state.sort;
    state.sort = sort;
    hydrate();
    var b = window.AndroidBridge;
    if (!b || typeof b.leaderboard !== 'function') { done && done(state.rows, true); return; }
    state.loading = true;
    var settled = false;
    function finish(rows, offline) {
      if (settled) return;
      settled = true;
      state.loading = false;
      state.rows = sortRows(merge(rows), state.sort);
      done && done(state.rows, !!offline);
    }
    window.ChoseongNative = window.ChoseongNative || {};
    window.ChoseongNative.onLeaderboard = function (json) {
      var list = null;
      try {
        var o = typeof json === 'string' ? JSON.parse(json) : json;
        list = o && o.rows ? o.rows : (Array.isArray(o) ? o : null);
      } catch (e) { list = null; }
      if (!list) { finish(null, true); return; }
      state.remote = list;
      try { localStorage.setItem(CACHE_KEY, JSON.stringify({ remote: list, at: Date.now() })); } catch (e) {}
      finish(list, false);
    };
    try { b.leaderboard(sort); } catch (e) { finish(null, true); return; }
    setTimeout(function () { finish(null, true); }, 2500);
  }

  function setSort(key) {
    if (!SORTS.some(function (s) { return s.key === key; })) return;
    state.sort = key;
    state.rows = sortRows(merge(state.remote), key);
  }

  function rows() { return state.rows.length ? state.rows : hydrate(); }
  function myRow() {
    var mine = me();
    if (!mine) return null;
    var list = rows();
    for (var i = 0; i < list.length; i++) if (list[i].me) return { row: list[i], rank: i + 1, total: list.length };
    return { row: mine, rank: list.length, total: list.length };
  }
  function myRankText() {
    var r = myRow();
    if (!r) return '순위 보기';
    var key = state.sort;
    var v = r.row[key] || 0;
    if (key === 'score') return r.rank + '위 · ' + Number(v).toLocaleString('ko-KR') + '점';
    return r.rank + '위 · ' + v;
  }
  function myRankPct() {
    var r = myRow();
    if (!r || !r.total) return 0;
    return Math.max(4, Math.round((1 - (r.rank - 1) / r.total) * 100));
  }
  function valueText(row, key) {
    if (key === 'score') return Number(row.score || 0).toLocaleString('ko-KR') + '점';
    if (key === 'trophies') return (row.trophies || 0) + '개';
    return (row.rating || 0) + '점';
  }

  return {
    SORTS: SORTS, fetch: fetch, hydrate: hydrate, rows: rows, setSort: setSort, sort: function () { return state.sort; },
    myRow: myRow, myRankText: myRankText, myRankPct: myRankPct, valueText: valueText,
    loading: function () { return state.loading; }, offline: function () { return state.offline; }
  };
})();
