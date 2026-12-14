/* ============================================================
   store.js — 저장소·문제은행 색인·세트 선택·등급·통계
   서버 없음. 모든 기록은 기기 안(localStorage)에만 저장한다.
   ============================================================ */
var Store = (function () {
  'use strict';

  var KEY = 'choseong.v1';
  var CATS = ['역사', '과학·자연', '사회·상식', '사자성어', '속담'];
  var RANKS = [
    { name: '새싹', mono: '새', min: 0 },
    { name: '견습', mono: '견', min: 20 },
    { name: '상식인', mono: '상', min: 60 },
    { name: '박사', mono: '박', min: 120 },
    { name: '달인', mono: '달', min: 250 },
    { name: '고수', mono: '고', min: 450 },
    { name: '전설', mono: '전', min: 700 }
  ];
  var STAGE_PASS = 7;         // 10문제 중 7문제 이상이면 통과
  var SCORE_PER = 160;        // 문제당 기본 점수
  var WRONG_CAP = 200;

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  var DEFAULTS = {
    v: 1,
    settings: { sound: false, vibrate: true, timer: false, big: false, input: 'chips', notify: false },
    streak: { count: 0, best: 0, last: null },
    attendance: {},
    days: {},
    wrong: [],
    stats: { a: 0, c: 0, cats: {} },
    stages: {},
    opened: {},
    plays: 0
  };

  var mem = null;
  var FIRST = UI.date.today();
  function readRaw() {
    try { var raw = localStorage.getItem(KEY); return raw ? JSON.parse(raw) : null; } catch (e) { return null; }
  }
  function writeRaw(obj) {
    try { localStorage.setItem(KEY, JSON.stringify(obj)); } catch (e) { mem = obj; }
  }

  var S = readRaw() || clone(DEFAULTS);
  /* 기본값 병합(구버전 저장소 대비) */
  (function merge() {
    if (!S.settings) S.settings = clone(DEFAULTS.settings);
    Object.keys(DEFAULTS.settings).forEach(function (k) {
      if (S.settings[k] === undefined) S.settings[k] = DEFAULTS.settings[k];
    });
    if (!S.streak) S.streak = clone(DEFAULTS.streak);
    if (!S.stats) S.stats = clone(DEFAULTS.stats);
    if (!S.stats.cats) S.stats.cats = {};
    ['attendance', 'days', 'stages', 'opened'].forEach(function (k) { if (!S[k]) S[k] = {}; });
    if (!Array.isArray(S.wrong)) S.wrong = [];
    if (typeof S.plays !== 'number') S.plays = 0;
    if (!S.first) { S.first = FIRST; writeRaw(S); }
  })();
  function save() { writeRaw(S); }

  /* ---------- 문제은행 색인 ---------- */
  var BANK = window.QUESTIONS_BANK || { items: [], updatedAt: '', schemaVersion: 0 };
  var byId = {}, byCat = {};
  BANK.items.forEach(function (q) {
    byId[q.id] = q;
    (byCat[q.category] = byCat[q.category] || []).push(q);
  });

  function q(id) { return byId[id] || null; }
  function itemsOf(cat) { return cat ? (byCat[cat] || []) : BANK.items; }
  function countOf(cat) { return itemsOf(cat).length; }

  /* ---------- 원격 퀴즈 병합 (Firestore questions) ----------
     관리자 사이트에서 추가/수정/비활성화한 문항을 번들 문제은행 위에 덮어쓸다.
     번들에 없는 id는 새 문항으로 넣고, 있는 id는 통째로 교체한다. */
  function mergeRemote(list) {
    if (!Array.isArray(list) || !list.length) return 0;
    var added = 0, updated = 0;
    list.forEach(function (item) {
      if (!item || typeof item !== 'object' || !item.id) return;
      if (!item.category || !item.question || !item.answer || !item.answerMode) return;
      var idx = -1;
      for (var i = 0; i < BANK.items.length; i++) { if (BANK.items[i].id === item.id) { idx = i; break; } }
      if (idx >= 0) { BANK.items[idx] = item; updated++; }
      else { BANK.items.push(item); added++; }
    });
    if (added || updated) {
      byId = {}; byCat = {};
      BANK.items.forEach(function (it) {
        byId[it.id] = it;
        (byCat[it.category] = byCat[it.category] || []).push(it);
      });
    }
    return added + updated;
  }

  /* ---------- 세트 선택 (날짜·스테이지 시드로 결정) ---------- */
  function seedOf(str) {
    var h = 2166136261;
    for (var i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
    return h >>> 0;
  }
  function rng(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function shuffle(arr, r) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(r() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  var MODE_SLOTS = ['c', 'c', 'c', 'c', 'm', 'c', 'c', 'c', 'm', 'c'];

  function buildSet(pool, seedStr) {
    var r = rng(seedOf(seedStr));
    var ch = shuffle(pool.filter(function (x) { return x.answerMode === 'choseong'; }), r);
    var mc = shuffle(pool.filter(function (x) { return x.answerMode === 'choice'; }), r);
    var out = [], ci = 0, mi = 0;
    for (var i = 0; i < 10; i++) {
      if (MODE_SLOTS[i] === 'm' && mc.length) { out.push(mc[mi % mc.length]); mi++; }
      else if (ch.length) { out.push(ch[ci % ch.length]); ci++; }
      else if (mc.length) { out.push(mc[mi % mc.length]); mi++; }
    }
    return out;
  }
  /* 특정 날짜 데일리 편성(config/daily_schedule)이 있으면 그 문항을 먼저 쓰고,
     10개가 모자라면 날짜 시드로 뽑은 문항으로 채운다. */
  function dailySet(dateKey) {
    var picked = [];
    var ids = (window.Remote && Remote.scheduleFor) ? Remote.scheduleFor(dateKey) : null;
    if (ids && ids.length) {
      var seen = {};
      ids.forEach(function (id) {
        var item = byId[id];
        if (item && !seen[id]) { seen[id] = 1; picked.push(item); }
      });
    }
    if (picked.length >= 10) return picked.slice(0, 10);
    var base = buildSet(BANK.items, 'daily|' + dateKey);
    base.forEach(function (item) {
      if (picked.length < 10 && picked.indexOf(item) < 0) picked.push(item);
    });
    return picked.slice(0, 10);
  }
  function stageSet(cat, n) { return buildSet(itemsOf(cat), 'stage|' + cat + '|' + n); }
  function topicsOfSet(set) {
    var seen = [], out = [];
    set.forEach(function (x) { if (seen.indexOf(x.category) < 0) { seen.push(x.category); out.push(x.category); } });
    return out.slice(0, 3);
  }

  /* ---------- 날짜 기록 ---------- */
  function day(dateKey) { return S.days[dateKey] || null; }
  function beginDay(dateKey) {
    if (!S.days[dateKey]) S.days[dateKey] = { i: 0, results: [], done: false, correct: 0, score: 0 };
    save();
    return S.days[dateKey];
  }
  function saveDayProgress(dateKey, i, results) {
    var d = beginDay(dateKey);
    d.i = i; d.results = results.slice();
    save();
  }
  function finishDay(dateKey, correct, score) {
    var d = beginDay(dateKey);
    d.done = true; d.correct = correct; d.score = score;
    if (dateKey === UI.date.today()) bumpStreak(dateKey);
    save();
  }
  function bumpStreak(dateKey) {
    if (S.streak.last === dateKey) return;
    var prev = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(dateKey), -1));
    S.streak.count = (S.streak.last === prev) ? S.streak.count + 1 : 1;
    S.streak.last = dateKey;
    if (S.streak.count > S.streak.best) S.streak.best = S.streak.count;
    S.attendance[dateKey] = true;
  }
  function streakLive() {
    /* 오늘 또는 어제까지 이어졌으면 유지, 아니면 0으로 본다(표시용) */
    if (!S.streak.last) return 0;
    var t = UI.date.today();
    var gap = UI.date.daysBetween(S.streak.last, t);
    return gap <= 1 ? S.streak.count : 0;
  }
  function attendance() { return S.attendance; }

  /* ---------- 통계 ---------- */
  function recordAnswer(item, ok) {
    S.stats.a += 1;
    if (ok) S.stats.c += 1;
    var c = S.stats.cats[item.category] = S.stats.cats[item.category] || { a: 0, c: 0 };
    c.a += 1; if (ok) c.c += 1;
    save();
  }
  function accuracy() { return S.stats.a ? Math.round(S.stats.c / S.stats.a * 100) : 0; }
  function catStats(cat) { return S.stats.cats[cat] || { a: 0, c: 0 }; }

  /* ---------- 오답노트 ---------- */
  function hasWrong(id) {
    for (var i = 0; i < S.wrong.length; i++) if (S.wrong[i].id === id) return true;
    return false;
  }
  function addWrong(item, dateKey) {
    if (hasWrong(item.id)) return;
    S.wrong.unshift({ id: item.id, date: dateKey || UI.date.today(), cat: item.category });
    if (S.wrong.length > WRONG_CAP) S.wrong.length = WRONG_CAP;
    save();
  }
  function removeWrong(id) {
    S.wrong = S.wrong.filter(function (w) { return w.id !== id; });
    save();
  }
  function wrongList() { return S.wrong.slice(); }
  function clearWrong() { S.wrong = []; save(); }

  /* ---------- 등급 ---------- */
  function rankOf(total) {
    var r = RANKS[0];
    for (var i = 0; i < RANKS.length; i++) if (total >= RANKS[i].min) r = RANKS[i];
    return r;
  }
  function rankInfo(total) {
    var cur = rankOf(total), idx = RANKS.indexOf(cur), next = RANKS[idx + 1] || null;
    var base = cur.min;
    var pct = next ? Math.min(100, Math.round((total - base) / (next.min - base) * 100)) : 100;
    return {
      rank: cur, idx: idx, next: next, pct: pct,
      need: next ? Math.max(0, next.min - total) : 0, total: total
    };
  }

  /* ---------- 스테이지 ---------- */
  function stageKey(cat, n) { return cat + ':' + n; }
  function stageState(cat, n) {
    var st = S.stages[stageKey(cat, n)] || null;
    var unlocked = n === 1;
    if (!unlocked) {
      var prev = S.stages[stageKey(cat, n - 1)];
      unlocked = !!(prev && prev.done);
    }
    return { n: n, result: st, unlocked: unlocked, best: st ? st.best : null, done: !!(st && st.done) };
  }
  function finishStage(cat, n, correct, best) {
    var key = stageKey(cat, n);
    var prev = S.stages[key] || { best: 0, done: false };
    S.stages[key] = {
      best: Math.max(prev.best || 0, best),
      correct: correct,
      done: !!(prev.done || correct >= STAGE_PASS),
      at: UI.date.today()
    };
    save();
  }
  function topicDone(cat) {
    var n = 0;
    for (var i = 1; i <= 4; i++) if (stageState(cat, i).done) n++;
    return n;
  }
  function topicPct(cat) {
    return Math.round(topicDone(cat) / 4 * 100);
  }

  /* ---------- 지난 문제 ---------- */
  function firstDay() { return S.first || '0000-00-00'; }
  function markOpened(dateKey) { S.opened[dateKey] = true; save(); }
  function isOpened(dateKey) { return !!S.opened[dateKey]; }

  /* ---------- 설정·초기화 ---------- */
  function setSetting(k, v) { S.settings[k] = v; save(); }
  function bumpPlay() { S.plays += 1; save(); }
  function resetData() {
    var settings = clone(S.settings);
    S = clone(DEFAULTS);
    S.settings = settings;
    save();
  }
  function bankMeta() { return { updatedAt: BANK.updatedAt, version: BANK.version, count: BANK.items.length }; }
  function bankVersion() { return (BANK.version || '1.0.0'); }

  return {
    CATS: CATS, RANKS: RANKS, STAGE_PASS: STAGE_PASS, SCORE_PER: SCORE_PER,
    get state() { return S; },
    save: save,
    q: q, itemsOf: itemsOf, countOf: countOf, bankMeta: bankMeta, bankVersion: bankVersion,
    mergeRemote: mergeRemote,
    dailySet: dailySet, stageSet: stageSet, topicsOfSet: topicsOfSet,
    day: day, beginDay: beginDay, saveDayProgress: saveDayProgress, finishDay: finishDay,
    streak: streakLive, streakRaw: function () { return S.streak; }, attendance: attendance,
    recordAnswer: recordAnswer, accuracy: accuracy, catStats: catStats,
    hasWrong: hasWrong, addWrong: addWrong, removeWrong: removeWrong, wrongList: wrongList, clearWrong: clearWrong,
    rankOf: rankOf, rankInfo: rankInfo,
    stageState: stageState, finishStage: finishStage, topicDone: topicDone, topicPct: topicPct,
    firstDay: firstDay,
    markOpened: markOpened, isOpened: isOpened,
    setSetting: setSetting, bumpPlay: bumpPlay, resetData: resetData
  };
})();
