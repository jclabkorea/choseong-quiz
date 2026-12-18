/* ============================================================
   quiz.js — 풀이 세션(한 세트 12문제)의 상태와 규칙
   Q03 초성 풀이 · Q03-b 채점 · Q04 4지선다가 모두 이 세션을 쓴다.
   ============================================================ */
var Session = (function () {
  'use strict';

  var s = null;
  var timerId = null;

  function cloneArr(a) { return a.slice(); }

  function loadQuestion() {
    var item = s.items[s.i];
    s.q = item;
    s.tiles = [];
    s.chipUsed = [];
    s.locked = {};
    s.hinted = false;
    s.graded = false;
    s.retryUsed = false;       /* v1.7.3 #7856 — 문제당 1회 '광고 보고 다시 풀기' */
    s.chosen = null;
    s.outOptions = [];
    s.lastGrade = null;
    s.pending = null;          // 자동 채점 대기
    s.timerLeft = s.timerTotal;
    s.meaningHint = false;
    if (item && item.answerMode === 'choseong') {
      var n = item.answerLength;
      for (var i = 0; i < n; i++) s.tiles.push('');
      /* chipUsed 는 타일이 아니라 '음절 칩' 인덱스다 — 칩 개수만큼 둔다 */
      var cn = item.chips ? item.chips.length : 0;
      for (var c = 0; c < cn; c++) s.chipUsed.push(false);
    }
    stopTimer();
  }

  /** 이 판의 스테이지 레벨 — 1:1·오답·지난 문제는 0(시간제한 없음)
      v1.6.4 — 단계별 게임은 '프로필 XP 레벨'이 아니라 이번에 도전하는 그 단계(stage)가 기준이다.
      (프로필이 Lv.5여도 1단계를 다시 풀면 1단계 시간제한, 2단계는 2단계 시간제한) */
  function playLevelOf(opts) {
    if (!opts) return 0;
    function stageLv(v, fallback) {
      var n = Math.floor(Number(v) || 0);
      return n > 0 ? n : Math.max(1, Math.floor(fallback || 1));
    }
    if (opts.kind === 'stage') return Math.max(1, Math.floor(opts.stage || 1));
    if (opts.kind === 'again' && opts.src) {
      if (opts.src.kind === 'stage') return Math.max(1, Math.floor(opts.src.stage || 1));
      if (opts.src.kind === 'daily') return stageLv(opts.src.stage, Store.dailyStageLevel ? Store.dailyStageLevel() : Store.levelInfo().level);
      return 0;
    }
    if (opts.kind === 'daily') return stageLv(opts.stage, Store.dailyStageLevel ? Store.dailyStageLevel() : Store.levelInfo().level);
    return 0;
  }

  function start(opts) {
    var playLevel = playLevelOf(opts);
    /* v1.5.4 — 스테이지 2레벨부터 문제당 제한시간. Lv.1 은 시간제한 없음. */
    var lim = (Store.quizTimeLimit && playLevel)
      ? Store.quizTimeLimit(playLevel)
      : { base: 0, char: 0, total: 0, level: playLevel };
    /* v1.7.3 #7917 — 시작 전 광고 부스터: 이번 판에만 시간 +10초 / 음절 힌트 +5개 */
    var bst = opts.booster || null;
    var bstTime = (bst && bst.time) ? Math.max(0, Math.round(bst.time)) : 0;
    var bstHint = (bst && bst.hint) ? Math.max(0, Math.round(bst.hint)) : 0;
    var limTotal = lim.total ? (lim.total + bstTime) : 0;
    var limBase = lim.base ? (lim.base + bstTime) : 0;
    s = {
      kind: opts.kind,
      isReview: opts.kind === 'wrong' || (opts.kind === 'again' && !!opts.src && opts.src.kind === 'wrong'),
      date: opts.date || null,
      cat: opts.cat || null,
      stage: opts.stage || null,
      src: opts.src || null,     /* 'again' — 방금 끝낸 판의 기록을 이어받아 갱신한다 */
      title: opts.title || '',
      items: opts.items.slice(),
      i: opts.start || 0,
      results: opts.results ? opts.results.slice() : [],
      freeHint: (opts.freeHint === undefined) ? 1 : opts.freeHint,
      booster: bst,             /* v1.7.3 — 이번 판 전용 부스터(판이 끝나면 사라짐) */
      mode: Store.state.settings.input === 'keyboard' ? 'keyboard' : 'chips',
      playLevel: playLevel,
      timerBase: limBase,        /* 스테이지 기본 제한시간 */
      timerChar: lim.char,       /* 장착 캐릭터 +시간 */
      timerItem: 0,              /* 시간 +5초 아이템으로 더한 초 */
      timerTotal: limTotal,
      timerBonus: 0,
      hintsUsed: 0,
      xpGain: (opts.results || []).reduce(function (sum, r) { return sum + (r.xp || 0); }, 0),                 /* 이 세트에서 얻은 XP — 결과 화면 레벨 카드에 쓴다 */
      coinsGain: (opts.results || []).reduce(function (sum, r) { return sum + (r.coins || 0); }, 0),
      lvAtStart: Store.levelInfo().level,
      startedAt: Date.now()
    };
    loadQuestion();
    if (bstHint > 0) s.freeHint = (s.freeHint || 0) + bstHint;
    if (window.Analytics) Analytics.event('quiz_start', {
      kind: s.kind, total: s.items.length, timer: s.timerTotal ? 1 : 0,
      level: playLevel, time: s.timerTotal
    });
    return s;
  }
  function get() { return s; }
  function active() { return !!s; }
  function item() { return s ? s.q : null; }
  function index() { return s ? s.i : 0; }
  function total() { return s ? s.items.length : 0; }
  function isLast() { return s ? s.i >= s.items.length - 1 : true; }
  function mode() { return s ? s.mode : 'chips'; }

  function word() {
    if (!s || s.q.answerMode !== 'choseong') return '';
    return s.tiles.join('');
  }
  function filled() {
    if (!s || s.q.answerMode !== 'choseong') return false;
    for (var i = 0; i < s.tiles.length; i++) if (!s.tiles[i]) return false;
    return true;
  }

  function fillChip(idx) {
    if (!s || s.graded || s.q.answerMode !== 'choseong') return false;
    if (s.chipUsed[idx]) return false;
    var ch = s.q.chips[idx];
    for (var i = 0; i < s.tiles.length; i++) {
      if (!s.tiles[i] && !s.locked[i]) {
        s.tiles[i] = ch;
        s.chipUsed[idx] = true;
        return true;
      }
    }
    return false;
  }

  function clearTile(i) {
    if (!s || s.graded) return false;
    if (i < 0 || i >= s.tiles.length) return false;
    if (s.locked[i] || !s.tiles[i]) return false;
    var ch = s.tiles[i];
    s.tiles[i] = '';
    for (var k = 0; k < s.q.chips.length; k++) {
      if (s.chipUsed[k] && s.q.chips[k] === ch) { s.chipUsed[k] = false; break; }
    }
    return true;
  }

  function erase() {
    if (!s || s.graded) return;
    for (var i = 0; i < s.tiles.length; i++) {
      if (!s.locked[i]) s.tiles[i] = '';
    }
    for (var k = 0; k < s.chipUsed.length; k++) s.chipUsed[k] = false;
    s.pending = null;
  }

  /* 직접 입력: 문자열의 한글 음절을 빈 칸에 차례로 채운다 */
  function typeText(text) {
    if (!s || s.graded || s.q.answerMode !== 'choseong') return false;
    var chars = Array.from(String(text || '').replace(/\s/g, ''));
    var changed = false;
    chars.forEach(function (ch) {
      if (!/^[가-힣]$/.test(ch)) return;
      for (var i = 0; i < s.tiles.length; i++) {
        if (!s.tiles[i] && !s.locked[i]) { s.tiles[i] = ch; changed = true; break; }
      }
    });
    return changed;
  }

  function backspace() {
    if (!s || s.graded) return false;
    for (var i = s.tiles.length - 1; i >= 0; i--) {
      if (s.tiles[i] && !s.locked[i]) { s.tiles[i] = ''; return true; }
    }
    return false;
  }

  function setMode(m) {
    if (!s) return;
    s.mode = m;
    Store.setSetting('input', m);
  }

  function canHint() { return !!s && s.freeHint > 0; }

  /* 아이템 — 오답 절반 제거(4지선다) · 뜻 힌트 */
  function removeTwo() {
    if (!s || s.graded || s.q.answerMode !== 'choice') return false;
    if (!s.outOptions) s.outOptions = [];
    var wrongs = s.q.choices.filter(function (c) { return c !== s.q.answer && s.outOptions.indexOf(c) < 0; });
    if (!wrongs.length) return false;
    wrongs.slice(0, 2).forEach(function (c) { s.outOptions.push(c); });
    return true;
  }
  function setMeaning(v) { if (!s) return; s.meaningHint = !!v; }
  function applyHint() {
    if (!s || s.graded || s.q.answerMode !== 'choseong') return false;
    var order = s.q.hintOrder || s.q.chips.map(function (_, i) { return i; });
    for (var k = 0; k < order.length; k++) {
      var i = order[k];
      if (s.locked[i]) continue;
      var ch = Array.from(s.q.answer)[i];
      /* 이미 그 글자가 채워져 있으면 잠그기만 한다 */
      s.tiles[i] = ch;
      s.locked[i] = true;
      s.hinted = true;
      s.hintsUsed += 1;
      /* 칩에서 같은 글자 하나 사용 처리 */
      for (var c = 0; c < s.q.chips.length; c++) {
        if (s.q.chips[c] === ch && !s.chipUsed[c]) { s.chipUsed[c] = true; break; }
      }
      return true;
    }
    return false;
  }

  function grade(how) {
    if (!s || s.graded) return null;
    stopTimer();
    var it = s.q;
    var ok, value;
    if (it.answerMode === 'choseong') {
      value = s.tiles.join('');
      ok = (value === it.answer);
    } else {
      value = s.chosen || '';
      ok = (value === it.answer);
    }
    if (how === 'giveup' || how === 'timeout') ok = false;

    var bonus = 0;
    if (ok && s.timerTotal && Store.state.settings.timer) bonus = Math.min(50, Math.round(s.timerLeft / s.timerTotal * 50));

    s.graded = true;
    s.pending = null;
    s.lastGrade = { ok: ok, how: how || 'submit', value: value, bonus: bonus, hint: s.hinted };

    var hadWrong = !ok ? Store.hasWrong(it.id) : true;
    s.results.push({ id: it.id, ok: ok, hint: s.hinted, bonus: bonus, mode: it.answerMode,
      wrongAdded: !ok ? !hadWrong : false });

    /* XP — 정답일 때만. 난이도·콤보가 높을수록 더 준다. 레벨이 오르면 lastGrade.levelUp 에 담긴다 */
    var run = 0;
    for (var r = s.results.length - 1; r >= 0; r--) { if (!s.results[r].ok) break; run += 1; }
    var gain = 0;
    if (ok) {
      /* 장착 캐릭터 능력치 — 점수·XP·코인 보너스 */
      var mb = Store.mascotBonus ? Store.mascotBonus() : { score: 0, coins: 0 };
      gain = Math.round(Store.xpForAnswer(it, run) * (1 + (mb.score || 0) + (mb.xp || 0)));
      var coinGain = Math.round(2 * (1 + (mb.coins || 0)));
      if (s.isReview) {
        // 복습은 완료 시 한 판 합계에 한 번만 비율을 적용한다.
        s.reviewXp = (s.reviewXp || 0) + gain;
        s.reviewCoins = (s.reviewCoins || 0) + coinGain;
      } else {
        var xp = Store.addXp(gain);
        s.lastGrade.xp = gain;
        s.xpGain = (s.xpGain || 0) + gain;
        if (coinGain > 0) Store.addCoins(coinGain);
        s.coinsGain = (s.coinsGain || 0) + coinGain;
        s.lastGrade.coins = coinGain;
        // 이어 풀 때 실제 지급분만 합산한다. 장착 캐릭터가 바뀌어도 재계산하지 않는다.
        if (s.kind === 'daily') {
          var paid = s.results[s.results.length - 1];
          paid.xp = gain;
          paid.coins = coinGain;
        }
        if (xp.up) s.lastGrade.levelUp = { from: xp.from, to: xp.to };
      }
    }
    s.lastGrade.combo = run;

    Store.recordAnswer(it, ok, how || 'submit', s.isReview);

    if (!ok) Store.addWrong(it, s.kind === 'daily' || s.kind === 'archive' ? s.date : null);
    else if (s.isReview) Store.removeWrong(it.id);

    if (s.kind === 'daily') Store.saveDayProgress(s.date, s.i, s.results);

    return s.lastGrade;
  }

  /** v1.7.3 #7856 — 오답 되돌리기: 방금 오답 채점을 취소하고 같은 문제를 바로 다시 푼다(문제당 1회). */
  function undoWrong() {
    if (!s || !s.graded || !s.lastGrade || s.lastGrade.ok || s.retryUsed) return false;
    var g = s.lastGrade;
    var last = s.results[s.results.length - 1];
    if (last && last.id === s.q.id) s.results.pop();
    Store.undoAnswer(s.q, { how: g.how, wrongAdded: !!(last && last.wrongAdded) });
    stopTimer();
    loadQuestion();
    s.retryUsed = true;
    if (s.kind === 'daily') Store.saveDayProgress(s.date, s.i, s.results);
    return true;
  }

  function choose(optValue) {
    if (!s || s.graded) return null;
    s.chosen = optValue;
    return grade('submit');
  }

  function next() {
    if (!s) return false;
    s.chosen = null;
    if (s.i >= s.items.length - 1) return false;
    s.i += 1;
    loadQuestion();
    if (s.kind === 'daily') Store.saveDayProgress(s.date, s.i, s.results);
    return true;
  }

  function correctCount() {
    return s ? s.results.filter(function (r) { return r.ok; }).length : 0;
  }
  /* 지금 이어지고 있는 콤보(마지막 문제부터 거슬러 올라간 연속 정답) */
  function combo() {
    if (!s) return 0;
    var n = 0;
    for (var i = s.results.length - 1; i >= 0; i--) { if (!s.results[i].ok) break; n += 1; }
    return n;
  }
  function bestCombo() {
    if (!s) return 0;
    var best = 0, run = 0;
    s.results.forEach(function (r) { run = r.ok ? run + 1 : 0; if (run > best) best = run; });
    return best;
  }
  function score() {
    if (!s) return 0;
    var base = s.results.filter(function (r) { return r.ok; }).length * Store.SCORE_PER;
    var bonus = s.results.reduce(function (n, r) { return n + (r.ok ? (r.bonus || 0) : 0); }, 0);
    var mb = Store.mascotBonus ? Store.mascotBonus() : { score: 0 };
    return Math.round((base + bonus) * (1 + (mb.score || 0)));
  }

  /* 세트 종료 처리: 저장소에 기록 */
  function finish() {
    if (!s) return null;
    if (s.finished) return s.finished;
    var correct = correctCount(), sc = score();
    if (s.isReview && correct >= Store.STAGE_PASS) {
      s.xpGain = Store.reviewAmount(s.reviewXp);
      s.coinsGain = Store.reviewAmount(s.reviewCoins);
      Store.addXp(s.xpGain);
      Store.addCoins(s.coinsGain);
      Store.addPassPts(Store.reviewAmount(correct));
    }
    if (s.kind === 'daily') {
      Store.finishDay(s.date, correct, sc, { stage: s.stage, total: s.items.length, xp: s.xpGain || 0, coins: s.coinsGain || 0 });
      /* v1.6.2 #6908 — 통과 기준(STAGE_PASS) 이상이면 그 단계 클리어 → 다음 단계 해금 */
      if (Store.finishDailyStage) Store.finishDailyStage(s.stage, correct);
    }
    if (s.kind === 'stage') Store.finishStage(s.cat, s.stage, correct, correct);
    if (s.kind === 'archive') Store.markOpened(s.date);
    /* v1.5.0 — '한판 더'는 이전 기록을 덮어쓰지 않는다.
       같은 판(오늘의 12문제·단계)을 다시 풀었으면 최신 결과로 갱신해야
       홈이 예전 6/10 에 머무르지 않는다. */
    if (s.kind === 'again' && s.src) {
      if (s.src.kind === 'daily' && s.src.date) {
        Store.saveDayProgress(s.src.date, s.items.length, s.results);
        Store.finishDay(s.src.date, correct, sc, { stage: s.src.stage, total: s.items.length, xp: s.xpGain || 0, coins: s.coinsGain || 0 });
        if (Store.finishDailyStage) Store.finishDailyStage(s.src.stage, correct);
      }
      if (s.src.kind === 'stage') Store.finishStage(s.src.cat, s.src.stage, correct, correct);
    }
    Store.bumpPlay();
    /* v1.5.5 #6139·#6147 — 이번 판을 함께한 캐릭터(장착 중)의 전적에 누적.
       단계별 게임(오늘의 12문제)·주제별 게임(단계)를 나눠서 센다 */
    if (Store.bumpCharStats) {
      var rec = { plays: 1, correct: correct, total: s.items.length,
        bestCombo: bestCombo(), coins: s.coinsGain || 0, bestScore: sc };
      var lvlKind = s.kind === 'daily' || (s.kind === 'again' && s.src && s.src.kind === 'daily');
      var catKind = s.kind === 'stage' || (s.kind === 'again' && s.src && s.src.kind === 'stage');
      if (lvlKind) {
        rec.stagePlays = 1; rec.stageCorrect = correct; rec.stageTotal = s.items.length;
        rec.stageClears = correct >= Store.STAGE_PASS ? 1 : 0;
      } else if (catKind) {
        var ccat = s.kind === 'stage' ? s.cat : (s.src ? s.src.cat : '');
        rec.catPlays = 1; rec.catCorrect = correct; rec.catTotal = s.items.length;
        if (ccat) { rec.catCounts = {}; rec.catCounts[ccat] = 1; }
      }
      Store.bumpCharStats(rec);
    }
    var chestStars = s.isReview || s.items.length === Store.SET_SIZE
      ? Store.stageStars(correct, Store.SET_SIZE) : null;
    var drop = Store.rewardPlay ? Store.rewardPlay(s.isReview ? 'wrong' : s.kind, 0, chestStars) : { ok: false };
    /* v1.5.1 — Lv.10 을 다 풀었거나 Lv.11+ 로 올라가면 다음 확장 팩을 미리 받아 둔다
       v1.7.1 — 240문항(12주제 × 10 × 2레벨) · 스테이지 10단계 진입/클리어에도 받는다 */
    if (window.Prefetch) setTimeout(function () { Prefetch.maybe(function () { App.render(); }); }, 400);
    var after = Store.levelInfo();
    var before = Store.levelInfoFor ? Store.levelInfoFor(Math.max(0, (Store.state.xp || 0) - (s.xpGain || 0))) : after;
    var summary = {
      kind: s.kind, date: s.src ? s.src.date : s.date, cat: s.src ? s.src.cat : s.cat, stage: s.src ? s.src.stage : s.stage,
      items: s.items, results: s.results.slice(), correct: correct, score: sc,
      total: s.items.length, title: s.title,
      srcKind: s.src ? s.src.kind : null, srcDate: s.src ? s.src.date : null,
      chest: (drop && drop.ok) ? { i: drop.i, tier: drop.tier.name, key: drop.tier.key } : null,
      chestFull: !!(drop && !drop.ok && drop.reason === 'full'),
      booster: s.booster ? (s.booster.time ? 'time' : (s.booster.hint ? 'hint' : '')) : '',
      isReview: s.isReview, statMascot: Store.mascotId(), chestStars: chestStars,
      xp: s.xpGain || 0, coins: s.coinsGain || 0,
      xpBefore: { level: before.level, cur: before.cur, need: before.need, pct: before.pct },
      xpAfter: { level: after.level, cur: after.cur, need: after.need, pct: after.pct },
      timerTotal: s.timerTotal || 0, timerBase: s.timerBase || 0, timerChar: s.timerChar || 0
    };
    var lvNow = after.level;
    if (lvNow > (s.lvAtStart || lvNow)) summary.levelUp = { from: s.lvAtStart, to: lvNow };
    if (window.Analytics) Analytics.event('quiz_complete', {
      kind: s.kind, correct: correct, total: s.items.length, score: sc,
      xp: summary.xp || 0, chest: summary.chest ? summary.chest.key : '',
      chest_stars: chestStars == null ? -1 : chestStars
    });
    s.finished = summary;
    return summary;
  }

  /* ---------- 타이머 ---------- */
  function startTimer(onExpire) {
    stopTimer();
    if (!s || !s.timerTotal || s.graded) return;
    var deadline = Date.now() + s.timerLeft * 1000;
    timerId = setInterval(function () {
      s.timerLeft = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      if (s.timerLeft <= 0) {
        stopTimer();
        if (onExpire) onExpire();
      } else if (window.QuizTimerTick) { window.QuizTimerTick(s.timerLeft); }
    }, 250);
  }
  function stopTimer() {
    if (timerId) { clearInterval(timerId); timerId = null; }
  }
  function pauseTimer() { stopTimer(); }
  /** 시간 +5초 아이템 — 남은 시간과 이번 판 기준 시간을 함께 늘린다 */
  function addTime(sec) {
    if (!s || s.graded) return false;
    var n = Math.max(1, Math.round(sec || 5));
    s.timerItem = (s.timerItem || 0) + n;
    s.timerTotal = (s.timerTotal || 0) + n;
    s.timerLeft = (s.timerLeft || 0) + n;
    return true;
  }

  function clear() { stopTimer(); s = null; }

  return {
    start: start, get: get, active: active, item: item, index: index, total: total, isLast: isLast,
    mode: mode, word: word, filled: filled, fillChip: fillChip, clearTile: clearTile, erase: erase,
    typeText: typeText, backspace: backspace, setMode: setMode, canHint: canHint, applyHint: applyHint,
    removeTwo: removeTwo, setMeaning: setMeaning,
    grade: grade, choose: choose, undoWrong: undoWrong, next: next, correctCount: correctCount, combo: combo, bestCombo: bestCombo, score: score, finish: finish,
    startTimer: startTimer, stopTimer: stopTimer, pauseTimer: pauseTimer, addTime: addTime, clear: clear
  };
})();
