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
    ['attendance', 'days', 'stages', 'opened', 'hist'].forEach(function (k) { if (!S[k]) S[k] = {}; });
    if (!Array.isArray(S.wrong)) S.wrong = [];
    if (typeof S.plays !== 'number') S.plays = 0;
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
      composeRefs(BANK.items, 'daily|' + dateKey, SET_SIZE).forEach(function (ref) {
        if (refs.length < SET_SIZE && !used[ref.id]) { used[ref.id] = 1; refs.push(ref); }
      });
    }
    setCache['d:' + dateKey] = refs;
    if (day) { day.set = refs; save(); }
    return materializeAll(refs);
  }
  function stageSet(cat, n) {
    var key = 's:' + cat + '|' + n;
    if (!setCache[key]) setCache[key] = composeRefs(itemsOf(cat), 'stage|' + cat + '|' + n, SET_SIZE);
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
  function bumpPlay() { S.plays += 1; save(); }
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
    dailySet: dailySet, stageSet: stageSet, topicsOfSet: topicsOfSet, progress: progress,
    composeRefs: composeRefs, materialize: materialize,
    histOf: histOf, noteAnswer: noteAnswer,
    day: day, beginDay: beginDay, saveDayProgress: saveDayProgress, finishDay: finishDay,
    streak: streakLive, streakRaw: function () { return S.streak; }, attendance: attendance,
    recordAnswer: recordAnswer, accuracy: accuracy, catStats: catStats,
    hasWrong: hasWrong, addWrong: addWrong, removeWrong: removeWrong, wrongList: wrongList, clearWrong: clearWrong,
    rankOf: rankOf, rankInfo: rankInfo,
    stageState: stageState, finishStage: finishStage, topicDone: topicDone, topicPct: topicPct, frontier: frontier,
    firstDay: firstDay,
    markOpened: markOpened, isOpened: isOpened,
    setSetting: setSetting, bumpPlay: bumpPlay, resetData: resetData,
    variantEnabled: variantEnabled
  };
})();
