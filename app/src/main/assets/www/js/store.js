/* ============================================================
   store.js — 저장소·문제은행 색인·세트 선택·등급·통계
   서버 없음. 모든 기록은 기기 안(localStorage)에만 저장한다.

   v1.2.0 — 절대 마르지 않는 무한 출제 엔진
     · 문항별 풀이 이력(S.hist)을 남겨 "신규 / 이미 푼 문제"를 가른다.
     · 1순위: 아직 한 번도 안 푼 신규 문항.
     · 2순위(전 문항 1회 이상): 유형을 자동 교차 변형해 끝없이 다시 낸다.
         초성형으로 풀었던 문항 → 4지선다형 (같은 주제 정답 3개가 오답 보기)
         4지선다형으로 풀었던 문항 → 초성형 (초성·음절 칩 자동 생성)
         오래전에 풀었거나 오답/포기 이력이 있는 문항을 먼저 섞는다.
     · 주제별 스테이지는 1, 2, 3, … 끝없이 이어진다.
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
  var SET_SIZE = 10;
  var XP_BASE = 10;           // 정답 1개 기본 XP
  var RATING_START = 1000;    // PvP 레이팅 시작값

  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  var DEFAULTS = {
    v: 1,
    settings: { sound: false, vibrate: true, timer: false, big: false, input: 'chips', notify: false, variant: true },
    streak: { count: 0, best: 0, last: null },
    attendance: {},
    days: {},
    wrong: [],
    hist: {},
    stats: { a: 0, c: 0, cats: {} },
    stages: {},
    opened: {},
    plays: 0,
    xp: 0,
    uid: '',
    nick: '',
    rating: 1000,
    wins: 0, losses: 0, draws: 0,
    pvpPlays: 0,
    guest: false,
    coins: 0,
    items: { syll: 0, remove: 0, meaning: 0, time: 0, double: 0, shield: 0 },
    theme: 'pastel',
    removeAds: false,
    passPremium: false,
    passFree: [],
    passPaid: [],
    attDate: '',
    attDay: 0,
    chestDate: '',
    chests: [],
    playsByDay: {},
    trophies: 0,
    mascot: 'char_03',
    hero: 'char_03',
    extraUnlocks: []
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
    ['attendance', 'days', 'stages', 'opened', 'hist'].forEach(function (k) { if (!S[k]) S[k] = {}; });
    if (!Array.isArray(S.wrong)) S.wrong = [];
    if (typeof S.plays !== 'number') S.plays = 0;
    if (typeof S.xp !== 'number') S.xp = 0;
    if (typeof S.rating !== 'number' || !S.rating) S.rating = RATING_START;
    ['wins', 'losses', 'draws', 'pvpPlays'].forEach(function (k) { if (typeof S[k] !== 'number') S[k] = 0; });
    if (typeof S.uid !== 'string') S.uid = '';
    if (typeof S.nick !== 'string') S.nick = '';
    if (typeof S.guest !== 'boolean') S.guest = false;
    if (typeof S.coins !== 'number') S.coins = 0;
    if (!S.items || typeof S.items !== 'object') S.items = { syll: 0, remove: 0, meaning: 0, time: 0, double: 0, shield: 0 };
    ['syll', 'remove', 'meaning', 'time', 'double', 'shield'].forEach(function (k) { if (typeof S.items[k] !== 'number') S.items[k] = 0; });
    if (typeof S.theme !== 'string') S.theme = 'pastel';
    if (typeof S.removeAds !== 'boolean') S.removeAds = false;
    if (typeof S.passPremium !== 'boolean') S.passPremium = false;
    if (!Array.isArray(S.passFree)) S.passFree = [];
    if (!Array.isArray(S.passPaid)) S.passPaid = [];
    if (!Array.isArray(S.chests)) S.chests = [];
    if (!S.playsByDay || typeof S.playsByDay !== 'object') S.playsByDay = {};
    if (typeof S.trophies !== 'number') S.trophies = 0;
    if (typeof S.mascot !== 'string') S.mascot = 'char_03';
    if (typeof S.hero !== 'string') S.hero = 'char_03';
    if (!Array.isArray(S.extraUnlocks)) S.extraUnlocks = [];
    if (!S.first) { S.first = FIRST; writeRaw(S); }
  })();
  function save() { writeRaw(S); }

  /* ---------- 문제은행 색인 ---------- */
  var BANK = window.QUESTIONS_BANK || { items: [], updatedAt: '', schemaVersion: 0 };
  var byId = {}, byCat = {};
  function indexBank() {
    byId = {}; byCat = {};
    BANK.items.forEach(function (q) {
      if (!q || !q.id) return;
      byId[q.id] = q;
      (byCat[q.category] = byCat[q.category] || []).push(q);
    });
  }
  indexBank();

  function q(id) { return byId[id] || null; }
  function itemsOf(cat) { return cat ? (byCat[cat] || []) : BANK.items; }
  function countOf(cat) { return itemsOf(cat).length; }

  /* ---------- 원격 퀴즈 병합 (Firestore questions) ----------
     관리자 사이트에서 추가/수정/비활성화한 문항을 번들 문제은행 위에 덮어쓴다.
     · published 상태(또는 status 가 없는 옛 문항)만 게임에 노출한다.
     · 번들에 없는 id는 새 문항으로 넣고, 있는 id는 통째로 교체한다.
     · updatedAt 이 있는 항목만 "증분"으로 받아도 되도록 merge로 처리한다. */
  function isPublished(item) {
    if (!item) return false;
    if (item.status) return item.status === 'published';
    return item.active !== false;
  }
  function mergeRemote(list) {
    if (!Array.isArray(list) || !list.length) return 0;
    var added = 0, updated = 0, hidden = 0;
    list.forEach(function (item) {
      if (!item || typeof item !== 'object' || !item.id) return;
      if (!item.category || !item.question || !item.answer || !item.answerMode) return;
      var idx = -1;
      for (var i = 0; i < BANK.items.length; i++) { if (BANK.items[i].id === item.id) { idx = i; break; } }
      if (!isPublished(item)) {
        /* 숨김·초안·검수완료 문항은 앱에서 빼 둔다(이미 받아 둔 문항이면 제거) */
        if (idx >= 0) { BANK.items.splice(idx, 1); hidden++; }
        return;
      }
      if (idx >= 0) { BANK.items[idx] = item; updated++; }
      else { BANK.items.push(item); added++; }
    });
    var changed = added + updated + hidden;
    if (changed) indexBank();
    return changed;
  }

  /* ---------- 풀이 이력 ---------- */
  function histOf(id) { return S.hist[id] || null; }
  function noteAnswer(item, ok, how) {
    if (!item || !item.id) return;
    var h = S.hist[item.id] || { n: 0, ok: 0, wrong: 0, giveup: 0, last: null, mode: null };
    h.n += 1;
    if (ok) h.ok += 1;
    if (how === 'giveup') h.giveup += 1;
    else if (!ok) h.wrong += 1;
    h.last = UI.date.today();
    h.mode = item.answerMode;
    S.hist[item.id] = h;
  }

  /* ---------- 무한 출제 ---------- */
  function variantEnabled() {
    if (window.Remote && Remote.flagsOn && !Remote.flagsOn('infiniteVariation')) return false;
    return S.settings.variant !== false;
  }
  function V() { return window.QUIZ_VARIANTS || null; }

  /* ---------- 레벨·XP ----------
     레벨이 오를수록 어려운 문항 비중이 커진다. XP 는 정답마다(난이도·콤보 보너스) 쌓인다. */
  function needFor(level) { return 100 + (level - 1) * 60; }      /* Lv.n → n+1 에 필요한 XP */
  function levelOf(xp) {
    var lv = 1, rest = Math.max(0, xp || 0);
    while (lv < 99 && rest >= needFor(lv)) { rest -= needFor(lv); lv += 1; }
    return lv;
  }
  function levelInfo() {
    var xp = Math.max(0, S.xp || 0);
    var lv = levelOf(xp);
    var start = 0;
    for (var i = 1; i < lv; i++) start += needFor(i);
    var need = needFor(lv), cur = xp - start;
    return {
      level: lv, xp: xp, cur: cur, need: need,
      pct: Math.min(100, Math.round(cur / need * 100)),
      left: Math.max(0, need - cur)
    };
  }
  function addXp(n) {
    var from = levelInfo().level;
    S.xp = Math.max(0, (S.xp || 0) + Math.max(0, Math.round(n || 0)));
    var to = levelOf(S.xp);
    save();
    return { from: from, to: to, up: to > from, xp: S.xp, info: levelInfo() };
  }
  /** 레벨별 난이도 구간 — Lv.1 [1,2], Lv.3 [2,3], Lv.5 [3,4], Lv.7+ [4,5] */
  function levelBand(level) {
    var lv = level || levelInfo().level;
    var hi = Math.max(1, Math.min(5, 1 + Math.ceil(lv / 2)));
    var lo = Math.max(1, hi - 1);
    return [lo, hi];
  }
  /** 레벨에 맞는 출제 풀 — 높은 난이도 문항에 가중치를 주어 두 번 넣는다 */
  function poolForLevel(items, level) {
    var band = levelBand(level);
    var lo = band[0], hi = band[1];
    var out = [], has = 0;
    (items || []).forEach(function (item) {
      if (!item) return;
      var d = item.difficulty || 2;
      if (d < lo || d > hi) return;
      has += 1;
      out.push(item);
      if (d === hi) out.push(item);
    });
    /* 구간 안에 문항이 너무 적으면(신규 주제·소규모 풀) 가까운 난이도로 넓힌다 */
    if (has < SET_SIZE * 2) {
      (items || []).forEach(function (item) {
        if (!item) return;
        var d = item.difficulty || 2;
        if (d >= lo && d <= hi) return;
        if (Math.abs(d - hi) <= 1 || Math.abs(lo - d) <= 1) out.push(item);
      });
    }
    return out;
  }
  function xpForAnswer(item, combo) {
    var d = (item && item.difficulty) || 2;
    return XP_BASE + d * 2 + Math.min(10, Math.max(0, combo || 0) * 2);
  }

  /* ---------- PvP 프로필 ---------- */
  function setIdentity(uid, nick) {
    if (uid) S.uid = String(uid);
    if (nick) S.nick = String(nick).slice(0, 20);
    save();
  }
  function setGuest(v) { S.guest = !!v; save(); }  function identity() {
    return { uid: S.uid || '', nick: S.nick || '', level: levelInfo().level, xp: S.xp || 0, rating: S.rating || RATING_START };
  }
  function pvpRecord() {
    return { wins: S.wins || 0, losses: S.losses || 0, draws: S.draws || 0, rating: S.rating || RATING_START };
  }
  /** PvP 결과 반영 — 레이팅은 Elo( K=24 )로 계산하고, 고스트 상대는 절반만 반영한다. */
  function applyPvpResult(result, oppRating, ghost) {
    var my = S.rating || RATING_START;
    var opp = oppRating || RATING_START;
    var exp = 1 / (1 + Math.pow(10, (opp - my) / 400));
    var score = result === 'win' ? 1 : (result === 'lose' ? 0 : 0.5);
    var delta = Math.round(24 * (score - exp));
    if (ghost) delta = Math.round(delta / 2);
    S.rating = Math.max(100, my + delta);
    if (result === 'win') S.wins = (S.wins || 0) + 1;
    else if (result === 'lose') S.losses = (S.losses || 0) + 1;
    else S.draws = (S.draws || 0) + 1;
    S.pvpPlays = (S.pvpPlays || 0) + 1;
    save();
    return { delta: delta, rating: S.rating, before: my };
  }

  /** 문항을 원하는 유형으로 실체화한다. ref = {id, m} */
  function materialize(ref) {
    if (!ref) return null;
    var base = byId[ref.id];
    if (!base) return null;
    if (!ref.m || ref.m === base.answerMode) return base;
    if (!V()) return base;
    return V().make(base, ref.m, itemsOf(base.category));
  }
  function materializeAll(refs) {
    var out = [];
    (refs || []).forEach(function (ref) {
      var item = materialize(ref);
      if (item) out.push(item);
    });
    return out;
  }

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

  /* 이미 푼 문항의 다음 유형: 마지막으로 푼 유형의 반대 (변형이 불가능하면 그대로) */
  function nextModeFor(item) {
    if (!variantEnabled()) return item.answerMode;
    var h = histOf(item.id);
    if (!h || !h.mode) return item.answerMode;
    var flipped = h.mode === 'choseong' ? 'choice' : (h.mode === 'choice' ? 'choseong' : h.mode);
    if (V() && V().can && !V().can(item, flipped)) return item.answerMode;
    return flipped;
  }
  /* 다시 낼 우선순위: 오답·포기 이력이 많은 문항, 그다음 오래전에 푼 문항 */
  function repeatRank(item, r) {
    var h = histOf(item.id) || { n: 0, wrong: 0, giveup: 0, last: '' };
    return {
      bad: (h.wrong || 0) + (h.giveup || 0),
      last: h.last || '0000-00-00',
      tie: r()
    };
  }

  /**
   * pool 에서 size 문제를 골라 ref 배열 [{id, m}] 로 돌려준다.
   * 1순위 신규 → 2순위 교차 변형(오래된/오답 우선). pool 이 작아도 항상 size 를 채운다.
   */
  function composeRefs(pool, seedStr, size) {
    size = size || SET_SIZE;
    var r = rng(seedOf(String(seedStr)));
    var fresh = [], seen = [];
    (pool || []).forEach(function (item) {
      if (!item || !item.id) return;
      if (histOf(item.id)) seen.push(item); else fresh.push(item);
    });
    fresh = shuffle(fresh, r);
    var ranks = {};
    seen.forEach(function (item) { ranks[item.id] = repeatRank(item, r); });
    seen.sort(function (a, b) {
      var A = ranks[a.id], B = ranks[b.id];
      if (A.bad !== B.bad) return B.bad - A.bad;       // 오답·포기 많은 문항 먼저
      if (A.last !== B.last) return A.last < B.last ? -1 : 1;  // 오래전에 푼 문항 먼저
      return A.tie - B.tie;
    });

    var cands = [];
    fresh.forEach(function (item) {
      /* 신규는 원래 유형 그대로 */
      cands.push({ id: item.id, m: item.answerMode, mode: item.answerMode, taken: false });
    });
    seen.forEach(function (item) {
      var m = nextModeFor(item);
      cands.push({ id: item.id, m: m, mode: m, taken: false });
    });

    function take(wanted) {
      for (var i = 0; i < cands.length; i++) {
        var c = cands[i];
        if (c.taken) continue;
        if (wanted && c.mode !== wanted) continue;
        c.taken = true;
        return c;
      }
      return null;
    }

    var out = [], usedId = {};
    for (var i = 0; i < size; i++) {
      var want = MODE_SLOTS[i % MODE_SLOTS.length] === 'm' ? 'choice' : 'choseong';
      var pick = null;
      /* 같은 문항을 한 세트에 두 번 넣지 않는다 */
      for (var guard = 0; guard < 2 && !pick; guard++) {
        var c = take(guard === 0 ? want : null);
        if (!c) break;
        if (usedId[c.id]) { c.taken = true; continue; }
        usedId[c.id] = 1;
        pick = c;
      }
      if (!pick) break;
      out.push({ id: pick.id, m: pick.m });
    }
    /* pool 이 10개보다 적으면 남은 문항을 변형해 채운다 */
    if (out.length < size) {
      for (var k = 0; out.length < size && (pool || []).length; k++) {
        var base = pool[k % pool.length];
        if (!base || !base.id) break;
        var alt = V() ? V().opposite(base) : base.answerMode;
        if (V() && V().can && !V().can(base, alt)) alt = base.answerMode;
        out.push({ id: base.id, m: alt });
      }
    }
    return out.slice(0, size);
  }

  var setCache = {};

  /* 특정 날짜 데일리 편성(config/daily_schedule)이 있으면 그 문항을 먼저 쓰고,
     10개가 모자라면 무한 엔진이 채운다. 한 날짜의 세트는 그날 안에서 고정된다. */
  function dailySet(dateKey) {
    var day = S.days[dateKey];
    if (day && day.set && day.set.length) return materializeAll(day.set);
    if (setCache['d:' + dateKey]) return materializeAll(setCache['d:' + dateKey]);

    var refs = [], used = {};
    var ids = (window.Remote && Remote.scheduleFor) ? Remote.scheduleFor(dateKey) : null;
    if (ids && ids.length) {
      ids.forEach(function (id) {
        var item = byId[id];
        if (item && isPublished(item) && !used[id]) { used[id] = 1; refs.push({ id: id, m: item.answerMode }); }
      });
    }
    if (refs.length < SET_SIZE) {
      composeRefs(poolForLevel(BANK.items, levelInfo().level), 'daily|' + dateKey, SET_SIZE).forEach(function (ref) {
        if (refs.length < SET_SIZE && !used[ref.id]) { used[ref.id] = 1; refs.push(ref); }
      });
    }
    setCache['d:' + dateKey] = refs;
    if (day) { day.set = refs; save(); }
    return materializeAll(refs);
  }
  function stageSet(cat, n) {
    var key = 's:' + cat + '|' + n + '|L' + levelInfo().level;
    if (!setCache[key]) setCache[key] = composeRefs(poolForLevel(itemsOf(cat), levelInfo().level), 'stage|' + cat + '|' + n, SET_SIZE);
    return materializeAll(setCache[key]);
  }
  function topicsOfSet(set) {
    var seen = [], out = [];
    (set || []).forEach(function (x) { if (seen.indexOf(x.category) < 0) { seen.push(x.category); out.push(x.category); } });
    return out.slice(0, 3);
  }

  /* ---------- 진행도(정복) ---------- */
  function progress() {
    var total = BANK.items.length;
    var solved = 0;
    BANK.items.forEach(function (item) { if (histOf(item.id)) solved += 1; });
    var fresh = Math.max(0, total - solved);
    return {
      total: total,
      solved: solved,
      fresh: fresh,
      infinite: solved >= total && total > 0,
      pct: total ? Math.round(solved / total * 100) : 0
    };
  }

  /* ---------- 날짜 기록 ---------- */
  function day(dateKey) { return S.days[dateKey] || null; }
  function beginDay(dateKey) {
    if (!S.days[dateKey]) S.days[dateKey] = { i: 0, results: [], done: false, correct: 0, score: 0, set: null };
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
  function recordAnswer(item, ok, how) {
    S.stats.a += 1;
    if (ok) S.stats.c += 1;
    var c = S.stats.cats[item.category] = S.stats.cats[item.category] || { a: 0, c: 0 };
    c.a += 1; if (ok) c.c += 1;
    noteAnswer(item, ok, how);
    save();
  }
  function accuracy() { return S.stats.a ? Math.round(S.stats.c / S.stats.a * 100) : 0; }
  function catStats(cat) { return S.stats.cats[cat] || { a: 0, c: 0 }; }

  /** PvP·스테이지용 — 레벨 구간에서 n문제를 고른다(초성/4지선다 섞기) */
  function pvpSet(n, seedStr) {
    var pool = poolForLevel(BANK.items, levelInfo().level);
    return materializeAll(composeRefs(pool, seedStr || ('pvp|' + Date.now()), n || 5));
  }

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

  /* ---------- 단어 도감 ----------
     한 번이라도 맞힌 문항의 정답 단어를 최근에 배운 순서로 돌려준다. */
  function learnedWords() {
    var out = [];
    BANK.items.forEach(function (item) {
      if (!item || !item.id) return;
      var h = histOf(item.id);
      if (h && h.ok > 0) out.push({ id: item.id, cat: item.category, last: h.last || '', n: h.n });
    });
    out.sort(function (a, b) {
      if (a.last !== b.last) return a.last < b.last ? 1 : -1;
      return a.id < b.id ? -1 : 1;
    });
    return out;
  }
  function learnedCount() { return learnedWords().length; }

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

  /* ---------- 스테이지 (1, 2, 3, … 끝없이) ---------- */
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
    for (var i = 1; ; i++) {
      if (!S.stages[stageKey(cat, i)]) break;
      if (S.stages[stageKey(cat, i)].done) n++;
    }
    return n;
  }
  function topicPct(cat) {
    var done = topicDone(cat);
    return done ? 100 : 0;
  }
  /** 지금 이 주제에서 도전할 수 있는 마지막 단계(잠긴 다음 단계) */
  function frontier(cat) {
    var n = 1;
    while (S.stages[stageKey(cat, n)] && S.stages[stageKey(cat, n)].done) n += 1;
    return n;
  }

  /* ---------- 지난 문제 ---------- */
  function firstDay() { return S.first || '0000-00-00'; }
  function markOpened(dateKey) { S.opened[dateKey] = true; save(); }
  function isOpened(dateKey) { return !!S.opened[dateKey]; }

  /* ---------- 설정·초기화 ---------- */
  function setSetting(k, v) { S.settings[k] = v; save(); }
  function bumpPlay() {
    S.plays += 1;
    var t = UI.date.today();
    S.playsByDay[t] = (S.playsByDay[t] || 0) + 1;
    save();
  }

  /* ============================================================
     보상·수집 — 출석 7일 · 일일 상자 5칸 · 퀴즈 패스 · 상점 · 프로필
     ============================================================ */
  function addCoins(n) { S.coins = Math.max(0, (S.coins || 0) + Math.round(n || 0)); save(); return S.coins; }
  function coins() { return S.coins || 0; }
  function addItem(kind, n) {
    if (!S.items[kind] && S.items[kind] !== 0) return itemCount(kind);
    S.items[kind] = Math.max(0, (S.items[kind] || 0) + (n || 0));
    save();
    return S.items[kind];
  }
  function itemCount(kind) { return (S.items && S.items[kind]) || 0; }
  function useItem(kind) {
    if (itemCount(kind) <= 0) return false;
    S.items[kind] -= 1;
    save();
    return true;
  }
  function grant(reward) {
    var got = { coins: 0, items: {} };
    if (!reward) return got;
    if (reward.coins) { addCoins(reward.coins); got.coins = reward.coins; }
    if (reward.items) {
      Object.keys(reward.items).forEach(function (k) {
        addItem(k, reward.items[k]);
        got.items[k] = reward.items[k];
      });
    }
    return got;
  }

  /* ---------- 7일 출석 ---------- */
  var ATT_REWARDS = [
    { day: 1, coins: 30 },
    { day: 2, items: { syll: 1 } },
    { day: 3, coins: 50 },
    { day: 4, items: { remove: 1 } },
    { day: 5, coins: 80 },
    { day: 6, items: { meaning: 1 } },
    { day: 7, coins: 200, items: { syll: 2, remove: 1, meaning: 1 } }
  ];
  function attendanceState() {
    var t = UI.date.today();
    var y = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(t), -1));
    var claimed = S.attDate === t;
    var next = claimed ? (S.attDay % 7) + 1 : ((S.attDate === y) ? (S.attDay % 7) + 1 : 1);
    var tomorrow = UI.date.parseKey(t).getTime() + 86400000;
    return {
      today: t,
      claimed: claimed,
      current: claimed ? S.attDay : 0,
      nextDay: next,
      shield: itemCount('shield'),
      rewards: ATT_REWARDS,
      msLeft: Math.max(0, tomorrow - Date.now())
    };
  }
  function claimAttendance() {
    var t = UI.date.today();
    if (S.attDate === t) return { ok: false, reason: 'done' };
    var y = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(t), -1));
    var keep = S.attDate === y;
    var shielded = false;
    if (!keep && (S.attDate || '') !== '' && itemCount('shield') > 0) {
      keep = true;                       /* 연속 출석 보호권: 하루 걸러도 이어진다 */
      useItem('shield');
      shielded = true;
    }
    var day = keep ? (S.attDay % 7) + 1 : 1;
    var reward = ATT_REWARDS[day - 1];
    S.attDate = t;
    S.attDay = day;
    save();
    var got = grant(reward);
    return { ok: true, day: day, reward: reward, got: got, shielded: shielded };
  }

  /* ---------- 일일 상자 5칸 ---------- */
  var CHEST_REWARDS = [
    { coins: 20 },
    { coins: 30 },
    { items: { syll: 1 } },
    { coins: 50 },
    { coins: 80, items: { remove: 1 } }
  ];
  function chestState() {
    var t = UI.date.today();
    if (S.chestDate !== t) { S.chestDate = t; S.chests = [false, false, false, false, false]; save(); }
    var progress = S.playsByDay[t] || 0;
    var slots = CHEST_REWARDS.map(function (r, i) {
      return { i: i, reward: r, open: progress > i, claimed: !!S.chests[i] };
    });
    return { date: t, progress: progress, slots: slots };
  }
  function claimChest(i) {
    var st = chestState();
    var slot = st.slots[i];
    if (!slot || !slot.open || slot.claimed) return { ok: false };
    S.chests[i] = true;
    save();
    grant(CHEST_REWARDS[i]);
    return { ok: true, reward: CHEST_REWARDS[i] };
  }

  /* ---------- 퀴즈 패스 ---------- */
  var PASS_TIERS = [
    { tier: 1, level: 1, free: { coins: 30 }, paid: { coins: 80 } },
    { tier: 2, level: 2, free: { coins: 50 }, paid: { items: { syll: 2 } } },
    { tier: 3, level: 3, free: { items: { syll: 1 } }, paid: { coins: 120 } },
    { tier: 4, level: 4, free: { coins: 60 }, paid: { items: { remove: 2 } } },
    { tier: 5, level: 5, free: { items: { remove: 1 } }, paid: { coins: 150 } },
    { tier: 6, level: 6, free: { coins: 80 }, paid: { items: { meaning: 2 } } },
    { tier: 7, level: 7, free: { items: { meaning: 1 } }, paid: { coins: 200 } },
    { tier: 8, level: 8, free: { coins: 100 }, paid: { items: { syll: 3 } } },
    { tier: 9, level: 9, free: { items: { syll: 2 } }, paid: { coins: 250 } },
    { tier: 10, level: 10, free: { coins: 150 }, paid: { coins: 400, items: { remove: 2 } } }
  ];
  function passState() {
    var lv = levelInfo().level;
    return {
      level: lv,
      premium: !!S.passPremium,
      tiers: PASS_TIERS.map(function (t) {
        return {
          tier: t.tier, level: t.level, free: t.free, paid: t.paid,
          unlocked: lv >= t.level,
          freeClaimed: S.passFree.indexOf(t.tier) >= 0,
          paidClaimed: S.passPaid.indexOf(t.tier) >= 0
        };
      })
    };
  }
  function claimPass(tier, paid) {
    var t = PASS_TIERS.filter(function (x) { return x.tier === tier; })[0];
    if (!t) return { ok: false };
    if (levelInfo().level < t.level) return { ok: false, reason: 'level' };
    var arr = paid ? S.passPaid : S.passFree;
    if (paid && !S.passPremium) return { ok: false, reason: 'premium' };
    if (arr.indexOf(tier) >= 0) return { ok: false, reason: 'done' };
    arr.push(tier);
    save();
    grant(paid ? t.paid : t.free);
    return { ok: true, reward: paid ? t.paid : t.free };
  }
  function setPremium(v) { S.passPremium = !!v; save(); }

  /* ---------- 상점 ---------- */
  var SHOP = [
    { id: 'removeads', name: '광고 제거 패스', desc: '모든 배너·전면 광고를 끕니다', price: 3900, currency: 'krw' },
    { id: 'pass', name: '퀴즈 패스 프리미엄', desc: '프리미엄 보상 10단계 해금', price: 4900, currency: 'krw' },
    { id: 'syll1', name: '음절 공개권 1개', desc: '정답 한 글자를 공개해요', price: 150, currency: 'coin', item: 'syll', n: 1 },
    { id: 'syll5', name: '음절 공개권 5개', desc: '정답 한 글자를 공개해요', price: 600, currency: 'coin', item: 'syll', n: 5 },
    { id: 'remove5', name: '오답 절반 제거권 5개', desc: '4지선다 오답 2개를 지워요', price: 600, currency: 'coin', item: 'remove', n: 5 },
    { id: 'meaning5', name: '뜻 힌트권 5개', desc: '해설을 먼저 볼 수 있어요', price: 500, currency: 'coin', item: 'meaning', n: 5 },
    { id: 'time5', name: '시간 +5초 연장 5개', desc: '1:1 대결에서 시간을 늘려요', price: 450, currency: 'coin', item: 'time', n: 5 },
    { id: 'double3', name: '점수 2배 3개', desc: '1:1 대결 한 판 점수를 2배로', price: 600, currency: 'coin', item: 'double', n: 3 },
    { id: 'shield2', name: '연속 출석 보호권 2개', desc: '하루 걸러도 출석이 이어져요', price: 400, currency: 'coin', item: 'shield', n: 2 },
    { id: 'theme-paper', name: '테마 · 종이와 먹', desc: '담백한 종이 질감 스킨', price: 2500, currency: 'krw', theme: 'paper' },
    { id: 'char_epic', name: '에픽 캐릭터 소환', desc: '에픽 등급 캐릭터 1종 즉시 해금', price: 4900, currency: 'krw', character: 'epic' },
    { id: 'char_legend', name: '전설 캐릭터 소환', desc: '전설 등급 캐릭터 1종 즉시 해금', price: 9900, currency: 'krw', character: 'legend' },
    { id: 'char_myth', name: '초월 캐릭터 소환', desc: '초월 등급 캐릭터 1종 즉시 해금', price: 19900, currency: 'krw', character: 'myth' }
  ];
  function grantCharacter(tierKey) {
    var M = cat(); if (!M) return null;
    var pool = M.list().filter(function (m) {
      return M.tier(m.id).key === tierKey && !isMascotUnlocked(m.id);
    });
    if (!pool.length) return null;
    S.extraUnlocks = S.extraUnlocks || [];
    S.extraUnlocks.push(pool[0].id);
    save();
    return pool[0];
  }
  function shopItems() {
    var remote = (window.Remote && Remote.shopConfig) ? Remote.shopConfig() : null;
    if (!Array.isArray(remote) || !remote.length) return SHOP.slice();
    var out = [];
    remote.forEach(function (r) {
      if (!r || !r.id || r.active === false) return;
      var base = SHOP.filter(function (x) { return x.id === r.id; })[0];
      if (!base) return;
      out.push({
        id: base.id, name: r.name || base.name, desc: r.desc || base.desc,
        price: (typeof r.price === 'number' ? r.price : base.price),
        coinPrice: (typeof r.coinPrice === 'number' ? r.coinPrice : (base.currency === 'coin' ? base.price : 0)),
        currency: r.currency || base.currency,
        badge: r.badge || '', order: (typeof r.order === 'number' ? r.order : 99),
        item: base.item, n: base.n, theme: base.theme, character: base.character
      });
    });
    out.sort(function (a, b) { return a.order - b.order; });
    return out.length ? out : SHOP.slice();
  }
  function buyProduct(id) {
    var p = shopItems().filter(function (x) { return x.id === id; })[0];
    if (!p) return { ok: false };
    var coinPrice = p.coinPrice || (p.currency === 'coin' ? p.price : 0);
    if (p.currency === 'coin' || (coinPrice > 0 && (S.coins || 0) >= coinPrice && p.currency !== 'krw')) {
      if ((S.coins || 0) < coinPrice) return { ok: false, reason: 'coins' };
      S.coins -= coinPrice;
      if (p.item) addItem(p.item, p.n);
      if (p.theme) S.theme = p.theme;
      save();
      return { ok: true, product: p, coins: S.coins };
    }
    if (id === 'removeads') S.removeAds = true;
    if (id === 'pass') S.passPremium = true;
    if (p.theme) S.theme = p.theme;
    var got = null;
    if (p.character) got = grantCharacter(p.character);
    save();
    return { ok: true, product: p, simulated: true, character: got };
  }

  /* ---------- 캐릭터(40종) ---------- */
  function cat() { return window.Mascot || null; }
  function levelNow() { return levelInfo().level; }
  function mascotList() { var M = cat(); return M ? M.list() : []; }
  function mascotUnlockedCount() {
    var M = cat(); if (!M) return 1;
    var ids = {};
    M.unlocked(levelNow()).forEach(function (m) { ids[m.id] = 1; });
    if (M.DEFAULT_ID) ids[M.DEFAULT_ID] = 1;                 /* 대표 캐릭터는 처음부터 */
    (S.extraUnlocks || []).forEach(function (id) { ids[id] = 1; });
    return Object.keys(ids).length;
  }
  function isMascotUnlocked(id) {
    var M = cat(); if (!M) return true;
    var m = M.get(id); if (!m) return false;
    if (m.id === M.DEFAULT_ID) return true;                  /* 대표 캐릭터는 처음부터 */
    if ((S.extraUnlocks || []).indexOf(m.id) >= 0) return true;  /* 상점 소환권 */
    return m.unlockLevel <= levelNow();
  }
  function mascotId() {
    var M = cat(); if (!M) return 'char_03';
    var m = M.get(S.mascot);
    return (m && isMascotUnlocked(m.id)) ? m.id : M.DEFAULT_ID;
  }
  function setMascot(id) {
    var M = cat(); if (!M) return false;
    if (!isMascotUnlocked(id)) return false;
    S.mascot = M.get(id).id; save(); return true;
  }
  function heroId() { var M = cat(); return M ? M.get(S.hero || (M.DEFAULT_ID || 'char_03')).id : 'char_03'; }
  function setHero(id) {
    var M = cat(); if (!M) return false;
    if (!isMascotUnlocked(id)) return false;
    S.hero = M.get(id).id; save(); return true;
  }
  function mascotBonus() {
    var M = cat(); if (!M) return { score: 0, coins: 0, xp: 0, combo: 0, pvpTime: 0, freeHint: 0 };
    return M.bonus(mascotId());
  }
  function mascotTier() {
    var M = cat(); if (!M) return null;
    return M.tier(mascotId());
  }
  function score() {
    var b = mascotBonus();
    return Math.round(((S.stats.c || 0) * SCORE_PER + (S.pvpPlays || 0) * 20) * (1 + (b.score || 0)));
  }

  /* ---------- 프로필 ---------- */
  function setNick(nick) {
    var n = String(nick || '').trim().slice(0, 12);
    if (n) { S.nick = n; save(); }
    return S.nick;
  }
  function setTheme(t) { S.theme = (t === 'paper') ? 'paper' : 'pastel'; save(); return S.theme; }
  function setAdsOff(v) { S.removeAds = !!v; save(); }
  function profileStats() {
    var lv = levelInfo();
    var rec = pvpRecord();
    var battles = rec.wins + rec.losses + rec.draws;
    var acc = accuracy();
    var stages = CATS.reduce(function (n, c) { return n + topicDone(c); }, 0);
    return {
      uid: S.uid || 'guest',
      nick: S.nick || '이용자',
      level: lv.level, xp: lv.xp, xpCur: lv.cur, xpNeed: lv.need,
      score: score(),
      battles: battles, wins: rec.wins, losses: rec.losses, draws: rec.draws,
      winRate: battles ? Math.round(rec.wins / battles * 100) : 0,
      accuracy: acc,
      mascot: mascotId(), hero: heroId(), tier: mascotTier(), bonus: mascotBonus(),
      mascotCount: mascotUnlockedCount(), mascotTotal: mascotList().length || 40,
      trophies: (S.trophies || 0) + stages + rec.wins,
      words: learnedCount(), total: BANK.items.length,
      coins: S.coins || 0,
      removeAds: !!S.removeAds, premium: !!S.passPremium,
      theme: S.theme || 'pastel'
    };
  }
  function bumpTrophy(n) { S.trophies = Math.max(0, (S.trophies || 0) + (n || 1)); save(); }
  function resetData() {
    var settings = clone(S.settings);
    S = clone(DEFAULTS);
    S.settings = settings;
    setCache = {};
    save();
  }
  function bankMeta() { return { updatedAt: BANK.updatedAt, version: BANK.version, count: BANK.items.length }; }
  function bankVersion() { return (BANK.version || '1.0.0'); }

  return {
    CATS: CATS, RANKS: RANKS, STAGE_PASS: STAGE_PASS, SCORE_PER: SCORE_PER, SET_SIZE: SET_SIZE,
    get state() { return S; },
    save: save,
    q: q, itemsOf: itemsOf, countOf: countOf, bankMeta: bankMeta, bankVersion: bankVersion,
    mergeRemote: mergeRemote, isPublished: isPublished,
    dailySet: dailySet, stageSet: stageSet, pvpSet: pvpSet, topicsOfSet: topicsOfSet, progress: progress,
    composeRefs: composeRefs, materialize: materialize, poolForLevel: poolForLevel,
    levelInfo: levelInfo, levelOf: levelOf, addXp: addXp, levelBand: levelBand, xpForAnswer: xpForAnswer,
    identity: identity, setIdentity: setIdentity, setGuest: setGuest, pvpRecord: pvpRecord, applyPvpResult: applyPvpResult,
    histOf: histOf, noteAnswer: noteAnswer,
    day: day, beginDay: beginDay, saveDayProgress: saveDayProgress, finishDay: finishDay,
    streak: streakLive, streakRaw: function () { return S.streak; }, attendance: attendance,
    recordAnswer: recordAnswer, accuracy: accuracy, catStats: catStats,
    hasWrong: hasWrong, addWrong: addWrong, removeWrong: removeWrong, wrongList: wrongList, clearWrong: clearWrong,
    learnedWords: learnedWords, learnedCount: learnedCount,
    rankOf: rankOf, rankInfo: rankInfo,
    stageState: stageState, finishStage: finishStage, topicDone: topicDone, topicPct: topicPct, frontier: frontier,
    firstDay: firstDay,
    markOpened: markOpened, isOpened: isOpened,
    setSetting: setSetting, bumpPlay: bumpPlay, resetData: resetData,
    addCoins: addCoins, coins: coins, addItem: addItem, itemCount: itemCount, useItem: useItem,
    attendanceState: attendanceState, claimAttendance: claimAttendance,
    chestState: chestState, claimChest: claimChest,
    passState: passState, claimPass: claimPass, setPremium: setPremium,
    shopItems: shopItems, buyProduct: buyProduct,
    setNick: setNick, profileStats: profileStats, bumpTrophy: bumpTrophy,
    mascotList: mascotList, mascotId: mascotId, setMascot: setMascot, heroId: heroId, setHero: setHero,
    grantCharacter: grantCharacter,
    mascotBonus: mascotBonus, mascotTier: mascotTier, mascotUnlockedCount: mascotUnlockedCount,
    isMascotUnlocked: isMascotUnlocked, score: score, setTheme: setTheme, setAdsOff: setAdsOff,
    variantEnabled: variantEnabled
  };
})();
