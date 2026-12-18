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
  /* v1.7.0 — 주제 12개(기존 5 + 신규 7). 한 판은 12개 주제에서 하나씩 나온다. */
  var CATS = ['역사', '과학·자연', '사회·상식', '사자성어', '속담',
    '맞춤법·우리말', '지리·세계', '경제·금융', '문화·예술', 'IT·기술', '스포츠', '나라의 수도'];
  var RANKS = [
    { name: '새싹', mono: '새', min: 0 },
    { name: '견습', mono: '견', min: 20 },
    { name: '상식인', mono: '상', min: 60 },
    { name: '박사', mono: '박', min: 120 },
    { name: '달인', mono: '달', min: 250 },
    { name: '고수', mono: '고', min: 450 },
    { name: '전설', mono: '전', min: 700 }
  ];
  /* v1.7.0 #7459 — 박종철 님 "12문제 중 10개 이상 맞히면 통과, 12개 ★★★ 11개 ★★ 10개 ★".
     한 판은 12문제이고 10문제 이상 맞혀야 통과(다음 단계 해금)다. */
  var STAGE_PASS = 10;        // 12문제 중 10문제 이상이면 통과
  var SCORE_PER = 160;        // 문제당 기본 점수
  var WRONG_CAP = 200;
  var SET_SIZE = 12;          // v1.7.0 — 한 판 12문제(12개 주제 각 1문제)
  var XP_BASE = 7;            // 정답 1개 기본 XP (v1.5.6 #6284 — 10 → 7로 절제)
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
    items: { syll: 0, remove: 0, meaning: 0, time: 0, double: 0, shield: 0, key: 0, summon: 0, revive: 0,
             ticket1: 0, ticket2: 0, ticket3: 0, ticket4: 0, ticket5: 0, chestspeed: 0 },
    letters: {},             /* v1.5.1 편지함 — 편지별 {read, claimed, at} */
    summonPity: 0,           /* v1.5.1 소환 천장 카운터 */
    summonCount: 0,
    theme: 'pastel',
    removeAds: false,        /* v1.7.8 #8513 — 더 이상 판매하지 않지만 이미 구매한 테스트 데이터 호환용으로 남긴다 */
    skipAllAds: false,       /* v1.7.3 #7951 — 올인원 광고 스킵 패스(보상형 즉시 보상) */
    adSkip: { left: 10, cooldownUntil: 0 },   /* v1.7.3 #7980 — 스킵 잔여 10회 · 10회 쓰면 1시간 쿨다운 */
    adDaily: { date: '', count: 0 },          /* v1.7.3 #7991 — 하루 보상형 광고+스킵 합산 50회 상한 */
    passPremium: false,
    passFree: [],
    passPaid: [],
    passSeason: '',          /* v1.7.2 #7777 — 퀴즈 패스 월간 시즌 'YYYY-MM' */
    passPts: 0,              /* v1.7.2 #7777 — 이번 시즌 패스 포인트 */
    attDate: '',
    attDay: 0,
    attAdDate: '',            /* v1.7.3 — 출석 보상 2배 광고를 쓴 날(하루 1회) */
    shopAdDate: '',           /* v1.7.3 — 상점 일일 무료 보상 광고를 쓴 날 */
    shopAdUsed: 0,            /* v1.7.3 — 오늘 상점 무료 보상 횟수(최대 3) */
    chestAutoUntil: 0,        /* v1.7.3 — 보물상자 자동 열기 이용 만료 시각(ms) */
    chestDate: '',
    chests: [],
    chestSlots: [null, null, null, null],   /* v1.5.0 4칸 타이머 보물상자 */
    chestDrops: 0,                          /* 지금까지 만들어진 상자 수(통계) */
    pvpPassPts: 0,                          /* v1.5.0 1:1 대결 패스 포인트 */
    pvpPassFree: [],
    pvpPassPaid: [],
    playsByDay: {},
    /* v1.8.7 — 지난 결과: 날짜별 완료 기록(최근 60일 유지 · 계정 동기화).
       { 'YYYY-MM-DD': {date, stage, correct, total, score, xp, coins, stars, done, at} } */
    dayResults: {},
    installedTracked: false, /* v1.7.6 — 누적 설치(첫 실행) 통계(stats_daily.first_install)를 기기당 1회만 기록 */
    packNeed: 0,             /* v1.7.1 — 스테이지 10단계 진입 신호(확장 팩 프리페치) */
    runSeq: 0,               /* v1.5.0 회차 — 같은 단계·오늘의 12문제도 매번 새로 뽑는다 */
    recent: [],              /* 최근에 낸 문항(뒤로 밀기) */
    trophies: 0,
    mascot: 'char_03',
    hero: 'char_03',
    extraUnlocks: [],
    chars: {},               /* v1.5.4 캐릭터 성장 — { char_03: { lv: 1, star: 1 } } */
    dups: {},                /* v1.5.4 같은 캐릭터 중복 수량(합성 재료) */
    shards: {},              /* v1.5.4 캐릭터 조각 — { char_03: 7 } (등급별 필요 조각을 채우면 완성) */
    charAdDate: '',          /* 광고 레벨업을 센 날짜 */
    charAdUsed: 0,           /* 오늘 광고 레벨업 횟수(최대 5) */
    charNames: {},           /* v1.5.5 #6128 내가 지은 캐릭터 이름 — { char_03: '곰돌이' } */
    charStats: {},           /* v1.5.5 #6139 캐릭터별 전적 — { char_03: { plays, correct, total, bestCombo, pvpPlays, pvpWins, coins, bestScore } } */
    drops: 0,                /* 지금까지 캐릭터 드랍 획득 수(통계) */
    /* v1.7.2 #7764 — 상점 '오늘의 캐릭터 조각' 3칸 · 갱신(하루 10회, 소진 후 1시간 쿨다운) */
    shopOffer: { date: '', ids: [], packs: [], sold: {}, refreshes: 0, cooldownUntil: 0, adProg: {} }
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
    /* v1.7.0 #7551 — 성급·초월이 없어져 옛 초월권(ticket1~5)은 코인으로 돌려준다(1장 = 5,000코인) */
    if (S.items && !S.ticketRefunded) {
      var tkN = 0;
      ['ticket1', 'ticket2', 'ticket3', 'ticket4', 'ticket5'].forEach(function (k) {
        tkN += Math.max(0, Number(S.items[k]) || 0);
        S.items[k] = 0;
      });
      if (tkN > 0) S.coins = (S.coins || 0) + tkN * 5000;
      S.ticketRefunded = 1;
    }
    if (!Array.isArray(S.wrong)) S.wrong = [];
    if (typeof S.plays !== 'number') S.plays = 0;
    if (typeof S.xp !== 'number') S.xp = 0;
    if (typeof S.rating !== 'number' || !S.rating) S.rating = RATING_START;
    ['wins', 'losses', 'draws', 'pvpPlays'].forEach(function (k) { if (typeof S[k] !== 'number') S[k] = 0; });
    if (typeof S.uid !== 'string') S.uid = '';
    if (typeof S.nick !== 'string') S.nick = '';
    if (typeof S.guest !== 'boolean') S.guest = false;
    if (typeof S.coins !== 'number') S.coins = 0;
    if (!S.items || typeof S.items !== 'object' || Array.isArray(S.items)) S.items = {};
    ['syll', 'remove', 'meaning', 'time', 'double', 'shield', 'key', 'summon', 'revive',
     'ticket1', 'ticket2', 'ticket3', 'ticket4', 'ticket5', 'chestspeed'].forEach(function (k) { if (typeof S.items[k] !== 'number') S.items[k] = 0; });
    if (typeof S.theme !== 'string') S.theme = 'pastel';
    if (typeof S.removeAds !== 'boolean') S.removeAds = false;
    if (typeof S.skipAllAds !== 'boolean') S.skipAllAds = false;
    if (!S.adSkip || typeof S.adSkip !== 'object' || Array.isArray(S.adSkip)) S.adSkip = { left: 10, cooldownUntil: 0 };
    if (typeof S.adSkip.left !== 'number') S.adSkip.left = 10;
    if (typeof S.adSkip.cooldownUntil !== 'number') S.adSkip.cooldownUntil = 0;
    if (!S.adDaily || typeof S.adDaily !== 'object' || Array.isArray(S.adDaily)) S.adDaily = { date: '', count: 0 };
    if (typeof S.adDaily.date !== 'string') S.adDaily.date = '';
    if (typeof S.adDaily.count !== 'number') S.adDaily.count = 0;
    if (typeof S.passPremium !== 'boolean') S.passPremium = false;
    if (!Array.isArray(S.passFree)) S.passFree = [];
    if (!Array.isArray(S.passPaid)) S.passPaid = [];
    if (typeof S.passSeason !== 'string') S.passSeason = '';
    if (typeof S.passPts !== 'number') S.passPts = 0;
    if (!Array.isArray(S.chests)) S.chests = [];
    if (!Array.isArray(S.chestSlots)) S.chestSlots = [null, null, null, null];
    while (S.chestSlots.length < 4) S.chestSlots.push(null);
    if (S.chestSlots.length > 4) S.chestSlots.length = 4;
    if (typeof S.chestDrops !== 'number') S.chestDrops = 0;
    if (typeof S.pvpPassPts !== 'number') S.pvpPassPts = 0;
    if (!Array.isArray(S.pvpPassFree)) S.pvpPassFree = [];
    if (!Array.isArray(S.pvpPassPaid)) S.pvpPassPaid = [];
    if (!S.playsByDay || typeof S.playsByDay !== 'object') S.playsByDay = {};
    if (!S.dayResults || typeof S.dayResults !== 'object' || Array.isArray(S.dayResults)) S.dayResults = {};
    if (typeof S.installedTracked !== 'boolean') S.installedTracked = false;
    if (typeof S.packNeed !== 'number') S.packNeed = 0;
    if (typeof S.runSeq !== 'number') S.runSeq = 0;
    /* v1.6.2 #6908 — 단계별 게임(스테이지) 진행도. 이미 '오늘의 12문제'를 통과 기준
       (STAGE_PASS) 이상 맞힌 기록이 있으면 1레벨은 클리어한 것으로 본다(기존 사용자 이관). */
    if (typeof S.dailyStage !== 'number') {
      var dsMig = 0;
      Object.keys(S.days || {}).forEach(function (k) {
        var dMig = S.days[k];
        if (dMig && dMig.done && (dMig.correct || 0) >= STAGE_PASS) dsMig = Math.max(dsMig, 1);
      });
      S.dailyStage = dsMig;
    }
    if (!S.dailyStageBest || typeof S.dailyStageBest !== 'object') S.dailyStageBest = {};
    if (!Array.isArray(S.recent)) S.recent = [];
    if (typeof S.trophies !== 'number') S.trophies = 0;
    if (typeof S.mascot !== 'string') S.mascot = 'char_03';
    if (typeof S.hero !== 'string') S.hero = 'char_03';
    if (!Array.isArray(S.extraUnlocks)) S.extraUnlocks = [];
    if (!S.chars || typeof S.chars !== 'object' || Array.isArray(S.chars)) S.chars = {};
    if (!S.dups || typeof S.dups !== 'object' || Array.isArray(S.dups)) S.dups = {};
    if (!S.shards || typeof S.shards !== 'object' || Array.isArray(S.shards)) S.shards = {};
    if (typeof S.charAdDate !== 'string') S.charAdDate = '';
    if (typeof S.charAdUsed !== 'number') S.charAdUsed = 0;
    if (!S.charNames || typeof S.charNames !== 'object' || Array.isArray(S.charNames)) S.charNames = {};
    if (!S.charStats || typeof S.charStats !== 'object' || Array.isArray(S.charStats)) S.charStats = {};
    if (typeof S.drops !== 'number') S.drops = 0;
    if (!S.shopOffer || typeof S.shopOffer !== 'object' || Array.isArray(S.shopOffer)) S.shopOffer = clone(DEFAULTS.shopOffer);
    if (!Array.isArray(S.shopOffer.ids)) S.shopOffer.ids = [];
    if (!Array.isArray(S.shopOffer.packs)) S.shopOffer.packs = [];
    if (!S.shopOffer.sold || typeof S.shopOffer.sold !== 'object' || Array.isArray(S.shopOffer.sold)) S.shopOffer.sold = {};
    if (!S.shopOffer.adProg || typeof S.shopOffer.adProg !== 'object' || Array.isArray(S.shopOffer.adProg)) S.shopOffer.adProg = {};
    if (typeof S.shopOffer.date !== 'string') S.shopOffer.date = '';
    if (typeof S.shopOffer.refreshes !== 'number') S.shopOffer.refreshes = 0;
    if (typeof S.shopOffer.cooldownUntil !== 'number') S.shopOffer.cooldownUntil = 0;
    if (typeof S.shopAdDate !== 'string') S.shopAdDate = '';
    if (typeof S.shopAdUsed !== 'number') S.shopAdUsed = 0;
    if (typeof S.attAdDate !== 'string') S.attAdDate = '';
    if (typeof S.chestAutoUntil !== 'number') S.chestAutoUntil = 0;
    /* v1.5.4 — XP 곡선이 완만해지면서 기존 사용자의 레벨이 내려가지 않게 한 번만 보정한다.
       (업데이트 전 곡선의 레벨을 기억하고, 그 레벨의 시작 XP 까지만 딱 맞춰 준다) */
    if (typeof S.levelFloor !== 'number') {
      var legacyLv = legacyLevelOf(S.xp || 0);
      S.levelFloor = legacyLv;
      var floorStart = xpToReach(legacyLv);
      if ((S.xp || 0) < floorStart) S.xp = floorStart;
      save();
    }
    /* v1.5.6 #6284 — 필요 XP 곡선을 다시 가파르게 바꿔도 기존 레벨이 내려가지 않게 한 번만 보정.
       (v1.5.4 곡선으로 보던 레벨을 기억하고, 새 곡선에서 그 레벨의 시작 XP 까지 채워 준다) */
    if (S.levelCurve !== 6) {
      var prevLv = prevLevelOf(S.xp || 0);
      if (levelOf(S.xp || 0) < prevLv) S.xp = Math.max(S.xp || 0, xpToReach(prevLv));
      S.levelCurve = 6;
      save();
    }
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
  /* v1.5.6 #6284 — '레벨업은 더 천천히': Lv.1→2 에 420 XP(전 220), 단계마다 제곱으로 더 가팔라진다.
     (전: 220 + 70(n-1) + 6(n-1)²) 같은 XP에서 레벨이 한참 낮게 오른다. */
  function needFor(level) {
    var lv = Math.max(1, level || 1);
    return Math.round(420 + (lv - 1) * 150 + (lv - 1) * (lv - 1) * 12);   /* Lv.n → n+1 에 필요한 XP */
  }
  function levelOf(xp) {
    var lv = 1, rest = Math.max(0, xp || 0);
    while (lv < 99 && rest >= needFor(lv)) { rest -= needFor(lv); lv += 1; }
    return lv;
  }
  /** v1.5.4 곡선(220 + 70(n-1) + 6(n-1)²)의 레벨 — v1.5.6 에서 곡선을 바꿀 때 기존 레벨 보존용 */
  function prevLevelOf(xp) {
    var lv = 1, rest = Math.max(0, xp || 0);
    while (lv < 99 && rest >= (220 + (lv - 1) * 70 + (lv - 1) * (lv - 1) * 6)) {
      rest -= (220 + (lv - 1) * 70 + (lv - 1) * (lv - 1) * 6); lv += 1;
    }
    return lv;
  }
  /** v1.5.4 이전 곡선(100 + 60(n-1)) — 업데이트 때 기존 레벨을 잃지 않도록 한 번만 쓴다 */
  function legacyLevelOf(xp) {
    var lv = 1, rest = Math.max(0, xp || 0);
    while (lv < 99 && rest >= (100 + (lv - 1) * 60)) { rest -= (100 + (lv - 1) * 60); lv += 1; }
    return lv;
  }
  /** Lv.n 까지 필요한 누적 XP(새 곡선) */
  function xpToReach(level) {
    var n = Math.max(1, Math.floor(level || 1)), sum = 0;
    for (var i = 1; i < n; i++) sum += needFor(i);
    return sum;
  }
  /** 특정 XP 값의 레벨·진행도 — 결과 화면의 게이지가 '오르기 전 → 오른 뒤'를 계산할 때 쓴다 */
  function levelInfoFor(xpRaw) {
    var xp = Math.max(0, xpRaw || 0);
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
  function levelInfo() { return levelInfoFor(S.xp || 0); }
  function addXp(n) {
    var from = levelInfo().level;
    S.xp = Math.max(0, (S.xp || 0) + Math.max(0, Math.round(n || 0)));
    var to = levelOf(S.xp);
    save();
    return { from: from, to: to, up: to > from, xp: S.xp, info: levelInfo() };
  }
  /* ---------- 레벨 구간 (v1.5.1) ----------
     문항마다 level(1~10)이 있다. 플레이어 레벨 L 이면 L-1 · L 레벨 문항을 낸다.
     (Lv.1 은 Lv.1 문항만) 그래서 처음엔 쉬운 문항, 오를수록 어려운 문항이 나온다.
     11레벨 이상은 원격 확장 팩(lv11.json = Lv.11~12)을 프리페치해서 이어 간다. */
  var LOCAL_LEVELS = 10;
  function localLevels() { return BANK.levels || LOCAL_LEVELS; }
  /** 플레이어 레벨 → 문항 레벨 구간 [lo, hi] */
  function levelBand(level) {
    var lv = Math.max(1, level || levelInfo().level);
    var hi = lv;
    var lo = Math.max(1, lv - 1);
    return [lo, hi];
  }
  /** 그 레벨에서 기대하는 문항 난이도(1~5) — 문항 데이터 분포와 같다(Lv.1~2=1 · 3~4=2 · 5~6=3 · 7~8=4 · 9~10=5) */
  function expectedDiff(level) {
    var lv = Math.max(1, Math.floor(level || 1));
    return Math.max(1, Math.min(5, Math.ceil(lv / 2)));
  }
  /** 레벨에 맞는 출제 풀 — 구간 안에서 상위 레벨·어려운 문항에 가중치를 준다
      v1.5.7 #6460 — 레벨이 오를수록 difficulty 가 높은 문항 비중을 높인다.
      기대 난이도(expectedDiff) 이상인 문항은 풀에 한 번 더 들어가 뽑힐 확률이 커진다. */
  function poolForLevel(items, level) {
    var band = levelBand(level);
    var lo = band[0], hi = band[1];
    var want = expectedDiff(level);
    var out = [], has = 0;
    (items || []).forEach(function (item) {
      if (!item) return;
      var ql = item.level || 1;
      if (ql < lo || ql > hi) return;
      has += 1;
      out.push(item);
      if (ql === hi) out.push(item);
      if ((item.difficulty || 2) >= want) out.push(item);   /* #6460 어려운 문항 가중 */
    });
    /* 구간 안에 문항이 모자라면(팩을 아직 못 받았거나 주제 풀이 작을 때) 가장 가까운 레벨로 넓힌다 */
    if (has < SET_SIZE * 2) {
      (items || []).forEach(function (item) {
        if (!item) return;
        var ql = item.level || 1;
        if (ql >= lo && ql <= hi) return;
        if (ql === lo - 1 || ql === hi + 1) out.push(item);
      });
    }
    /* 그래도 모자라면(레벨 13+ 등 팩 범위 밖) 은행에서 가장 높은 레벨 문항부터 —
       예전처럼 은행 전체를 섞으면 상위 스테이지에서 쉬운 문항이 다시 나온다(#6460) */
    if (out.length < SET_SIZE) {
      var maxLv = 0;
      (items || []).forEach(function (item) { if (item && (item.level || 1) > maxLv) maxLv = item.level || 1; });
      (items || []).forEach(function (item) {
        if (!item) return;
        if ((item.level || 1) < maxLv - 1) return;
        out.push(item);
        if ((item.difficulty || 2) >= 4) out.push(item);
      });
      if (out.length < SET_SIZE) {
        (items || []).forEach(function (item) { if (item) out.push(item); });
      }
    }
    return out;
  }

  /** 이 레벨 문항을 몇 개 풀었는지 — 단계별 정복 진행(레벨당 100문항) */
  function levelProgress(level) {
    var lv = Math.max(1, level || levelInfo().level);
    var total = 0, solved = 0;
    (BANK.items || []).forEach(function (item) {
      if ((item.level || 1) !== lv) return;
      total += 1;
      if (histOf(item.id)) solved += 1;
    });
    return { level: lv, total: total, solved: solved, pct: total ? Math.round(solved / total * 100) : 0 };
  }
  /** v1.7.1 — 스테이지 10단계에 들어섰는지: 단계별 게임 10단계(진입·클리어) 또는 주제별 10단계 이상 */
  function stage10Open() {
    if (dailyStageLevel() >= 10) return true;
    if ((S.packNeed || 0) >= 10) return true;
    for (var i = 0; i < CATS.length; i++) {
      if (frontier(CATS[i]) >= 10) return true;
    }
    return false;
  }
  /** v1.7.1 — 단계 10 이상 진입을 기록한다(지도에서 10단계 노드를 바로 누른 경우 등) */
  function noteStageLevel(level) {
    var lv = Math.floor(Number(level) || 0);
    if (lv >= 10 && (S.packNeed || 0) < 10) { S.packNeed = Math.min(12, lv); save(); return true; }
    return false;
  }
  /** 레벨 10 문항을 다 풀었는지 / 11레벨 이상에 도전하는지 / 스테이지 10단계에 들어섰는지 — 프리페치 신호 */
  function needsPack() {
    var lv = levelInfo().level;
    if (lv >= localLevels()) return true;
    var lp = levelProgress(localLevels());
    if (lp.total > 0 && lp.solved >= lp.total) return true;
    return stage10Open();
  }
  /** 팩을 고를 때 쓰는 레벨 — 프로필 레벨과 스테이지 10단계 신호를 합친다 */
  function packLevel() {
    var lv = Math.max(1, levelInfo().level);
    var lp = levelProgress(localLevels());
    if (stage10Open() || (lp.total > 0 && lp.solved >= lp.total)) lv = Math.max(lv, localLevels());
    return lv;
  }

  /* v1.5.6 #6284 — 콤보 보너스도 절제(최대 +6). 한 판 만점이 약 130~170 XP */
  function xpForAnswer(item, combo) {
    var d = (item && item.difficulty) || 2;
    return XP_BASE + d * 2 + Math.min(6, Math.max(0, combo || 0) * 2);
  }

  /* ---------- PvP 프로필 ---------- */
  function setIdentity(uid, nick) {
    S.uid = uid || '';
    /* 규칙(users.nick ≤ 20자)과 맞춘다 — 넘치면 문서 쓰기가 통째로 거부된다 */
    S.nick = String(nick || '').slice(0, 20);
    save();
  }
  function setGuest(v) { S.guest = !!v; save(); }
  function identity() {
    return { uid: S.uid || '', nick: S.nick || '', email: S.email || '', level: levelInfo().level, xp: S.xp || 0, rating: S.rating || RATING_START };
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
    /* v1.7.3 #7917 — 1:1 대결 트로피: 승리 +3 · 무승부 +1 · 패배 -2 (패배는 광고로 되돌릴 수 있다) */
    var trophyDelta = result === 'win' ? 3 : (result === 'lose' ? -2 : 1);
    var beforeTrophy = S.trophies || 0;
    S.trophies = Math.max(0, beforeTrophy + trophyDelta);
    var appliedTrophy = S.trophies - beforeTrophy;
    save();
    return { delta: delta, rating: S.rating, before: my, trophy: appliedTrophy };
  }
  /** v1.7.3 — 홈 상단 표시용 트로피 개수(프로필의 트로피와 같은 기준) */
  function trophyCount() {
    var st = 0;
    CATS.forEach(function (c) { st += topicDone(c); });
    return (S.trophies || 0) + (S.wins || 0) + st;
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
  /* v1.7.0 — 12칸 가운데 5·9번째만 4지선다(한 판에 4지선다 2문제) */
  var MODE_SLOTS = ['c', 'c', 'c', 'c', 'm', 'c', 'c', 'c', 'm', 'c', 'c', 'c'];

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
      rec: isRecent(item.id) ? 1 : 0,          /* 최근에 낸 문항은 뒤로 */
      last: h.last || '0000-00-00',
      tie: r()
    };
  }

  /**
   * pool 에서 size 문제를 골라 ref 배열 [{id, m}] 로 돌려준다.
   * 1순위 신규 → 2순위 교차 변형(오래된/오답 우선). pool 이 작아도 항상 size 를 채운다.
   */
  function composeRefs(pool, seedStr, size, modeOffset) {
    size = size || SET_SIZE;
    modeOffset = modeOffset || 0;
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
      if (A.rec !== B.rec) return A.rec - B.rec;       // 최근에 낸 문항은 뒤로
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
      var want = MODE_SLOTS[(i + modeOffset) % MODE_SLOTS.length] === 'm' ? 'choice' : 'choseong';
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

  /* v1.7.0 — 한 판 12문제를 12개 주제에서 1문제씩 고르게. 주제 안에서 신규 → 안 푼 지 오래된 순.
     주제가 모자라면(문항 수 부족) 남는 자리는 전체 풀에서 채운다. */
  function balancedRefs(seedStr, per, level) {
    per = per || 1;
    var lvPlay = level || levelInfo().level;
    var out = [], used = {};
    var r = rng(seedOf(String(seedStr) + '|bal'));
    CATS.forEach(function (cat, ci) {
      var pool = poolForLevel(itemsOf(cat), lvPlay);
      /* 레벨 구간에 그 주제 문항이 모자라면 주제 전체에서 고른다 */
      if (pool.length < per) pool = itemsOf(cat).slice();
      composeRefs(pool, seedStr + '|' + cat + '|' + ci, per, ci * per).forEach(function (ref) {
        if (out.length < CATS.length * per && !used[ref.id]) { used[ref.id] = 1; out.push(ref); }
      });
    });
    /* 주제가 5개보다 적거나 문항이 부족하면 나머지는 전체에서 */
    if (out.length < CATS.length * per) {
      composeRefs(poolForLevel(BANK.items, lvPlay), seedStr + '|fill', CATS.length * per).forEach(function (ref) {
        if (out.length < CATS.length * per && !used[ref.id]) { used[ref.id] = 1; out.push(ref); }
      });
    }
    /* 섞은 뒤 4지선다는 5·9번 칸(=MODE_SLOTS 규칙)에 다시 앉힌다 — 한 판에 늘 2문제 */
    var mixed = shuffle(out, r);
    var picks = [], rest = [];
    mixed.forEach(function (ref) { (ref.m === 'choice' ? picks : rest).push(ref); });
    var res = [], oi = 0, pi = 0;
    for (var i = 0; i < CATS.length * per; i++) {
      if ((i === 4 || i === 8) && pi < picks.length) res.push(picks[pi++]);
      else if (oi < rest.length) res.push(rest[oi++]);
      else if (pi < picks.length) res.push(picks[pi++]);
      else if (rest.length) res.push(rest[i % rest.length]);
    }
    /* 남은 4지선다(3개 이상)는 뒤 칸에 채운다 */
    while (res.length < CATS.length * per && pi < picks.length) res.push(picks[pi++]);
    return res;
  }

  /* 특정 날짜 데일리 편성(config/daily_schedule)이 있으면 그 문항을 먼저 쓰고,
     10개가 모자라면 무한 엔진이 채운다. 한 날짜의 세트는 그날 안에서 고정된다.
     v1.6.6 #7388 — level 을 주면 그 단계(레벨)의 문항으로 편성한다. 전에는 늘
     '지금 도전할 단계(dailyStageLevel)' 하나로만 뽑아서, 지도에서 지난 단계를 다시 풀어도
     문항이 현재 진행 레벨 것으로 나왔다. */
  function dailySet(dateKey, nonce, level) {
    var day = S.days[dateKey];
    var lvPlay = Math.max(1, Math.floor(Number(level) || 0) || dailyStageLevel());
    /* 이어 풀기(회차 없음)는 저장된 편성을 그대로, 새 판(회차)은 매번 새로 뽑는다 */
    if (!nonce && day && day.set && day.set.length && (!day.setLv || day.setLv === lvPlay)) {
      return materializeAll(day.set);
    }
    if (!nonce && setCache['d:' + dateKey + '|L' + lvPlay]) return materializeAll(setCache['d:' + dateKey + '|L' + lvPlay]);

    var refs = [], used = {};
    var ids = (window.Remote && Remote.scheduleFor) ? Remote.scheduleFor(dateKey) : null;
    if (ids && ids.length) {
      ids.forEach(function (id) {
        var item = byId[id];
        if (item && isPublished(item) && !used[id]) { used[id] = 1; refs.push({ id: id, m: item.answerMode }); }
      });
    }
    if (refs.length < SET_SIZE) {
      /* v1.7.0 — 12개 주제에서 1문제씩(총 12문제) */
      balancedRefs('daily|' + dateKey + '|r' + (nonce || 0), 1, lvPlay).forEach(function (ref) {
        if (refs.length < SET_SIZE && !used[ref.id]) { used[ref.id] = 1; refs.push(ref); }
      });
    }
    if (refs.length < SET_SIZE) {
      /* v1.6.2 #6908 — 단계별 게임은 도전 중인 단계(레벨)의 문제로 낸다 */
      composeRefs(poolForLevel(BANK.items, lvPlay), 'daily|' + dateKey + '|r' + (nonce || 0), SET_SIZE).forEach(function (ref) {
        if (refs.length < SET_SIZE && !used[ref.id]) { used[ref.id] = 1; refs.push(ref); }
      });
    }
    setCache['d:' + dateKey + '|L' + lvPlay] = refs;
    if (day) { day.set = refs; day.setLv = lvPlay; save(); }
    return materializeAll(refs);
  }
  function stageSet(cat, n, nonce) {
    /* v1.5.7 #6460 — 스테이지 번호가 높을수록 문항 레벨도 함께 올린다(4단계마다 +1, 최대 10).
       플레이어 레벨이 더 높으면 그쪽을 쓴다. */
    var lv = Math.max(levelInfo().level, stageLevelFor(n));
    /* 회차(nonce)가 있으면 매번 새로 뽑고, 없으면 같은 판을 다시 보여 준다 */
    var key = 's:' + cat + '|' + n + '|L' + lv + (nonce ? '|r' + nonce : '');
    if (!setCache[key]) {
      setCache[key] = composeRefs(poolForLevel(itemsOf(cat), lv),
        'stage|' + cat + '|' + n + '|L' + lv + (nonce ? '|r' + nonce : ''), SET_SIZE);
    }
    return materializeAll(setCache[key]);
  }
  /** 스테이지 번호 → 문항 레벨 하한 (1단계~4단계 1 · 5~8 2 · … 37단계+ 10) */
  function stageLevelFor(stage) {
    var n = Math.max(1, Math.floor(stage || 1));
    return Math.min(localLevels(), 1 + Math.floor((n - 1) / 4));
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
  /** v1.8.7 — 지난 결과 한 줄. 같은 날짜를 다시 풀면 더 좋은 기록(맞힌 수 → 점수)을 남긴다. */
  function finishDay(dateKey, correct, score, extra) {
    var d = beginDay(dateKey);
    var firstDone = !d.done;
    d.done = true; d.correct = correct; d.score = score;
    if (dateKey === UI.date.today()) bumpStreak(dateKey);
    /* v1.8.7 — 날짜별 결과 로그. 단계·XP·코인도 함께 남겨 '지난 결과'에서 그날 판을 다시 본다. */
    extra = extra || {};
    S.dayResults = S.dayResults || {};
    var prev = S.dayResults[dateKey] || null;
    var rec = {
      date: dateKey,
      stage: Math.max(1, Math.floor(Number(extra.stage) || Number(d.stage) || Number(d.setLv) || 1)),
      correct: Math.max(0, Math.floor(Number(correct) || 0)),
      total: Math.max(1, Math.floor(Number(extra.total) || SET_SIZE)),
      score: Math.max(0, Math.floor(Number(score) || 0)),
      xp: Math.max(0, Math.floor(Number(extra.xp) || 0)),
      coins: Math.max(0, Math.floor(Number(extra.coins) || 0)),
      done: true,
      at: Number(extra.at) || Date.now()
    };
    rec.stars = stageStars(rec.correct, rec.total);
    // 마지막 진행 상태는 다음 판에서 바뀐다. 최고 기록의 오답 ID만 기기에 따로 보관한다.
    if (d.results && d.results.length === rec.total) {
      rec.wrongIds = d.results.filter(function (x) { return !x.ok; }).map(function (x) { return x.id; });
    }
    /* 다시 풀었을 때: 이번 기록이 더 좋으면 갱신, 아니면 XP·코인만 더한다(그날 실제 획득 합계). */
    if (prev) {
      rec.xp = Math.max(0, Number(prev.xp) || 0) + rec.xp;
      rec.coins = Math.max(0, Number(prev.coins) || 0) + rec.coins;
      var better = rec.correct > prev.correct || (rec.correct === prev.correct && rec.score >= (Number(prev.score) || 0));
      if (!better) {
        rec.correct = Math.max(0, Number(prev.correct) || 0);
        rec.score = Math.max(0, Number(prev.score) || 0);
        rec.total = Math.max(1, Number(prev.total) || SET_SIZE);
        rec.stage = Math.max(1, Number(prev.stage) || 1);
        rec.wrongIds = prev.wrongIds;
        rec.stars = stageStars(rec.correct, rec.total);
      }
    }
    S.dayResults[dateKey] = rec;
    pruneDayResults();
    save();
    /* v1.7.2 #7777 — 오늘의 문제 첫 완주 +4P */
    if (firstDone) addPassPts(4);
  }

  /** 최근 60일만 남긴다(저장소·동기화 크기). 오래된 날짜부터 지운다. */
  function pruneDayResults() {
    S.dayResults = S.dayResults || {};
    var keys = Object.keys(S.dayResults).filter(function (k) { return /^\d{4}-\d{2}-\d{2}$/.test(k); }).sort();
    var cut = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(UI.date.today()), -60));
    keys.forEach(function (k) {
      if (k < cut) delete S.dayResults[k];
    });
    var keep = Object.keys(S.dayResults).sort();
    while (keep.length > 60) { delete S.dayResults[keep.shift()]; }
    return S.dayResults;
  }

  /** v1.8.7 — 지난 결과 목록(최신 날짜 먼저). 이 기기의 days 기록이 있으면 그쪽 맞힌 수를 쓴다. */
  function resultWrongIds(dateKey) {
    var r = S.dayResults[dateKey];
    if (!r) return null;
    if (Array.isArray(r.wrongIds)) return r.wrongIds.slice();
    // 구버전은 단계와 성적까지 동일한 완주 기록만 사용한다.
    var d = S.days[dateKey];
    if (!d || !d.done || d.stage !== r.stage || d.correct !== r.correct || d.score !== r.score ||
        !d.results || d.results.length !== r.total) return null;
    return d.results.filter(function (x) { return !x.ok; }).map(function (x) { return x.id; });
  }

  function resultLog(limit) {
    S.dayResults = S.dayResults || {};
    var out = [];
    Object.keys(S.dayResults).forEach(function (k) {
      var r = S.dayResults[k];
      if (!r || !/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
      var d = S.days[k];
      var correct = Math.max(0, Math.floor(Number(r.correct) || 0));
      var total = Math.max(1, Math.floor(Number(r.total) || SET_SIZE));
      var score = Math.max(0, Math.floor(Number(r.score) || 0));
      out.push({
        date: k, stage: Math.max(1, Math.floor(Number(r.stage) || 1)),
        correct: correct, total: total, stars: stageStars(correct, total), score: score,
        xp: Math.max(0, Math.floor(Number(r.xp) || 0)), coins: Math.max(0, Math.floor(Number(r.coins) || 0)),
        done: true, inProgress: !!(d && !d.done && d.results && d.results.length),
        local: !!(d && d.results && d.results.length), at: Number(r.at) || 0
      });
    });
    out.sort(function (a, b) { return a.date < b.date ? 1 : (a.date > b.date ? -1 : 0); });
    return limit ? out.slice(0, limit) : out;
  }

  /** v1.8.7 — 홈 '지난 결과' 칸 부제: 오늘 기록 → '오늘 N/12', 없으면 어제/최근 기록, 없으면 안내 */
  function resultSummary() {
    var log = resultLog(30);
    var t = UI.date.today();
    var today = null;
    for (var i = 0; i < log.length; i++) if (log[i].date === t) { today = log[i]; break; }
    var latest = today || log[0] || null;
    var days = log.length;
    var label = today ? ('오늘 ' + today.correct + '/' + today.total) : (latest ? (UI.date.shortDate(latest.date) + ' ' + latest.correct + '/' + latest.total) : '아직 기록이 없어요');
    return { today: today, latest: latest, days: days, label: label, log: log };
  }

  /** v1.8.7 — 계정에서 받은 날짜별 결과를 이 기기 기록과 합친다(날짜별 더 좋은 기록 우선). */
  function mergeCloudDayResults(src) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) return { changed: 0 };
    S.dayResults = S.dayResults || {};
    var changed = 0;
    Object.keys(src).forEach(function (k) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(k)) return;
      var c = src[k];
      if (!c || typeof c !== 'object') return;
      var mine = S.dayResults[k] || null;
      var rec = {
        date: k,
        stage: Math.max(1, Math.floor(Number(c.stage) || 1)),
        correct: Math.max(0, Math.floor(Number(c.correct) || 0)),
        total: Math.max(1, Math.floor(Number(c.total) || SET_SIZE)),
        score: Math.max(0, Math.floor(Number(c.score) || 0)),
        xp: Math.max(0, Math.floor(Number(c.xp) || 0)),
        coins: Math.max(0, Math.floor(Number(c.coins) || 0)),
        done: true, at: Number(c.at) || 0
      };
      if (mine) {
        var better = rec.correct > (Number(mine.correct) || 0) ||
          (rec.correct === (Number(mine.correct) || 0) && rec.score > (Number(mine.score) || 0));
        if (!better) {
          rec.correct = Math.max(0, Number(mine.correct) || 0);
          rec.score = Math.max(0, Number(mine.score) || 0);
          rec.total = Math.max(1, Number(mine.total) || SET_SIZE);
          rec.stage = Math.max(1, Number(mine.stage) || 1);
          rec.wrongIds = mine.wrongIds;
        }
        rec.xp = Math.max(Number(mine.xp) || 0, rec.xp);
        rec.coins = Math.max(Number(mine.coins) || 0, rec.coins);
        rec.at = Math.max(Number(mine.at) || 0, rec.at);
      }
      rec.stars = stageStars(rec.correct, rec.total);
      var before = mine ? JSON.stringify(mine) : '';
      if (before !== JSON.stringify(rec)) { S.dayResults[k] = rec; changed += 1; }
    });
    pruneDayResults();
    if (changed) save();
    return { changed: changed };
  }

  /** v1.8.7 — 계정에 올릴 날짜별 결과(최근 40일 · Firestore 필드 이름 규칙에 맞는 키만) */
  function dayResultsState() {
    pruneDayResults();
    var out = {};
    Object.keys(S.dayResults).sort().slice(-40).forEach(function (k) {
      var r = S.dayResults[k]; if (!r) return;
      out[k] = {
        date: k, stage: Math.max(1, Math.floor(Number(r.stage) || 1)),
        correct: Math.max(0, Math.floor(Number(r.correct) || 0)),
        total: Math.max(1, Math.floor(Number(r.total) || SET_SIZE)),
        score: Math.max(0, Math.floor(Number(r.score) || 0)),
        xp: Math.max(0, Math.floor(Number(r.xp) || 0)),
        coins: Math.max(0, Math.floor(Number(r.coins) || 0)),
        stars: Math.max(0, Math.min(3, Math.floor(Number(r.stars) || 0))),
        done: true, at: Number(r.at) || 0
      };
    });
    return out;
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
  function noteShown(id) {
    if (!id) return;
    S.recent = (S.recent || []).filter(function (x) { return x !== id; });
    S.recent.push(id);
    if (S.recent.length > 40) S.recent = S.recent.slice(-40);
  }
  function isRecent(id) { return (S.recent || []).indexOf(id) >= 0; }
  /** 새 판 회차 — 같은 레벨/오늘의 12문제도 이 값이 달라져 매번 다른 문제가 나온다 */
  function nextRun() { S.runSeq = (S.runSeq || 0) + 1; save(); return S.runSeq; }
  function reviewAmount(n) { return Math.round((n || 0) * 0.6); }
  function recordAnswer(item, ok, how, deferPass) {
    noteShown(item && item.id);
    S.stats.a += 1;
    if (ok) S.stats.c += 1;
    var c = S.stats.cats[item.category] = S.stats.cats[item.category] || { a: 0, c: 0 };
    c.a += 1; if (ok) c.c += 1;
    noteAnswer(item, ok, how);
    save();
    /* v1.7.2 #7777 — 패스 포인트: 정답 1개 +1P */
    if (ok && !deferPass) addPassPts(1);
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
  function reviewList(category) {
    return S.wrong.filter(function (w) {
      return (category === '전체' || w.cat === category) && q(w.id);
    });
  }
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
    var newlyDone = !prev.done && correct >= STAGE_PASS;
    S.stages[key] = {
      best: Math.max(prev.best || 0, best),
      correct: correct,
      done: !!(prev.done || correct >= STAGE_PASS),
      at: UI.date.today()
    };
    save();
    /* v1.7.2 #7777 — 주제별 단계 첫 통과 +4P */
    if (newlyDone) addPassPts(4);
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

  /* ---------- 단계별 게임(스테이지) 진행도 — v1.6.2 #6908 ----------
     박종철 님 "스테이지 1레벨 10개 다 맞추고 홈으로 왔는데 모두다 아직 1레벨이야".
     프로필 XP 레벨(levelInfo) 과 별개로, 단계별 게임에서 STAGE_PASS 이상 맞힌 단계를
     하나씩 올려 간다. 홈 지도의 '지금 여기'와 게임 모드 ① 표시가 이 값을 따른다. */
  function dailyStageCleared() { return Math.max(0, S.dailyStage || 0); }
  /** 지금 도전할 단계별 게임 레벨(= 클리어한 마지막 레벨 + 1) */
  function dailyStageLevel() { return dailyStageCleared() + 1; }
  function dailyStageBest(n) {
    var b = (S.dailyStageBest || {})[String(n)];
    return typeof b === 'number' ? b : (n <= dailyStageCleared() ? STAGE_PASS : 0);
  }
  /** 단계별 게임 한 판 결과 반영 — STAGE_PASS 이상이면 그 단계 클리어(다음 단계 해금) */
  function finishDailyStage(level, correct) {
    var lv = Math.max(1, Math.floor(level || 0) || dailyStageLevel());
    var c = Math.max(0, correct || 0);
    if (!S.dailyStageBest) S.dailyStageBest = {};
    S.dailyStageBest[String(lv)] = Math.max(dailyStageBest(lv), c);
    var advanced = c >= STAGE_PASS && lv >= dailyStageLevel();
    if (advanced) S.dailyStage = lv;
    save();
    /* v1.7.2 #7777 — 단계별 게임 새 단계 통과 +5P */
    if (advanced) addPassPts(5);
    return c >= STAGE_PASS;
  }

  /** 스테이지 별 개수 — v1.7.0 #7459: 12문제 만점 3 · 11문제 2 · 10문제 1 · 9문제 이하 0(미통과).
      total 이 12가 아니면(오답 다시 풀기 등) 12문제 기준으로 환산해 같은 기준을 쓴다. */
  function stageStars(correct, total) {
    var t = Math.max(1, Math.floor(Number(total) || 12));
    var c = Math.max(0, Math.floor(Number(correct) || 0));
    var n = (t === 12) ? c : Math.round(c / t * 12);
    return n >= 12 ? 3 : (n >= 11 ? 2 : (n >= STAGE_PASS ? 1 : 0));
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
    /* 아이템 종류가 처음 생기는 경우(열쇠·소환권 등)에도 0에서 더해 준다 */
    if (!kind) return 0;
    if (!S.items || typeof S.items !== 'object') S.items = {};
    S.items[kind] = Math.max(0, (Number(S.items[kind]) || 0) + (n || 0));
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
    var kept = claimed || S.attDate === y;      /* 오늘 받았거나 어제까지 이어짐 */
    var next = kept ? (S.attDay % 7) + 1 : 1;
    var tomorrow = UI.date.parseKey(t).getTime() + 86400000;
    return {
      today: t,
      claimed: claimed,
      /* v1.6.3 — 마지막으로 받은 Day. 오늘 아직 안 받아도 지난 날짜는 '받음'으로 보여야 한다
         (전에는 current 가 0 이 되어 Day1~3 이 '대기'로 바뀌었다) */
      current: kept ? S.attDay : 0,
      lastDay: kept ? S.attDay : 0,
      nextDay: next,
      shield: itemCount('shield'),
      rewards: ATT_REWARDS,
      msLeft: Math.max(0, tomorrow - Date.now())
    };
  }
  function claimAttendance(adDouble) {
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
    var doubled = !!adDouble;
    if (doubled) S.attAdDate = t;
    save();
    var got = grant(reward);
    /* v1.7.3 #7851 — 광고 보고 2배 받기: 당일 보상을 한 번 더 지급(아이템·코인 모두 2배) */
    if (doubled) {
      var extra = grant(reward);
      got.coins = (got.coins || 0) + (extra.coins || 0);
      Object.keys(extra.items || {}).forEach(function (k) { got.items[k] = (got.items[k] || 0) + extra.items[k]; });
    }
    return { ok: true, day: day, reward: reward, got: got, shielded: shielded, doubled: doubled };
  }
  /** v1.7.3 #7917 — 연속 출석이 끊겼을 때(하루 이상 빠짐) 복구 가능 여부와 직전 연속 일수 */
  function streakRestoreState() {
    var t = UI.date.today();
    var last = S.streak && S.streak.last;
    var count = (S.streak && S.streak.count) || 0;
    if (!last || count <= 0) return { available: false, count: count, gap: 0, last: last || '' };
    var gap = UI.date.daysBetween(last, t);
    return { available: gap >= 2, count: count, gap: gap, last: last };
  }
  function restoreStreak() {
    var st = streakRestoreState();
    if (!st.available) return { ok: false, reason: st.gap <= 1 ? 'live' : 'none' };
    var t = UI.date.today();
    var y = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(t), -1));
    S.streak.last = y;
    /* 출석 7일 트랙은 S.attDate 를 본다. 어제 받은 것으로 이어 주어야 오늘 출석이 다음 날로 쌓인다 */
    if (S.attDate !== t) S.attDate = y;
    save();
    return { ok: true, count: S.streak.count, last: y };
  }
  /** v1.7.3 #7851 — 오늘 출석 2배 광고를 이미 썼는지 */
  function attendanceAdUsed() { return S.attAdDate === UI.date.today(); }

  /* ---------- v1.7.3 #7851 — 상점 일일 무료 보상(광고 보고 받기 · 하루 3회) ---------- */
  var SHOP_AD_MAX = 3;
  var SHOP_AD_COINS = 80;
  function shopAdState() {
    var t = UI.date.today();
    var used = (S.shopAdDate === t) ? Math.max(0, Math.floor(S.shopAdUsed || 0)) : 0;
    return { used: used, left: Math.max(0, SHOP_AD_MAX - used), max: SHOP_AD_MAX, coins: SHOP_AD_COINS, done: used >= SHOP_AD_MAX };
  }
  /** 광고 보상 — 코인 +80 & 보유 캐릭터 중 랜덤 조각 +1. 하루 3회. */
  function shopAdReward() {    var st = shopAdState();
    if (st.left <= 0) return { ok: false, reason: 'done' };
    var t = UI.date.today();
    if (S.shopAdDate !== t) { S.shopAdDate = t; S.shopAdUsed = 0; }
    S.shopAdUsed = Math.max(0, Math.floor(S.shopAdUsed || 0)) + 1;
    addCoins(SHOP_AD_COINS);
    var shard = null;
    var chars = charList().filter(function (c) { return isMascotUnlocked(c.id); });
    if (chars.length) {
      var pick = chars[Math.floor(Math.random() * chars.length)];
      var got = addShards(pick.id, 1);
      shard = { id: pick.id, name: (got && got.name) || pick.name, n: 1, completed: !!(got && got.completed) };
    }
    save();
    return { ok: true, coins: SHOP_AD_COINS, shard: shard, left: shopAdState().left };
  }
  /* ---------- v1.7.3 #7980·#7991 — 올인원 스킵 패스 10회/1시간 쿨다운 · 보상형 하루 50회 상한 ---------- */
  var AD_DAILY_MAX = 50;
  var AD_SKIP_MAX = 10;
  var AD_SKIP_COOLDOWN_MS = 3600000;
  function adDailyNorm() {
    var t = today();
    if (!S.adDaily || typeof S.adDaily !== 'object') S.adDaily = { date: t, count: 0 };
    if (S.adDaily.date !== t) { S.adDaily = { date: t, count: 0 }; save(); }
    return S.adDaily;
  }
  function adDailyState() {
    var o = adDailyNorm();
    var c = Math.max(0, Math.floor(o.count || 0));
    return { date: o.date, count: c, left: Math.max(0, AD_DAILY_MAX - c), max: AD_DAILY_MAX, reached: c >= AD_DAILY_MAX };
  }
  function adDailyUse() {
    var o = adDailyNorm();
    if ((o.count || 0) >= AD_DAILY_MAX) return { ok: false, count: o.count, left: 0 };
    o.count = (o.count || 0) + 1;
    save();
    return { ok: true, count: o.count, left: Math.max(0, AD_DAILY_MAX - o.count) };
  }
  function adSkipNorm() {
    if (!S.adSkip || typeof S.adSkip !== 'object' || Array.isArray(S.adSkip)) S.adSkip = { left: AD_SKIP_MAX, cooldownUntil: 0 };
    if (typeof S.adSkip.left !== 'number') S.adSkip.left = AD_SKIP_MAX;
    if (typeof S.adSkip.cooldownUntil !== 'number') S.adSkip.cooldownUntil = 0;
    if (S.adSkip.cooldownUntil && Date.now() >= S.adSkip.cooldownUntil) {
      S.adSkip.left = AD_SKIP_MAX; S.adSkip.cooldownUntil = 0; save();
    }
    return S.adSkip;
  }
  function adSkipState() {
    if (!S.skipAllAds) return { on: false, left: 0, cooldownUntil: 0, cooldownLeft: 0, canSkip: false, max: AD_SKIP_MAX };
    var o = adSkipNorm();
    var cd = o.cooldownUntil ? Math.max(0, Math.ceil((o.cooldownUntil - Date.now()) / 1000)) : 0;
    var left = Math.max(0, Math.floor(o.left || 0));
    return { on: true, left: left, cooldownUntil: o.cooldownUntil || 0, cooldownLeft: cd, canSkip: left > 0 && cd <= 0, max: AD_SKIP_MAX };
  }
  function adSkipUse() {
    if (!S.skipAllAds) return { ok: false, reason: 'off' };
    var o = adSkipNorm();
    if ((o.left || 0) <= 0) {
      return { ok: false, reason: 'cooldown', cooldownLeft: Math.max(0, Math.ceil(((o.cooldownUntil || 0) - Date.now()) / 1000)) };
    }
    o.left = Math.max(0, o.left - 1);
    if (o.left <= 0) o.cooldownUntil = Date.now() + AD_SKIP_COOLDOWN_MS;
    save();
    return { ok: true, left: o.left, cooldownUntil: o.cooldownUntil || 0 };
  }
  function adSkipResetDebug() { S.adSkip = { left: AD_SKIP_MAX, cooldownUntil: 0 }; save(); return adSkipState(); }

  /** v1.7.3 — 오답 되돌리기(광고 다시 풀기). 이번 오답으로 늘어난 기록만 되돌린다. */
  function undoAnswer(item, opts) {
    if (!item) return;
    opts = opts || {};
    if (S.stats && S.stats.a > 0) S.stats.a -= 1;
    var c = S.stats && S.stats.cats ? S.stats.cats[item.category] : null;
    if (c && c.a > 0) c.a -= 1;
    var h = S.hist[item.id];
    if (h) {
      h.n = Math.max(0, (h.n || 0) - 1);
      if (opts.how === 'giveup') h.giveup = Math.max(0, (h.giveup || 0) - 1);
      else h.wrong = Math.max(0, (h.wrong || 0) - 1);
    }
    if (opts.wrongAdded) removeWrong(item.id);
    save();
  }
  /** v1.7.3 — 통과 못한 판에 1문제 더 풀기: 같은 단계·같은 종류의 새 문항 하나 */
  function canExtraQuestion(sum) {
    if (!sum || sum.reviewing || sum.extraUsed || sum.total !== SET_SIZE) return false;
    var kind = sum.kind === 'again' ? sum.srcKind : sum.kind;
    return (kind === 'daily' || kind === 'stage') && sum.correct === STAGE_PASS - 1;
  }

  function extraQuestion(sum) {
    if (!sum) return null;
    var used = {};
    (sum.items || []).forEach(function (x) { if (x && x.id) used[x.id] = 1; });
    (sum.results || []).forEach(function (x) { if (x && x.id) used[x.id] = 1; });
    var isStage = sum.kind === 'stage' || (sum.kind === 'again' && sum.srcKind === 'stage');
    var pool = isStage
      ? poolForLevel(itemsOf(sum.cat), Math.max(levelInfo().level, stageLevelFor(sum.stage || 1)))
      : poolForLevel(BANK.items, sum.stage || dailyStageLevel());
    var fresh = pool.filter(function (it) { return !used[it.id]; });
    var arr = fresh.length ? fresh : pool;
    if (!arr.length) return null;
    var it = arr[Math.floor(Math.random() * arr.length)];
    return materialize({ id: it.id, m: it.answerMode });
  }

  /* ============================================================
     v1.5.0 — 4칸 타이머 보물상자
     ------------------------------------------------------------
     · 처음에는 4칸 모두 비어 있다.
     · 일반 퀴즈(오늘의 12문제·주제별·오답·지난 문제·한판 더)나 1:1 대결을
       끝낼 때 빈 칸이 있으면 등급(노멀·희귀·에픽·전설·초월)을 뽑아 1개 생긴다.
     · 탭 → 해제 타이머 시작(등급별 30초~15분) → 0초가 되면 '열기 가능'
     · 탭 → 풀스크린 개봉 연출 → '받기' 를 눌러야 코인·아이템·XP 지급 + 칸 비움.
     · 시간은 절대 시각(Date.now)으로 저장해 앱을 껐다 켜도 이어진다.
     ============================================================ */
  var CHEST_SLOTS = 4;
  /* v1.7.3 #7917·#7933 — 해금 시간 상향: 노멀 10분 · 희귀 1시간 · 에픽 2시간 · 전설 3시간 · 초월 4시간 */
  var CHEST_TIERS = [
    { key: 'normal', name: '노멀', weight: 42, wait: 600,   coins: 60,  items: {},                    xp: 10,  skip: 30,  color: '#C9A87C', edge: '#B4883C' },
    { key: 'rare',   name: '희귀', weight: 28, wait: 3600,  coins: 120, items: { syll: 1 },             xp: 20,  skip: 70,  color: '#7FC8B4', edge: '#4E9E88' },
    { key: 'epic',   name: '에픽', weight: 17, wait: 7200,  coins: 220, items: { remove: 1, meaning: 1 }, xp: 35,  skip: 140, color: '#A99AD8', edge: '#7E6CB8' },
    { key: 'legend', name: '전설', weight: 9,  wait: 10800, coins: 420, items: { syll: 2, time: 1 },     xp: 60,  skip: 260, color: '#E8B45C', edge: '#C08E3A', trophy: 1 },
    { key: 'myth',   name: '초월', weight: 4,  wait: 14400, coins: 800, items: { syll: 3, remove: 2, time: 2 }, xp: 120, skip: 420, color: '#E08FAE', edge: '#BC6489', trophy: 2 }
  ];
  /* v1.7.2 #7732·#7737 — 보물상자별 캐릭터 조각 드랍표
     한 상자당 조각 개수(최소~최대, 양 끝 포함)와 캐릭터 등급 확률(%).
     노멀 2~4(노멀 100) · 희귀 4~6(노멀 70·희귀 30) · 에픽 8~10(노멀 45·희귀 35·에픽 20) ·
     전설 9~11(노멀 20·희귀 30·에픽 30·전설 20) · 초월 10~12(희귀 20·에픽 35·전설 25·초월 20). */
  var CHEST_SHARD = {
    normal: { min: 2,  max: 4,  rates: { normal: 100 } },
    rare:   { min: 4,  max: 6,  rates: { normal: 70, rare: 30 } },
    epic:   { min: 8,  max: 10, rates: { normal: 45, rare: 35, epic: 20 } },
    legend: { min: 9,  max: 11, rates: { normal: 20, rare: 30, epic: 30, legend: 20 } },
    myth:   { min: 10, max: 12, rates: { rare: 20, epic: 35, legend: 25, myth: 20 } }
  };
  function chestTier(key) {
    for (var i = 0; i < CHEST_TIERS.length; i++) if (CHEST_TIERS[i].key === key) return CHEST_TIERS[i];
    return CHEST_TIERS[0];
  }
  function chestRollTier(rnd, stars) {
    var r = typeof rnd === 'number' ? rnd : Math.random();
    // 12문제 결과의 별점만 적용. 대결·기타 보상은 기존 가중치 유지.
    if (stars === 1) return chestTier(r < 0.6 ? 'normal' : 'rare');
    if (stars === 2) return chestTier(r < 0.6 ? 'rare' : 'epic');
    if (stars === 3) return chestTier(r < 0.6 ? 'epic' : (r < 0.9 ? 'legend' : 'myth'));
    var total = 0;
    CHEST_TIERS.forEach(function (t) { total += t.weight; });
    var acc = 0;
    for (var i = 0; i < CHEST_TIERS.length; i++) {
      acc += CHEST_TIERS[i].weight / total;
      if (r < acc) return CHEST_TIERS[i];
    }
    return CHEST_TIERS[CHEST_TIERS.length - 1];
  }
  function emptySlotIndex() {
    for (var i = 0; i < CHEST_SLOTS; i++) if (!S.chestSlots[i]) return i;
    return -1;
  }
  function slotStatus(slot, now) {
    if (!slot) return 'empty';
    if (slot.opened) return 'opened';          /* 개봉 연출 뒤 '받기' 대기 */
    if (!slot.until) return 'locked';          /* 아직 타이머를 걸지 않음 */
    return (now || Date.now()) >= slot.until ? 'ready' : 'charging';
  }
  function chestLeft(slot, now) {
    if (!slot || !slot.until) return 0;
    return Math.max(0, Math.ceil((slot.until - (now || Date.now())) / 1000));
  }
  /** 이번 판 완료로 상자가 하나 생긴다(빈 칸이 없으면 아무 일도 없다). */
  function dropChest(forceTier, pieces, stars, isReview) {
    if (stars === 0) return { ok: false, reason: 'no_stars' };
    var i = emptySlotIndex();
    if (i < 0) return { ok: false, reason: 'full' };
    var t = forceTier ? chestTier(forceTier) : chestRollTier(undefined, stars);
    /* v1.5.4 #6017 — 이 상자가 줄 캐릭터 조각 수(그 판 정답 수 기준, 1~3) */
    S.chestSlots[i] = { k: t.key, at: Date.now(), until: null, opened: false, rw: null,
                        pieces: Math.max(0, Math.min(3, Math.round(pieces || 0))) };
    if (isReview) S.chestSlots[i].review = true;
    S.chestDrops = (S.chestDrops || 0) + 1;
    save();
    if (window.Analytics) Analytics.event('chest_drop', { tier: t.key, slot: i });
    return { ok: true, i: i, tier: t };
  }
  /** 판을 끝냈을 때 한 번 호출 — 상자 1개 생성 시도 */
  function rewardPlay(kind, pieces, stars) {
    var r = dropChest(null, pieces, stars, kind === 'wrong');
    if (r.ok) r.kind = kind || '';
    return r;
  }
  function chests() {
    var now = Date.now();
    var out = [];
    for (var i = 0; i < CHEST_SLOTS; i++) {
      var slot = S.chestSlots[i] || null;
      var tier = slot ? chestTier(slot.k) : null;
      out.push({
        i: i, slot: slot, tier: tier, name: tier ? tier.name : '빈 상자',
        status: slotStatus(slot, now), left: chestLeft(slot, now),
        skipCost: tier ? tier.skip : 0
      });
    }
    var filled = out.filter(function (x) { return x.status !== 'empty'; }).length;
    var readyCount = out.filter(function (x) { return x.status === 'ready' || x.status === 'opened'; }).length;
    return { slots: out, filled: filled, empty: CHEST_SLOTS - filled, ready: readyCount, total: CHEST_SLOTS };
  }
  /** 잠긴 상자를 눌렀을 때 — 해제 타이머 시작 */
  function chestStart(i) {
    var slot = S.chestSlots[i];
    if (!slot) return { ok: false, reason: 'empty' };
    var st = slotStatus(slot);
    if (st === 'charging') return { ok: false, reason: 'charging', left: chestLeft(slot) };
    if (st === 'ready' || st === 'opened') return { ok: false, reason: 'ready' };
    var t = chestTier(slot.k);
    slot.until = Date.now() + t.wait * 1000;
    save();
    if (window.Analytics) Analytics.event('chest_unlock_start', { tier: t.key, slot: i, wait: t.wait });
    return { ok: true, tier: t, left: t.wait };
  }
  /** 남은 시간 줄이기 — 'coin'(코인 지불) 또는 'ad'(광고 보고 절반) */
  function chestSkip(i, how) {
    var slot = S.chestSlots[i];
    if (!slot || !slot.until) return { ok: false, reason: 'locked' };
    if (slotStatus(slot) === 'ready') return { ok: false, reason: 'ready' };
    var t = chestTier(slot.k);
    if (how === 'coin') {
      if ((S.coins || 0) < t.skip) return { ok: false, reason: 'coins', need: t.skip };
      S.coins -= t.skip;
      slot.until = Date.now();
      save();
      return { ok: true, tier: t, cost: t.skip, left: 0 };
    }
    /* coin: 남은 시간을 0으로 · ad: 절반으로 · v1.7.3 adnow: 광고 보고 바로 열기 */
    if (how === 'adnow') {
      slot.until = Date.now();
      save();
      return { ok: true, tier: t, left: 0 };
    }
    /* 광고: 남은 시간을 절반으로(최소 15초) */
    var left = chestLeft(slot);
    var next = Math.max(15, Math.ceil(left / 2));
    slot.until = Date.now() + next * 1000;
    save();
    return { ok: true, tier: t, left: next };
  }
  /** 열기 가능한 상자를 눌렀을 때 — 보상을 뽑아 슬롯에 담아 둔다(지급은 받기에서) */
  function chestOpen(i) {
    var slot = S.chestSlots[i];
    if (!slot) return { ok: false, reason: 'empty' };
    var st = slotStatus(slot);
    if (st === 'locked' || st === 'charging') return { ok: false, reason: 'charging', left: chestLeft(slot) };
    if (st === 'opened' && slot.rw) return { ok: true, tier: chestTier(slot.k), reward: slot.rw, again: true };
    var t = chestTier(slot.k);
    var wobble = 1 + (Math.random() * 0.4 - 0.2);           /* ±20% 코인 흔들림 */
    var rw = { coins: Math.round(t.coins * wobble / 10) * 10, items: {}, xp: t.xp || 0, trophy: t.trophy || 0 };
    Object.keys(t.items || {}).forEach(function (k) { rw.items[k] = t.items[k]; });
    /* v1.7.2 #7732 — 상자 등급별 조각 드랍표(개수 범위 · 등급 확률)로 캐릭터 조각을 준다 */
    if (slot.review) {
      rw.coins = reviewAmount(rw.coins);
      rw.xp = reviewAmount(rw.xp);
      rw.trophy = reviewAmount(rw.trophy);
      Object.keys(rw.items).forEach(function (k) { rw.items[k] = reviewAmount(rw.items[k]); });
    }
    var cd = chestShardDrop(t.key, undefined, undefined, undefined, slot.review);
    if (cd) rw.char = cd;
    slot.opened = true;
    slot.rw = rw;
    save();
    if (window.Analytics) Analytics.event('chest_open', { tier: t.key, slot: i, coins: rw.coins, char: cd ? (cd.id + ':' + cd.star) : '' });
    if (window.Remote && Remote.stat) Remote.stat('chest_' + t.key, { tier: t.key });
    return { ok: true, tier: t, reward: rw };
  }
  /** '받기' — 실제 지급 + 칸 비우기 */
  function chestClaim(i) {
    var slot = S.chestSlots[i];
    if (!slot || !slot.opened || !slot.rw) return { ok: false, reason: 'notopen' };
    var t = chestTier(slot.k);
    var rw = slot.rw;
    grant({ coins: rw.coins, items: rw.items });
    if (rw.xp) addXp(rw.xp);
    if (rw.trophy) bumpTrophy(rw.trophy);
    S.chestSlots[i] = null;
    save();
    if (window.Analytics) Analytics.event('chest_claim', { tier: t.key, slot: i, coins: rw.coins, xp: rw.xp || 0 });
    return { ok: true, tier: t, reward: rw };
  }
  /** 테스트 훅 — 타이머를 즉시 끝낸다 */
  function chestDebugReady(i) {
    var slot = S.chestSlots[i];
    if (!slot) return false;
    if (!slot.until) slot.until = Date.now();
    slot.until = Date.now() - 1;
    save();
    return true;
  }
  /** 남은 시간 표시 문자열 */
  function mmss(sec) {
    var s = Math.max(0, Math.floor(sec || 0));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return (m < 10 ? '0' + m : m) + ':' + (r < 10 ? '0' + r : r);
  }
  /** v1.7.3 — 1시간 이상은 '2시간' 처럼 짧은 칩용 표기 */
  function shortLeft(sec) {
    var s = Math.max(0, Math.floor(sec || 0));
    if (s >= 3600) return Math.ceil(s / 3600) + '시간';
    return mmss(s);
  }
  /** v1.7.3 — 시트용 긴 표기('2시간 30분') */
  function timeLeft(sec) {
    var s = Math.max(0, Math.floor(sec || 0));
    var h = Math.floor(s / 3600);
    var m = Math.floor((s % 3600) / 60);
    if (h > 0) return h + '시간 ' + (m < 10 ? '0' : '') + m + '분';
    return mmss(s);
  }
  /* ---------- v1.7.3 #7917 — 보물상자 시간 가속권 · 자동 열기 · 만땅 시 광고로 한 칸 비우기 ---------- */
  var CHEST_SPEED_SEC = 3600;
  /** 상자 타이머 1시간 가속 — i 를 주면 그 상자, 없으면 남은 시간이 가장 많은 상자 */
  function chestSpeedUse(i) {
    if (itemCount('chestspeed') <= 0) return { ok: false, reason: 'items' };
    var slots = chests().slots;
    var pick = null;
    if (i !== undefined && i !== null) {
      var s0 = slots[Math.floor(Number(i))];
      if (s0 && s0.status === 'charging') pick = s0;
    }
    if (!pick) slots.forEach(function (x) { if (x.status === 'charging' && (!pick || x.left > pick.left)) pick = x; });
    if (!pick) return { ok: false, reason: 'none' };
    useItem('chestspeed');
    var slot = S.chestSlots[pick.i];
    slot.until = Math.max(Date.now(), (slot.until || Date.now()) - CHEST_SPEED_SEC * 1000);
    save();
    return { ok: true, i: pick.i, tier: chestTier(slot.k), left: chestLeft(slot), name: chestTier(slot.k).name };
  }
  function chestAutoActive() { return (S.chestAutoUntil || 0) > Date.now(); }
  function chestAutoDaysLeft() { return chestAutoActive() ? Math.ceil((S.chestAutoUntil - Date.now()) / 86400000) : 0; }
  function activateChestAuto(days) {
    var d = Math.max(1, Math.floor(Number(days) || 7));
    S.chestAutoUntil = Math.max(Date.now(), S.chestAutoUntil || 0) + d * 86400000;
    save();
    return chestAutoDaysLeft();
  }
  /** 홈에 들어올 때 — 자동 열기 사용 중이면 타이머가 끝난(또는 열린) 상자를 자동으로 열어 받는다 */
  function chestAutoCollect() {
    if (!chestAutoActive()) return [];
    var out = [];
    var list = chests().slots;
    list.forEach(function (c) {
      if (c.status !== 'ready' && c.status !== 'opened') return;
      var op = chestOpen(c.i);
      if (!op.ok) return;
      var cl = chestClaim(c.i);
      if (cl.ok) out.push({ i: c.i, tier: cl.tier, reward: cl.reward });
    });
    if (out.length && window.Analytics) Analytics.event('chest_auto', { n: out.length });
    return out;
  }
  /** v1.7.3 #7917 — 상자 4칸이 꽉 찼을 때 광고로 가장 빨리 열릴 한 칸을 열어 받고, 이번 판 상자를 새로 받는다 */
  function chestAdOpenDrop(pieces, stars, isReview) {
    if (stars === 0) return { ok: false, reason: 'no_stars' };
    var list = chests().slots;
    var best = -1, bestLeft = Infinity;
    list.forEach(function (x) {
      if (x.status === 'empty') return;
      var l = (x.status === 'ready' || x.status === 'opened') ? 0 : x.left;
      if (l < bestLeft) { bestLeft = l; best = x.i; }
    });
    if (best < 0) return { ok: false, reason: 'empty' };
    var slot = S.chestSlots[best];
    slot.until = Date.now() - 1;
    save();
    var op = chestOpen(best);
    if (!op.ok) return op;
    var cl = chestClaim(best);
    if (!cl.ok) return cl;
    var drop = dropChest(null, pieces || 0, stars, isReview);
    return {
      ok: true, i: best, tier: cl.tier, reward: cl.reward,
      drop: drop.ok ? { i: drop.i, tier: drop.tier.name, key: drop.tier.key, pieces: pieces || 0 } : null
    };
  }
  /* 옛 5칸 상자 호출 호환 */
  function chestState() { return chests(); }
  function claimChest(i) { return chestClaim(i); }

  /* ============================================================
     v1.7.2 #7777 — 퀴즈 패스 40단계 · 월간 시즌제 (매달 1일~말일)
     ------------------------------------------------------------
     · 패스 포인트(P)로 단계가 열린다: 정답 1개 +1P · 오늘의 문제 완주 +4P ·
       단계 통과 +5P. PASS_STEP 10P 마다 한 단계(40단계 = 390P).
     · 시즌은 달력 기준 한 달(passSeason 'YYYY-MM'). 달이 바뀌면 패스 포인트·
       수령 내역(passFree·passPaid)·프리미엄 해금(passPremium)을 새 시즌으로 초기화한다.
     ============================================================ */
  var PASS_STEP = 10;
  var PASS_TIERS = [
    { tier: 1,  level: 1,  free: { coins: 30 },                          paid: { coins: 100 } },
    { tier: 2,  level: 2,  free: { items: { syll: 1 } },                 paid: { items: { remove: 2 } } },
    { tier: 3,  level: 3,  free: { coins: 40 },                          paid: { items: { meaning: 2 } } },
    { tier: 4,  level: 4,  free: { items: { key: 1 } },                  paid: { coins: 150 } },
    { tier: 5,  level: 5,  free: { coins: 60 },                          paid: { coins: 100, items: { summon: 1 } } },
    { tier: 6,  level: 6,  free: { items: { remove: 1 } },               paid: { items: { syll: 2 } } },
    { tier: 7,  level: 7,  free: { coins: 80 },                          paid: { items: { time: 2 } } },
    { tier: 8,  level: 8,  free: { items: { meaning: 1 } },              paid: { coins: 200 } },
    { tier: 9,  level: 9,  free: { coins: 100 },                         paid: { items: { double: 2 } } },
    { tier: 10, level: 10, free: { shard: 5 },                           paid: { coins: 200, items: { summon: 1 } } },
    { tier: 11, level: 11, free: { coins: 120 },                         paid: { coins: 250 } },
    { tier: 12, level: 12, free: { items: { syll: 2 } },                 paid: { items: { remove: 2 } } },
    { tier: 13, level: 13, free: { items: { key: 1 } },                  paid: { coins: 300 } },
    { tier: 14, level: 14, free: { coins: 150 },                         paid: { items: { meaning: 3 } } },
    { tier: 15, level: 15, free: { items: { remove: 2 } },               paid: { shard: 10 } },
    { tier: 16, level: 16, free: { coins: 180 },                         paid: { items: { summon: 1 } } },
    { tier: 17, level: 17, free: { items: { meaning: 2 } },              paid: { coins: 350 } },
    { tier: 18, level: 18, free: { coins: 200 },                         paid: { items: { key: 2 } } },
    { tier: 19, level: 19, free: { items: { shield: 1 } },               paid: { items: { time: 3 } } },
    { tier: 20, level: 20, free: { shard: 10 },                          paid: { coins: 300, items: { summon: 2 } } },
    { tier: 21, level: 21, free: { coins: 220 },                         paid: { coins: 450 } },
    { tier: 22, level: 22, free: { items: { syll: 2 } },                 paid: { items: { remove: 3 } } },
    { tier: 23, level: 23, free: { coins: 250 },                         paid: { shard: 10 } },
    { tier: 24, level: 24, free: { items: { key: 1 } },                  paid: { coins: 500 } },
    { tier: 25, level: 25, free: { items: { remove: 2 } },               paid: { items: { summon: 1 } } },
    { tier: 26, level: 26, free: { coins: 280 },                         paid: { items: { meaning: 3 } } },
    { tier: 27, level: 27, free: { items: { meaning: 2 } },              paid: { coins: 550 } },
    { tier: 28, level: 28, free: { coins: 300 },                         paid: { items: { double: 3 } } },
    { tier: 29, level: 29, free: { items: { time: 2 } },                 paid: { items: { key: 2 } } },
    { tier: 30, level: 30, free: { shard: 15 },                          paid: { coins: 500, items: { summon: 2 } } },
    { tier: 31, level: 31, free: { coins: 320 },                         paid: { coins: 600 } },
    { tier: 32, level: 32, free: { items: { syll: 3 } },                 paid: { items: { remove: 3 } } },
    { tier: 33, level: 33, free: { coins: 350 },                         paid: { shard: 15 } },
    { tier: 34, level: 34, free: { items: { key: 1 } },                  paid: { coins: 650 } },
    { tier: 35, level: 35, free: { items: { remove: 3 } },               paid: { items: { summon: 2 } } },
    { tier: 36, level: 36, free: { coins: 380 },                         paid: { items: { meaning: 4 } } },
    { tier: 37, level: 37, free: { items: { meaning: 3 } },              paid: { coins: 700 } },
    { tier: 38, level: 38, free: { coins: 400 },                         paid: { items: { time: 4 } } },
    { tier: 39, level: 39, free: { items: { shield: 2 } },               paid: { items: { key: 3 } } },
    { tier: 40, level: 40, free: { coins: 300, items: { summon: 1 } },   paid: { coins: 800, items: { summon: 2 }, shard: 30 } }
  ];
  function passMonthOf(dateKey) { return String(dateKey || today()).slice(0, 7); }
  function passSeasonInfo() {
    var t = today();
    var parts = t.split('-');
    var y = parts[0] || '2026', m = parts[1] || '12', d = Math.max(1, Number(parts[2]) || 1);
    var last = new Date(Number(y), Number(m), 0).getDate();
    var mn = Number(m);
    return {
      season: y + '-' + m, label: y + '년 ' + mn + '월 시즌',
      start: mn + '/1', end: mn + '/' + last,
      range: mn + '/1 ~ ' + mn + '/' + last,
      dday: Math.max(0, last - d), daysLeft: Math.max(0, last - d), today: t
    };
  }
  /** 달이 바뀌면 새 시즌으로 초기화 — 패스 포인트·수령 내역·프리미엄 해금 */
  function passSeasonNorm() {
    var cur = passMonthOf();
    if (S.passSeason !== cur) {
      S.passSeason = cur;
      S.passPts = 0;
      S.passFree = [];
      S.passPaid = [];
      S.passPremium = false;
      save();
    }
    return S.passSeason;
  }
  function passLevelFor(pts) {
    return Math.min(PASS_TIERS.length, Math.floor(Math.max(0, pts || 0) / PASS_STEP) + 1);
  }
  /** 패스 포인트 적립 — 정답·완주·단계 통과에서 호출 */
  function addPassPts(n) {
    passSeasonNorm();
    var add = Math.max(0, Math.round(Number(n) || 0));
    if (!add) return 0;
    var before = passLevelFor(S.passPts);
    S.passPts = Math.max(0, (S.passPts || 0) + add);
    save();
    var after = passLevelFor(S.passPts);
    if (window.Analytics && after > before) Analytics.event('pass_level', { level: after, season: S.passSeason });
    return add;
  }
  function passState() {
    passSeasonNorm();
    var info = passSeasonInfo();
    var pts = Math.max(0, S.passPts || 0);
    var lv = passLevelFor(pts);
    var into = pts % PASS_STEP;
    var maxed = lv >= PASS_TIERS.length;
    return {
      level: lv, pts: pts, step: PASS_STEP, into: into,
      nextLeft: maxed ? 0 : PASS_STEP - into,
      max: PASS_TIERS.length, maxed: maxed,
      season: info.season, seasonLabel: info.label, range: info.range,
      start: info.start, end: info.end, dday: info.dday, daysLeft: info.daysLeft,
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
    passSeasonNorm();
    var t = PASS_TIERS.filter(function (x) { return x.tier === tier; })[0];
    if (!t) return { ok: false };
    if (passLevelFor(S.passPts) < t.level) return { ok: false, reason: 'level' };
    var arr = paid ? S.passPaid : S.passFree;
    if (paid && !S.passPremium) return { ok: false, reason: 'premium' };
    if (arr.indexOf(tier) >= 0) return { ok: false, reason: 'done' };
    arr.push(tier);
    save();
    var rw = paid ? t.paid : t.free;
    grant(rw);
    if (rw.shard) { addShards(mascotId(), rw.shard); }
    if (window.Analytics) Analytics.event('pass_claim', { track: 'level', tier: tier, paid: paid ? 1 : 0, season: S.passSeason });
    return { ok: true, reward: rw };
  }
  function setPremium(v) { passSeasonNorm(); S.passPremium = !!v; save(); }
  /** v1.7.2 #7799 — 지금 받을 수 있는 패스 보상 개수 (무료 + 프리미엄 해제 시 프리미엄) */
  function passClaimable() {
    var st = passState();
    var n = 0;
    st.tiers.forEach(function (t) {
      if (!t.unlocked) return;
      if (!t.freeClaimed) n += 1;
      if (st.premium && !t.paidClaimed) n += 1;
    });
    return n;
  }
  /** v1.7.2 #7799 — 받을 수 있는 보상 모두 받기 */
  function claimAllPass() {
    var st = passState();
    var n = 0;
    st.tiers.forEach(function (t) {
      if (!t.unlocked) return;
      if (!t.freeClaimed) {
        var a = claimPass(t.tier, false);
        if (a.ok) n += 1;
      }
      if (st.premium && !t.paidClaimed) {
        var b = claimPass(t.tier, true);
        if (b.ok) n += 1;
      }
    });
    return { ok: n > 0, count: n };
  }

  /* ============================================================
     v1.5.0 — 1:1 대결 패스
     1:1 대결을 한 판 끝낼 때마다 포인트가 쌓이고, 단계마다 보상이 열린다.
     ============================================================ */
  var PVP_PASS_STEP = 50;                 /* 단계당 포인트 */
  var PVP_PASS_TIERS = [
    { tier: 1,  free: { coins: 60 },              paid: { items: { time: 1 } } },
    { tier: 2,  free: { items: { time: 1 } },      paid: { coins: 150 } },
    { tier: 3,  free: { coins: 100 },              paid: { items: { double: 1 } } },
    { tier: 4,  free: { items: { remove: 1 } },    paid: { coins: 220 } },
    { tier: 5,  free: { coins: 150, trophy: 1 },   paid: { items: { shield: 1 } } },
    { tier: 6,  free: { items: { syll: 2 } },      paid: { coins: 300, trophy: 1 } },
    { tier: 7,  free: { coins: 200 },              paid: { items: { time: 2, double: 1 } } },
    { tier: 8,  free: { items: { meaning: 2 } },   paid: { coins: 400 } },
    { tier: 9,  free: { coins: 250, trophy: 1 },   paid: { items: { syll: 3, remove: 2 } } },
    { tier: 10, free: { coins: 400, items: { time: 2 } }, paid: { coins: 800, trophy: 3 } }
  ];
  function pvpPassTierFor(pts) { return Math.min(PVP_PASS_TIERS.length, Math.floor((pts || 0) / PVP_PASS_STEP) + 1); }
  /** 대결 한 판 결과로 포인트 적립 — 참가 10 + 정답×3 + 승리 15 / 무 8 / 패 3 */
  function addPvpPass(result, correct) {
    var gain = 10 + Math.max(0, correct || 0) * 3 + (result === 'win' ? 15 : (result === 'draw' ? 8 : 3));
    var before = S.pvpPassPts || 0;
    S.pvpPassPts = before + gain;
    save();
    if (window.Analytics) Analytics.event('pvp_pass_point', { result: result || '', correct: correct || 0, gain: gain, tier: pvpPassTierFor(S.pvpPassPts) });
    return { gain: gain, pts: S.pvpPassPts, before: before, tier: pvpPassTierFor(before), tierAfter: pvpPassTierFor(S.pvpPassPts) };
  }
  function pvpPassState() {
    var pts = S.pvpPassPts || 0;
    var reached = pvpPassTierFor(pts);
    var into = pts % PVP_PASS_STEP;
    return {
      pts: pts, step: PVP_PASS_STEP, tier: reached, into: into,
      nextLeft: reached >= PVP_PASS_TIERS.length ? 0 : PVP_PASS_STEP - into,
      premium: !!S.passPremium,
      maxed: reached >= PVP_PASS_TIERS.length,
      tiers: PVP_PASS_TIERS.map(function (t, idx) {
        var lv = idx + 1;
        return {
          tier: t.tier, free: t.free, paid: t.paid,
          unlocked: lv <= reached,
          freeClaimed: S.pvpPassFree.indexOf(t.tier) >= 0,
          paidClaimed: S.pvpPassPaid.indexOf(t.tier) >= 0
        };
      })
    };
  }
  /** v1.7.7 #8433 — 지금 받을 수 있는 1:1 대결 패스 보상 개수 (무료 + 프리미엄 해제 시 프리미엄) */
  function pvpPassClaimable() {
    var st = pvpPassState();
    var n = 0;
    st.tiers.forEach(function (t) {
      if (!t.unlocked) return;
      if (!t.freeClaimed) n += 1;
      if (st.premium && !t.paidClaimed) n += 1;
    });
    return n;
  }
  function claimPvpPass(tier, paid) {
    var t = PVP_PASS_TIERS.filter(function (x) { return x.tier === tier; })[0];
    if (!t) return { ok: false };
    if (pvpPassTierFor(S.pvpPassPts || 0) < t.tier) return { ok: false, reason: 'points' };
    if (paid && !S.passPremium) return { ok: false, reason: 'premium' };
    var arr = paid ? S.pvpPassPaid : S.pvpPassFree;
    if (arr.indexOf(tier) >= 0) return { ok: false, reason: 'done' };
    arr.push(tier);
    save();
    var rw = paid ? t.paid : t.free;
    grant({ coins: rw.coins || 0, items: rw.items || {} });
    if (rw.trophy) bumpTrophy(rw.trophy);
    if (window.Analytics) Analytics.event('pass_claim', { track: 'pvp', tier: tier, paid: paid ? 1 : 0 });
    return { ok: true, reward: rw };
  }

  /* ---------- 상점 ---------- */
  var SHOP = [
    /* v1.7.8 #8513 — 강제 전면 광고 완전 제거로 강제 광고 제거 패스(removeads) 목록에서 제외 · 올인원 스킵 패스 설명 정리 */
    { id: 'skipallads', name: '올인원 광고 스킵 패스', desc: '보상형 광고 시간당 10회 즉시 스킵 (1시간마다 충전)', krw: 25000, cashOnly: true, badge: '올인원' },
    { id: 'pass', name: '퀴즈 패스 프리미엄', desc: '프리미엄 보상 40단계 해금 · 월간 시즌', krw: 3500, cashOnly: true, badge: '패스' },
    { id: 'syll1', name: '음절 공개권 1개', desc: '정답 한 글자를 공개해요', coin: 250, krw: 900, item: 'syll', n: 1, ad: 'syll' },
    { id: 'syll5', name: '음절 공개권 5개', desc: '정답 한 글자를 공개해요', coin: 900, krw: 1100, item: 'syll', n: 5, ad: 'syll' },
    { id: 'remove5', name: '오답 절반 제거권 5개', desc: '4지선다 오답 2개를 지워요', coin: 900, krw: 1100, item: 'remove', n: 5, ad: 'remove' },
    { id: 'meaning5', name: '뜻 힌트권 5개', desc: '해설을 먼저 볼 수 있어요', coin: 800, krw: 1000, item: 'meaning', n: 5 },
    { id: 'time5', name: '시간 +5초 연장 5개', desc: '1:1 대결에서 시간을 늘려요', coin: 750, krw: 1000, item: 'time', n: 5 },
    { id: 'double3', name: '점수 2배 3개', desc: '1:1 대결 한 판 점수를 2배로', coin: 900, krw: 1000, item: 'double', n: 3 },
    { id: 'shield2', name: '연속 출석 보호권 2개', desc: '하루 걸러도 출석이 이어져요', coin: 650, krw: 900, item: 'shield', n: 2 },
    { id: 'theme-paper', name: '테마 · 종이와 먹', desc: '담백한 종이 질감 스킨', coin: 3000, krw: 1500, theme: 'paper' },
    /* v1.7.3 #7917 — 보물상자 가속·자동 열기 */
    { id: 'chestspeed', name: '보물상자 시간 가속권', desc: '상자 타이머를 1시간 줄여요', coin: 400, krw: 700, item: 'chestspeed', n: 1, badge: '가속' },
    { id: 'chestauto7', name: '보물상자 자동 열기 7일', desc: '7일 동안 타이머가 끝난 상자를 홈에서 자동으로 열고 받아요', coin: 1200, krw: 1900, badge: '7일', chestauto: 7 },
    { id: 'summon_ticket', name: '희귀 이상 소환권 1개', desc: '희귀·에픽·전설·초월 캐릭터 소환', coin: 300, krw: 1900, item: 'summon', n: 1, badge: '소환' },
    /* v1.7.0 #7551 — 성급·초월이 없어져 초월권 대신 '조각 꾸러미'를 판다(장착 캐릭터의 조각). */
    { id: 'shard10', name: '캐릭터 조각 10개', desc: '장착한 캐릭터의 조각 10개', coin: 600, krw: 1200, shard: 10, badge: '조각' },
    { id: 'shard30', name: '캐릭터 조각 30개', desc: '장착한 캐릭터의 조각 30개', coin: 1500, krw: 2900, shard: 30, badge: '특가' },
    { id: 'char_epic', name: '에픽 캐릭터 소환', desc: '에픽 등급 캐릭터 1종 즉시 해금', krw: 2900, cashOnly: true, character: 'epic' },
    { id: 'char_legend', name: '전설 캐릭터 소환', desc: '전설 등급 캐릭터 1종 즉시 해금', krw: 5900, cashOnly: true, character: 'legend' },
    { id: 'char_myth', name: '초월 캐릭터 소환', desc: '초월 등급 캐릭터 1종 즉시 해금', krw: 9900, cashOnly: true, character: 'myth' }
  ];
  /* ============================================================
     v1.7.2 #7764 — 상점 '오늘의 캐릭터 조각' 3칸 · 갱신
     ------------------------------------------------------------
     · 하루마다 다른 캐릭터 3종의 조각 꾸러미(5조각 또는 10조각)를 보여 준다.
     · 각 칸은 1회만 살 수 있고(1회 구매), 갱신하면 3칸이 새로 뽑힌다(판매 상태 초기화).
     · 갱신은 코인 150 또는 보상형 광고. 하루 10번 갱신하면 1시간 쿨다운이 걸리고,
       1시간이 지나면 다시 10번 갱신할 수 있다. 날짜가 바뀌면 횟수·쿨다운 모두 초기화.
     ============================================================ */
  var SHOP_OFFER_N = 3;
  var SHOP_OFFER_DAY_MAX = 10;
  var SHOP_OFFER_COOLDOWN = 3600;      /* 10회 소진 뒤 1시간(초) */
  var SHOP_OFFER_COIN = 150;           /* 1회 갱신 코인 */
  /* v1.7.9 #8651 — 등급별 차등 가격 · 광고 구매 횟수
     · 코인/현금 모두 등급이 올라갈수록 확실히 비싸다(노멀 < 희귀 < 에픽 < 전설 < 초월, 전설≠초월).
     · [0]=5조각 · [1]=10조각 꾸러미. 수량이 늘어도 등급 간 차등은 그대로 유지한다.
     · 광고 구매: 노멀 1회 · 희귀 3회 · 에픽 5회(누적 진행도 저장) · 전설·초월은 광고 없음(코인 전용). */
  var SHOP_OFFER_PACKS = [
    { n: 5 },
    { n: 10 }
  ];
  var SHOP_OFFER_TIERS = {
    normal: { coin: [600, 1100],  krw: [900, 1600],   ad: 1 },
    rare:   { coin: [1500, 2800], krw: [1900, 3400],  ad: 3 },
    epic:   { coin: [3200, 6000], krw: [3300, 5900],  ad: 5 },
    legend: { coin: [5000, 9500], krw: [4900, 8900],  ad: 0 },
    myth:   { coin: [8500, 16000], krw: [6900, 12900], ad: 0 }
  };
  /** 등급별 광고 필요 횟수 — 0이면 광고 구매 불가(전설·초월) */
  function shopOfferAdNeed(rarity) {
    var t = SHOP_OFFER_TIERS[rarity];
    return (t && t.ad) || 0;
  }
  function rollShopOffers(o) {
    var M = cat();
    var pool = M ? M.list().slice() : [];
    var ids = [];
    for (var k = 0; k < SHOP_OFFER_N && pool.length; k++) {
      var idx = Math.floor(Math.random() * pool.length);
      ids.push(pool[idx].id);
      pool.splice(idx, 1);
    }
    o.ids = ids;
    o.packs = ids.map(function () { return Math.random() < 0.5 ? 0 : 1; });  /* 0→5조각 · 1→10조각 */
    o.sold = {};
    o.adProg = {};          /* v1.7.9 #8651 — 새 3칸이 뽑히면 광고 누적 진행도도 초기화 */
    return o;
  }
  /** 하루 초기화 · 쿨다운 해제 · 오늘 3칸이 비었으면 새로 뽑기 */
  function shopOfferNorm() {
    if (!S.shopOffer || typeof S.shopOffer !== 'object' || Array.isArray(S.shopOffer)) {
      S.shopOffer = clone(DEFAULTS.shopOffer);
    }
    var o = S.shopOffer;
    var changed = false;
    var t = today();
    if (!o.adProg || typeof o.adProg !== 'object' || Array.isArray(o.adProg)) { o.adProg = {}; changed = true; }
    if (o.date !== t) { o.date = t; o.refreshes = 0; o.cooldownUntil = 0; o.sold = {}; o.adProg = {}; o.ids = []; o.packs = []; changed = true; }
    if (o.cooldownUntil && Date.now() >= o.cooldownUntil) { o.cooldownUntil = 0; o.refreshes = 0; changed = true; }
    if (o.ids.length !== SHOP_OFFER_N || o.packs.length !== SHOP_OFFER_N) { rollShopOffers(o); changed = true; }
    if (changed) save();
    return o;
  }
  function shopOfferCooldownLeft(o) {
    if (!o.cooldownUntil) return 0;
    return Math.max(0, Math.ceil((o.cooldownUntil - Date.now()) / 1000));
  }
  /** 오늘의 특정 캐릭터 조각 3칸 */
  function shopOfferList() {
    var o = shopOfferNorm();
    var M = cat();
    var out = [];
    for (var i = 0; i < o.ids.length; i++) {
      var id = o.ids[i];
      var m = M ? M.get(id) : null;
      if (!m) continue;
      var pIdx = (o.packs[i] === 1) ? 1 : 0;
      var pk = SHOP_OFFER_PACKS[pIdx] || SHOP_OFFER_PACKS[0];
      var tier = (M.tier(id) || { key: 'normal', name: '노멀', bg: '#F4EFE6', edge: '#E4DACA', ink: '#6B6156' });
      var pricing = SHOP_OFFER_TIERS[tier.key] || SHOP_OFFER_TIERS.normal;
      var adNeed = pricing.ad || 0;
      var prog = Math.max(0, Math.min(adNeed ? adNeed - 1 : 0, Math.floor(Number(o.adProg && o.adProg[i]) || 0)));
      var c = charState(id);
      out.push({
        i: i, id: id, name: charName(id), num: m.num, rarity: tier.key, tier: tier,
        n: pk.n, coin: pricing.coin[pIdx], krw: pricing.krw[pIdx], sold: !!o.sold[i],
        adNeed: adNeed, prog: prog, adLeft: adNeed ? (adNeed - prog) : 0, canAd: adNeed > 0 && !o.sold[i],
        unlocked: isMascotUnlocked(id), lv: c ? c.lv : 1, shards: shardCount(id),
        shardNeed: shardNeed(id), need: shardNeed(id)
      });
    }
    return out;
  }
  /** 갱신 상태 — 남은 횟수 · 쿨다운 남은 시간(초) · 갱신 가능 여부 */
  function shopOfferState() {
    var o = shopOfferNorm();
    var cd = shopOfferCooldownLeft(o);
    return {
      date: o.date, list: shopOfferList(),
      refreshes: o.refreshes, dayLeft: Math.max(0, SHOP_OFFER_DAY_MAX - o.refreshes),
      cooldownLeft: cd, canRefresh: cd <= 0 && o.refreshes < SHOP_OFFER_DAY_MAX,
      max: SHOP_OFFER_DAY_MAX, coin: SHOP_OFFER_COIN
    };
  }
  /** 갱신 — how: 'coin'(150코인) | 'ad'(보상형 광고) */
  function shopOfferRefresh(how) {
    var o = shopOfferNorm();
    var cd = shopOfferCooldownLeft(o);
    if (cd > 0) return { ok: false, reason: 'cooldown', left: cd };
    if (o.refreshes >= SHOP_OFFER_DAY_MAX) return { ok: false, reason: 'cooldown', left: SHOP_OFFER_COOLDOWN };
    if (how === 'coin') {
      if ((S.coins || 0) < SHOP_OFFER_COIN) return { ok: false, reason: 'coins', need: SHOP_OFFER_COIN };
      S.coins -= SHOP_OFFER_COIN;
    } else if (how !== 'ad') {
      return { ok: false, reason: 'how' };
    }
    o.refreshes += 1;
    rollShopOffers(o);          /* 새 3칸 · sold · adProg 초기화 */
    if (o.refreshes >= SHOP_OFFER_DAY_MAX) o.cooldownUntil = Date.now() + SHOP_OFFER_COOLDOWN * 1000;
    save();
    var out = shopOfferState();
    out.ok = true; out.how = how;
    return out;
  }
  /** 특정 캐릭터 조각 1회 구매 — method: 'coin' | 'krw' | 'ad'
      v1.7.9 #8651 — 'ad'는 한 번 볼 때마다 진행도가 1씩 쌓이고, 필요 횟수(노멀 1 · 희귀 3 · 에픽 5)를
      채우면 조각을 지급한다. 전설·초월은 광고 구매가 없다(코인 전용). */
  function buyShopOffer(i, method) {
    var o = shopOfferNorm();
    var offer = shopOfferList().filter(function (x) { return x.i === Number(i); })[0];
    if (!offer) return { ok: false, reason: 'none' };
    if (offer.sold) return { ok: false, reason: 'sold' };
    if (method === 'ad') {
      if (!offer.adNeed) return { ok: false, reason: 'noad' };
      o.adProg = o.adProg || {};
      var cur = Math.max(0, Math.floor(Number(o.adProg[Number(i)]) || 0)) + 1;
      if (cur < offer.adNeed) {
        o.adProg[Number(i)] = cur;
        save();
        if (window.Analytics) Analytics.event('ad_watch', { type: 'shop_offer', format: 'rewarded', where: 'shop', id: offer.id, prog: cur, need: offer.adNeed });
        return {
          ok: true, done: false, offer: offer, method: 'ad',
          prog: cur, need: offer.adNeed, left: offer.adNeed - cur,
          shards: shardCount(offer.id)
        };
      }
      var gotAd = addShards(offer.id, offer.n);
      delete o.adProg[Number(i)];
      o.sold[Number(i)] = 1;
      save();
      if (window.Analytics) Analytics.event('shop_offer_buy', { id: offer.id, n: offer.n, method: 'ad' });
      if (window.Remote && Remote.stat) Remote.stat('ad_rewarded', { where: 'shop', item: 'offer_' + offer.id });
      return {
        ok: true, done: true, offer: offer, method: 'ad',
        prog: offer.adNeed, need: offer.adNeed, left: 0,
        got: gotAd, shards: shardCount(offer.id)
      };
    }
    var useCoin = method !== 'krw';
    if (useCoin) {
      if ((S.coins || 0) < offer.coin) return { ok: false, reason: 'coins', need: offer.coin };
      S.coins -= offer.coin;
    }
    var got = addShards(offer.id, offer.n);
    o.sold[Number(i)] = 1;
    delete o.adProg[Number(i)];
    save();
    if (window.Analytics) Analytics.event('shop_offer_buy', { id: offer.id, n: offer.n, method: useCoin ? 'coin' : 'krw' });
    if (window.Remote && Remote.stat && !useCoin) Remote.stat('iap', { product: 'offer_' + offer.id, krw: offer.krw, platform: (window.AndroidBridge && AndroidBridge.appVersion) ? 'android' : 'web' });
    return {
      ok: true, done: true, offer: offer, method: useCoin ? 'coin' : 'krw',
      coin: useCoin ? offer.coin : 0, krw: useCoin ? 0 : offer.krw,
      got: got, shards: shardCount(offer.id)
    };
  }

  function grantCharacter(tierKey) {
    var M = cat(); if (!M) return null;
    var pool = M.list().filter(function (m) {
      return M.tier(m.id).key === tierKey && !isMascotUnlocked(m.id);
    });
    if (!pool.length) {
      /* 이미 그 등급을 다 모았으면 중복 1개(합성 재료)로 준다 — 결제가 헐무되지 않게 */
      var all = M.list().filter(function (m) { return M.tier(m.id).key === tierKey; });
      if (!all.length) return null;
      var dupM = all[Math.floor(Math.random() * all.length)];
      gainCharacter(dupM.id);
      return { id: dupM.id, name: dupM.name, num: dupM.num, dup: true };
    }
    S.extraUnlocks = S.extraUnlocks || [];
    S.extraUnlocks.push(pool[0].id);
    writeChar(pool[0].id, { lv: 1 });
    save();
    return pool[0];
  }

  /* ============================================================
     v1.5.1 — 편지함 · 가방 · 희귀 이상 소환
     ============================================================ */

  /* ---------- 편지함 ----------
     어드민이 config/app.letters 에 넣은 편지 + 앱에 들어 있는 기본 편지.
     대상(target)은 all / uid / nick / level / email 네 가지이고, 여기서 내 것으로
     골라 낸다(서버 규칙은 '로그인 사용자 읽기'만 열려 있어 앱이 직접 거른다). */
  var SEED_LETTERS = [
    {
      id: 'welcome-1', title: '초성상식에 오신 걸 환영해요', from: '제이씨랩',
      body: '매일 12문제씩, 초성으로 상식을 채워 보세요.\n첫 선물로 보물상자 하나를 드려요. 편지 아래 받기 버튼을 눌러 주세요.',
      target: { type: 'all' }, reward: { chest: 'rare', coins: 100, items: { syll: 1 } }, at: 0
    }
  ];

  function lettersRaw() {
    var out = [];
    var remote = (window.Remote && Remote.letters) ? Remote.letters() : null;
    (SEED_LETTERS || []).forEach(function (l) { out.push(l); });
    if (Array.isArray(remote)) {
      remote.forEach(function (l) {
        if (!l || !l.id) return;
        if (out.some(function (x) { return x.id === l.id; })) return;
        out.push(l);
      });
    }
    return out;
  }

  /** 내 레벨·uid·닉네임·이메일에 맞는 편지인가 */
  function letterForMe(l) {
    var t = l.target || { type: 'all' };
    var id = identity();
    var lv = levelInfo().level;
    if (!t.type || t.type === 'all') return true;
    if (t.type === 'uid') return !!t.uid && t.uid === id.uid;
    if (t.type === 'nick') return !!t.nick && t.nick === (id.nick || S.nick);
    if (t.type === 'level') return lv >= (Number(t.level) || 1);
    if (t.type === 'email') {
      /* #5483 — 어드민이 구글 이메일로 보낸 편지. 양쪽 모두 trim·소문자로 맞춰 비교한다 */
      var want = String(t.email || '').trim().toLowerCase();
      var mine = identityEmail().toLowerCase();
      return !!want && want === mine;
    }
    return false;
  }
  /* 내 구글 이메일 — 저장값 → (앱) Auth → (웹) WebAuth 순서로 모두 확인한다(#5483) */
  function identityEmail() {
    var e = S.email;
    if (!e && window.Auth && Auth.current) e = (Auth.current() || {}).email || '';
    if (!e && window.WebAuth && WebAuth.status) e = (WebAuth.status() || {}).email || '';
    return String(e || '').trim();
  }
  function setEmail(e) { S.email = String(e || ''); save(); }

  /** 보상이 실제로 들어 있는 편지인가 — 빈 {coins:0, items:{}, chest:null} 은 선물 아님(#5721) */
  function letterHasGift(rw) {
    if (!rw || typeof rw !== 'object') return false;
    if ((Number(rw.coins) || 0) > 0) return true;
    if ((Number(rw.xp) || 0) > 0) return true;
    if ((Number(rw.trophy) || 0) > 0) return true;
    if (rw.chest) return true;
    if (rw.items && typeof rw.items === 'object') {
      var sum = 0;
      Object.keys(rw.items).forEach(function (k) { sum += Math.max(0, Number(rw.items[k]) || 0); });
      if (sum > 0) return true;
    }
    return !!(rw.passPremium || rw.removeAds);
  }

  /** 편지함 목록 — 새 편지가 위, 읽음·받음·삭제 상태 포함 */
  function letters() {
    var out = lettersRaw().filter(letterForMe).map(function (l) {
      var st = (S.letters || {})[l.id] || {};
      return {
        id: l.id, title: l.title || '편지', body: l.body || '', from: l.from || '운영자',
        reward: l.reward || null, gift: letterHasGift(l.reward), at: l.at || 0,
        read: !!st.read, claimed: !!st.claimed, deleted: !!st.deleted
      };
    });
    out.sort(function (a, b) { return (b.at || 0) - (a.at || 0); });
    return out;
  }
  /** 내 편지함에 보이는 편지 — 삭제(숨김)한 편지는 뺀다 */
  function lettersVisible() {
    return letters().filter(function (l) { return !l.deleted; });
  }
  function letter(id) {
    var all = letters();
    for (var i = 0; i < all.length; i++) if (all[i].id === id) return all[i];
    return null;
  }
  function letterCounts() {
    var all = lettersVisible();
    var unread = 0, claimable = 0;
    all.forEach(function (l) { if (!l.read) unread += 1; if (l.gift && !l.claimed) claimable += 1; });
    return { total: all.length, unread: unread, claimable: claimable };
  }
  /** 삭제 가능한가 — 읽은 편지만. 선물이 있는 편지는 선물을 받은 뒤에만 */
  function letterDeletable(id) {
    var l = letter(id);
    if (!l) return { ok: false, reason: 'none' };
    if (!l.read) return { ok: false, reason: 'unread' };
    if (l.gift && !l.claimed) return { ok: false, reason: 'gift' };
    return { ok: true, letter: l };
  }
  function letterDelete(id) {
    var chk = letterDeletable(id);
    if (!chk.ok) return chk;
    S.letters = S.letters || {};
    var st = S.letters[id] = S.letters[id] || {};
    st.read = true;
    st.deleted = true;
    st.deletedAt = Date.now();
    save();
    if (window.Analytics) Analytics.event('letter_delete', { id: id });
    return { ok: true, id: id };
  }
  /** 읽은 편지 비우기 — 삭제 가능한(선물 받은) 편지를 한 번에 숨긴다 */
  function lettersClearRead() {
    var n = 0;
    letters().forEach(function (l) {
      if (l.deleted) return;
      var chk = letterDeletable(l.id);
      if (!chk.ok) return;
      var st = (S.letters[l.id] = S.letters[l.id] || {});
      st.deleted = true;
      st.deletedAt = Date.now();
      n += 1;
    });
    save();
    if (n && window.Analytics) Analytics.event('letter_clear_read', { n: n });
    return { ok: true, n: n };
  }
  function letterRead(id) {
    S.letters = S.letters || {};
    var st = S.letters[id] = S.letters[id] || {};
    st.read = true; st.at = Date.now();
    save();
    return true;
  }
  /** 받기 — 코인·아이템·상자·XP·트로피를 한 번만 지급한다 */
  function letterClaim(id) {
    var l = letter(id);
    if (!l) return { ok: false, reason: 'none' };
    /* #5721 — 빈 보상 객체가 붙은 일반 편지는 선물이 아니다(빈 상자 오픈 방지) */
    if (!l.gift) return { ok: false, reason: 'nogift' };
    S.letters = S.letters || {};
    var st = S.letters[id] = S.letters[id] || {};
    st.read = true;
    if (st.claimed) return { ok: false, reason: 'done' };
    var rw = l.reward || {};
    var got = { coins: 0, items: {}, xp: 0, chest: null, trophy: 0 };
    if (rw.coins) { addCoins(rw.coins); got.coins = rw.coins; }
    if (rw.items) Object.keys(rw.items).forEach(function (k) { addItem(k, rw.items[k]); got.items[k] = rw.items[k]; });
    if (rw.xp) { addXp(rw.xp); got.xp = rw.xp; }
    if (rw.trophy) { S.trophies = (S.trophies || 0) + rw.trophy; got.trophy = rw.trophy; }
    if (rw.chest) {
      var d = dropChest(rw.chest);
      got.chest = d.ok ? rw.chest : null;
      if (d.ok) got.chestSlot = d.i;
    }
    st.claimed = true; st.claimedAt = Date.now();
    save();
    return { ok: true, letter: l, reward: got };
  }
  /* ---------- 편지 상태(읽음·수령·삭제) 계정 동기화 (v1.6.4) ----------
     예전에는 편지 상태가 기기 안(localStorage)에만 있어, 폰을 바꾸거나 웹에서 열면
     이미 받은 선물을 또 받을 수 있었다(박종철 님 #7040-1 "편지 수령은 기기별 저장하면
     다른 기기에서 또 받을수 있어서 버그야"). 이제 users/{uid}.letters 가 원본이다.
     · lettersState(): 클라우드에 올릴 값만 골라 낸다(Firestore 필드 이름 규칙에 맞는 id,
       값은 read·claimed·deleted·at·claimedAt·deletedAt 뿐).
     · letterMerge(): 클라우드 값을 로컬과 '합집합'으로 합친다 — 한 번 읽거나 받거나 지운
       편지는 어느 기기에서도 되돌아오지 않는다(코인·XP 처럼 "이미 있는 쪽이 이긴다"). */
  var LETTER_MAX = 200;
  var LETTER_TS = ['at', 'claimedAt', 'deletedAt'];
  /** Firestore 필드 이름으로 쓸 수 있는 편지 id 인가 — '.' '~' '/' '[' ']' '*' '`' 금지, '__' 시작 금지 */
  function letterIdOk(id) {
    if (typeof id !== 'string' || !id || id.length > 60) return false;
    if (/[.~\/\[\]*`]/.test(id)) return false;
    return id.slice(0, 2) !== '__';
  }
  /** 편지 한 통의 상태를 전송 가능한 값만 남긴다(불리언 3개 + 시각 3개) */
  function letterStateClean(st) {
    var out = {};
    if (!st || typeof st !== 'object') return out;
    ['read', 'claimed', 'deleted'].forEach(function (k) { if (st[k] === true) out[k] = true; });
    LETTER_TS.forEach(function (k) {
      var v = Math.floor(Number(st[k]) || 0);
      if (v > 0) out[k] = v;
    });
    return out;
  }
  function lettersState() {
    var out = {}, n = 0;
    Object.keys(S.letters || {}).forEach(function (id) {
      if (n >= LETTER_MAX || !letterIdOk(id)) return;
      var clean = letterStateClean(S.letters[id]);
      if (!Object.keys(clean).length) return;
      out[id] = clean;
      n += 1;
    });
    return out;
  }
  /** 클라우드 값과 합집합 병합 — 읽음·수령·삭제는 true 가 이기고, 시각은 이른 쪽을 남긴다 */
  function letterMerge(remote) {
    if (!remote || typeof remote !== 'object' || Array.isArray(remote)) return { ok: false, changed: 0 };
    S.letters = S.letters || {};
    var changed = 0;
    Object.keys(remote).slice(0, LETTER_MAX).forEach(function (id) {
      if (!letterIdOk(id)) return;
      var r = letterStateClean(remote[id]);
      if (!Object.keys(r).length) return;
      var next = letterStateClean(S.letters[id]);
      var before = JSON.stringify(next);
      ['read', 'claimed', 'deleted'].forEach(function (k) { if (r[k] === true) next[k] = true; });
      LETTER_TS.forEach(function (k) {
        if (r[k] === undefined) return;
        if (next[k] === undefined || r[k] < next[k]) next[k] = r[k];
      });
      if (JSON.stringify(next) !== before) changed += 1;
      S.letters[id] = next;
    });
    if (changed) save();
    return { ok: true, changed: changed };
  }

  /* 테스트·개발용 — 편지 하나를 강제로 넣는다 */
  function letterDebugAdd(l) {
    S.letters = S.letters || {};
    S.letters['__extra'] = S.letters['__extra'] || {};
    SEED_LETTERS.push(Object.assign({ id: 'dbg-' + (SEED_LETTERS.length + 1) }, l));
    save();
    return SEED_LETTERS[SEED_LETTERS.length - 1].id;
  }

  /* ---------- 가방 ----------
     보유 아이템을 한눈에. kind 는 퀴즈·대결에서 그대로 쓰는 키다. */
  var BAG_KINDS = [
    { k: 'syll', name: '음절 공개권', desc: '정답 한 글자를 열어 줘요', icon: 'sparkle', use: true },
    { k: 'remove', name: '오답 절반 제거권', desc: '4지선다 오답 2개를 지워요', icon: 'check', use: true },
    { k: 'meaning', name: '뜻 힌트권', desc: '해설을 먼저 볼 수 있어요', icon: 'note', use: true },
    { k: 'time', name: '시간 +5초', desc: '1:1 대결에서 시간을 늘려요', icon: 'clock', use: true },
    { k: 'double', name: '점수 2배', desc: '대결 한 판 점수를 2배로', icon: 'chart', use: true },
    { k: 'shield', name: '출석 보호권', desc: '하루 걸러도 출석이 이어져요', icon: 'lock', use: true },
    { k: 'key', name: '상자 열쇠', desc: '기다리지 않고 바로 열어요', icon: 'key', use: false },
    { k: 'summon', name: '캐릭터 소환권', desc: '희귀 이상 캐릭터를 소환해요', icon: 'ticket', use: false },
    { k: 'revive', name: '부활권', desc: '한 판을 이어서 풀어요', icon: 'flame', use: false },
    { k: 'chestspeed', name: '보물상자 시간 가속권', desc: '상자 타이머를 1시간 줄여요', icon: 'clock', use: true },
    { k: 'ticket1', name: '옛 초월권', desc: 'v1.7.0에서 폐지 — 코인으로 바뀌었어요', icon: 'token', use: false }
  ];
  function bagItems() {
    return BAG_KINDS.map(function (b) {
      return { k: b.k, name: b.name, desc: b.desc, icon: b.icon, use: b.use, n: itemCount(b.k) };
    });
  }
  function bagCount() { return BAG_KINDS.reduce(function (a, b) { return a + itemCount(b.k); }, 0); }

  /* ---------- 희귀 이상 캐릭터 소환 ----------
     확률은 투명하게 화면에 그대로 적는다. 이미 가진 캐릭터가 나오면 코인으로 돌려준다. */
  var SUMMON_RATES = [
    { key: 'rare', name: '희귀', pct: 60, refund: 150 },
    { key: 'epic', name: '에픽', pct: 28, refund: 400 },
    { key: 'legend', name: '전설', pct: 9, refund: 900 },
    { key: 'myth', name: '초월', pct: 3, refund: 2200 }
  ];
  var SUMMON_COIN = 300;          /* 1회 */
  var SUMMON_TEN_COIN = 2700;     /* 10회(10% 할인) */
  var SUMMON_PITY = 30;           /* 30회 안에 전설 이상 1회 보장 */

  function summonRates() { return SUMMON_RATES.map(function (r) { return { key: r.key, name: r.name, pct: r.pct, refund: r.refund }; }); }
  function summonPrice() { return { coin: SUMMON_COIN, tenCoin: SUMMON_TEN_COIN, pity: SUMMON_PITY, ticket: 'summon' }; }
  function rollTier(r) {
    var pick = typeof r === 'number' ? r : Math.random();
    var acc = 0;
    for (var i = 0; i < SUMMON_RATES.length; i++) {
      acc += SUMMON_RATES[i].pct / 100;
      if (pick < acc) return SUMMON_RATES[i];
    }
    return SUMMON_RATES[SUMMON_RATES.length - 1];
  }
  /** 등급 하나 뽑기 — 중복이면 환급 코인을 정해 돌려준다 */
  function summonOne(forceTier) {
    var M = cat(); if (!M) return null;
    S.summonPity = (S.summonPity || 0) + 1;
    var tier = forceTier ? (SUMMON_RATES.filter(function (r) { return r.key === forceTier; })[0] || rollTier()) : rollTier();
    /* 천장 — 30회째에는 전설 이상 */
    if (!forceTier && S.summonPity >= SUMMON_PITY && (tier.key === 'rare' || tier.key === 'epic')) {
      tier = SUMMON_RATES.filter(function (r) { return r.key === 'legend'; })[0];
    }
    if (tier.key === 'legend' || tier.key === 'myth') S.summonPity = 0;
    var pool = M.list().filter(function (m) { return M.tier(m.id).key === tier.key; });
    var fresh = pool.filter(function (m) { return !isMascotUnlocked(m.id); });
    var got = null, dup = false, refund = 0, dupsGot = 0;
    if (fresh.length) {
      got = fresh[Math.floor(Math.random() * fresh.length)];
      S.extraUnlocks = S.extraUnlocks || [];
      S.extraUnlocks.push(got.id);
      writeChar(got.id, { lv: 1 });
    } else if (pool.length) {
      dup = true;
      got = pool[Math.floor(Math.random() * pool.length)];
      /* v1.7.0 — 성급·합성이 없어져 중복은 그 캐릭터의 '조각 3개'로 바뀐다. */
      var cs = charState(got.id);
      if (cs) {
        gainCharacter(got.id);               /* 이미 보유 → 조각 +3 */
        dupsGot = shardCount(got.id);
      } else {
        refund = tier.refund;
        addCoins(refund);
      }
    }
    S.summonCount = (S.summonCount || 0) + 1;
    save();
    return { tier: tier.key, tierName: tier.name, pct: tier.pct, mascot: got ? { id: got.id, name: got.name, num: got.num } : null, dup: dup, refund: refund, dups: dupsGot };
  }
  /** n회 소환 — 소환권이 있으면 먼저 쓰고, 모자라면 코인 */
  function summon(n) {
    var count = n === 10 ? 10 : 1;
    var need = count === 10 ? SUMMON_TEN_COIN : SUMMON_COIN;
    var tickets = itemCount('summon');
    var useTickets = Math.min(tickets, count);
    var coinNeed = 0;
    if (useTickets < count) {
      /* 소환권을 쓰고 남은 횟수는 코인 — 10회 가격은 10회 모두 코인일 때만 */
      coinNeed = (count - useTickets) * SUMMON_COIN;
      if (useTickets === 0 && count === 10) coinNeed = Math.min(SUMMON_TEN_COIN, coinNeed);
    }
    if ((S.coins || 0) < coinNeed) return { ok: false, reason: 'coins', need: coinNeed, coins: S.coins || 0, tickets: tickets };
    if (coinNeed) addCoins(-coinNeed);
    if (useTickets) for (var i = 0; i < useTickets; i++) useItem('summon');
    var out = [];
    for (var k = 0; k < count; k++) out.push(summonOne());
    /* 10회에는 에픽 이상 1종 보장 — 없으면 마지막을 에픽으로 */
    if (count === 10) {
      var hasHigh = out.some(function (x) { return x && (x.tier === 'epic' || x.tier === 'legend' || x.tier === 'myth'); });
      if (!hasHigh) out[9] = summonOne('epic');
    }
    return { ok: true, results: out, spentCoins: coinNeed, spentTickets: useTickets, coins: S.coins || 0 };
  }
  function shopItems() {
    var remote = (window.Remote && Remote.shopConfig) ? Remote.shopConfig() : null;
    if (!Array.isArray(remote) || !remote.length) return SHOP.slice();
    var out = [];
    var seen = {};
    remote.forEach(function (r) {
      if (!r || !r.id || r.active === false) return;
      var base = SHOP.filter(function (x) { return x.id === r.id; })[0];
      if (!base) return;
      seen[r.id] = 1;
      out.push({
        id: base.id, name: r.name || base.name, desc: r.desc || base.desc,
        price: (typeof r.price === 'number' ? r.price : base.price),
        coinPrice: (typeof r.coinPrice === 'number' ? r.coinPrice : (base.currency === 'coin' ? base.price : 0)),
        currency: r.currency || base.currency,
        badge: r.badge || '', order: (typeof r.order === 'number' ? r.order : 99),
        item: base.item, n: base.n, theme: base.theme, character: base.character,
        coin: base.coin, krw: base.krw, cashOnly: base.cashOnly, ad: base.ad
      });
    });
    /* v1.5.4 — 어드민 상점 목록이 예전 것이어도 새로 추가된 기본 상품(초월권 등)은 보인다 */
    SHOP.forEach(function (p) { if (!seen[p.id]) out.push(p); });
    out.sort(function (a, b) {
      var ao = (typeof a.order === 'number') ? a.order : 99;
      var bo = (typeof b.order === 'number') ? b.order : 99;
      return ao - bo;
    });
    return out.length ? out : SHOP.slice();
  }
  /** 상점 구매 — method: 'coin' | 'krw'. 현금은 스토어 등록 전까지 모의 결제로 처리한다. */
  function buyProduct(id, method) {
    passSeasonNorm();
    var p = shopItems().filter(function (x) { return x.id === id; })[0];
    if (!p) return { ok: false, reason: 'none' };
    var useCoin = method === 'coin' && !p.cashOnly && p.coin > 0;
    if (method === 'coin' && !useCoin) return { ok: false, reason: 'cashOnly' };
    if (!method) useCoin = !p.cashOnly && p.coin > 0 && !(p.krw > 0 && (S.coins || 0) < p.coin);
    if (useCoin) {
      if ((S.coins || 0) < p.coin) return { ok: false, reason: 'coins', need: p.coin };
      S.coins -= p.coin;
    }
    if (p.item) addItem(p.item, p.n);
    if (p.shard) { addShards(mascotId(), p.shard); gotShard = { id: mascotId(), n: p.shard, shards: shardCount(mascotId()) }; }
    if (p.theme) S.theme = p.theme;
    if (id === 'removeads') S.removeAds = true;
    if (id === 'skipallads') { S.skipAllAds = true; S.adSkip = { left: 10, cooldownUntil: 0 }; }
    if (id === 'pass') S.passPremium = true;
    var autoDays = 0;
    if (p.chestauto) autoDays = activateChestAuto(p.chestauto);
    var got = null, gotShard = null;
    if (p.character) got = grantCharacter(p.character);
    save();
    return {
      ok: true, product: p, method: useCoin ? 'coin' : 'krw',
      coin: useCoin ? p.coin : 0, krw: useCoin ? 0 : (p.krw || 0),
      simulated: !useCoin, character: got, shard: gotShard, autoDays: autoDays
    };
  }

  /** 보상형 광고로 아이템 1개 받기 (상점) */
  function adRewardItem(kind) {
    if (kind !== 'syll' && kind !== 'remove') return { ok: false };
    addItem(kind, 1);
    save();
    return { ok: true, kind: kind, n: itemCount(kind) };
  }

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
    return charBonus(mascotId());
  }
  function mascotTier() {
    var M = cat(); if (!M) return null;
    return M.tier(mascotId());
  }

  /* ============================================================
     v1.5.4 — 캐릭터 성장 (1~6성 · 레벨 1~100 · 합성/초월권)
     ------------------------------------------------------------
     · 등급별 시작 성급 → 최대 성급
         노멀 1→1 · 희귀 1→3 · 에픽 1→4 · 전설 2→5 · 초월 3→6
     · 성급별 레벨 상한: 1성 20 · 2성 40 · 3성 60 · 4성 80 · 5성 100 · 6성 100
     · 능력치 3축(점수% · 코인% · +시간초)이 레벨·성급이 오를수록 함께 오른다.
     · 레벨업: 포인트(코인) · 현금(₩, 테스트 결제) · 보상형 광고(하루 5회)
     · 초월: 같은 캐릭터 중복 2개 합성 또는 N성 초월권
     ============================================================ */
  /* v1.7.0 #7551 — 성급(1~6성)과 합성(중복 합성)을 없앴다.
     모든 등급이 Lv.1 ~ Lv.100까지 자라고, 레벨업에는 '그 캐릭터의 조각'과 코인이 함께 든다.
     · 레벨업 필요 조각: Lv.1→2 는 2개, 5레벨마다 1개씩 늘어 Lv.96→100 은 21개
     · 레벨업 코인: 240 + 150L + 12L² (기존 밸런스 유지)
     · 등급 차이는 Lv.1 부터 벌어지고 Lv.100 에서 노멀 20% / 희귀 40% / 에픽 60% / 전설 70% / 초월 80%,
       추가 시간은 +1 / +3 / +6 / +9 / +12초가 된다. */
  var CHAR_MAX_LV = 100;
  var TIER_MAX = { normal: 0.20, rare: 0.40, epic: 0.60, legend: 0.70, myth: 0.80 };
  var TIER_MAX_TIME = { normal: 1, rare: 3, epic: 6, legend: 9, myth: 12 };
  var GROWTH = {
    adPerDay: 5,
    levelCashKrw: 1200,
    dupNeed: 2            /* 옛 합성 재료 수(더 이상 쓰지 않음 — 저장값 호환용) */
  };
  var rateCache = {};
  /** 등급별 1레벨당 상승폭 — Lv.1 기본치에서 Lv.100 목표치까지 직선으로 오른다 */
  function tierRates(rarity) {
    var key = TIER_MAX[rarity] ? rarity : 'normal';
    if (rateCache[key]) return rateCache[key];
    var base = (window.MASCOT_TIERS && window.MASCOT_TIERS[key]) || { score: 0, coins: 0, pvpTime: 0 };
    var steps = CHAR_MAX_LV - 1;
    rateCache[key] = {
      rarity: key,
      max: TIER_MAX[key],
      maxTime: TIER_MAX_TIME[key],
      cap: CHAR_MAX_LV,
      score: (TIER_MAX[key] - (base.score || 0)) / steps,
      coin: (TIER_MAX[key] - (base.coins || 0)) / steps,
      time: (TIER_MAX_TIME[key] - (base.pvpTime || 0)) / steps
    };
    return rateCache[key];
  }
  /** 화면용 — 이 캐릭터의 등급 성장률 */
  function charRates(id) { return tierRates(rarityOf(id)); }
  function today() { return (window.UI && UI.date) ? UI.date.today() : new Date().toISOString().slice(0, 10); }
  function rarityOf(id) {
    var M = cat(); if (!M) return 'normal';
    return (M.tier(id) || {}).key || 'normal';
  }
  function dupCount(id) { return (S.dups && S.dups[id]) || 0; }
  /* ---------- v1.5.5 #6128 캐릭터 이름 ---------- */
  /** 내가 지은 이름 — 없으면 기본 이름. 화면은 모두 이 값을 쓴다 */
  function charName(id) {
    var M = cat(); if (!M) return '';
    var m = M.get(id); if (!m) return '';
    var n = (S.charNames && S.charNames[id]) ? String(S.charNames[id]).trim() : '';
    return n || m.name;
  }
  /** 이름 짓기 — 빈 칸이면 기본 이름으로 되돌린다(최대 8자) */
  function setCharName(id, name) {
    var M = cat(); if (!M || !M.get(id)) return false;
    var n = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 8);
    S.charNames = S.charNames || {};
    if (n) S.charNames[id] = n; else delete S.charNames[id];
    save();
    return n;
  }

  /* ---------- v1.5.5 #6139·#6147 캐릭터별 전적 ---------- */
  var CHAR_STATS = ['plays', 'correct', 'total', 'bestCombo', 'pvpPlays', 'pvpWins', 'coins', 'bestScore',
    'stagePlays', 'stageClears', 'stageCorrect', 'stageTotal',
    'catPlays', 'catCorrect', 'catTotal'];
  function charStats(id) {
    var s = (S.charStats && S.charStats[id]) || {};
    var out = {};
    CHAR_STATS.forEach(function (k) { out[k] = Math.max(0, Number(s[k]) || 0); });
    out.catCounts = (s.catCounts && typeof s.catCounts === 'object') ? s.catCounts : {};
    out.accuracy = out.total ? Math.round(out.correct / out.total * 100) : 0;
    out.pvpRate = out.pvpPlays ? Math.round(out.pvpWins / out.pvpPlays * 100) : 0;
    out.stageRate = out.stageTotal ? Math.round(out.stageCorrect / out.stageTotal * 100) : 0;
    out.catRate = out.catTotal ? Math.round(out.catCorrect / out.catTotal * 100) : 0;
    out.catMain = '';
    Object.keys(out.catCounts).forEach(function (k) {
      if (!out.catMain || out.catCounts[k] > out.catCounts[out.catMain]) out.catMain = k;
    });
    out.id = id;
    return out;
  }
  function bumpCharStats(patch, id) {
    var cid = id || mascotId();
    if (!cid || !(window.Mascot && Mascot.get(cid))) return null;
    S.charStats = S.charStats || {};
    var cur = S.charStats[cid] || {};
    Object.keys(patch || {}).forEach(function (k) {
      if (k === 'catCounts') {
        cur.catCounts = cur.catCounts || {};
        var add = patch.catCounts || {};
        Object.keys(add).forEach(function (c) {
          var n = Math.max(0, Number(add[c]) || 0);
          if (n) cur.catCounts[c] = (Number(cur.catCounts[c]) || 0) + n;
        });
        return;
      }
      if (CHAR_STATS.indexOf(k) < 0) return;
      var v = Math.max(0, Number(patch[k]) || 0);
      if (k === 'bestCombo' || k === 'bestScore') cur[k] = Math.max(Number(cur[k]) || 0, v);
      else cur[k] = (Number(cur[k]) || 0) + v;
    });
    S.charStats[cid] = cur;
    save();
    return charStats(cid);
  }

  /** v1.7.2 #7713 — 현재 레벨이 속한 10레벨 구간(0..9): 1~10 → 0 · 11~20 → 1 … 91~99 → 9 */
  function shardBandOf(lv) {
    var n = Math.max(1, Math.min(CHAR_MAX_LV, Math.floor(Number(lv) || 1)));
    return Math.min(9, Math.floor((n - 1) / 10));
  }
  /** 레벨업에 드는 조각 — 등급별 10레벨 단위 표(mascots.js MASCOT_SHARD_NEED).
     charShardNeed(lv, 'rare') 처럼 등급을 함께 넘긴다. 등급을 빼면 노멀 표. */
  function charShardNeed(lv, rarity) {
    var key = (window.MASCOT_SHARD_NEED && window.MASCOT_SHARD_NEED[rarity]) ? rarity : 'normal';
    var table = (window.MASCOT_SHARD_NEED && window.MASCOT_SHARD_NEED[key]) || [2, 4, 6, 8, 10, 12, 14, 16, 18, 20];
    return table[shardBandOf(lv)];
  }

  /** 캐릭터 한 마리의 성장 상태 — 성급 없이 Lv.1~100 */
  function charState(id) {
    var M = cat(); if (!M) return null;
    var m = M.get(id); if (!m) return null;
    var st = (S.chars && S.chars[id]) || null;
    var lv = st ? Math.max(1, Math.min(CHAR_MAX_LV, Number(st.lv) || 1)) : 1;
    var tier = M.tier(id);
    var rar = rarityOf(id);
    return {
      id: id, name: charName(id), num: m.num, unlockLevel: m.unlockLevel,
      rarity: rar, tier: tier, tierName: tier.name,
      star: 1, starStart: 1, starMax: 1, cap: CHAR_MAX_LV, lv: lv,
      maxed: lv >= CHAR_MAX_LV,
      dups: dupCount(id),
      shards: shardCount(id),
      shardNeed: lv >= CHAR_MAX_LV ? 0 : charShardNeed(lv, rar),
      canLevel: lv < CHAR_MAX_LV && shardCount(id) >= charShardNeed(lv, rar),
      nextStar: 0, ticket: ''
    };
  }
  /** 성장 반영 능력치 — 등급 기본값(Lv.1) + 레벨 성장 */
  function charBonus(id) {
    var M = cat();
    var base = M ? M.bonus(id) : { score: 0, coins: 0, xp: 0, combo: 0, pvpTime: 0, freeHint: 0 };
    var c = charState(id);
    if (!c) return base;
    var rates = tierRates(rarityOf(id));
    var lv = c.lv - 1;
    return {
      score: base.score + rates.score * lv,
      coins: base.coins + rates.coin * lv,
      xp: base.xp, combo: base.combo, freeHint: base.freeHint,
      pvpTime: base.pvpTime + rates.time * lv,
      lv: c.lv, cap: c.cap
    };
  }
  /** 다음 레벨까지 필요한 코인 — 240 + 150L + 12L² */
  function charLevelCost(id) {
    var c = charState(id);
    if (!c) return 0;
    return 240 + c.lv * 150 + c.lv * c.lv * 12;
  }
  function charLevelKrw() { return GROWTH.levelCashKrw; }
  function charAdLeft() {
    if (S.charAdDate !== today()) return GROWTH.adPerDay;
    return Math.max(0, GROWTH.adPerDay - (S.charAdUsed || 0));
  }
  function bumpCharAd() {
    if (S.charAdDate !== today()) { S.charAdDate = today(); S.charAdUsed = 0; }
    S.charAdUsed = (S.charAdUsed || 0) + 1;
    save();
  }
  function writeChar(id, patch) {
    S.chars = S.chars || {};
    var cur = S.chars[id] || { lv: 1 };
    Object.keys(patch || {}).forEach(function (k) { cur[k] = patch[k]; });
    S.chars[id] = cur;
    save();
    return charState(id);
  }
  /** 레벨업 — how: 'coin' | 'krw' | 'ad'. 조각은 어떤 방법이든 똑같이 든다. */
  function charLevelUp(id, how) {
    var c = charState(id);
    if (!c) return { ok: false, reason: 'none' };
    if (!isMascotUnlocked(id)) return { ok: false, reason: 'locked' };
    if (c.lv >= CHAR_MAX_LV) return { ok: false, reason: 'cap', cap: CHAR_MAX_LV };
    var need = charShardNeed(c.lv, c.rarity), have = shardCount(id);
    if (have < need) return { ok: false, reason: 'shards', need: need, have: have };
    var cost = charLevelCost(id), krw = 0;
    if (how === 'coin') {
      if ((S.coins || 0) < cost) return { ok: false, reason: 'coins', need: cost, coins: S.coins || 0 };
    } else if (how === 'ad') {
      if (charAdLeft() <= 0) return { ok: false, reason: 'ad', left: 0 };
    } else if (how === 'krw') {
      krw = GROWTH.levelCashKrw;
    } else {
      return { ok: false, reason: 'how' };
    }
    /* 조각을 먼저 쓰고, 코인은 방법에 따라 낸다 */
    S.shards = S.shards || {};
    S.shards[id] = have - need;
    if (how === 'coin') S.coins = (S.coins || 0) - cost;
    if (how === 'ad') bumpCharAd();
    var next = writeChar(id, { lv: c.lv + 1 });
    if (window.Analytics) Analytics.event('char_levelup', { id: id, how: how, lv: next.lv });
    return { ok: true, how: how, cost: cost, krw: krw, shards: need, char: next, adLeft: charAdLeft() };
  }
  /** 성급·합성은 v1.7.0 에서 없앴다 — 남은 호출이 있어도 아무 일도 하지 않는다 */
  function charTranscendInfo(id) {
    var c = charState(id);
    return { ok: false, reason: 'removed', char: c, from: 0, to: 0, needLv: 0, lv: c ? c.lv : 0, dupNeed: 0, dups: 0, tickets: 0, ticket: '', ticketName: '' };
  }
  function charTranscend() { return { ok: false, reason: 'removed' }; }

  /* ---------- 스테이지 시간제한 ----------
     Lv.1 은 시간제한 없음. Lv.2 부터 문제당 제한시간이 붙고 레벨이 오를수록 짧아진다.
     실제 적용 = 스테이지 기본 + 장착 캐릭터의 +시간(초) + (시간 +5초 아이템).
     v1.5.7 #6431 — 상위 스테이지로 갈수록 더 빠르게 짧아진다.
       Lv.2 25초에서 레벨당 1.5초 + 제곱(0.05×(Lv−2)²)으로 깎아 Lv.11 7초 · Lv.12 부터 최소 6초.
       (전: 25 − 1.4×(Lv−2), 최소 9초 — Lv.14 부터는 9초로 평평해 캐릭터 +시간이 무의미했다.)
       Lv.2 25 · Lv.3 23 · Lv.5 20 · Lv.7 16 · Lv.10 10 · Lv.12+ 6 */
  function stageTimeFor(level) {
    var lv = Math.max(1, Math.floor(level || 1));
    if (lv <= 1) return 0;
    var d = lv - 2;
    return Math.max(6, Math.round(25 - 1.5 * d - 0.05 * d * d));
  }
  function quizTimeLimit(level) {
    var base = stageTimeFor(level);
    var b = mascotBonus();
    var bonus = Math.max(0, Math.round((b && b.pvpTime) || 0));
    return { level: Math.max(1, level || 1), base: base, char: base ? bonus : 0, total: base ? base + bonus : 0 };
  }

  /* ---------- 캐릭터 드랍 ----------
     스테이지 레벨(또는 상자 등급)별 성급 확률. 높은 성급부터 굴려서 여러 성급이
     100%인 고레벨에서는 가장 높은 성급이 확정된다(표를 그대로 읽으면 된다). */
  var DROP_TABLE = [
    { min: 20, rates: { 1: 100, 2: 100, 3: 100, 4: 100, 5: 100 } },
    { min: 16, rates: { 1: 100, 2: 100, 3: 100, 4: 100, 5: 80 } },
    { min: 13, rates: { 1: 100, 2: 100, 3: 100, 4: 80, 5: 50 } },
    { min: 10, rates: { 1: 100, 2: 100, 3: 80, 4: 50, 5: 20 } },
    { min: 8,  rates: { 1: 100, 2: 80, 3: 50, 4: 20, 5: 0 } },
    { min: 6,  rates: { 1: 80, 2: 50, 3: 20, 4: 0, 5: 0 } },
    { min: 4,  rates: { 1: 50, 2: 20, 3: 0, 4: 0, 5: 0 } },
    { min: 1,  rates: { 1: 20, 2: 0, 3: 0, 4: 0, 5: 0 } }
  ];
  function dropRates(level) {
    var lv = Math.max(1, Math.floor(level || 1));
    for (var i = 0; i < DROP_TABLE.length; i++) if (lv >= DROP_TABLE[i].min) return DROP_TABLE[i].rates;
    return DROP_TABLE[DROP_TABLE.length - 1].rates;
  }
  /** 성급 뽑기 — rnd(0~1)를 넘기면 그 값으로 결정(테스트용) */
  function rollDropStar(level, rnd) {
    var rates = dropRates(level);
    var r = (typeof rnd === 'number') ? Math.max(0, Math.min(0.999999, rnd)) : Math.random();
    for (var star = 5; star >= 1; star--) {
      var chance = (rates[star] || 0) / 100;
      if (chance <= 0) continue;
      if (r < chance) return star;
      r -= chance;
    }
    return 0;
  }
  /* v1.7.0 — 등급 확률표의 '단계'(1~5)를 등급으로 옮긴다. 성급 개념이 없어져
     단계는 '얼마나 좋은 등급이 나왔는지'만 뜻한다. */
  function dropPoolForStar(star) {
    var M = cat(); if (!M) return [];
    var tierKey = ['normal', 'normal', 'rare', 'epic', 'legend', 'myth'][Math.max(0, Math.min(5, star || 1))];
    return M.list().filter(function (m) { return M.tier(m.id).key === tierKey; });
  }
  /** 캐릭터 한 마리 획득 — 처음이면 해금, 이미 있으면 조각을 준다(성급 없음) */
  function gainCharacter(id) {
    var c = charState(id);
    if (!c) return null;
    if (!isMascotUnlocked(id)) {
      S.extraUnlocks = S.extraUnlocks || [];
      if (S.extraUnlocks.indexOf(id) < 0) S.extraUnlocks.push(id);
      writeChar(id, { lv: 1 });
      return { id: id, name: c.name, num: c.num, star: 1, kind: 'new' };
    }
    S.shards = S.shards || {};
    S.shards[id] = shardCount(id) + 3;
    save();
    return { id: id, name: c.name, num: c.num, star: 1, kind: 'pieces', pieces: 3, shards: S.shards[id] };
  }
  /* v1.5.4 #6017 — 캐릭터 조각: 상자에서는 완성본이 아니라 조각이 나온다.
     등급별로 모아야 하는 조각 수가 다르고, 다 채우면 캐릭터가 완성된다. */
  var SHARD_NEED = { normal: 10, rare: 20, epic: 30, legend: 40, myth: 50 };
  function shardNeed(id) { return SHARD_NEED[rarityOf(id)] || 10; }
  function shardCount(id) { return Math.max(0, Math.round((S.shards && S.shards[id]) || 0)); }
  /** 조각 n개 추가 — 아직 없는 캐릭터면 필요 조각을 채울 때 해금되고,
      이미 가진 캐릭터면 그대로 쌓여 레벨업 재료가 된다(v1.7.0). */
  function addShards(id, n) {
    var c = charState(id);
    if (!c) return null;
    var need = shardNeed(id);
    S.shards = S.shards || {};
    var have = shardCount(id) + Math.max(0, Math.round(n || 0));
    var unlocked = isMascotUnlocked(id);
    var out = { id: id, name: c.name, num: c.num, need: need, pieces: Math.max(0, Math.round(n || 0)), completed: false, unlocked: unlocked };
    if (!unlocked && have >= need) {
      S.shards[id] = have - need;
      S.extraUnlocks = S.extraUnlocks || [];
      if (S.extraUnlocks.indexOf(id) < 0) S.extraUnlocks.push(id);
      writeChar(id, { lv: 1 });
      out.completed = true;
      out.kind = 'new';
      out.shards = S.shards[id];
      if (window.Analytics) Analytics.event('char_complete', { id: id, kind: 'new' });
      return out;
    }
    S.shards[id] = have;
    out.shards = have;
    save();
    return out;
  }
  /** 확률표로 캐릭터 하나를 고른 뒤 조각 1~3개 지급 */
  function rollShardDrop(level, pieces, rnd) {
    var star = rollDropStar(level, rnd);
    if (!star) return null;
    var pool = dropPoolForStar(star);
    if (!pool.length) return null;
    var m = pool[Math.floor(Math.random() * pool.length)];
    var got = addShards(m.id, Math.max(1, Math.min(3, Math.round(pieces || 1))));
    if (!got) return null;
    got.star = star;
    got.level = Math.max(1, Math.floor(level || 1));
    save();
    if (window.Analytics) Analytics.event('char_shard', { id: got.id, n: got.pieces, level: got.level, done: got.completed ? 1 : 0 });
    if (window.Remote && Remote.stat) Remote.stat('char_drop', { id: got.id, star: star, level: got.level, pieces: got.pieces });
    return got;
  }
  /** 조각을 모으는 중인 캐릭터 목록(완성 임박 순) */
  function shardList() {
    return charList().filter(function (c) { return shardCount(c.id) > 0 || !c.unlocked; })
      .map(function (c) {
        return {
          id: c.id, name: c.name, num: c.num, rarity: c.rarity, tier: c.tier,
          unlocked: c.unlocked, shards: shardCount(c.id), need: shardNeed(c.id),
          pct: Math.min(100, Math.round(shardCount(c.id) / shardNeed(c.id) * 100))
        };
      })
      .filter(function (c) { return c.shards > 0; })
      .sort(function (a, b) { return (b.pct - a.pct) || (a.need - b.need); });
  }
  /** 조각이 다 찼는데 아직 완성 처리가 안 된 캐릭터를 완성시킨다(화면 버튼) */
  function completeShard(id) {
    var need = shardNeed(id);
    if (shardCount(id) < need) return { ok: false, reason: 'shards', have: shardCount(id), need: need };
    return { ok: true, result: addShards(id, 0) };
  }

  /** 스테이지 클리어·상자 오픈 드랍 — 확률표에 걸리면 캐릭터 1종 */
  function rollCharacterDrop(level, rnd) {
    var star = rollDropStar(level, rnd);
    if (!star) return null;
    var pool = dropPoolForStar(star);
    if (!pool.length) return null;
    var m = pool[Math.floor(Math.random() * pool.length)];
    var got = gainCharacter(m.id, star);
    if (!got) return null;
    S.drops = (S.drops || 0) + 1;
    save();
    got.level = Math.max(1, Math.floor(level || 1));
    if (window.Analytics) Analytics.event('char_drop', { id: got.id, star: got.star, kind: got.kind, level: got.level });
    if (window.Remote && Remote.stat) Remote.stat('char_drop', { id: got.id, star: got.star, level: got.level });
    return got;
  }
  var CHEST_DROP_LEVEL = { normal: 2, rare: 5, epic: 9, legend: 13, myth: 17 };
  /** 보물상자 오픈 드랍 — 상자 등급 기준과 현재 프로필 레벨 중 높은 쪽 */
  function chestDrop(tierKey, rnd) {
    var basis = CHEST_DROP_LEVEL[tierKey] || 2;
    return rollCharacterDrop(Math.max(levelInfo().level, basis), rnd);
  }
  /** v1.7.2 #7732 — 상자 등급별 조각 드랍표(복사본) */
  function chestShardTable(tierKey) {
    var t = CHEST_SHARD[tierKey] || CHEST_SHARD.normal;
    return { min: t.min, max: t.max, rates: clone(t.rates) };
  }
  /** 상자 하나의 조각 개수·등급 뽑기 — rndPieces·rndRarity(0~1)를 넘기면 그 값으로 결정(테스트용) */
  function chestShardRoll(tierKey, rndPieces, rndRarity) {
    var key = CHEST_SHARD[tierKey] ? tierKey : 'normal';
    var tb = CHEST_SHARD[key];
    var rp = (typeof rndPieces === 'number') ? Math.max(0, Math.min(0.999999, rndPieces)) : Math.random();
    var pieces = tb.min + Math.floor(rp * (tb.max - tb.min + 1));
    var rr = (typeof rndRarity === 'number') ? Math.max(0, Math.min(0.999999, rndRarity)) : Math.random();
    var total = 0, acc = 0, rarity = '';
    Object.keys(tb.rates).forEach(function (k) { total += tb.rates[k]; });
    Object.keys(tb.rates).forEach(function (k) {
      if (rarity) return;
      acc += tb.rates[k] / total;
      if (rr < acc) rarity = k;
    });
    if (!rarity) rarity = Object.keys(tb.rates).pop();
    return { tier: key, pieces: pieces, rarity: rarity, min: tb.min, max: tb.max, rates: clone(tb.rates) };
  }
  /** 보물상자 조각 드랍 — 상자 등급별 조각 개수·등급 확률로 캐릭터 한 마리를 골라 조각을 지급한다.
     (v1.7.2: 상자 등급이 드랍 등급·개수를 정한다 — 프로필 레벨 확률표와 무관) */
  function chestShardDrop(tierKey, rndPieces, rndRarity, rndPick, isReview) {
    var roll = chestShardRoll(tierKey, rndPieces, rndRarity);
    if (isReview) roll.pieces = reviewAmount(roll.pieces);
    var M = cat(); if (!M) return null;
    var pool = M.list().filter(function (m) { return M.tier(m.id).key === roll.rarity; });
    if (!pool.length) return null;
    var pk = (typeof rndPick === 'number') ? Math.max(0, Math.min(0.999999, rndPick)) : Math.random();
    var m = pool[Math.floor(pk * pool.length)] || pool[0];
    var before = isMascotUnlocked(m.id);
    var got = addShards(m.id, roll.pieces);
    if (!got) return null;
    got.pieces = roll.pieces;
    got.rarity = roll.rarity;
    got.tierName = (M.tier(m.id) || {}).name || roll.rarity;
    got.fromChest = roll.tier;
    got.wasUnlocked = before;
    var after = charState(m.id) || {};
    got.lv = after.lv || 1;
    got.shardNeed = after.shardNeed || 0;
    save();
    if (window.Analytics) Analytics.event('char_shard', { id: got.id, n: got.pieces, from: 'chest_' + roll.tier, rarity: roll.rarity, done: got.completed ? 1 : 0 });
    if (window.Remote && Remote.stat) Remote.stat('char_drop', { id: got.id, tier: roll.tier, rarity: roll.rarity, pieces: got.pieces });
    return got;
  }

  function mascotTierOf(id) { var M = cat(); return M ? M.tier(id) : null; }
  function charList() {
    var M = cat(); if (!M) return [];
    return M.list().map(function (m) {
      var c = charState(m.id);
      c.unlocked = isMascotUnlocked(m.id);
      return c;
    });
  }
  function charDropTable(level) { return clone(dropRates(level)); }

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
      char: charState(mascotId()),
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
    dailySet: dailySet, stageSet: stageSet, pvpSet: pvpSet, nextRun: nextRun, noteShown: noteShown, isRecent: isRecent, topicsOfSet: topicsOfSet, progress: progress,
    composeRefs: composeRefs, materialize: materialize, poolForLevel: poolForLevel,
    expectedDiff: expectedDiff, stageLevelFor: stageLevelFor,
    levelInfo: levelInfo, levelInfoFor: levelInfoFor, levelOf: levelOf, addXp: addXp, levelBand: levelBand, xpForAnswer: xpForAnswer, needFor: needFor,
    legacyLevelOf: legacyLevelOf, xpToReach: xpToReach,
    identity: identity, setIdentity: setIdentity, setGuest: setGuest, pvpRecord: pvpRecord, applyPvpResult: applyPvpResult,
    histOf: histOf, noteAnswer: noteAnswer,
    day: day, beginDay: beginDay, saveDayProgress: saveDayProgress, finishDay: finishDay,
    resultWrongIds: resultWrongIds, resultLog: resultLog, resultSummary: resultSummary, mergeCloudDayResults: mergeCloudDayResults,
    dayResultsState: dayResultsState, pruneDayResults: pruneDayResults,
    streak: streakLive, streakRaw: function () { return S.streak; }, attendance: attendance,
    recordAnswer: recordAnswer, reviewAmount: reviewAmount, accuracy: accuracy, catStats: catStats,
    hasWrong: hasWrong, addWrong: addWrong, removeWrong: removeWrong, wrongList: wrongList, reviewList: reviewList, clearWrong: clearWrong,
    learnedWords: learnedWords, learnedCount: learnedCount,
    rankOf: rankOf, rankInfo: rankInfo,
    stageState: stageState, finishStage: finishStage, topicDone: topicDone, topicPct: topicPct, frontier: frontier,
    /* v1.6.2 #6908 — 단계별 게임 진행도 */
    dailyStageCleared: dailyStageCleared, dailyStageLevel: dailyStageLevel, dailyStageBest: dailyStageBest,
    stageStars: stageStars,
    finishDailyStage: finishDailyStage,
    firstDay: firstDay,
    markOpened: markOpened, isOpened: isOpened,
    setSetting: setSetting, bumpPlay: bumpPlay, resetData: resetData,
    addCoins: addCoins, coins: coins, addItem: addItem, itemCount: itemCount, useItem: useItem,
    attendanceState: attendanceState, claimAttendance: claimAttendance, attendanceAdUsed: attendanceAdUsed,
    shopAdState: shopAdState, shopAdReward: shopAdReward, undoAnswer: undoAnswer, extraQuestion: extraQuestion, canExtraQuestion: canExtraQuestion,
    adDailyState: adDailyState, adDailyUse: adDailyUse, AD_DAILY_MAX: AD_DAILY_MAX,
    adSkipState: adSkipState, adSkipUse: adSkipUse, adSkipResetDebug: adSkipResetDebug, AD_SKIP_MAX: AD_SKIP_MAX, AD_SKIP_COOLDOWN_MS: AD_SKIP_COOLDOWN_MS,
    chestState: chestState, claimChest: claimChest,
    chests: chests, chestTiers: function () { return CHEST_TIERS.slice(); }, chestTier: chestTier,
    dropChest: dropChest, rewardPlay: rewardPlay, chestStart: chestStart, chestSkip: chestSkip,
    chestOpen: chestOpen, chestClaim: chestClaim, chestDebugReady: chestDebugReady, mmss: mmss,
    shortLeft: shortLeft, timeLeft: timeLeft, chestSpeedUse: chestSpeedUse,
    chestAutoActive: chestAutoActive, chestAutoDaysLeft: chestAutoDaysLeft, activateChestAuto: activateChestAuto,
    chestAutoCollect: chestAutoCollect, chestAdOpenDrop: chestAdOpenDrop,
    streakRestoreState: streakRestoreState, restoreStreak: restoreStreak, trophyCount: trophyCount,
    CHEST_SLOTS: CHEST_SLOTS,
    passState: passState, claimPass: claimPass, setPremium: setPremium,
    passClaimable: passClaimable, claimAllPass: claimAllPass,
    passSeasonInfo: passSeasonInfo, passSeasonNorm: passSeasonNorm, addPassPts: addPassPts,
    PASS_STEP: PASS_STEP, PASS_TIERS: PASS_TIERS, passLevelFor: passLevelFor,
    addPvpPass: addPvpPass, pvpPassState: pvpPassState, pvpPassClaimable: pvpPassClaimable, claimPvpPass: claimPvpPass,
    PVP_PASS_STEP: PVP_PASS_STEP,
    shopItems: shopItems, buyProduct: buyProduct, adRewardItem: adRewardItem,
    shopOfferList: shopOfferList, shopOfferState: shopOfferState, shopOfferRefresh: shopOfferRefresh, buyShopOffer: buyShopOffer,
    SHOP_OFFER_COIN: SHOP_OFFER_COIN, SHOP_OFFER_DAY_MAX: SHOP_OFFER_DAY_MAX, SHOP_OFFER_COOLDOWN: SHOP_OFFER_COOLDOWN,
    SHOP_OFFER_TIERS: SHOP_OFFER_TIERS, shopOfferAdNeed: shopOfferAdNeed,
    setNick: setNick, profileStats: profileStats, bumpTrophy: bumpTrophy,
    mascotList: mascotList, mascotId: mascotId, setMascot: setMascot, heroId: heroId, setHero: setHero,
    grantCharacter: grantCharacter,
    mascotBonus: mascotBonus, mascotTier: mascotTier, mascotUnlockedCount: mascotUnlockedCount,
    isMascotUnlocked: isMascotUnlocked, score: score, setTheme: setTheme, setAdsOff: setAdsOff,
    variantEnabled: variantEnabled,
    /* v1.5.1 — 레벨·편지함·가방·소환 */
    levelBand: levelBand, levelProgress: levelProgress, needsPack: needsPack, localLevels: localLevels,
    packLevel: packLevel, noteStageLevel: noteStageLevel, stage10Open: stage10Open,
    letters: letters, letter: letter, letterCounts: letterCounts, letterRead: letterRead,
    lettersVisible: lettersVisible, letterHasGift: letterHasGift, letterDeletable: letterDeletable,
    lettersState: lettersState, letterMerge: letterMerge,
    letterDelete: letterDelete, lettersClearRead: lettersClearRead,
    letterClaim: letterClaim, letterDebugAdd: letterDebugAdd, setEmail: setEmail, myEmail: identityEmail,
    bagItems: bagItems, bagCount: bagCount,
    summonRates: summonRates, summonPrice: summonPrice, summon: summon, summonOne: summonOne,
    /* v1.5.4 — 캐릭터 성장(1~6성) · 스테이지 시간제한 · 드랍 */
    CHAR_MAX_LV: CHAR_MAX_LV, GROWTH: GROWTH, charShardNeed: charShardNeed, shardBandOf: shardBandOf,
    TIER_MAX: TIER_MAX, TIER_MAX_TIME: TIER_MAX_TIME, tierRates: tierRates, charRates: charRates,
    charState: charState, charBonus: charBonus, charList: charList,
    charLevelUp: charLevelUp, charLevelCost: charLevelCost, charLevelKrw: charLevelKrw,
    charAdLeft: charAdLeft, charAdUsed: function () { return S.charAdDate === today() ? (S.charAdUsed || 0) : 0; },
    charTranscendInfo: charTranscendInfo, charTranscend: charTranscend,
    gainCharacter: gainCharacter, dupCount: dupCount,
    charName: charName, setCharName: setCharName,
    charStats: charStats, bumpCharStats: bumpCharStats,
    stageTimeFor: stageTimeFor, quizTimeLimit: quizTimeLimit,
    dropRates: dropRates, charDropTable: charDropTable, rollDropStar: rollDropStar,
    rollCharacterDrop: rollCharacterDrop, chestDrop: chestDrop, dropPoolForStar: dropPoolForStar,
    SHARD_NEED: SHARD_NEED, shardNeed: shardNeed, shardCount: shardCount, addShards: addShards,
    rollShardDrop: rollShardDrop, chestShardDrop: chestShardDrop, chestShardTable: chestShardTable,
    chestShardRoll: chestShardRoll, CHEST_SHARD: CHEST_SHARD, shardList: shardList, completeShard: completeShard,
    drops: function () { return S.drops || 0; }
  };
})();
