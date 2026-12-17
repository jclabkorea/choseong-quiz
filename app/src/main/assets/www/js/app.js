/* ============================================================
   app.js — 라우터·이벤트·세션 연결·부팅
   ============================================================ */
var App = (function () {
  'use strict';

  var state = {
    screen: 'splash',
    stack: [],
    homeCat: null,          /* 홈 스테이지 길에서 보고 있는 주제 */
    modeCat: null,          /* 게임 모드 선택 화면에서 고른 주제(주제별 게임) */
    passTab: 'normal',      /* 퀴즈 패스 · 1:1 대결 패스 */
    topic: '전체',
    wrongFilter: '전체',
    openWrong: null,
    wordFilter: '전체',
    openWord: null,
    archiveMonth: null,
    archiveSel: null,
    mapOffset: 0,            /* v1.7.3 #7964 — 홈 지도 가로 드래그로 과거 단계 보기(0=현재 기본) */
    pendingBooster: null,
    summary: null,
    fullOpen: false,
    pendingBuy: null,
    pendingOffer: null,
    afterUpdate: null,
    summonResult: null,
    charSel: null,
    blocked: false
  };
  var autoTimer = null;
  var els = {};
  var updateShown = false;
  var homeStatSent = false;
  var remoteDown = false;

  /* 점검 모드 — 켜져 있으면 어떤 화면으로도 들어갈 수 없다 */
  function maintenance() {
    return !!(window.Remote && Remote.maintenanceActive && Remote.maintenanceActive());
  }

  /* ---------- 렌더 ---------- */
  function render() {
    var html;
    if (state.blocked) {
      state.screen = 'blocked';
      els.screens.innerHTML = Screens.blocked();
      applyChrome();
      return;
    }
    if (maintenance()) state.screen = 'maintenance';
    /* v1.7.3 #7917 — 보물상자 자동 열기: 홈에 들어올 때 타이머가 끝난 상자를 자동으로 열어 받는다 */
    if (state.screen === 'home' && Store.chestAutoActive && Store.chestAutoActive()) {
      var autoGot = Store.chestAutoCollect();
      if (autoGot && autoGot.length) setTimeout(function () { UI.toast('자동 열기로 상자 ' + autoGot.length + '개를 받았어요', 2200); }, 350);
    }
    if (state.screen === 'splash') html = Screens.splash();
    else if (state.screen === 'login') html = Screens.login();
    else if (state.screen === 'pvp') html = pvpScreen();
    else if (state.screen === 'leaderboard') html = Screens.leaderboard();
    else if (state.screen === 'maintenance') html = Screens.maintenance();
    else if (state.screen === 'home') html = Screens.home();
    else if (state.screen === 'modes') html = Screens.modes();
    else if (state.screen === 'quiz') html = Screens.quiz();
    else if (state.screen === 'result') html = Screens.result();
    else if (state.screen === 'topics') html = Screens.topics();
    else if (state.screen === 'wrong') html = Screens.wrong();
    else if (state.screen === 'wordbook') html = Screens.wordbook();
    else if (state.screen === 'pass') html = Screens.pass();
    else if (state.screen === 'shop') html = Screens.shop();
    else if (state.screen === 'profile') html = Screens.profile();
    else if (state.screen === 'rank') html = Screens.rank();
    else if (state.screen === 'settings') {
      if (UI.bridge.native && window.AndroidBridge.notificationOptedIn) {
        var enabled = !!window.AndroidBridge.notificationOptedIn();
        if (Store.state.settings.notify !== enabled) Store.setSetting('notify', enabled);
      }
      html = Screens.settings();
    }
    else if (state.screen === 'mailbox') html = Screens.mailbox();
    else if (state.screen === 'bag') html = Screens.bag();
    else if (state.screen === 'summon') html = Screens.summon();
    else if (state.screen === 'char') html = Screens.char();
    else if (state.screen === 'dex') html = Screens.dex();
    else html = Screens.home();

    els.screens.innerHTML = html;
    applyChrome();
    mount();
    if (state.screen === 'home') ChestUI.startTicker(function () { render(); });
    else ChestUI.stopTicker();
    if (state.screen === 'home' && !homeStatSent) {
      homeStatSent = true;
      if (window.Remote && Remote.stat) Remote.stat('home_view', {});
    }
  }

  function applyChrome() {
    var app = document.getElementById('app');
    app.classList.toggle('big', !!Store.state.settings.big);
    app.classList.toggle('nativebanner', UI.bridge.native);
    app.classList.toggle('theme-paper', Store.state.theme === 'paper');
    /* v1.7.3 #7951 — 배너는 제거 상품이 없어졌다: splash·maintenance를 뺀 모든 화면에 항상 표시 */
    var adsBanner = !(window.Remote && Remote.adsOn && !Remote.adsOn('banner'));
    var withAds = ['splash', 'maintenance'].indexOf(state.screen) < 0 && adsBanner;
    UI.bridge.showBanner(withAds);
  }

  /* PvP 화면은 한 화면 이름('pvp') 안에서 단계로 나뉜다 */
  function pvpScreen() {
    var st = window.Pvp ? Pvp.state : null;
    if (!st) return Screens.pvpLobby();
    if (st.phase === 'result') return Screens.pvpResult();
    if (st.phase === 'battle' || st.phase === 'waiting') return Screens.pvpBattle();
    return Screens.pvpLobby();
  }

  function mount() {
    if (state.screen === 'pvp') { mountPvp(); return; }
    if (state.screen !== 'quiz') { Session.stopTimer(); return; }
    var s = Session.get();
    if (!s) return;
    if (s.timerTotal && !s.graded) Session.startTimer(onTimeUp);
    var kbd = document.getElementById('kbd');
    if (kbd) {
      var composing = false;
      kbd.focus({ preventScroll: true });
      kbd.addEventListener('compositionstart', function () { composing = true; });
      kbd.addEventListener('compositionend', function (e) { composing = false; typeIn(e.target.value); });
      kbd.addEventListener('input', function (e) { if (!composing) typeIn(e.target.value); });
      kbd.addEventListener('keydown', function (e) {
        if (e.key === 'Backspace' && !kbd.value) {
          e.preventDefault();
          if (Session.backspace()) renderAndRefocus();
        } else if (e.key === 'Enter') {
          e.preventDefault();
          submit();
        }
      });
    }
  }

  function renderAndRefocus() {
    var s = Session.get();
    var keep = s && s.mode === 'keyboard';
    render();
    if (keep) {
      var kbd = document.getElementById('kbd');
      if (kbd) { try { kbd.focus({ preventScroll: true }); } catch (e) {} }
    }
  }

  /* PvP 직접 입력(PvP 화면에서만 쓰는 #pkbd) */
  function mountPvp() {
    var st = window.Pvp ? Pvp.state : null;
    if (!st) return;
    var kbd = document.getElementById('pkbd');
    if (!kbd) return;
    var composing = false;
    kbd.focus({ preventScroll: true });
    kbd.addEventListener('compositionstart', function () { composing = true; });
    kbd.addEventListener('compositionend', function (e) { composing = false; pvpType(e.target.value); });
    kbd.addEventListener('input', function (e) { if (!composing) pvpType(e.target.value); });
    kbd.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); Pvp.submit(); }
      else if (e.key === 'Backspace' && !kbd.value) {
        e.preventDefault();
        for (var i = st.tiles.length - 1; i >= 0; i--) { if (st.tiles[i] && !st.locked[i]) { Pvp.clearTile(i); break; } }
        render();
      }
    });
  }
  function pvpType(value) {
    if (!value) return;
    var st = window.Pvp ? Pvp.state : null;
    if (!st || st.graded || !st.q || st.q.answerMode !== 'choseong') return;
    var chars = Array.from(String(value).replace(/\s/g, ''));
    var changed = false;
    chars.forEach(function (ch) {
      if (!/^[가-힣]$/.test(ch)) return;
      for (var i = 0; i < st.tiles.length; i++) {
        if (!st.tiles[i] && !st.locked[i]) { st.tiles[i] = ch; changed = true; break; }
      }
    });
    if (changed) {
      render();
      var k = document.getElementById('pkbd');
      if (k) { try { k.focus({ preventScroll: true }); } catch (e) {} }
      var full = true;
      for (var t = 0; t < st.tiles.length; t++) if (!st.tiles[t]) full = false;
      if (full) setTimeout(function () { if (window.Pvp && Pvp.state && !Pvp.state.graded) Pvp.submit(); }, 220);
    }
  }

  function typeIn(value) {
    if (!value) return;
    if (Session.typeText(value)) {
      renderAndRefocus();
      maybeAuto();
    } else {
      var k = document.getElementById('kbd');
      if (k) k.value = '';
    }
  }

  /* ---------- 이동 ---------- */
  function go(name, opts) {
    opts = opts || {};
    if (name === 'home') state.mapOffset = 0;
    if (maintenance() && name !== 'maintenance') { name = 'maintenance'; opts = { replace: true }; }
    /* v1.5.1(#5311) — 화면을 옮길 때 열려 있던 바텀시트는 닫고 들어간다.
       (퀴즈 힌트 시트 → 상점으로 갈 때 시트가 남아 있으면 뒤로가기가 시트만 닫힌다) */
    if (name !== state.screen && UI.sheetOpen()) UI.closeSheet(true);
    if (!opts.replace && state.screen !== name) state.stack.push(state.screen);
    var from = state.screen;
    state.screen = name;
    if (name !== 'quiz') { clearTimeout(autoTimer); }
    /* #5483 — 편지함에 들어올 때마다 config/app 을 강제로 다시 읽어
       방금 어드민이 보낸 편지(구글 이메일 지정 포함)가 바로 뜨게 한다. */
    if (name === 'mailbox') refreshLetters(false, function () { if (state.screen === 'mailbox') render(); });
    if (window.Analytics) Analytics.screen(name, { from: from });
    if (name === 'leaderboard') Leaderboard.fetch(Leaderboard.sort(), function () { if (state.screen === 'leaderboard') render(); });
    render();
  }
  /** 뒤로가기 공통 경로 — 시트 → 직전 화면(스택) → 퀴즈 → 홈
      v1.5.1(#5303): 상점에서 뒤로가면 진행 중이던 퀴즈 세션으로 그대로 돌아간다. */
  function backToPrev() {
    if (UI.sheetOpen()) { UI.closeSheet(); return true; }
    if (state.screen === 'quiz' && !state.stack.length) { leaveQuiz(); return true; }
    if (state.stack.length) {
      var prev = state.stack.pop();
      state.screen = prev;
      render();
      return true;
    }
    if (state.screen === 'quiz') { leaveQuiz(); return true; }
    if (state.screen !== 'home' && state.screen !== 'splash') { go('home', { replace: true }); return true; }
    return false;
  }
  function back() { backToPrev(); }
  function leaveQuiz() {
    Session.stopTimer();
    Session.clear();
    state.screen = 'home';
    state.stack = [];
    render();
  }

  /* ---------- 세트 시작 ---------- */
  /* v1.6.3 — level 을 주면 그 레벨의 단계별 게임을 시작한다.
     홈 지도 노드(라벨 "단계별 게임 시작 · n단계")가 data-n 을 넘기는데,
     전에는 받는 곳이 없어 어떤 노드를 눌러도 지금 진행 레벨이 시작됐다. */
  function startDaily(dateKey, level, booster) {
    if (maintenance()) { go('maintenance', { replace: true }); return; }
    var day = Store.day(dateKey);
    /* v1.6.4 — level 이 없으면(모드 선택의 '단계별 게임') 지금 도전할 단계(dailyStageLevel)로 간다.
       전에는 Math.max(1, …) 때문에 항상 1단계가 열려, 진행도와 무관하게 1단계만 반복됐다. */
    var wantLv = Math.floor(Number(level) || 0);
    if (!(wantLv > 0)) wantLv = Store.dailyStageLevel();
    wantLv = Math.max(1, wantLv);
    /* v1.7.1 — 스테이지 10단계에 들어서면 확장 팩 240문항(lv11.json)을 미리 받아 둔다 */
    if (Store.noteStageLevel) Store.noteStageLevel(wantLv);
    if (window.Prefetch) Prefetch.maybe();
    /* 다른 레벨을 골랐으면(지도에서 지난 레벨 다시 풀기) 그날 판을 새로 연다 —
       같은 레벨이면 예전처럼 '중간에 멈춘 판은 이어서' 규칙을 그대로 쓴다.
       v1.6.6 #7388 — 저장된 편성이 다른 단계 문항이면(day.setLv) 그것도 새 판으로 본다. */
    var levelChanged = !!(day && ((day.stage && day.stage !== wantLv) ||
      (day.setLv && day.setLv !== wantLv)));
    var start = 0, results = [];
    var resume = !!(day && !day.done && day.results.length > 0 && !levelChanged && (!day.stage || day.stage === wantLv));
    if (resume) {
      start = day.results.length;
      results = day.results.slice();
    }
    var stageLv = wantLv;
    /* v1.5.0 — 새 판은 회차를 올려 매번 다른 문제를 낸다(이어 풀기는 그대로) */
    var run = resume ? 0 : Store.nextRun();
    /* v1.5.0 — 오늘을 이미 끝냈어도 메인 버튼은 '게임 시작'. 누르면 새 판이 시작된다. */
    Store.beginDay(dateKey);
    if (!resume) {
      var dNow = Store.day(dateKey);
      if (dNow) {
        dNow.stage = stageLv;
        dNow.results = []; dNow.done = false; dNow.i = 0; dNow.correct = 0; dNow.score = 0;
        Store.save();
      }
    }
    var items = Store.dailySet(dateKey, run, stageLv);
    // 마지막 채점 직후 종료해도 같은 문제를 두 번 채점하지 않는다.
    var complete = resume && items.length > 0 && start >= items.length;
    if (complete) {
      start = items.length - 1;
      results = results.slice(0, items.length);
    }
    UI.bridge.logEvent('daily_start', { date: dateKey, resume: start > 0 ? 1 : 0, stage: stageLv });
    if (window.Remote && Remote.stat) Remote.stat('quiz_start', { kind: 'daily', stage: stageLv });
    Session.start({
      kind: 'daily', date: dateKey, stage: stageLv, items: items,
      start: start, results: results, freeHint: results.length ? 0 : 1, booster: booster || null,
      title: UI.date.shortDate(dateKey) + ' 문제'
    });
    if (complete) { finishSet(); return; }
    go('quiz', { replace: true });
  }
  function startStage(cat, n, booster) {
    if (maintenance()) { go('maintenance', { replace: true }); return; }
    var st = Store.stageState(cat, n);
    if (!st.unlocked) { UI.toast('앞 단계를 ' + Store.STAGE_PASS + '문제 이상 맞히면 열려요'); return; }
    /* v1.7.1 — 주제별 스테이지도 10단계에 들어서면 확장 팩을 미리 받아 둔다 */
    if (Store.noteStageLevel) Store.noteStageLevel(n);
    if (window.Prefetch) Prefetch.maybe();
    UI.bridge.logEvent('stage_start', { category: cat, stage: n });
    if (window.Remote && Remote.stat) Remote.stat('quiz_start', { kind: 'stage', category: cat, stage: n });
    Session.start({ kind: 'stage', cat: cat, stage: n, items: Store.stageSet(cat, n, Store.nextRun()), freeHint: 1 + (Store.mascotBonus().freeHint || 0), booster: booster || null, title: cat + ' ' + n + '단계' });
    go('quiz', { replace: true });
  }
  /* ---------- v1.7.3 #7917 — 시작 전 부스터 선택 ---------- */
  function requestBooster(kind, payload) {
    if (maintenance()) { go('maintenance', { replace: true }); return; }
    if (kind === 'stage') {
      var st = Store.stageState(payload.cat, payload.n);
      if (!st.unlocked) { UI.toast('앞 단계를 ' + Store.STAGE_PASS + '문제 이상 맞히면 열려요'); return; }
    }
    state.pendingBooster = { kind: kind, payload: payload || {} };
    var info = kind === 'daily'
      ? { level: (payload && payload.level) || Store.dailyStageLevel() }
      : { cat: payload.cat, n: payload.n };
    UI.sheet(Screens.boosterSheet(kind, info));
  }
  function beginFromBooster(booster) {
    var pb = state.pendingBooster;
    state.pendingBooster = null;
    if (!pb) return;
    UI.closeSheet(true);
    if (pb.kind === 'daily') startDaily(pb.payload.date, pb.payload.level, booster);
    else startStage(pb.payload.cat, pb.payload.n, booster);
  }
  function startWrong(ids) {
    var items = ids.map(function (id) { return Store.q(id); }).filter(Boolean).slice(0, 10);
    if (!items.length) { UI.toast('다시 풀 오답이 없어요'); return; }
    Session.start({ kind: 'wrong', items: items, freeHint: 1 + (Store.mascotBonus().freeHint || 0), title: '오답 다시 풀기' });
    go('quiz', { replace: true });
  }
  function startArchive(dateKey) {
    var today = UI.date.today();
    var back_ = UI.date.daysBetween(dateKey, today);
    if (back_ < 1 || back_ > 14) { UI.toast('14일 전까지만 열 수 있어요'); return; }
    Store.markOpened(dateKey);
    Store.beginDay(dateKey);
    Session.start({ kind: 'archive', date: dateKey, items: Store.dailySet(dateKey), freeHint: 1 + (Store.mascotBonus().freeHint || 0), title: UI.date.shortDate(dateKey) + ' 문제' });
    go('quiz', { replace: true });
  }

  /* ---------- 채점 ---------- */
  function doGrade(how) {
    var s = Session.get();
    var cur = s ? s.q : null;
    var g = Session.grade(how);
    if (!g) return;
    state.fullOpen = false;
    if (g.ok) { Sound.correct(); UI.bridge.vibrate(18); }
    else Sound.wrong();
    UI.bridge.logEvent('answer', {
      ok: g.ok ? 1 : 0, how: how || 'submit',
      mode: cur ? cur.answerMode : '', category: cur ? cur.category : '',
      hint: g.hint ? 1 : 0, qid: cur ? cur.id : ''
    });
    if (window.Remote && Remote.stat) {
      Remote.stat('answer', {
        ok: g.ok ? 1 : 0, how: how || 'submit', mode: cur ? cur.answerMode : '',
        qid: cur ? cur.id : '', idx: s ? s.i : 0, variant: cur && cur.variant ? 1 : 0
      });
      if (!g.ok && how === 'giveup') Remote.stat('giveup', { qid: cur ? cur.id : '' });
      /* v1.5.4 — 스테이지별 시간 초과 이탈 (2레벨+ 스테이지에서만) */
      if (how === 'timeout' && s && s.playLevel > 1) {
        Remote.stat('stage_timeout', { level: s.playLevel, stage: s.stage || 0, cat: s.cat || '' });
      }
    }
    openGradeSheet();
    if (g.levelUp) UI.levelUp(g.levelUp.from, g.levelUp.to);
    if (window.Sync && Sync.pushUser) Sync.pushUser();
    if (state.screen === 'quiz') render();   // 뒤에 깔린 풀이 화면도 채점 상태로 정리
  }

  function openGradeSheet() {
    var html = Screens.gradeSheet();
    if (!html) return;
    if (UI.sheetOpen()) {
      var box = document.querySelector('#layer .sheet');
      if (box) { box.innerHTML = '<div class="grab"></div>' + html; return; }
    }
    /* 채점 시트는 어둡게 덮지 않고 풀이 화면 위로 살짝 올라온다(디자인 ③) */
    UI.sheet(html, { plain: true, onClose: function () { /* 시트를 닫아도 답은 그대로 */ } });
  }

  function renderTimerOnly() {
    var t = document.getElementById('timer');
    if (t) t.textContent = '0초';
  }

  function maybeAuto() {
    clearTimeout(autoTimer);
    if (!Session.active() || Session.get().graded) return;
    if (!Session.filled()) return;
    autoTimer = setTimeout(function () {
      if (Session.active() && Session.filled() && !Session.get().graded) doGrade('submit');
    }, 250);
  }

  function submit() {
    var s = Session.get();
    if (!s || s.graded) return;
    if (s.q.answerMode === 'choseong' && !Session.filled()) { UI.toast('빈 칸을 모두 채워 주세요'); return; }
    if (s.q.answerMode === 'choice' && !s.chosen) { UI.toast('보기를 먼저 골라 주세요'); return; }
    doGrade('submit');
  }

  function onTimeUp() {
    if (!Session.active() || Session.get().graded) return;
    doGrade('timeout');
  }

  function nextQuestion() {
    UI.closeSheet(true);
    if (!Session.isLast()) {
      var s = Session.get();
      var wasIndex = s ? s.i : 0;
      Session.next();
      if (window.Remote && Remote.stat) {
        if (wasIndex === 0) Remote.stat('q1_done', {});
        if (wasIndex >= Session.total() - 1) Remote.stat('q10_done', {});
      }
      render();
      return;
    }
    if (window.Remote && Remote.stat) Remote.stat('q10_done', {});
    finishSet();
  }

  function finishSet() {
    Session.stopTimer();
    var sf = Session.get();
    if (sf && sf.kind === 'bonus') { finishBonus(sf); return; }
    state.summary = Session.finish();
    var sum = state.summary;
    Session.clear();
    state.stack = [];
    if (sum) Sound.finish();
    if (sum) {
      UI.bridge.logEvent('set_complete', {
        kind: sum.kind, correct: sum.correct, total: sum.total, score: sum.score
      });
      if (window.Remote && Remote.stat) Remote.stat('set_complete', { kind: sum.kind, correct: sum.correct, total: sum.total, booster: sum.booster || '' });
      /* v1.5.4 — 스테이지 클리어 기록(12문제 중 10문제 이상) */
      if (sum.correct >= Store.STAGE_PASS && window.Remote && Remote.stat) {
        var clLevel = sum.kind === 'stage' ? (sum.stage || 0) : (sum.srcKind === 'stage' ? (sum.stage || 0) : 0);
        if (clLevel) Remote.stat('stage_complete', { level: clLevel, stage: clLevel, kind: sum.kind });
      }
    }
    /* 홈에 돌아가면 상태가 바뀌어 있어야 하므로 결과 화면으로 */
    go('result', { replace: true });
  }

  /* v1.7.3 #7851 — 실패한 판에 '광고 보고 1문제 더 풀기'을 받은 뒤의 보너스 문제 1개 */
  function finishBonus(s) {
    var sum = state.summary;
    var ok = !!(s.lastGrade && s.lastGrade.ok);
    var res = s.results.slice();
    var bonusCoins = ok ? (s.coinsGain || 0) : 0;
    var bonusXp = ok ? (s.xpGain || 0) : 0;
    Session.clear();
    state.stack = [];
    if (ok) Sound.correct(); else Sound.wrong();
    if (!sum || sum.extraResult !== undefined) { go('home', { replace: true }); return; }
    sum.extraUsed = true;
    sum.extraResult = ok;
    sum.results = (sum.results || []).concat(res);
    if (ok) {
      sum.correct = Math.min(sum.total || 12, (sum.correct || 0) + 1);
      sum.score = (sum.score || 0) + Store.SCORE_PER;
      sum.chestStars = Store.stageStars(sum.correct, sum.total);
      if (sum.chestStars && !sum.chest && !sum.chestFull) {
        var drop = Store.rewardPlay(sum.kind, 0, sum.chestStars);
        sum.chestFull = drop.reason === 'full';
        if (drop.ok) sum.chest = { i: drop.i, tier: drop.tier.name, key: drop.tier.key };
      }
    }
    if (bonusCoins > 0) sum.coins = (sum.coins || 0) + bonusCoins;
    if (bonusXp > 0) sum.xp = (sum.xp || 0) + bonusXp;
    if (ok) {
      // 기본 판의 전적과 XP는 이미 저장됐다. 추가 정답의 차이만 반영한다.
      var kind = sum.srcKind || sum.kind;
      var delta = { correct: 1, coins: bonusCoins, bestScore: sum.score };
      if (kind === 'daily') {
        delta.stageCorrect = 1;
        delta.stageClears = 1;
      } else if (kind === 'stage') delta.catCorrect = 1;
      Store.bumpCharStats(delta, sum.statMascot);
      var lv = Store.levelInfo();
      sum.xpAfter = { level: lv.level, cur: lv.cur, need: lv.need, pct: lv.pct };
      if (sum.xpBefore && lv.level > sum.xpBefore.level) {
        sum.levelUp = { from: sum.xpBefore.level, to: lv.level };
      }
    }
    var total0 = sum.total || 12;
    var baseResults = (sum.results || []).slice(0, total0);
    if (sum.kind === 'daily') {
      Store.saveDayProgress(sum.date, total0, baseResults);
      Store.finishDay(sum.date, sum.correct, sum.score || 0, { stage: sum.stage, total: total0, xp: bonusXp, coins: bonusCoins });
      if (Store.finishDailyStage) Store.finishDailyStage(sum.stage, sum.correct);
    } else if (sum.kind === 'stage') {
      Store.finishStage(sum.cat, sum.stage, sum.correct, sum.correct);
    } else if (sum.kind === 'again') {
      if (sum.srcKind === 'daily' && sum.srcDate) {
        Store.saveDayProgress(sum.srcDate, total0, baseResults);
        Store.finishDay(sum.srcDate, sum.correct, sum.score || 0, { stage: sum.stage, total: total0, xp: bonusXp, coins: bonusCoins });
        if (Store.finishDailyStage) Store.finishDailyStage(sum.stage, sum.correct);
      } else if (sum.srcKind === 'stage') {
        Store.finishStage(sum.cat, sum.stage, sum.correct, sum.correct);
      }
    }
    if (window.Remote && Remote.stat) Remote.stat('extra_q_result', { ok: ok ? 1 : 0, correct: sum.correct, passed: sum.correct >= Store.STAGE_PASS ? 1 : 0 });
    if (window.Sync && Sync.pushUser) Sync.pushUser();
    UI.toast(ok ? '정답! 한 문제 더 맞혔어요' : '아쉽게도 통과하지 못했어요');
    go('result', { replace: true });
  }

  /* v1.7.3 — 보상형 광고 공통 처리: 성공 시 ad_rewarded 기록 + Analytics */
  function rewardedAd(type, where, item, onGrant) {
    UI.bridge.rewarded(type, function (ok) {
      if (!ok) { UI.toast('광고를 끝까지 봐야 받을 수 있어요'); return; }
      if (window.Remote && Remote.stat) Remote.stat('ad_rewarded', { where: where, item: item || type });
      if (window.Analytics) Analytics.event('ad_watch', { type: String(type || ''), format: 'rewarded', where: where });
      onGrant();
    });
  }

  function openResultFor(dateKey) {
    var d = Store.day(dateKey);
    if (!d || !d.results || !d.results.length) { UI.toast('오늘의 12문제를 먼저 풀어 주세요'); return; }
    state.summary = {
      kind: 'daily', date: dateKey, stage: d.stage || d.setLv,
      items: Store.dailySet(dateKey, 0, d.setLv || d.stage),
      results: d.results.slice(), correct: d.done ? d.correct : d.results.filter(function (r) { return r.ok; }).length,
      score: d.score, total: Store.SET_SIZE, reviewing: true, inProgress: !d.done
    };
    go('result');
  }

  /* 한판 더 — 방금 푼 세트를 같은 순서로 한 번 더(기록은 통계·오답노트에만 남는다) */
  function playAgain() {
    var sum = state.summary;
    if (!sum || !sum.items || !sum.items.length) { go('home', { replace: true }); return; }
    UI.closeSheet(true);
    Session.start({
      kind: 'again', items: sum.items, src: { kind: sum.srcKind || sum.kind, date: sum.date, cat: sum.cat, stage: sum.stage },
      freeHint: 1 + (Store.mascotBonus().freeHint || 0), title: '한판 더'
    });
    state.stack = [];
    go('quiz', { replace: true });
  }

  function retryWrong() {
    var sum = state.summary;
    if (!sum) return;
    var ids = sum.results.filter(function (r) { return !r.ok; }).map(function (r) { return r.id; });
    if (!ids.length) { UI.toast('틀린 문제가 없어요'); return; }
    startWrong(ids);
  }

  function shareResult() {
    var sum = state.summary;
    if (!sum) return;
    var rank = Store.rankOf(Store.state.stats.c);
    var streak = Store.streak();
    var text = '초성상식 · ' + (sum.date ? UI.date.shortDate(sum.date) : UI.date.shortDate(UI.date.today())) + '\n' +
      sum.correct + '/' + sum.total + ' · ' + (sum.score || 0) + '점 (' + rank.name + ')' +
      (streak > 0 ? '\n' + streak + '일 연속' : '') +
      '\nhttps://jclabkorea.github.io/choseong-quiz/';
    UI.bridge.share(text, function (ok) {
      if (!ok) UI.toast('공유할 수 없는 환경이에요');
    });
  }

  function goHomeFromResult() {
    go('home', { replace: true });
  }

  /* ---------- 힌트 ---------- */
  /* ---------- 힌트·아이템 ---------- */
  function openHintSheet() {
    var s = Session.get();
    if (!s || s.graded) return;
    UI.sheet(Screens.itemSheet('quiz'));
  }
  /* 광고 힌트 — 4지선다는 오답 1개 제거, 초성은 음절 하나 공개 */
  function adHintFor(mode) {
    askAdHint(function () {
      var s = Session.get();
      if (!s || s.graded) return;
      if (s.q.answerMode === 'choice') {
        if (!s.outOptions) s.outOptions = [];
        var wrongs = s.q.choices.filter(function (c) { return c !== s.q.answer && s.outOptions.indexOf(c) < 0; });
        if (wrongs.length && s.outOptions.length < 2) s.outOptions.push(wrongs[0]);
      } else {
        Session.applyHint();
      }
      render();
      maybeAuto();
    }, mode === 'choice' ? 'choice' : 'answers');
  }

  function useQuizItem(kind) {
    var s = Session.get();
    if (!s || s.graded) return;
    if (kind === 'remove' && s.q.answerMode !== 'choice') { UI.toast('4지선다 문제에서 쓸 수 있어요'); return; }
    if (kind === 'time' && !s.timerTotal) { UI.toast('이 판은 시간제한이 없어요'); return; }
    if (!Store.useItem(kind)) { UI.toast('아이템이 모자라요 · 상점에서 살 수 있어요'); return; }
    if (window.Analytics) Analytics.event('hint_use', { type: 'item', item: kind });
    if (kind === 'syll') { Session.applyHint(); Sound.pop(); }
    else if (kind === 'remove') { Session.removeTwo(); Sound.pop(); }
    else if (kind === 'meaning') { Session.setMeaning(true); Sound.pop(); }
    else if (kind === 'time') { Session.addTime(5); Sound.pop(); }
    UI.closeSheet(true);
    render();
    maybeAuto();
  }

  function useHint() {
    var s = Session.get();
    if (!s || s.graded) return;
    if (s.q.answerMode === 'choice') {
      var wrongOpts = s.q.choices.filter(function (c) { return c !== s.q.answer; });
      if (!s.outOptions) s.outOptions = [];
      if (s.outOptions.length >= 2) { UI.toast('이미 오답 2개를 지웠어요'); return; }
      var pick = wrongOpts.filter(function (c) { return s.outOptions.indexOf(c) < 0; })[0];
      if (!pick) return;
      if (s.freeHint > 0) { s.freeHint -= 1; s.outOptions.push(pick); Sound.pop(); UI.bridge.logEvent('hint_used', { type: 'free', mode: 'choice' }); if (window.Remote && Remote.stat) Remote.stat('hint_free', { mode: 'choice' }); render(); }
      else askAdHint(function () { s.outOptions.push(pick); render(); }, 'choice');
      return;
    }
    if (s.freeHint > 0) {
      s.freeHint -= 1;
      Session.applyHint();
      Sound.pop();
      UI.bridge.logEvent('hint_used', { type: 'free', mode: 'answers' });
      if (window.Remote && Remote.stat) Remote.stat('hint_free', { mode: 'answers' });
      render();
      maybeAuto();
      return;
    }
    askAdHint(function () {
      Session.applyHint();
      render();
      maybeAuto();
    }, 'answers');
  }

  function askAdHint(after, mode) {
    if (window.Remote && Remote.canRewardHint && !Remote.canRewardHint()) {
      UI.toast('오늘은 광고 힌트를 다 썼어요');
      return;
    }
    UI.bridge.rewarded('hint', function (rewarded) {
      if (!rewarded) { UI.toast('지금은 광고를 열 수 없어요'); return; }
      if (window.Remote && Remote.markRewardHint) Remote.markRewardHint();
      UI.bridge.logEvent('hint_used', { type: 'ad', mode: mode || 'answers' });
      if (window.Remote && Remote.stat) Remote.stat('hint_ad', { mode: mode || 'answers' });
      after();
    });
  }

  /* ---------- 보물상자 (v1.5.0) ---------- */
  function openChestModal(i) {
    var c = Store.chests().slots[i];
    if (!c || c.status === 'empty' || c.status === 'locked' || c.status === 'charging') {
      UI.toast('아직 열 수 없어요');
      return;
    }
    if (!ChestUI.open(i)) { UI.toast('지금은 열 수 없어요'); return; }
    UI.bridge.logEvent('chest_open', { tier: c.slot ? c.slot.k : '' });
    if (window.Remote && Remote.stat) Remote.stat('chest_open', { tier: c.slot ? c.slot.k : '' });
  }

  /* 남은 시간 줄이기 — 'coin'(코인 지불) 또는 'ad'(광고 보고 절반) · v1.7.3 'adnow' 광고 보고 바로 열기 */
  function chestSkipSheet(i) {
    var c = Store.chests().slots[i];
    if (!c || !c.tier) return;
    var left = Store.timeLeft ? Store.timeLeft(c.left) : Store.mmss(c.left);
    var speedN = Store.itemCount('chestspeed');
    UI.sheet(
      '<div class="sh-t">' + c.tier.name + ' 상자</div>' +
      '<div class="sh-s">남은 시간 <b>' + left + '</b> · 기다리면 무료로 열려요</div>' +
      '<div class="ck-time"><span class="ck-clock">' + UI.icon('clock', 18, 2) + '</span><b id="ckLeft">' + left + '</b></div>' +
      /* v1.7.3 #7851 — 광고 보고 바로 열기 */
      '<button class="itemuse ad" data-act="chest:adnow" data-i="' + i + '">' +
        '<span class="iu-t">광고 보고 바로 열기</span><span class="iu-d">기다리지 않고 지금 열어요</span>' +
        '<span class="iu-n">AD</span></button>' +
      '<button class="itemuse" data-act="chest:coin" data-i="' + i + '">' +
        '<span class="iu-t">코인으로 바로 열기</span><span class="iu-d">기다리지 않고 지금 열어요</span>' +
        '<span class="iu-n">' + c.skipCost + '</span></button>' +
      (speedN > 0 ? '<button class="itemuse" data-act="chest:speed" data-i="' + i + '">' +
        '<span class="iu-t">시간 가속권 사용</span><span class="iu-d">남은 시간을 1시간 줄여요</span>' +
        '<span class="iu-n">' + speedN + '</span></button>' : '') +
      '<button class="itemuse" data-act="chest:ad" data-i="' + i + '">' +
        '<span class="iu-t">광고 보고 시간 줄이기</span><span class="iu-d">남은 시간이 절반으로 줄어요</span>' +
        '<span class="iu-n">AD</span></button>' +
      '<div class="btnrow" style="margin-top:14px"><button class="btn flat" data-act="sheet:close">닫기</button></div>'
    );
  }

  /* ---------- 시트 ---------- */
  function confirmSheet(opts) {
    UI.sheet(
      '<div class="sh-t">' + UI.esc(opts.title) + '</div>' +
      '<div class="sh-s">' + UI.esc(opts.body) + '</div>' +
      '<div class="btnrow" style="margin-top:16px">' +
        '<button class="btn flat" data-act="sheet:close">취소</button>' +
        '<button class="btn ' + (opts.danger ? 'danger' : '') + '" data-act="' + opts.act + '">' + UI.esc(opts.ok) + '</button>' +
      '</div>'
    );
  }

  /* ---------- 문제 오류 신고 (Firestore reports) ---------- */
  function reportTarget() {
    var s = Session.get();
    if (s && s.q) return s.q;
    var w = Store.wrongList()[0];
    return w ? Store.q(w.id) : null;
  }

  function reportSheet() {
    var item = reportTarget();
    var head = item
      ? '<div class="sh-s">' + UI.esc(item.category) + ' · ' + UI.esc(item.id) + '</div>' +
        '<div class="rep-q">' + UI.esc(item.question) + '</div>'
      : '<div class="sh-s">어떤 문제가 잘못됐는지 알려 주세요. 풀던 문제나 오답노트의 문항이 자동으로 함께 전송됩니다.</div>';
    UI.sheet(
      '<div class="sh-t">문제 오류 신고</div>' + head +
      '<div class="rep-label">어떤 점이 잘못됐나요?</div>' +
      '<textarea class="rep-ta" id="repMsg" rows="4" maxlength="1000" placeholder="예: 문제에 오타가 있어요 / 다른 정답도 맞을 것 같아요"></textarea>' +
      '<div class="rep-label">연락처(선택)</div>' +
      '<input class="rep-in" id="repContact" type="text" maxlength="60" placeholder="이메일이나 전화번호">' +
      '<div class="btnrow" style="margin-top:14px">' +
        '<button class="btn flat" data-act="sheet:close">취소</button>' +
        '<button class="btn" data-act="report:send">신고 보내기</button>' +
      '</div>' +
      '<div class="cap" style="text-align:center;margin-top:10px">보내 주심 감사합니다. 확인 후 문제를 고칠게요.</div>'
    );
  }

  function sendReport() {
    var msgEl = document.getElementById('repMsg');
    var contactEl = document.getElementById('repContact');
    var message = msgEl ? String(msgEl.value || '').trim() : '';
    if (message.length < 5) { UI.toast('어떤 점이 잘못됐는지 조금만 더 적어 주세요'); return; }
    var item = reportTarget();
    var payload = {
      questionId: item ? item.id : '',
      questionText: item ? item.question : '',
      category: item ? item.category : '',
      answer: item ? item.answer : '',
      message: message,
      contact: contactEl ? String(contactEl.value || '').trim() : ''
    };
    var btn = document.querySelector('#layer [data-act="report:send"]');
    if (btn) { btn.classList.add('off'); btn.textContent = '보내는 중…'; }
    UI.bridge.submitReport(payload, function (ok, info) {
      if (ok) {
        UI.closeSheet(true);
        var body = '제보가 접수됐어요. 확인하고 더 나은 문제로 고칠게요.';
        UI.sheet('<div class="sh-t">감사합니다</div><div class="sh-s" style="margin-top:6px">' + body + '</div>' +
          '<div style="margin-top:16px"><button class="btn" data-act="sheet:close">확인</button></div>');
        UI.bridge.logEvent('report_submitted', { qid: item ? item.id : '' });
      } else {
        if (btn) { btn.classList.remove('off'); btn.textContent = '신고 보내기'; }
        UI.toast(info && info.length ? '전송에 실패했어요: ' + info : '전송에 실패했어요');
      }
    });
  }

  function openArchive(sel) {    state.archiveSel = sel || null;
    if (!state.archiveMonth) state.archiveMonth = UI.date.today().slice(0, 7) + '-01';
    UI.sheet(Screens.archiveSheet());
  }
  function refreshArchive() {
    var box = document.querySelector('#layer .sheet');
    if (box) box.innerHTML = '<div class="grab"></div>' + Screens.archiveSheet();
  }
  /* 캐릭터 도감 시트를 연 채로 값이 바뀌면(장착·조각 완성) 그 자리에서 다시 그린다 */
  function refreshDexSheet() {
    var box = document.querySelector('#layer .sheet');
    if (box && state.dexSel && UI.sheetOpen()) box.innerHTML = '<div class="grab"></div>' + Screens.dexSheet(state.dexSel);
  }

  /* ---------- 액션 ---------- */
  function handle(act, el) {
    var d = el.dataset;
    switch (act) {
      /* 이동 */
      case 'back': back(); break;
      case 'nav:leaderboard':
        Leaderboard.fetch(Leaderboard.sort(), function () { if (state.screen === 'leaderboard') render(); });
        go('leaderboard');
        break;
      case 'lb:sort':
        Leaderboard.setSort(d.v);
        Leaderboard.fetch(d.v, function () { if (state.screen === 'leaderboard') render(); });
        render();
        break;
      case 'nav:home': state.stack = []; go('home'); break;
      case 'nav:modes': go('modes'); break;
      case 'mode:cat':
        state.modeCat = Store.CATS.indexOf(d.cat) >= 0 ? d.cat : null;
        if (state.modeCat) state.homeCat = state.modeCat;
        render();
        break;
      case 'mode:catstart': {
        var mcat = Store.CATS.indexOf(d.cat) >= 0 ? d.cat : (Store.CATS.indexOf(state.modeCat) >= 0 ? state.modeCat : null);
        if (!mcat) { UI.toast('주제를 골라 주세요'); break; }
        state.modeCat = mcat;
        state.homeCat = mcat;
        if (window.Analytics) Analytics.event('mode_pick', { mode: 'topic', category: mcat });
        requestBooster('stage', { cat: mcat, n: Store.frontier(mcat) });
        break;
      }
      case 'nav:topics': go('topics'); break;
      case 'nav:wrong': go('wrong'); break;
      case 'nav:rank': go('rank'); break;
      case 'nav:settings': go('settings'); break;
      case 'nav:wordbook': go('wordbook'); break;
      case 'nav:profile': go('profile'); break;
      case 'nav:mailbox': go('mailbox'); break;
      case 'nav:bag': go('bag'); break;
      case 'nav:summon': state.summonResult = null; go('summon'); break;
      case 'nav:char': go('char'); break;
      case 'nav:dex': go('dex'); break;

      /* v1.5.5 #6079 — 캐릭터 도감(장착·성장 이동) */
      case 'dex:open': state.dexSel = d.id; UI.sheet(Screens.dexSheet(d.id)); break;
      case 'dex:equip':
        if (Store.setMascot(d.id)) {
          state.dexSel = d.id;
          Sound.pop(); render(); refreshDexSheet();
          UI.toast(Store.charName(d.id) + ' 장착했어요');
          if (window.Sync && Sync.pushUser) Sync.pushUser();
        } else UI.toast('아직 열리지 않은 캐릭터예요');
        break;
      case 'dex:char':
        state.charSel = d.id;
        go('char');
        break;

      /* v1.5.4 — 캐릭터 성장 */
      case 'char:sel':
        if (Store.charState(d.id)) { state.charSel = d.id; render(); }
        break;
      case 'char:equip':
        if (Store.setMascot(d.id)) {
          state.charSel = Store.mascotId();
          Sound.pop(); render();
          UI.toast(Store.charName(d.id) + ' 장착했어요');
          if (window.Sync && Sync.pushUser) Sync.pushUser();
        } else UI.toast('아직 열리지 않은 캐릭터예요');
        break;
      /* v1.5.5 #6128 — 캐릭터 이름 짓기(빈 칸이면 기본 이름으로) */
      case 'char:rename': {
        var rnId = d.id || (state.charSel || Store.mascotId());
        var rn = Store.charState(rnId);
        if (!rn) break;
        UI.sheet('<div class="sh-t">캐릭터 이름</div>' +
          '<div class="sh-s">' + UI.esc(rn.name) + '의 이름을 지어 주세요 · 최대 8자, 비우면 기본 이름으로 돌아가요</div>' +
          '<input class="rep-in" id="charNameIn" type="text" maxlength="8" value="' + UI.esc((Store.state.charNames && Store.state.charNames[rnId]) || '') + '" placeholder="' + UI.esc(rn.name) + '" aria-label="캐릭터 이름">' +
          '<div class="btnrow" style="margin-top:14px"><button class="btn flat" data-act="sheet:close">취소</button>' +
          '<button class="btn" data-act="char:renameok" data-id="' + UI.esc(rnId) + '">저장</button></div>');
        break;
      }
      case 'char:renameok': {
        var inName = document.getElementById('charNameIn');
        var renamed = Store.setCharName(d.id, inName ? inName.value : '');
        UI.closeSheet(true);
        render();
        UI.toast(renamed ? ('이름을 바꿨어요 · ' + renamed) : '기본 이름으로 돌아갔어요');
        if (window.Sync && Sync.pushUser) Sync.pushUser();
        break;
      }
      case 'char:lvlcoin': {
        var lcId = d.id || (state.charSel || Store.mascotId());
        var lc = Store.charState(lcId);
        if (!lc) break;
        if (lc.lv >= lc.cap) { UI.toast('Lv.' + lc.cap + ' · 최고 레벨이에요'); break; }
        var needS = Store.charShardNeed(lc.lv), haveS = Store.shardCount(lcId);
        if (haveS < needS) { UI.toast(lc.name + ' 조각이 ' + (needS - haveS) + '개 더 필요해요'); break; }
        confirmSheet({
          title: lc.name + ' Lv.' + (lc.lv + 1),
          body: '조각 ' + needS + '개와 코인 ' + Number(Store.charLevelCost(lcId)).toLocaleString('ko-KR') + '을 쓰고 레벨을 올려요.\n점수 · 코인 · +시간이 함께 올라요.',
          ok: '레벨업', act: 'char:lvlcoinok'
        });
        state.pendingBuy = { kind: 'charcoin', id: lcId };
        break;
      }
      case 'char:lvlcoinok': {
        var pc = state.pendingBuy || {};
        var r1 = Store.charLevelUp(pc.id, 'coin');
        UI.closeSheet(true);
        if (r1.ok) {
          Sound.pop(); render();
          UI.toast(r1.char.name + ' Lv.' + r1.char.lv + ' 달성!');
          if (window.Remote && Remote.stat) Remote.stat('char_level_coin', { id: String(pc.id || ''), lv: r1.char.lv });
          if (window.Sync && Sync.pushUser) Sync.pushUser();
        } else if (r1.reason === 'coins') UI.toast('코인이 모자라요 · ' + Number(r1.need || 0).toLocaleString('ko-KR') + '코인 필요');
        else if (r1.reason === 'shards') UI.toast('조각이 모자라요 · ' + (r1.need || 0) + '개 필요');
        else if (r1.reason === 'cap') UI.toast('최고 레벨이에요');
        else UI.toast('레벨업하지 못했어요');
        break;
      }
      case 'char:lvlkrw': {
        var lkId = d.id || (state.charSel || Store.mascotId());
        var lk = Store.charState(lkId);
        if (!lk) break;
        if (lk.lv >= lk.cap) { UI.toast('Lv.' + lk.cap + ' · 최고 레벨이에요'); break; }
        if (Store.shardCount(lkId) < Store.charShardNeed(lk.lv)) { UI.toast('조각이 모자라요'); break; }
        confirmSheet({
          title: lk.name + ' Lv.' + (lk.lv + 1),
          body: '₩' + Number(Store.charLevelKrw()).toLocaleString('ko-KR') + ' · 바로 레벨이 올라가요.\n스토어 등록 전이라 테스트 결제로 동작해요.',
          ok: '현금으로 레벨업', act: 'char:lvlkrwok'
        });
        state.pendingBuy = { kind: 'charcash', id: lkId };
        break;
      }
      case 'char:lvlkrwok': {
        var pk = state.pendingBuy || {};
        var r2 = Store.charLevelUp(pk.id, 'krw');
        UI.closeSheet(true);
        if (r2.ok) {
          Sound.pop();
          /* 현금 결제 — 매출 집계(stats_daily.iap_*)와 purchases 로그 */
          if (window.Remote && Remote.stat) Remote.stat('iap', {
            product: 'char_levelup', krw: r2.krw,
            platform: (window.AndroidBridge && AndroidBridge.appVersion) ? 'android' : 'web'
          });
          if (window.Remote && Remote.stat) Remote.stat('char_level_cash', { id: String(pk.id || ''), lv: r2.char.lv, krw: r2.krw });
          if (window.Analytics) Analytics.event('purchase', { product: 'char_levelup', value: r2.krw, currency: 'KRW' });
          render();
          UI.toast(r2.char.name + ' Lv.' + r2.char.lv + ' 달성!');
          if (window.Sync && Sync.pushUser) Sync.pushUser();
        } else UI.toast('레벨업하지 못했어요');
        break;
      }
      case 'char:lvlad': {
        var laId = d.id || (state.charSel || Store.mascotId());
        var la = Store.charState(laId);
        if (!la) break;
        if (la.lv >= la.cap) { UI.toast('Lv.' + la.cap + ' · 최고 레벨이에요'); break; }
        if (Store.shardCount(laId) < Store.charShardNeed(la.lv)) { UI.toast('조각이 모자라요'); break; }
        if (Store.charAdLeft() <= 0) { UI.toast('광고 레벨업은 하루 5회까지예요 · 내일 다시 와요'); break; }
        UI.bridge.rewarded('charlevel', function (ok) {
          if (!ok) { UI.toast('광고를 끝까지 봐야 받을 수 있어요'); return; }
          var r3 = Store.charLevelUp(laId, 'ad');
          if (r3.ok) {
            if (window.Remote && Remote.stat) Remote.stat('ad_rewarded', { where: 'char', item: 'levelup' });
            if (window.Remote && Remote.stat) Remote.stat('char_level_ad', { id: String(laId || ''), lv: r3.char.lv });
            if (window.Analytics) Analytics.event('ad_watch', { type: 'charlevel', format: 'rewarded', where: 'char' });
            Sound.pop(); render();
            UI.toast(r3.char.name + ' Lv.' + r3.char.lv + ' 달성! · 오늘 ' + (Store.GROWTH.adPerDay - Store.charAdLeft()) + '/5회');
            if (window.Sync && Sync.pushUser) Sync.pushUser();
          } else if (r3.reason === 'ad') UI.toast('오늘 광고 레벨업을 모두 썼어요');
          else if (r3.reason === 'cap') UI.toast('최대 레벨이에요');
          else UI.toast('레벨업하지 못했어요');
        });
        break;
      }
      /* v1.7.0 #7551 — 성급·합성을 없앴다. 옛 화면의 합성·초월권 버튼은 안내만 남긴다. */
      case 'char:dup':
      case 'char:dupok':
      case 'char:ticket':
      case 'char:ticketok':
        UI.toast('성급·합성은 없어졌어요 · 조각과 코인으로 레벨업해요');
        break;
      case 'char:sharddone': {
        var sres = Store.completeShard(d.id);
        if (sres.ok && sres.result) {
          Sound.pop();
          UI.toast(sres.result.name + ' 완성!');
          render();
          refreshDexSheet();
          if (window.Sync && Sync.pushUser) Sync.pushUser();
        } else UI.toast('조각이 아직 모자라요');
        break;
      }
      case 'bag:open': {
        var bk = d.k;
        UI.sheet(Screens.bagSheet(bk));
        break;
      }

      /* v1.5.1 — 편지함 · 선물 개봉 · 희귀 소환 */
      case 'mail:open':
        UI.sheet(Screens.letterSheet(d.id));
        break;
      case 'mail:delete': {
        var dl = Store.letterDeletable(d.id);
        if (!dl.ok) { UI.toast(dl.reason === 'gift' ? '선물을 받은 뒤에 삭제할 수 있어요' : '읽은 편지만 삭제할 수 있어요'); break; }
        confirmSheet({
          title: '편지 삭제',
          body: '「' + (dl.letter ? dl.letter.title : '편지') + '」를 편지함에서 지울게요.',
          ok: '삭제', act: 'mail:deleteok', danger: true
        });
        state.pendingBuy = { kind: 'maildel', id: d.id };
        break;
      }
      case 'mail:deleteok': {
        var dp = state.pendingBuy || {};
        var dr = Store.letterDelete(dp.id);
        UI.closeSheet(true);
        if (dr.ok) { render(); UI.toast('편지를 삭제했어요'); if (window.Sync && Sync.pushUser) Sync.pushUser(); }
        else UI.toast('편지를 지우지 못했어요');
        break;
      }
      case 'mail:clearread': {
        var cl = Store.lettersVisible().filter(function (l) { return Store.letterDeletable(l.id).ok; }).length;
        if (!cl) { UI.toast('지울 읽은 편지가 없어요'); break; }
        confirmSheet({
          title: '읽은 편지 비우기',
          body: '읽은 편지 ' + cl + '통을 편지함에서 지울게요. 선물을 받지 않은 편지는 그대로 둬요.',
          ok: '비우기', act: 'mail:clearreadok', danger: true
        });
        break;
      }
      case 'mail:clearreadok': {
        var cr = Store.lettersClearRead();
        UI.closeSheet(true);
        render();
        UI.toast(cr.n ? ('읽은 편지 ' + cr.n + '통을 비웠어요') : '지울 읽은 편지가 없어요');
        if (cr.n && window.Sync && Sync.pushUser) Sync.pushUser();
        break;
      }
      case 'mail:refresh':
        refreshRemote();
        break;
      case 'letter:open': {
        var lt = Store.letter(d.id);
        if (!lt) break;
        UI.closeSheet(true);
        if (!lt.gift) { UI.toast('선물이 없는 편지예요'); render(); break; }
        if (lt.claimed) { UI.toast('이미 받은 선물이에요'); break; }
        if (!ChestUI.openLetter(lt)) UI.toast('선물을 열 수 없어요');
        break;
      }
      case 'letter:take': {
        var lr = Store.letterClaim(d.id);
        ChestUI.close();
        if (lr.ok) {
          Sound.correct();
          UI.toast('선물을 받았어요 · ' + (window.Screens && Screens.rewardLabel ? Screens.rewardLabel(lr.reward) : '보상 지급'));
          if (window.Analytics) Analytics.event('letter_claim', { id: d.id });
          if (window.Sync && Sync.pushUser) Sync.pushUser();
        } else UI.toast('이미 받은 선물이에요');
        render();
        break;
      }
      case 'summon:go': {
        var n = (+d.n === 10) ? 10 : 1;
        var sr = Store.summon(n);
        if (!sr.ok) {
          UI.toast('코인이 모자라요 · ' + (sr.need || 0).toLocaleString('ko-KR') + '코인 필요');
          break;
        }
        state.summonResult = sr;
        if (window.Analytics) Analytics.event('summon', { n: n, tickets: sr.spentTickets, coins: sr.spentCoins });
        if (sr.results.some(function (x) { return x && x.tier === 'myth'; })) Sound.correct();
        else Sound.pop();
        render();
        break;
      }
      case 'summon:close': state.summonResult = null; render(); break;

      /* 보상·수집 */
      case 'att:open': UI.sheet(Screens.attendanceSheet()); break;
      case 'att:claim':
        var ar = Store.claimAttendance();
        if (ar.ok) {
          Sound.correct();
          UI.closeSheet(true);
          UI.toast('Day ' + ar.day + ' 보상을 받았어요' + (ar.shielded ? ' · 보호권 사용' : ''));
          render();
          if (window.Sync && Sync.pushUser) Sync.pushUser();
        } else UI.toast('오늘은 이미 받았어요');
        break;
      case 'att:claimad': {
        if (Store.attendanceState().claimed || Store.attendanceAdUsed()) { UI.toast('오늘은 이미 받았어요'); break; }
        rewardedAd('att_double', 'attendance', 'double', function () {
          var ar = Store.claimAttendance(true);
          if (ar.ok) {
            Sound.correct();
            UI.closeSheet(true);
            UI.toast('Day ' + ar.day + ' 보상 2배 받았어요' + (ar.shielded ? ' · 보호권 사용' : ''));
            render();
            if (window.Sync && Sync.pushUser) Sync.pushUser();
          } else UI.toast('오늘은 이미 받았어요');
        });
        break;
      }
      case 'chest:claim':
        var cr = Store.claimChest(+d.i);
        if (cr.ok) { Sound.pop(); UI.toast('상자를 열었어요'); render(); if (window.Sync && Sync.pushUser) Sync.pushUser(); }
        else UI.toast('아직 열 수 없어요');
        break;
      /* v1.5.0 4칸 타이머 보물상자 */
      case 'chest:tap':
        var ci = +d.i;
        var cst = Store.chests().slots[ci];
        if (!cst || cst.status === 'empty') { UI.toast('별 1개부터 상자를 받아요'); break; }
        if (cst.status === 'locked') {
          var cstart = Store.chestStart(ci);
          if (cstart.ok) {
            Sound.pop();
            render();
            UI.toast(cstart.tier.name + ' 상자 · ' + Store.mmss(cstart.left) + ' 뒤에 열려요');
            if (window.Sync && Sync.pushUser) Sync.pushUser();
          }
          break;
        }
        if (cst.status === 'opening' || cst.status === 'ready') { openChestModal(ci); break; }
        if (cst.status === 'opened') { openChestModal(ci); break; }
        if (cst.status === 'charging') { chestSkipSheet(ci); break; }
        break;
      case 'chest:open':
        openChestModal(+d.i);
        break;
      case 'chest:skip': chestSkipSheet(+d.i); break;
      case 'chest:coin':
        var cres = Store.chestSkip(+d.i, 'coin');
        if (cres.ok) { UI.closeSheet(true); Sound.pop(); render(); UI.toast('코인 ' + cres.cost + '개로 상자를 열었어요'); openChestModal(+d.i); }
        else UI.toast(cres.reason === 'coins' ? '코인이 모자라요' : '지금은 열 수 없어요');
        break;
      case 'chest:ad':
        UI.bridge.rewarded('chest', function (got) {
          if (!got) { UI.toast('지금은 광고를 열 수 없어요'); return; }
          var r = Store.chestSkip(+d.i, 'ad');
          UI.closeSheet(true);
          render();
          if (r.ok) UI.toast('남은 시간 ' + Store.mmss(r.left));
        });
        break;
      case 'chest:adnow':
        rewardedAd('chest_now', 'chest', 'instant', function () {
          var r = Store.chestSkip(+d.i, 'adnow');
          UI.closeSheet(true);
          render();
          if (r.ok) { Sound.pop(); UI.toast('상자를 바로 열었어요'); openChestModal(+d.i); }
        });
        break;
      /* v1.7.3 #7917 — 시간 가속권(1시간) */
      case 'chest:speed': {
        var sp = Store.chestSpeedUse(+d.i);
        if (!sp.ok) { UI.toast(sp.reason === 'items' ? '시간 가속권이 없어요' : '가속할 수 있는 상자가 없어요'); break; }
        Sound.pop();
        UI.closeSheet(true);
        render();
        UI.toast(sp.name + ' 상자 남은 시간 ' + Store.timeLeft(sp.left));
        if (window.Sync && Sync.pushUser) Sync.pushUser();
        break;
      }
      case 'bag:usespeed': {
        var sp2 = Store.chestSpeedUse();
        UI.closeSheet(true);
        if (!sp2.ok) { UI.toast(sp2.reason === 'items' ? '시간 가속권이 없어요' : '가속할 수 있는 상자가 없어요'); break; }
        Sound.pop(); render();
        UI.toast(sp2.name + ' 상자 남은 시간 ' + Store.timeLeft(sp2.left));
        if (window.Sync && Sync.pushUser) Sync.pushUser();
        break;
      }
      /* v1.7.3 #7917 — 연속 출석 복구(광고 1회) */
      case 'att:restore': {
        if (!Store.streakRestoreState().available) break;
        rewardedAd('streak_restore', 'attendance', 'streak', function () {
          var sr = Store.restoreStreak();
          if (sr.ok) {
            Sound.correct();
            UI.closeSheet(true);
            render();
            UI.sheet(Screens.attendanceSheet());
            UI.toast(sr.count + '일 연속 기록을 이어 갔어요');
            if (window.Sync && Sync.pushUser) Sync.pushUser();
          }
        });
        break;
      }
      case 'pvp:trophydefend': {
        var pst = window.Pvp ? Pvp.state : null;
        if (!pst || pst.phase !== 'result' || !(pst.trophyDelta < 0) || pst.trophySaved) break;
        rewardedAd('trophy_defend', 'pvp', 'trophy', function () {
          var st2 = window.Pvp ? Pvp.state : null;
          if (!st2 || st2.trophySaved || !(st2.trophyDelta < 0)) return;
          Store.bumpTrophy(-st2.trophyDelta);
          st2.trophySaved = true;
          Sound.correct();
          render();
          UI.toast('트로피 하락을 막았어요');
          if (window.Sync && Sync.pushUser) Sync.pushUser();
        });
        break;
      }
      /* v1.7.3 #7917 — 상자가 4칸 다 찼을 때 광고로 한 칸 열고 이번 판 상자를 받는다 */
      case 'result:chestfull': {
        var scf = state.summary;
        if (!scf || !scf.chestFull || scf.chestAdUsed) break;
        rewardedAd('chest_full', 'result', 'chest_slot', function () {
          if (!state.summary || state.summary !== scf || scf.chestAdUsed) return;
          var rr = Store.chestAdOpenDrop(0, scf.chestStars, scf.isReview);
          if (!rr.ok) { UI.toast('열 수 있는 상자가 없어요'); return; }
          scf.chestAdUsed = true;
          scf.chestFull = false;
          if (rr.drop) scf.chest = rr.drop;
          Sound.pop();
          render();
          UI.toast(rr.tier.name + ' 상자를 열고 ' + (rr.drop ? (rr.drop.tier + ' 상자를 받았어요') : '새 상자를 받았어요'));
          if (window.Sync && Sync.pushUser) Sync.pushUser();
        });
        break;
      }
      case 'chest:take':
        var take = Store.chestClaim(+d.i);
        if (take.ok) {
          Sound.correct();
          ChestUI.close();
          render();
          /* v1.6.3 — 코인만 있지 않은 상자(아이템·XP·조각)도 받은 것을 정확히 알려 준다 */
          UI.toast('상자를 열었어요 · ' + (Screens.rewardLabel ? Screens.rewardLabel(take.reward) : ('코인 ' + take.reward.coins)));
          if (window.Sync && Sync.pushUser) Sync.pushUser();
        } else { ChestUI.close(); render(); }
        break;
      case 'pass:tab': state.passTab = d.v === 'pvp' ? 'pvp' : 'normal'; render(); break;
      case 'chest:close': ChestUI.close(); render(); break;
      case 'pass:pvpopen': state.passTab = 'pvp'; go('pass'); break;
      case 'pass:normalopen': state.passTab = 'normal'; go('pass'); break;
      case 'pvppass:claim':
        var ppr = Store.claimPvpPass(+d.tier, d.paid === '1');
        if (ppr.ok) { Sound.pop(); UI.toast('대결 보상을 받았어요'); render(); if (window.Sync && Sync.pushUser) Sync.pushUser(); }
        else UI.toast(ppr.reason === 'premium' ? '프리미엄 패스가 필요해요' : (ppr.reason === 'points' ? '포인트가 더 쌓여야 열려요' : '이미 받았어요'));
        break;
      case 'pass:open': go('pass'); break;
      case 'pass:claim':
        var pr = Store.claimPass(+d.tier, d.paid === '1');
        if (pr.ok) { Sound.pop(); UI.toast('보상을 받았어요'); render(); if (window.Sync && Sync.pushUser) Sync.pushUser(); }
        else UI.toast(pr.reason === 'premium' ? '프리미엄 패스가 필요해요' : (pr.reason === 'level' ? '패스 포인트가 더 쌓여야 열려요' : '이미 받았어요'));
        break;
      /* v1.7.2 #7799 — 받을 수 있는 패스 보상 모두 받기 */
      case 'pass:claimall':
        var car = Store.claimAllPass();
        if (car.ok) { Sound.pop(); render(); UI.toast(car.count + '개 보상을 받았어요'); if (window.Sync && Sync.pushUser) Sync.pushUser(); }
        else UI.toast('받을 수 있는 보상이 없어요');
        break;
      case 'pass:premium':
        confirmSheet({
          title: '퀴즈 패스 프리미엄',
          body: '₩4,900 · 스토어 등록 전이라 지금은 테스트 결제로 바로 열려요.',
          ok: '테스트 구매', act: 'pass:premiumok'
        });
        break;
      case 'pass:premiumok':
        Store.setPremium(true); UI.closeSheet(true); render();
        UI.toast('프리미엄 패스가 열렸어요');
        if (window.Sync && Sync.pushUser) Sync.pushUser();
        break;
      case 'shop:open': go('shop'); break;
      /* v1.7.2 #7750 — 타일을 누르면 결제 수단 고르기 시트 */
      case 'shop:tile': UI.sheet(Screens.shopSheet(d.id)); break;
      /* v1.7.2 #7764 — 오늘의 특정 캐릭터 조각 3칸 · 갱신 */
      case 'shop:offer': UI.sheet(Screens.shopOfferSheet(d.i)); break;
      /* v1.7.9 #8651 — 오늘의 캐릭터 조각 광고 구매(노멀 1회 · 희귀 3회 · 에픽 5회 누적)
         전설·초월은 광고 구매가 없다(코인 전용). */
      case 'shop:offerad': {
        var oa = Store.shopOfferList().filter(function (x) { return x.i === Number(d.i); })[0];
        if (!oa) break;
        if (oa.sold) { UI.toast('오늘은 이미 구매했어요 · 갱신하면 다시 살 수 있어요'); break; }
        if (!oa.adNeed) { UI.toast('전설·초월 조각은 코인으로만 살 수 있어요'); break; }
        UI.bridge.rewarded('shopoffer', function (ok) {
          if (!ok) { UI.toast('광고를 끝까지 봐야 받을 수 있어요'); return; }
          var ob = Store.buyShopOffer(d.i, 'ad');
          if (!ob.ok) {
            if (ob.reason === 'sold') UI.toast('오늘은 이미 구매했어요 · 갱신하면 다시 살 수 있어요');
            else if (ob.reason === 'noad') UI.toast('전설·초월 조각은 코인으로만 살 수 있어요');
            else UI.toast('조각을 받지 못했어요');
            return;
          }
          if (window.Remote && Remote.stat) Remote.stat('ad_rewarded', { where: 'shop', item: 'offer_' + ob.offer.id });
          Sound.pop();
          render();
          if (ob.done) {
            UI.closeSheet(true);
            UI.toast(ob.offer.name + ' 조각 ' + ob.offer.n + '개를 받았어요');
          } else {
            UI.sheet(Screens.shopOfferSheet(d.i));
            UI.toast('광고 ' + ob.prog + ' / ' + ob.need + ' 시청 · ' + ob.left + '회 더 보면 받아요', 2200);
          }
          if (window.Sync && Sync.pushUser) Sync.pushUser();
        });
        break;
      }
      case 'shop:offerrefresh': UI.sheet(Screens.shopRefreshSheet()); break;
      case 'shop:offerrefreshok': {
        var how = d.how === 'ad' ? 'ad' : 'coin';
        if (how === 'ad') {
          UI.bridge.rewarded('shoprefresh', function (ok) {
            if (!ok) { UI.toast('광고를 끝까지 봐야 갱신할 수 있어요'); return; }
            var rr = Store.shopOfferRefresh('ad');
            UI.closeSheet(true); render();
            if (rr.ok) UI.toast('새 캐릭터 조각 3칸으로 갱신했어요');
            else UI.toast(rr.reason === 'cooldown' ? ('갱신 대기 중이에요 · ' + Store.mmss(rr.left || 0) + ' 뒤에 다시') : '갱신하지 못했어요');
          });
        } else {
          var rr = Store.shopOfferRefresh('coin');
          if (rr.ok) { Sound.pop(); UI.closeSheet(true); render(); UI.toast('새 캐릭터 조각 3칸으로 갱신했어요'); }
          else if (rr.reason === 'coins') UI.toast('코인이 모자라요 · ' + Number(rr.need || 0).toLocaleString('ko-KR') + '코인 필요');
          else if (rr.reason === 'cooldown') UI.toast('갱신 대기 중이에요 · ' + Store.mmss(rr.left || 0) + ' 뒤에 다시');
          else UI.toast('갱신하지 못했어요');
        }
        break;
      }
      case 'shop:offerbuy': {
        var of = Store.shopOfferList().filter(function (x) { return x.i === Number(d.i); })[0];
        if (!of) break;
        var om = d.method === 'krw' ? 'krw' : 'coin';
        confirmSheet({
          title: of.name + ' 조각 ' + of.n + '개',
          body: (om === 'coin' ? ('코인 ' + Number(of.coin).toLocaleString('ko-KR')) : ('₩' + Number(of.krw).toLocaleString('ko-KR'))) +
            ' · ' + (of.unlocked ? ('Lv.' + of.lv + ' 캐릭터의 레벨업 조각') : '캐릭터 해금 조각') +
            '\n1회 구매 상품이에요.' + (om === 'krw' ? '\n스토어 등록 전이라 테스트 구매로 동작해요.' : ''),
          ok: om === 'coin' ? '코인으로 구매' : '현금으로 구매',
          act: 'shop:offerbuyok'
        });
        state.pendingOffer = { i: Number(d.i), method: om };
        break;
      }
      case 'shop:offerbuyok': {
        var po = state.pendingOffer || {};
        var ob = Store.buyShopOffer(po.i, po.method);
        UI.closeSheet(true);
        if (ob.ok) {
          Sound.pop();
          render();
          if (ob.method === 'krw') {
            if (window.Remote && Remote.stat) Remote.stat('iap', { product: 'offer_' + ob.offer.id, krw: ob.krw, platform: (window.AndroidBridge && AndroidBridge.appVersion) ? 'android' : 'web' });
            if (window.Analytics) Analytics.event('purchase', { product: 'offer_' + ob.offer.id, value: ob.krw, currency: 'KRW' });
          }
          UI.toast(ob.offer.name + ' 조각 ' + ob.offer.n + '개를 받았어요');
          if (window.Sync && Sync.pushUser) Sync.pushUser();
        } else if (ob.reason === 'coins') UI.toast('코인이 모자라요 · ' + Number(ob.need || 0).toLocaleString('ko-KR') + '코인 필요');
        else if (ob.reason === 'sold') UI.toast('오늘은 이미 구매했어요 · 갱신하면 다시 살 수 있어요');
        else UI.toast('구매하지 못했어요');
        break;
      }
      case 'shop:buy': {
        var prod = Store.shopItems().filter(function (x) { return x.id === d.id; })[0];
        if (!prod) break;
        var method = d.method === 'coin' ? 'coin' : 'krw';
        var coinP = prod.coinPrice || (prod.currency === 'coin' ? prod.price : prod.coin) || 0;
        var krwP = prod.krw || (prod.currency === 'krw' ? prod.price : 0) || 0;
        var priceTxt = method === 'coin' ? ('코인 ' + Number(coinP).toLocaleString('ko-KR')) : ('₩' + Number(krwP).toLocaleString('ko-KR'));
        confirmSheet({
          title: prod.name,
          body: priceTxt + ' · ' + prod.desc +
            (method === 'krw' ? '\n스토어 등록 전이라 테스트 구매로 동작해요.' : ''),
          ok: method === 'coin' ? '코인으로 구매' : '현금으로 구매',
          act: 'shop:buyok'
        });
        state.pendingBuy = { id: d.id, method: method };
        break;
      }
      case 'shop:buyok': {
        var pb = state.pendingBuy || {};
        var br = Store.buyProduct(pb.id, pb.method);
        if (br.ok) {
          Sound.pop();
          if (br.method === 'krw') {
            /* 현금 결제 — 매출 집계(stats_daily.iap_*)와 Analytics */
            if (window.Remote && Remote.stat) Remote.stat('iap', { product: String(pb.id || ''), krw: br.krw, platform: (window.AndroidBridge && AndroidBridge.appVersion) ? 'android' : 'web' });
            if (window.Analytics) Analytics.event('purchase', { product: String(pb.id || ''), value: br.krw, currency: 'KRW' });
            if (window.Sync && Sync.pushUser) Sync.pushUser();
          }
          if (window.Analytics) Analytics.event('shop_buy', {
            id: String(pb.id || ''), method: br.method, coin: br.coin || 0, krw: br.krw || 0
          });
        }
        UI.closeSheet(true);
        if (br.ok) {
          render();
          UI.toast(br.character ? (br.character.name + ' 해금!') : (br.method === 'coin' ? '코인으로 구매했어요' : '구매가 완료됐어요'));
          if (window.Sync && Sync.pushUser) Sync.pushUser();
        } else if (br.reason === 'coins') {
          UI.toast('코인이 모자라요 · ' + Number(br.need || 0).toLocaleString('ko-KR') + '코인 필요');
        } else if (br.reason === 'cashOnly') {
          UI.toast('이 상품은 현금 결제 전용이에요');
        } else UI.toast('구매하지 못했어요');
        break;
      }
      case 'shop:ad': {
        var kind = d.k === 'remove' ? 'remove' : 'syll';
        UI.bridge.rewarded(kind, function (ok) {
          if (!ok) { UI.toast('광고를 끝까지 봐야 받을 수 있어요'); return; }
          var ad = Store.adRewardItem(kind);
          if (ad.ok) {
            if (window.Remote && Remote.stat) Remote.stat('ad_rewarded', { where: 'shop', item: kind });
            if (window.Analytics) Analytics.event('ad_watch', { type: kind, format: 'rewarded', where: 'shop' });
            Sound.pop();
            render();
            UI.toast((kind === 'syll' ? '음절 공개권' : '오답 절반 제거권') + ' 1개를 받았어요');
            if (window.Sync && Sync.pushUser) Sync.pushUser();
          } else UI.toast('아이템을 받지 못했어요');
        });
        break;
      }
      /* v1.7.3 #7851 — 상점 일일 무료 보상(광고 보고 받기 · 하루 3회) */
      case 'shop:adfree': {
        if (Store.shopAdState().left <= 0) { UI.toast('오늘은 모두 받았어요 · 내일 다시 와요'); break; }
        rewardedAd('shop_free', 'shop', 'daily_free', function () {
          var sr = Store.shopAdReward();
          if (sr.ok) {
            Sound.pop();
            render();
            UI.toast('코인 +' + sr.coins + (sr.shard ? (' · ' + sr.shard.name + ' 조각 +1') : ''));
            if (window.Sync && Sync.pushUser) Sync.pushUser();
          } else UI.toast('오늘은 모두 받았어요 · 내일 다시 와요');
        });
        break;
      }
      case 'profile:nick':
        UI.sheet('<div class="sh-t">닉네임 바꾸기</div>' +
          '<div class="sh-s">12자까지 쓸 수 있어요</div>' +
          '<input class="rep-in" id="nickIn" type="text" maxlength="12" value="' + UI.esc(Store.state.nick || '') + '">' +
          '<div class="btnrow" style="margin-top:14px"><button class="btn flat" data-act="sheet:close">취소</button>' +
          '<button class="btn" data-act="profile:nickok">저장</button></div>');
        break;
      case 'profile:nickok':
        var ni = document.getElementById('nickIn');
        Store.setNick(ni ? ni.value : '');
        UI.closeSheet(true); render(); UI.toast('닉네임을 바꿨어요');
        if (window.Sync && Sync.pushUser) Sync.pushUser();
        break;
      case 'profile:equip':
        if (Store.setMascot(d.id)) {
          Sound.pop(); render();
          UI.toast(Store.charName(d.id) + ' 장착했어요');
        } else UI.toast('레벨이 더 올라야 열려요');
        break;
      case 'profile:hero':
        Store.setHero(Store.mascotId()); render();
        UI.toast('대표 캐릭터로 정했어요');
        break;
      case 'profile:copy':
        var uid = Store.identity().uid || 'guest';
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(uid);
          else if (window.AndroidBridge && AndroidBridge.copyText) AndroidBridge.copyText(uid);
        } catch (e) {}
        UI.toast('ID를 복사했어요');
        break;

      /* 아이템 사용 */
      case 'q:item': useQuizItem(d.k); break;
      case 'q:time': {
        var qs = Session.get();
        if (!qs || qs.graded) break;
        if (!qs.timerTotal) { UI.toast('이 판은 시간제한이 없어요'); break; }
        if (Store.itemCount('time') <= 0) { UI.toast('시간 +5초가 없어요 · 상점에서 살 수 있어요'); go('shop'); break; }
        Store.useItem('time');
        Session.addTime(5);
        Sound.pop();
        if (window.Analytics) Analytics.event('hint_use', { type: 'item', item: 'time', where: 'quiz' });
        render();
        UI.toast('시간 +5초 · 남은 ' + Session.get().timerLeft + '초');
        break;
      }
      case 'pvp:item':
        if (Pvp.useItem(d.k)) { Sound.pop(); UI.closeSheet(true); render(); }
        else UI.toast('지금은 쓸 수 없어요');
        break;

      /* 계정 */
      case 'auth:google': case 'auth:signin': Auth.signIn(); break;
      case 'auth:guest': Auth.guest(); break;
      case 'auth:signout': Auth.signOut(); break;

      /* 1:1 대결 */
      /* v1.7.5 #8181 — 홈 우상단 트로피 칩: 모드를 고르지 않고 1:1 대결 화면(대결 모드 선택)을 연다 */
      case 'pvp:open':
        if (window.Analytics) Analytics.event('mode_pick', { mode: 'select', from: 'home_trophy' });
        Pvp.begin('select');
        state.stack = [];
        go('pvp', { replace: true });
        break;
      case 'pvp:start':
        if (d.v) state.pvpMode = d.v;
        if (window.Analytics) Analytics.event('mode_pick', { mode: state.pvpMode || 'select' });
        Pvp.begin(state.pvpMode || 'select');
        state.stack = [];
        go('pvp', { replace: true });
        break;
      case 'pvp:mode':
        state.pvpMode = d.v || 'online';
        Pvp.chooseMode(state.pvpMode);
        render();
        break;
      case 'pvp:roomcreate':
        Pvp.createRoom();
        render();
        break;
      case 'pvp:roomjoin':
        UI.sheet(
          '<div class="sh-t">친구 코드 입력</div>' +
          '<div class="sh-s">친구가 만든 6자리 코드를 넣어 주세요</div>' +
          '<input class="rep-in" id="roomCode" type="text" maxlength="6" autocapitalize="characters" placeholder="예: K7M2QP" style="text-transform:uppercase;letter-spacing:.18em;font-weight:900;text-align:center">' +
          '<div class="btnrow" style="margin-top:14px"><button class="btn flat" data-act="sheet:close">취소</button>' +
          '<button class="btn" data-act="pvp:roomjoinok">입장</button></div>',
          { onClose: function () {} }
        );
        break;
      case 'pvp:roomjoinok':
        var rcEl = document.getElementById('roomCode');
        var rc = rcEl ? String(rcEl.value || '') : '';
        var rj = Pvp.joinRoom(rc);
        if (rj && rj.ok) { UI.closeSheet(true); render(); }
        else UI.toast('코드를 4자 이상 넣어 주세요');
        break;
      case 'pvp:copycode':
        var code = (Pvp.state && Pvp.state.code) || '';
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code);
          else if (window.AndroidBridge && AndroidBridge.copyText) AndroidBridge.copyText(code);
        } catch (e) {}
        UI.toast('초대 코드 ' + code + ' 를 복사했어요');
        break;
      case 'pvp:roomcancel': Pvp.cancelRoom(); break;
      case 'pvp:friendai': Pvp.simulateFriend(10); break;
      case 'pvp:cancel': Pvp.cancel(); break;
      case 'pvp:home': Pvp.cancel(); break;
      case 'pvp:again': Pvp.again(); break;
      case 'pvp:ghost': Pvp.ghostNow(); break;
      case 'pvp:chip': if (Pvp.fillChip(+d.i)) { Sound.tap(); render(); } break;
      case 'pvp:tile': if (Pvp.clearTile(+d.i)) { Sound.tap(); render(); } break;
      case 'pvp:erase': Pvp.erase(); render(); break;
      /* (v1.6.3) 여기 있던 두 번째 `case 'pvp:mode'` 는 첫 번째(모드 선택)와 이름이 겹쳐
         도달할 수 없는 죽은 코드였다 — 지웠다. 입력 방식 전환은 설정·세션에서 일어난다. */
      case 'pvp:opt': Pvp.choose(d.v); break;
      case 'pvp:submit': Pvp.submit(); break;
      case 'pvp:hint': UI.sheet(Screens.itemSheet('pvp')); break;
      case 'pvp:giveup': Pvp.giveup(); break;
      case 'pvp:next': Pvp.next(); break;

      /* 홈 */
      case 'case:bot': break;
      case 'home:cat': state.homeCat = d.cat; render(); break;
      case 'daily:start': requestBooster('daily', { date: UI.date.today(), level: d.n ? Math.max(1, Math.floor(Number(d.n) || 0)) : 0 }); break;
      case 'booster:pick': {
        var bk = d.k === 'time' ? 'time' : (d.k === 'hint' ? 'hint' : 'none');
        if (bk === 'none') { beginFromBooster(null); break; }
        rewardedAd(bk === 'time' ? 'booster_time' : 'booster_hint', 'booster', bk, function () {
          var b = {};
          if (bk === 'time') b.time = 10; else b.hint = 5;
          beginFromBooster(b);
        });
        break;
      }
      case 'result:today': openResultFor(UI.date.today()); break;
      /* v1.8.7 — 지난 결과: 날짜별 결과 목록 → 그날 상세 → 오답·다시 풀기 */
      case 'results:sheet': UI.sheet(Screens.resultsSheet()); break;
      case 'results:day': UI.sheet(Screens.resultDetailSheet(d.d)); break;
      case 'results:wrong': {
        var rw = Store.day(d.d);
        var wids = rw && rw.results ? rw.results.filter(function (x) { return !x.ok; }).map(function (x) { return x.id; }) : [];
        if (!wids.length) { UI.toast('그날 틀린 문제 기록이 없어요'); break; }
        UI.closeSheet(true);
        startWrong(wids);
        break;
      }
      case 'results:replay': {
        var rdate = d.d;
        var rback = UI.date.daysBetween(rdate, UI.date.today());
        if (rback < 1 || rback > 14) { UI.toast('14일 전까지 다시 풀 수 있어요'); break; }
        UI.closeSheet(true);
        startArchive(rdate);
        break;
      }

      /* 단어 도감 */
      case 'wb:filter': state.wordFilter = d.cat; state.openWord = null; render(); break;
      case 'wb:toggle': state.openWord = (state.openWord === d.id) ? null : d.id; render(); break;

      /* 풀이 */
      case 'q:exit': leaveQuiz(); break;
      case 'q:chip':
        if (Session.fillChip(+d.i)) { Sound.tap(); renderAndRefocus(); maybeAuto(); }
        break;
      case 'q:tile':
        if (Session.clearTile(+d.i)) { Sound.tap(); renderAndRefocus(); }
        break;
      case 'q:erase': Session.erase(); renderAndRefocus(); break;
      case 'q:mode':
        var s = Session.get();
        if (s) { Session.setMode(s.mode === 'chips' ? 'keyboard' : 'chips'); render(); }
        break;
      case 'q:hint': openHintSheet(); break;
      case 'q:hintfree':
        UI.closeSheet(true);
        if (window.Analytics) Analytics.event('hint_use', { type: 'free', mode: Session.get() ? Session.get().q.answerMode : '' });
        useHint();
        break;
      case 'q:hintad':
        UI.closeSheet(true);
        if (window.Analytics) Analytics.event('hint_use', { type: 'ad', mode: Session.get() ? Session.get().q.answerMode : '' });
        adHintFor(Session.get() ? Session.get().q.answerMode : 'choseong');
        break;
      case 'q:giveup':
        if (Session.active() && !Session.get().graded) doGrade('giveup');
        break;
      case 'q:opt':
        var g = Session.choose(d.v);
        if (g) {
          var cq = Session.get() ? Session.get().q : null;
          if (g.ok) { Sound.correct(); UI.bridge.vibrate(18); } else Sound.wrong();
          state.fullOpen = false;
          UI.bridge.logEvent('answer', {
            ok: g.ok ? 1 : 0, how: 'choice', mode: 'choice',
            category: cq ? cq.category : '', qid: cq ? cq.id : ''
          });
          if (window.Remote && Remote.stat) {
            Remote.stat('answer', {
              ok: g.ok ? 1 : 0, how: 'choice', mode: 'choice',
              qid: cq ? cq.id : '', idx: Session.index(), variant: cq && cq.variant ? 1 : 0
            });
          }
          openGradeSheet();
          if (g.levelUp) UI.levelUp(g.levelUp.from, g.levelUp.to);
          if (window.Sync && Sync.pushUser) Sync.pushUser();
          if (state.screen === 'quiz') render();   // 보기 카드에 정답 초록 / 오답 빨강 피드백
        }
        break;
      case 'q:submit': submit(); break;
      case 'q:next': nextQuestion(); break;
      /* 채점 완료 바 — 시트를 닫고 돌아온 뒤에도 해설을 다시 열 수 있다 */
      case 'q:reopen':
        if (Session.active() && Session.get().graded) openGradeSheet();
        break;
      case 'q:more':
        state.fullOpen = !state.fullOpen;
        openGradeSheet();
        break;

      /* 결과 */
      case 'result:home': goHomeFromResult(); break;
      case 'result:again': playAgain(); break;
      case 'result:retry': retryWrong(); break;
      case 'result:share': shareResult(); break;
      /* v1.7.3 #7851 — 결과 화면 코인 2배(판당 1회) */
      case 'result:coindouble': {
        var scd = state.summary;
        if (!scd || !(scd.coins > 0) || scd.coinDoubled) break;
        rewardedAd('coin2x', 'result', 'coin2x', function () {
          if (!state.summary || state.summary !== scd || scd.coinDoubled) return;
          var cn = Math.max(0, Math.round(scd.coins || 0));
          if (cn > 0) Store.addCoins(cn);
          scd.coinDoubled = true;
          scd.coinExtra = cn;
          Sound.pop();
          render();
          UI.toast('코인 ' + cn + '개를 2배로 받았어요');
          if (window.Sync && Sync.pushUser) Sync.pushUser();
        });
        break;
      }
      /* v1.7.3 #7851 — 통과 못한 판: 광고 보고 1문제 더 풀기(판당 1회) */
      case 'result:extraad': {
        var sex = state.summary;
        if (!Store.canExtraQuestion(sex)) break;
        rewardedAd('extra_q', 'result', 'extra_question', function () {
          if (!state.summary || state.summary !== sex || !Store.canExtraQuestion(sex)) return;
          var ex = Store.extraQuestion(sex);
          if (!ex) { UI.toast('문제를 불러오지 못했어요'); return; }
          sex.extraUsed = true;
          Session.start({ kind: 'bonus', items: [ex], freeHint: 0, title: sex.title || '보너스 문제' });
          state.stack = [];
          go('quiz', { replace: true });
          UI.toast('한 문제만 더 맞히면 정답 10개, 별 1개로 통과예요!');
        });
        break;
      }
      case 'result:nextstage':
        var sm = state.summary;
        if (sm && sm.kind === 'stage') requestBooster('stage', { cat: sm.cat, n: sm.stage + 1 });
        break;

      /* 점검·업데이트 */
      case 'mt:retry':
        if (maintenance()) { UI.toast('아직 점검이 끝나지 않았어요'); render(); }
        else { state.stack = []; go('home', { replace: true }); }
        break;
      case 'upd:go':
        UI.bridge.openExternal((window.Remote && Remote.storeUrl) ? Remote.storeUrl() : 'https://jclabkorea.github.io/choseong-quiz/releases/');
        break;
      case 'upd:later':
        UI.closeSheet(true);
        var au = state.afterUpdate; state.afterUpdate = null;
        if (au) au();
        break;

      /* 주제 */
      case 'topic:tab': state.topic = d.cat; render(); break;
      case 'stage:play': requestBooster('stage', { cat: d.cat, n: +d.n }); break;

      /* 오답노트 */
      case 'wrong:filter': state.wrongFilter = d.cat; render(); break;
      case 'wrong:toggle': state.openWrong = (state.openWrong === d.id) ? null : d.id; render(); break;
      case 'wrong:clear':
        confirmSheet({
          title: '오답노트를 모두 비울까요?', body: '되돌릴 수 없어요.', ok: '비우기', danger: true, act: 'wrong:clearok'
        });
        break;
      case 'wrong:clearok':
        Store.clearWrong(); UI.closeSheet(true); state.openWrong = null; render(); UI.toast('오답노트를 비웠어요'); break;
      case 'wrong:retry':
        startWrong(Store.wrongList().map(function (w) { return w.id; }).slice(0, 10)); break;

      /* 설정 */
      case 'set:notify':
        if (!Store.state.settings.notify && UI.bridge.native) {
          // 시스템 결과가 돌아오기 전에는 켜짐으로 표시하거나 구독하지 않는다.
          UI.bridge.requestNotify();
          break;
        }
        var on = !Store.state.settings.notify;
        Store.setSetting('notify', on);
        if (!on) UI.bridge.setTopics(false);
        render();
        UI.toast(on ? '알림을 켰어요' : '알림을 껐어요');
        break;
      case 'set:sound': Store.setSetting('sound', !Store.state.settings.sound); render(); if (Store.state.settings.sound) Sound.pop(); break;
      case 'set:vibrate': Store.setSetting('vibrate', !Store.state.settings.vibrate); render(); UI.bridge.vibrate(20); break;
      case 'set:timer': Store.setSetting('timer', !Store.state.settings.timer); render(); break;
      case 'set:big': Store.setSetting('big', !Store.state.settings.big); render(); break;
      case 'set:variant': Store.setSetting('variant', Store.state.settings.variant === false); render(); break;
      case 'set:input': Store.setSetting('input', d.v); render(); break;
      case 'open:privacy': UI.bridge.logEvent('open_privacy'); UI.bridge.openExternal('https://jclabkorea.github.io/choseong-quiz/privacy/'); break;
      case 'open:report': reportSheet(); break;
      case 'report:send': sendReport(); break;
      case 'notice:close': UI.closeSheet(); break;
      case 'about:version':
        var meta = Store.bankMeta();
        UI.sheet('<div class="sh-t">문제은행 정보</div><div class="sh-s">문항 ' + meta.count + '개 · 갱신 ' + meta.updatedAt +
          ' · schema v3</div><div style="margin-top:16px"><button class="btn flat" data-act="sheet:close">닫기</button></div>');
        break;
      case 'data:reset':
        confirmSheet({
          title: '기록을 모두 지울까요?', body: '오답노트·점수·등급·출석이 사라져요. 되돌릴 수 없어요.', ok: '지우기', danger: true, act: 'data:resetok'
        });
        break;
      case 'data:resetok':
        Store.resetData(); UI.closeSheet(true); state.summary = null; go('home', { replace: true }); UI.toast('기록을 지웠어요'); break;

      /* 지난 문제 (v1.7.3 #7827 — 풀었던 단계 목록) */
      case 'archive:sheet': UI.sheet(Screens.archiveSheet()); break;
      case 'stage:replay': {
        var rl = Math.max(1, Math.floor(Number(d.n) || 1));
        UI.closeSheet(true);
        startDaily(UI.date.today(), rl);
        break;
      }
      case 'stage:replaytopic': {
        var rcat = d.cat || '';
        var rtn = Math.max(1, Math.floor(Number(d.n) || 1));
        UI.closeSheet(true);
        if (Store.CATS.indexOf(rcat) < 0) break;
        startStage(rcat, rtn);
        break;
      }
      /* v1.7.3 #7856 — 오답 채점 직후 광고 보고 다시 풀기(문제당 1회) */
      case 'q:retryad': {
        var srs = Session.get();
        if (!srs || !srs.graded || !srs.lastGrade || srs.lastGrade.ok || srs.retryUsed) break;
        rewardedAd('retry_wrong', 'quiz', 'retry', function () {
          var cur = Session.get();
          if (!cur || !cur.graded || !cur.lastGrade || cur.lastGrade.ok || cur.retryUsed) return;
          var undone = Session.undoWrong();
          UI.closeSheet(true);
          if (undone) {
            render();
            UI.toast('다시 풀어 보세요 · 이번 문제는 마지막 기회예요');
          }
        });
        break;
      }
      case 'archive:open': startArchive(d.date); break;
      case 'archive:pick':
        state.archiveSel = d.date;
        refreshArchive();
        break;
      case 'archive:month':
        var base = UI.date.parseKey(state.archiveMonth || (UI.date.today().slice(0, 7) + '-01'));
        base.setMonth(base.getMonth() + (+d.d));
        state.archiveMonth = UI.date.keyOf(new Date(base.getFullYear(), base.getMonth(), 1));
        refreshArchive();
        break;
      case 'archive:play':
        var selDate = state.archiveSel;
        UI.closeSheet(true);
        startArchive(selDate);
        break;
      case 'archive:ad':
        var target = state.archiveSel;
        UI.bridge.rewarded('archive', function (rewarded) {
          if (!rewarded) { UI.toast('지금은 열 수 없어요'); return; }
          UI.closeSheet(true);
          startArchive(target);
          UI.toast('문제를 열었어요');
        });
        break;

      /* 광고·시트 */
      case 'ad:grant': if (window.__adGrant) window.__adGrant(); break;
      case 'sheet:close': UI.closeSheet(); break;
      /* 옛 화면이 data-act="close" 를 쓰더라도 시트가 닫힌다(#5819) */
      case 'close': UI.closeSheet(true); break;
      default: break;
    }
  }

  /* ---------- 원격 설정 반영: 점검·업데이트·공지(인트로 순서) ---------- */
  /* #5483 — 편지함 편지 즉시 동기화.
     스로틀·캐시 없이 config/app 을 그때마다 새로 읽는다.
     네이티브는 브리지(refreshRemote → Firestore 재조회 → 웹에 주입),
     웹은 Firebase JS SDK 로 config/app 문서를 직접 읽는다. 실패하면 조용히 지나간다. */
  function refreshLetters(announce, cb) {
    /* #5535 — 앱(WebView)에서도 웹 Firebase SDK 로 config/app.letters 배열을 직접 읽는다.
       네이티브 브리지(refreshRemote)만 믿으면 payload 의 letters 가 배열이 아닐 때 편지가 통째로 사라진다.
       그래서 ①웹 SDK 읽기를 먼저(그리고 항상) 시도하고, 그게 안 되는 환경에서만 ②브리지로 넘어간다. */
    var canRead = !window.WebAuth || !WebAuth.canRead || WebAuth.canRead();
    if (window.WebAuth && WebAuth.refreshLetters && canRead) {
      var started = WebAuth.refreshLetters(function (cfg) {
        if (announce) UI.toast(cfg ? '편지함을 새로 고쳤어요' : '지금은 새 편지를 확인할 수 없어요');
        if (cb) cb(cfg || null);
      });
      if (started) return true;
    }
    var b = window.AndroidBridge;
    if (b && typeof b.refreshRemote === 'function') {
      try {
        b.refreshRemote();
        if (announce) UI.toast('편지함을 새로 고쳤어요');
        if (cb) cb(null);
        return true;
      } catch (e) {}
    }
    if (announce) UI.toast('새로 고쳤어요');
    if (cb) cb(null);
    return false;
  }

  /* 사용자가 '새로고침'을 누른 경우 — 안내까지 함께 */
  function refreshRemote() { refreshLetters(true, function () { render(); }); }

  function onRemote() {
    if (maintenance()) { state.stack = []; render(); return; }
    /* v1.5.1 — 레벨 확장 팩을 조용히 미리 받아 둔다(실패해도 그대로 동작) */
    if (window.Prefetch) setTimeout(function () { Prefetch.maybe(); }, 1600);
    var status = (window.Remote && Remote.updateStatus) ? Remote.updateStatus() : 'none';
    if (status === 'force') { showUpdate('force'); return; }
    if (status === 'soft') { showUpdate('soft', function () { introNotice(); }); return; }
    introNotice();
  }

  /* 앱 인트로: 강제 업데이트 → 선택 업데이트 → 공지 순서로 한 번에 하나만 띄운다 */
  function introNotice() {
    if (!window.Remote || !Remote.showNoticeOnce) return;
    Remote.showNoticeOnce();
  }

  function showUpdate(status, after) {
    if (!status || status === 'none') { if (after) after(); return; }
    updateShown = true;
    state.afterUpdate = after || null;
    if (UI.sheetOpen()) UI.closeSheet(true);
    UI.sheet(Screens.updateSheet(status), {
      onClose: function () {
        if (status === 'force') {
          /* 강제 업데이트는 닫아도 다시 뜬다 */
          setTimeout(function () {
            if (window.Remote && Remote.updateStatus && Remote.updateStatus() === 'force' && !UI.sheetOpen()) {
              updateShown = false;
              showUpdate('force');
            }
          }, 80);
          return;
        }
        var f = state.afterUpdate; state.afterUpdate = null;
        if (f) f();
      }
    });
  }

  /* ---------- 부팅 ---------- */
  function boot() {
    window.APP_VERSION = Screens.APP_VERSION;
    els.screens = document.getElementById('screens');
    document.addEventListener('click', function (e) {
      var el = e.target.closest ? e.target.closest('[data-act]') : null;
      if (!el) return;
      e.preventDefault();
      handle(el.dataset.act, el);
    });

    /* 네이티브(안드로이드) 뒤로가기 */
    window.AndroidBack = function () {
      if (state.screen === 'pvp') { Pvp.cancel(); return true; }
      if (state.screen === 'login') return false;
      /* v1.5.1(#5303) — 기기 뒤로가기도 직전 화면(상점 → 퀴즈)으로 돌아간다 */
      return backToPrev();
    };

    /* 네이티브에서 돌려주는 결과 처리 */
    window.ChoseongNative = {
      onReportResult: function (ok, info) {
        var cb = window.__onReportDone; window.__onReportDone = null;
        if (cb) cb(!!ok, info || '');
      },
      onNotificationPermission: function (granted) {
        Store.setSetting('notify', !!granted);
        if (state.screen === 'settings') render();
        UI.toast(granted ? '알림을 켰어요' : '알림을 끈 상태로 이용해요');
      },
      /* Firestore 연결 상태 — 무료 한도 초과·접속 장애를 화면 먹통으로 만들지 않는다 */
      onUserState: function (json) {
        var o = null;
        try { o = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { o = null; }
        if (!o) return;
        if (o.blocked === true) {
          state.blocked = true;
          render();
          return;
        }
        /* 관리자 지급 반영 — 로컬보다 많을 때만 올린다 */
        if (typeof o.coins === 'number' && o.coins > Store.coins()) {
          Store.state.coins = o.coins;
        }
        /* 원격 웹으로 바뀌면(localStorage 출처가 달라짐) 로그인 사용자의 XP·트로피를 서버 값으로 되살린다 */
        if (typeof o.xp === 'number' && o.xp > (Store.state.xp || 0)) Store.state.xp = o.xp;
        if (typeof o.trophies === 'number' && o.trophies > (Store.state.trophies || 0)) Store.state.trophies = o.trophies;
        if (o.items && typeof o.items === 'object') {
          Object.keys(o.items).forEach(function (k) {
            if (typeof o.items[k] === 'number' && o.items[k] > Store.itemCount(k)) Store.state.items[k] = o.items[k];
          });
        }
        if (o.passPremium === true) Store.state.passPremium = true;
        if (o.removeAds === true) Store.state.removeAds = true;
        /* v1.6.3 — 기기를 바꿔도 이어지게: 단계별 게임 진행도·기록, 캐릭터 성장·조각.
           v1.8.5 — 재설치 직후 로컬은 비어 있고(0단계) 클라우드에 3단계가 있어도
           먼저 올려 덮어쓰지 않도록 Sync 가 준비될 때까지 push 를 보류한다.
           여기서는 '더 큰 값만' 받아 클라우드 진행도가 1로 깎이는 일을 막는다. */
        if (typeof o.dailyStage === 'number' && o.dailyStage > Store.dailyStageCleared()) {
          Store.state.dailyStage = o.dailyStage;
        }
        if (o.dailyStageBest && typeof o.dailyStageBest === 'object') {
          Store.state.dailyStageBest = Store.state.dailyStageBest || {};
          Object.keys(o.dailyStageBest).forEach(function (k) {
            var v = Number(o.dailyStageBest[k]) || 0;
            var mine = Number(Store.state.dailyStageBest[k]) || 0;
            if (v > mine) Store.state.dailyStageBest[k] = v;
          });
        }
        if (o.chars && typeof o.chars === 'object') {
          Store.state.chars = Store.state.chars || {};
          Object.keys(o.chars).forEach(function (id) {
            var c = o.chars[id] || {};
            var m = Store.state.chars[id] || {};
            Store.state.chars[id] = {
              lv: Math.max(Number(c.lv) || 1, Number(m.lv) || 1),
              star: Math.max(Number(c.star) || 1, Number(m.star) || 1)
            };
          });
        }
        if (o.shards && typeof o.shards === 'object') {
          Store.state.shards = Store.state.shards || {};
          Object.keys(o.shards).forEach(function (id) {
            var v = Number(o.shards[id]) || 0;
            if (v > (Number(Store.state.shards[id]) || 0)) Store.state.shards[id] = v;
          });
        }
        if (o.charNames && typeof o.charNames === 'object') {
          Store.state.charNames = Store.state.charNames || {};
          Object.keys(o.charNames).forEach(function (id) {
            if (!Store.state.charNames[id] && o.charNames[id]) Store.state.charNames[id] = String(o.charNames[id]).slice(0, 8);
          });
        }
        /* v1.8.5 — 캐릭터별 전적(charStats): 숫자 지표·주제별 횟수 모두 큰 값만 받는다 */
        if (o.charStats && typeof o.charStats === 'object') {
          Store.state.charStats = Store.state.charStats || {};
          Object.keys(o.charStats).forEach(function (id) {
            var c = o.charStats[id]; if (!c || typeof c !== 'object') return;
            var m = Store.state.charStats[id] || {};
            Object.keys(c).forEach(function (k) {
              if (k === 'catCounts' && c.catCounts && typeof c.catCounts === 'object') {
                m.catCounts = m.catCounts || {};
                Object.keys(c.catCounts).forEach(function (cat) {
                  var v = Number(c.catCounts[cat]) || 0;
                  if (v > (Number(m.catCounts[cat]) || 0)) m.catCounts[cat] = v;
                });
              } else if (typeof c[k] === 'number' && c[k] > (Number(m[k]) || 0)) {
                m[k] = c[k];
              }
            });
            Store.state.charStats[id] = m;
          });
        }
        /* v1.8.7 — 날짜별 지난 결과(점수·XP·코인)를 계정 값과 합친다 */
        if (o.results && typeof o.results === 'object' && Store.mergeCloudDayResults) {
          Store.mergeCloudDayResults(o.results);
        }
        /* v1.8.5 — 오늘의 캐릭터 조각: 같은 날짜면 소진·광고 진행도·갱신 횟수를 합치고,
           새 기기(빈 날짜)면 클라우드의 오늘 상태를 그대로 이어받는다. */
        if (o.shopOffer && typeof o.shopOffer === 'object' && !Array.isArray(o.shopOffer)) {
          var cs = o.shopOffer, ls = Store.state.shopOffer || {};
          var cd = String(cs.date || ''), ld = String(ls.date || '');
          if (cd > ld) {
            Store.state.shopOffer = {
              date: cd, ids: Array.isArray(cs.ids) ? cs.ids.slice(0, 3) : [],
              packs: Array.isArray(cs.packs) ? cs.packs.slice(0, 3) : [],
              sold: Object.assign({}, cs.sold || {}), refreshes: Number(cs.refreshes) || 0,
              cooldownUntil: Number(cs.cooldownUntil) || 0, adProg: Object.assign({}, cs.adProg || {})
            };
          } else if (cd && cd === ld) {
            Store.state.shopOffer = Store.state.shopOffer || {};
            var ms = Store.state.shopOffer;
            if ((!ms.ids || !ms.ids.length) && Array.isArray(cs.ids)) ms.ids = cs.ids.slice(0, 3);
            if ((!ms.packs || !ms.packs.length) && Array.isArray(cs.packs)) ms.packs = cs.packs.slice(0, 3);
            ms.sold = ms.sold || {};
            Object.keys(cs.sold || {}).forEach(function (k) { if (cs.sold[k]) ms.sold[k] = 1; });
            ms.adProg = ms.adProg || {};
            Object.keys(cs.adProg || {}).forEach(function (k) {
              if ((Number(cs.adProg[k]) || 0) > (Number(ms.adProg[k]) || 0)) ms.adProg[k] = Number(cs.adProg[k]);
            });
            ms.refreshes = Math.max(Number(ms.refreshes) || 0, Number(cs.refreshes) || 0);
            ms.cooldownUntil = Math.max(Number(ms.cooldownUntil) || 0, Number(cs.cooldownUntil) || 0);
          }
        }
        /* v1.6.4 — 편지 읽음·수령·삭제를 계정 값과 합친다(#7040-1).
           한 기기에서 받은 선물은 다른 기기에서도 '받음'으로 남고, 이 기기에서만 읽거나 받은
           편지는 아래에서 클라우드로 올려 다른 기기와 맞춘다. */
        var letterSync = (window.Sync && Sync.mergeCloudLetters) ? Sync.mergeCloudLetters(o) : null;
        Store.save();
        /* v1.8.5 — 합치기 전에 보류된 push 가 있었다면 이제 합친 상태로 한 번 올린다. */
        var pendingPush = (window.Sync && Sync.markCloudSynced) ? Sync.markCloudSynced() : false;
        if ((pendingPush || (letterSync && letterSync.changed)) && window.Sync && Sync.pushUser) Sync.pushUser(true);
        if (state.screen === 'home' || state.screen === 'settings') render();
      },
      onRemoteStatus: function (json) {
        var o = null;
        try { o = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { o = null; }
        remoteDown = !!(o && o.ok === false);
        if (remoteDown) {
          UI.toast('서버 연결이 잠시 끊겼어요 · 혼자 풀기는 그대로 이용할 수 있어요', 2600);
          if (state.screen === 'pvp' && window.Pvp && Pvp.fail) Pvp.fail(o && o.code);
        }
      }
    };

    UI.bridge.logEvent('app_launch', { version: (window.AndroidBridge && AndroidBridge.appVersion) ? AndroidBridge.appVersion() : 'web' });
    if (window.Analytics) {
      var av = (window.AndroidBridge && AndroidBridge.appVersion) ? AndroidBridge.appVersion() : 'web';
      Analytics.event('app_open', { version: av, platform: UI.bridge.native ? 'android' : 'web' });
      var idNow = Store.identity();
      if (idNow.uid) Analytics.setUser(idNow.uid);
      Analytics.syncUserProps(Store.state.uid ? 'google' : 'guest');
      Analytics.screen('splash');
    }

    /* 홈 지도 좌우 드래그(#7964) — v1.7.8 #8567: 손가락을 오른쪽으로 밀면(dx>0) 과거 단계 쪽(1단계 방향)으로,
       왼쪽으로 밀면(dx<0) 현재/최신 단계 쪽으로 이동한다. 1단계까지 지도 가운데(POS[1])로 끌어올 수 있다.
       v1.7.7 #8378·#8475 — 우상단 패스 버튼(.gst) 위에서 시작한 터치는 드래그로 먹지 않고,
       실기기 WebView에서도 끌리도록 touch-action:pan-y(CSS) + 터치 이벤트 폴백을 둔다.
       28px 이상 가로 스와이프면 확실히 단계가 이동한다. */
    var MAP_SWIPE_MIN = 28;
    /* v1.8.6 — 손가락을 더 멀리 밀면 스와이프 거리만큼 여러 단계를 한 번에 이동한다.
       32px 정도는 1단계, 88px 이상은 2단계, 132px 이상은 3단계 식(44px당 1단계).
       짧게 여러 번 밀어도 1단계씩 계속 이동할 수 있다. */
    var MAP_SWIPE_STEP = 44;
    var drag = { on: false, sx: 0, sy: 0, moved: false, src: '', id: null, lastX: 0, lastY: 0 };
    function mapMaxOffset() { return Math.max(0, Store.dailyStageLevel() - 1); }
    function dragStart(x, y, src, id) {
      drag.on = true; drag.moved = false; drag.sx = x; drag.sy = y; drag.src = src; drag.id = id;
      drag.lastX = x; drag.lastY = y;
    }
    function dragMove(x, y) {
      if (!drag.on) return;
      drag.lastX = x; drag.lastY = y;
      var dx = x - drag.sx, dy = y - drag.sy;
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) drag.moved = true;
    }
    function dragFinish(x, y, cancelled) {
      if (!drag.on) return;
      drag.on = false;
      if (cancelled || !drag.moved) return;
      var dx = x - drag.sx, dy = y - drag.sy;
      if (Math.abs(dx) < MAP_SWIPE_MIN || Math.abs(dx) < Math.abs(dy)) return;
      /* v1.8.6 — 이동 거리만큼 여러 단계를 한 번에. 28~43px은 1단계, 44px마다 한 단계씩 더.
         v1.7.8 #8567 — 오른쪽(dx>0) → 과거(1단계 쪽), 왼쪽(dx<0) → 현재 단계 쪽 */
      var steps = Math.max(1, Math.floor(Math.abs(dx) / MAP_SWIPE_STEP));
      var before = state.mapOffset;
      if (dx > 0) state.mapOffset = Math.min(mapMaxOffset(), state.mapOffset + steps);
      else state.mapOffset = Math.max(0, state.mapOffset - steps);
      if (state.mapOffset !== before) {
        window.__mapSwipedAt = Date.now();
        /* v1.8.6 — 스와이프 뒤 브라우저가 늦게 보내는 클릭은 손을 뗀 지점 근처에서만 삼킨다.
           다른 노드를 바로 누르는 실제 탭은 시간과 무관하게 정상 동작한다. */
        window.__mapSwipeEnd = { x: x, y: y, at: Date.now() };
        render();
        var wrap = document.querySelector('.gmapwrap');
        if (wrap) {
          try { wrap.setAttribute('data-map-off', String(state.mapOffset)); } catch (e) {}
        }
      }
    }
    function dragAllowedTarget(t) {
      if (!t || !t.closest) return false;
      if (!t.closest('.gmapwrap')) return false;
      if (t.closest('.gst')) return false;
      return true;
    }
    document.addEventListener('pointerdown', function (e) {
      if (state.screen !== 'home') return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!dragAllowedTarget(e.target)) return;
      dragStart(e.clientX, e.clientY, 'pointer', e.pointerId);
      /* v1.8.6 — 손가락이 지도 밖으로 조금 벗어나거나 DOM 이 바뀌어도 pointerup/cancel 을
         놓치지 않도록 포인터를 캡처한다(실기기 WebView 연속 드래그 끊김 방지). */
      try { if (e.target && e.target.setPointerCapture) e.target.setPointerCapture(e.pointerId); } catch (err) {}
    });
    document.addEventListener('pointermove', function (e) {
      if (!drag.on || drag.src !== 'pointer') return;
      if (drag.id !== null && e.pointerId !== drag.id) return;
      dragMove(e.clientX, e.clientY);
    });
    document.addEventListener('pointerup', function (e) {
      if (drag.on && drag.src === 'pointer') dragFinish(e.clientX, e.clientY, false);
      try { if (e.target && e.target.releasePointerCapture && e.target.hasPointerCapture && e.target.hasPointerCapture(e.pointerId)) e.target.releasePointerCapture(e.pointerId); } catch (err) {}
    }, true);
    document.addEventListener('lostpointercapture', function (e) {
      /* 캡처가 사라진 채 up 을 놓친 경우에도 드래그가 영구히 남지 않게 */
      if (drag.on && drag.src === 'pointer' && drag.id === e.pointerId) dragFinish(drag.lastX, drag.lastY, true);
    }, true);
    document.addEventListener('pointercancel', function (e) {
      if (drag.on && drag.src === 'pointer') dragFinish(e.clientX, e.clientY, true);
    }, true);
    /* 터치 이벤트 폴백 — pointer 이벤트가 없거나 pointercancel 이 나도 touch 로 스와이프를 마저 처리한다 */
    function touchById(list, id) {
      list = list || [];
      for (var i = 0; i < list.length; i++) if (list[i].identifier === id) return list[i];
      return list[0] || null;
    }
    document.addEventListener('touchstart', function (e) {
      if (state.screen !== 'home') return;
      if (!dragAllowedTarget(e.target)) return;
      var p = e.changedTouches && e.changedTouches[0];
      if (!p) return;
      if (drag.on) { drag.src = 'touch'; drag.id = p.identifier; drag.moved = false; drag.sx = p.clientX; drag.sy = p.clientY; }
      else dragStart(p.clientX, p.clientY, 'touch', p.identifier);
    }, { passive: true });
    document.addEventListener('touchmove', function (e) {
      if (!drag.on || drag.src !== 'touch') return;
      var p = touchById(e.changedTouches, drag.id) || touchById(e.touches, drag.id);
      if (p) dragMove(p.clientX, p.clientY);
    }, { passive: true });
    document.addEventListener('touchend', function (e) {
      if (!drag.on || drag.src !== 'touch') return;
      var p = touchById(e.changedTouches, drag.id);
      if (p) dragFinish(p.clientX, p.clientY, false);
    }, true);
    document.addEventListener('touchcancel', function (e) {
      if (drag.on && drag.src === 'touch') dragFinish(0, 0, true);
    }, true);
    document.addEventListener('click', function (e) {
      var sw = window.__mapSwipeEnd;
      var lateSwipe = !!(sw && Date.now() - sw.at < 500 && Math.abs((e.clientX || 0) - sw.x) < 32 && Math.abs((e.clientY || 0) - sw.y) < 32);
      if (lateSwipe || (window.__mapSwipedAt && Date.now() - window.__mapSwipedAt < 250)) {
        e.stopPropagation(); e.preventDefault();
      }
    }, true);

    /* 앱이 백그라운드로 가면 타이머를 멈추고, 돌아오면 남은 시간에서 다시 센다 */
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { Session.pauseTimer(); return; }
      if (state.screen === 'quiz' && Session.active() && Session.get().timerTotal && !Session.get().graded) {
        Session.startTimer(onTimeUp);
      }
    });

    /* 타이머 표시만 갱신 — 숫자와 카운트다운 바를 함께 */
    window.QuizTimerTick = function (left) {
      var s = Session.get();
      var t = document.getElementById('timer');
      if (t) {
        t.textContent = left + '초';
        t.style.color = left <= 5 ? 'var(--peach-d)' : 'var(--ink3)';
      }
      var bar = document.getElementById('timebar');
      if (bar && s && s.timerTotal) {
        bar.style.width = Math.max(0, Math.min(100, Math.round(left / s.timerTotal * 100))) + '%';
        var wrap = bar.parentElement;
        if (wrap) wrap.classList.toggle('warn', left <= 5);
      }
      var clock = document.getElementById('timer');
      if (clock) clock.classList.toggle('warn', left <= 5);
    };

    state.screen = 'splash';
    render();
    // 마지막 프레임이 그려진 후에도 완성된 막대를 잠시 유지한다.
    var splashStart = performance.now();
    requestAnimationFrame(function fillSplash(now) {
      var bar = els.screens.querySelector('.splash .ld .bar i');
      var progress = Math.min(1, Math.max(0, (now - splashStart) / 1000));
      if (bar) bar.style.width = (progress * 100) + '%';
      if (progress < 1) requestAnimationFrame(fillSplash);
      else setTimeout(finishSplash, 200);
    });

    function finishSplash() {
      /* v1.7.6 — 누적 설치(첫 실행) 통계: 기기당 최초 1회만 stats_daily.first_install 을 올린다 */
      if (!Store.state.installedTracked) {
        Store.state.installedTracked = true;
        Store.save();
        if (window.Remote && Remote.stat) Remote.stat('first_install', {});
      }
      if (state.screen !== 'splash' || maintenance()) return;
      var u = window.Auth ? Auth.restore() : null;
      if (u || Store.state.guest) go('home', { replace: true });
      else go('login', { replace: true });
      /* v1.7.6 — 앱이 열려 있는 동안 2분마다 presence 하트비트 (실시간 동시 접속 집계) */
      if (window.WebAuth && WebAuth.startPresence) { try { WebAuth.startPresence(); } catch (e) {} }
      /* #5535 — 앱을 열 때도 config/app 을 한 번 당겨 편지함 배지를 최신으로 */
      setTimeout(function () {
        refreshLetters(false, function () {
          if (state.screen === 'home' || state.screen === 'mailbox') render();
        });
      }, 900);
    }
  }

  return {
    get state() { return state; },
    get screen() { return state.screen; },
    get summary() { return state.summary; },
    set summary(v) { state.summary = v; },
    get topic() { return state.topic; },
    get homeCat() { return state.homeCat; },
    get modeCat() { return state.modeCat; },
    set modeCat(v) { state.modeCat = v; },
    get wrongFilter() { return state.wrongFilter; },
    get openWrong() { return state.openWrong; },
    get wordFilter() { return state.wordFilter; },
    get openWord() { return state.openWord; },
    get archiveMonth() { return state.archiveMonth; },
    get charSel() { return state.charSel; },
    set charSel(v) { state.charSel = v; },
    get archiveSel() { return state.archiveSel; },
    get mapOffset() { return state.mapOffset; },
    get passTab() { return state.passTab; },
    backToPrev: backToPrev,
    get summonResult() { return state.summonResult; },
    set summonResult(v) { state.summonResult = v; },
    get fullOpen() { return state.fullOpen; },
    get pendingBuy() { return state.pendingBuy; },
    get remoteDown() { return remoteDown; },
    go: go, back: back, boot: boot, render: render, onRemote: onRemote, showUpdate: showUpdate,
    refreshRemote: refreshRemote, refreshLetters: refreshLetters
  };
})();

document.addEventListener('DOMContentLoaded', function () { App.boot(); });
