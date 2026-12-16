/* ============================================================
   pvp.js — 온라인 1:1 초성 대결 (Firestore 실시간 + 고스트 폴백)
   ------------------------------------------------------------
   · 앱(안드로이드)에서는 AndroidBridge.pvpJoin/pvpSubmit/pvpLeave 로
     Firestore 리스너가 붙는다(PvpManager.kt). 매칭·상대 점수는 네이티브가
     window.ChoseongNative.onPvpMatched / onPvpOpponent 로 밀어 준다.
   · 브리지가 없는 웹 미리보기에서는 5초 뒤 같은 방식의 고스트(AI) 상대와 붙는다.
   · 다섯 문제를 같은 순서로 풀고 점수(정답 100 + 빠른 정답 보너스 최대 50)를 비교한다.
   ============================================================ */
var Pvp = (function () {
  'use strict';

  var QCOUNT = 5;
  var QTIME = 15;                 /* 문제당 15초 */
  var GHOST_WAIT_MS = 5000;       /* 5초 안에 실제 상대가 없으면 고스트(관리자 설정이 있으면 그 값) */
  var WAIT_OVERRIDE = 0;          /* 테스트용 대기 시간 지정 */
  var GHOST_SPEED = 1;            /* 고스트가 답하는 속도 배율(테스트용) */
  var GHOST_NICKS = ['초성고수', '상식왕', '낱말친구', '퀴즈달인', '한걸음', '명조체', '파스텔', '담백한'];

  var s = null;
  var transport = null;
  var timers = { tick: null, ghost: null, wait: null, next: null, auto: null };
  var ghoster = null;

  function now() { return Date.now(); }
  function rand(n) { return Math.floor(Math.random() * n); }
  function pick(arr) { return arr[rand(arr.length)]; }
  function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

  function clearTimers() {
    Object.keys(timers).forEach(function (k) { if (timers[k]) { clearInterval(timers[k]); clearTimeout(timers[k]); timers[k] = null; } });
  }

  /* ---------- 전송 계층 ---------- */
  function bridgeTransport() {
    var b = window.AndroidBridge;
    if (!b || typeof b.pvpJoin !== 'function') return null;
    return {
      join: function (opts, onMatch, onOpp, onErr) {
        window.ChoseongNative = window.ChoseongNative || {};
        window.ChoseongNative.onPvpMatched = function (json) {
          var m = null;
          try { m = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { m = null; }
          if (m) onMatch(m);
        };
        window.ChoseongNative.onPvpOpponent = function (json) {
          var o = null;
          try { o = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { o = null; }
          if (o) onOpp(o);
        };
        window.ChoseongNative.onPvpError = function (msg) { onErr(String(msg || '')); };
        try { b.pvpJoin(opts.level, opts.nick, opts.rating, JSON.stringify(opts.ids || [])); }
        catch (e) { onErr('pvpJoin 실패'); }
      },
      submit: function (score, progress, done) {
        try { if (b.pvpSubmit) b.pvpSubmit(s.matchId || '', score, progress, !!done); } catch (e) {}
      },
      leave: function (matchId) {
        try { if (b.pvpLeave) b.pvpLeave(matchId || ''); } catch (e) {}
      },
      roomCreate: function (code, opts, onMatch, onOpp, onErr) {
        if (typeof b.pvpCreateRoom !== 'function') return false;
        window.ChoseongNative = window.ChoseongNative || {};
        window.ChoseongNative.onPvpMatched = function (json) {
          var m = null;
          try { m = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { m = null; }
          if (m) onMatch(m);
        };
        window.ChoseongNative.onPvpOpponent = function (json) {
          var o = null;
          try { o = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { o = null; }
          if (o) onOpp(o);
        };
        window.ChoseongNative.onPvpError = function (msg) { onErr(String(msg || '')); };
        try { b.pvpCreateRoom(code, opts.level, opts.nick, opts.rating, JSON.stringify(opts.ids || [])); return true; }
        catch (e) { return false; }
      },
      roomJoin: function (code, opts, onMatch, onOpp, onErr) {
        if (typeof b.pvpJoinRoom !== 'function') return false;
        window.ChoseongNative = window.ChoseongNative || {};
        window.ChoseongNative.onPvpMatched = function (json) {
          var m = null;
          try { m = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { m = null; }
          if (m) onMatch(m);
        };
        window.ChoseongNative.onPvpOpponent = function (json) {
          var o = null;
          try { o = typeof json === 'string' ? JSON.parse(json) : json; } catch (e) { o = null; }
          if (o) onOpp(o);
        };
        window.ChoseongNative.onPvpError = function (msg) { onErr(String(msg || '')); };
        try { b.pvpJoinRoom(code, opts.level, opts.nick, opts.rating, JSON.stringify(opts.ids || [])); return true; }
        catch (e) { return false; }
      }
    };
  }

  /* ---------- 고스트(오프라인/AI) 상대 ---------- */
  function makeGhost(level) {
    var prm = (window.Remote && Remote.pvpParams) ? Remote.pvpParams() : { aiSpeed: 1, aiAccuracy: 55 };
    var lv = clamp(level + rand(5) - 2, 1, 30);
    var base = 1000 + (lv - 1) * 40;
    var acc = clamp((prm.aiAccuracy || 55) / 100 + (lv - level) * 0.02, 0.15, 0.95);
    return {
      nick: pick(GHOST_NICKS),
      level: lv,
      rating: base + rand(160) - 80,
      ghost: true,
      plan: new Array(QCOUNT).fill(0).map(function () {
        return {
          after: Math.round((3800 + rand(3600) - lv * 90) * (prm.aiSpeed || 1) * GHOST_SPEED),
          ok: Math.random() < acc,
          bonus: 10 + rand(36)
        };
      })
    };
  }

  function startGhostPlan() {
    var plan = ghoster.plan;
    var step = 0;
    timers.ghost = setInterval(function () {
      if (!s || s.phase !== 'battle') return;
      var elapsed = now() - s.battleAt;
      while (step < plan.length && elapsed >= plan[step].after) {
        if (plan[step].ok) s.oppScore += 100 + plan[step].bonus;
        /* 이 문제를 상대가 나보다 먼저 끝냈다 */
        if (!s.first[step]) s.first[step] = 'opp';
        s.oppRounds[step] = { ok: !!plan[step].ok, at: now() };
        s.oppProgress = step + 1;
        s.oppDone = s.oppProgress >= QCOUNT;
        step += 1;
        paintLive();
        if (s.oppDone && s.done) finish();
      }
      if (step >= plan.length && s.oppDone && s.done) { clearInterval(timers.ghost); finish(); }
    }, 300);
  }

  /* ---------- 시작: 모드 선택(온라인 · 친구 · AI) ---------- */
  function begin(mode) {
    clearTimers();
    if (s) { try { if (transport) transport.leave(s.matchId); } catch (e) {} }
    var id = Store.identity();
    s = {
      phase: 'select', mode: mode || 'select',
      level: id.level, nick: id.nick || '나', rating: id.rating,
      matchId: null, opp: null, ghost: false, friend: false, items: [], code: '',
      i: 0, score: 0, correct: 0, oppScore: 0, oppProgress: 0, oppDone: false, done: false,
      result: null, delta: 0, ratingAfter: 0, xpGain: 0, error: '',
      q: null, tiles: [], chipUsed: [], locked: {}, graded: false, chosen: null, lastGrade: null,
      input: Store.state.settings.input === 'keyboard' ? 'keyboard' : 'chips',
      qAt: 0, left: QTIME, qTime: QTIME, battleAt: 0, started: now(), answers: [],
      meaningHint: false, scoreMul: 1, outOptions: [],
      /* 라운드별 선착순·상대 결과 — 대결 HUD 스트립과 결과 화면 비교에 쓴다 */
      first: [], oppRounds: [], flashAt: 0, lastGain: 0, seenOpp: -1
    };
    ghoster = null;
    transport = null;
    var ids = Store.pvpSet(QCOUNT).map(function (q) { return q.id; });
    s.ids = ids;
    s.seed = { ids: ids, level: s.level };
    if (mode && mode !== 'select') chooseMode(mode);
    return s;
  }

  /** 홈에서 고른 모드 — online(전체 실시간) · friend(친구 방) · ai(바로 AI) */
  function chooseMode(mode) {
    if (!s) return null;
    if (['online', 'friend', 'ai'].indexOf(mode) < 0) mode = 'online';
    s.mode = mode;
    if (window.Analytics) Analytics.event('pvp_mode', { mode: mode });
    if (mode === 'ai') {
      s.phase = 'lobby';
      goGhost(s.seed);
      return s;
    }
    if (mode === 'friend') { s.phase = 'friend'; return s; }
    return startMatch();
  }

  function startMatch() {
    if (!s) return null;
    s.phase = 'lobby';
    /* 앱이 이미 Firestore 장애를 확인했으면 대기 없이 안내 상태로 시작한다 */
    if (window.App && App.remoteDown) {
      s.error = 'busy';
      timers.wait = setTimeout(function () { if (s && s.phase === 'lobby') goGhost(s.seed); }, 5000);
      return s;
    }
    transport = bridgeTransport();
    if (transport) {
      transport.join({ level: s.level, nick: s.nick, rating: s.rating, ids: s.ids }, onMatched, onOpponent, fail);
    }
    timers.wait = setTimeout(function () {
      if (!s || s.phase !== 'lobby') return;
      goGhost(s.seed);
    }, WAIT_OVERRIDE || ((window.Remote && Remote.pvpParams) ? Remote.pvpParams().waitMs : GHOST_WAIT_MS));
    return s;
  }

  /* ---------- 친구와 1:1 (초대 코드) ---------- */
  function newCode() {
    var A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   /* 헷갈리는 O·0·I·1 제외 */
    var out = '';
    for (var i = 0; i < 6; i++) out += A[rand(A.length)];
    return out;
  }
  function createRoom() {
    if (!s) return null;
    s.mode = 'friend';
    s.code = newCode();
    s.phase = 'friend-wait';
    if (window.Analytics) Analytics.event('pvp_room_create', { code: s.code });
    transport = bridgeTransport();
    var online = transport && transport.roomCreate
      ? transport.roomCreate(s.code, { level: s.level, nick: s.nick, rating: s.rating, ids: s.ids }, onMatched, onOpponent, friendFail)
      : false;
    if (!online) simulateFriend(2600);
    if (window.App) App.render();
    return s.code;
  }
  function joinRoom(code) {
    if (!s) return null;
    var c = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
    if (c.length < 4) return { ok: false, reason: 'short' };
    s.mode = 'friend';
    s.code = c;
    s.phase = 'friend-join';
    if (window.Analytics) Analytics.event('pvp_room_join', { code: c });
    transport = bridgeTransport();
    var online = transport && transport.roomJoin
      ? transport.roomJoin(c, { level: s.level, nick: s.nick, rating: s.rating, ids: s.ids }, onMatched, onOpponent, friendFail)
      : false;
    if (!online) simulateFriend(2400);
    if (window.App) App.render();
    return { ok: true, code: c };
  }
  /* 친구 방에 아무도 들어오지 않으면(또는 1인 테스트) 잠시 뒤 친구 대결로 시작 */
  function simulateFriend(ms) {
    if (timers.wait) { clearTimeout(timers.wait); timers.wait = null; }
    timers.wait = setTimeout(function () {
      if (!s || (s.phase !== 'friend-wait' && s.phase !== 'friend-join')) return;
      goGhost(s.seed, true);
    }, ms || 2600);
  }
  function friendFail(msg) {
    if (!s) return;
    if (window.Analytics) Analytics.event('pvp_room_error', { code: s.code || '', message: String(msg || '') });
    if (s.phase === 'friend-wait' || s.phase === 'friend-join') {
      s.roomError = isBusyMessage(msg) ? '지금은 방을 열 수 없어요 · 잠시 뒤 다시 시도해 주세요' : '방을 찾지 못했어요 · 코드를 확인해 주세요';
      if (!timers.wait) simulateFriend(3200);
      if (window.App) App.render();
    }
  }
  function cancelRoom() {
    clearTimers();
    if (transport) transport.leave(s ? s.matchId : '');
    if (s) { s.phase = 'select'; s.code = ''; s.roomError = ''; }
    if (window.App) App.render();
  }

  function goGhost(seed, friend) {
    if (!s) return;
    ghoster = makeGhost(s.level);
    startBattle({
      matchId: 'ghost-' + Date.now(),
      ghost: true,
      friend: !!friend,
      opponent: { nick: friend ? '친구' : ghoster.nick, level: ghoster.level, rating: ghoster.rating },
      questionIds: (seed && seed.ids) || s.ids
    });
    if (window.App) App.render();
  }

  function onMatched(m) {
    if (!s || s.phase !== 'lobby') return;
    if (timers.wait) { clearTimeout(timers.wait); timers.wait = null; }
    startBattle({
      matchId: m.matchId,
      ghost: false,
      opponent: m.opponent || { nick: '상대', level: s.level, rating: s.rating },
      questionIds: m.questions || m.questionIds || []
    });
    if (window.App) App.render();
  }

  /* Firestore 무료 한도 초과·접속 장애 — 에러 화면 대신 담백한 안내 상태로 */
  function isBusyMessage(msg) {
    var t = String(msg || '').toLowerCase();
    return /resource-exhausted|quota|exhaust|unavailable|network|offline|timeout|deadline|한도|접속/.test(t);
  }
  function fail(msg) {
    if (!s || s.phase !== 'lobby') return;
    s.error = isBusyMessage(msg) ? 'busy' : 'error';
    if (!timers.wait) {
      timers.wait = setTimeout(function () {
        if (s && s.phase === 'lobby') goGhost({ ids: s.ids || [] });
      }, 5000);
    }
    if (window.App) App.render();
  }
  function ghostNow() {
    if (!s) return;
    if (timers.wait) { clearTimeout(timers.wait); timers.wait = null; }
    if (s.phase === 'lobby') { goGhost({ ids: s.ids || [] }); App.render(); }
  }

  function onOpponent(o) {
    if (!s) return;
    if (typeof o.score === 'number') s.oppScore = o.score;
    if (typeof o.progress === 'number') {
      var before = s.oppProgress;
      var p = clamp(o.progress, 0, QCOUNT);
      /* 실제 상대는 점수·진행만 알려 준다 — 몇 문제를 끝냈는지만 기록하고 정오는 모른다 */
      for (var i = before; i < p; i++) {
        if (!s.first[i]) s.first[i] = 'opp';
        if (!s.oppRounds[i]) s.oppRounds[i] = { ok: null, at: now() };
      }
      s.oppProgress = p;
    }
    s.oppDone = !!o.done || s.oppProgress >= QCOUNT;
    paintLive();
    if (s.done && s.oppDone && s.phase === 'battle') finish();
  }

  function startBattle(match) {
    var items = (match.questionIds || []).map(function (id) { return Store.q(id); }).filter(Boolean).slice(0, QCOUNT);
    if (items.length < QCOUNT) {
      var extra = Store.pvpSet(QCOUNT, 'pvpfill|' + match.matchId);
      extra.forEach(function (q) { if (items.length < QCOUNT && !items.some(function (x) { return x.id === q.id; })) items.push(q); });
    }
    s.phase = 'battle';
    if (window.Analytics) Analytics.event('pvp_start', { mode: s.mode || 'online', ghost: match.ghost ? 1 : 0, friend: match.friend ? 1 : 0 });
    s.matchId = match.matchId;
    s.ghost = !!match.ghost;
    s.friend = !!match.friend;
    s.opp = match.opponent;
    s.items = items;
    s.battleAt = now();
    s.oppScore = 0; s.oppProgress = 0; s.oppDone = false;
    s.i = 0; s.score = 0; s.correct = 0; s.done = false;
    loadQuestion();
    timers.tick = setInterval(onTick, 250);
    if (s.ghost) startGhostPlan();
  }

  function loadQuestion() {
    s.q = s.items[s.i];
    s.tiles = []; s.chipUsed = []; s.locked = {}; s.graded = false; s.chosen = null; s.lastGrade = null;
    s.flashAt = 0;
    var mb = Store.mascotBonus ? Store.mascotBonus() : { pvpTime: 0 };
    /* v1.5.7 #6449 — 캐릭터 +시간이 소수(0.05초/레벨)로 쌓이므로 초 단위로 반올림해 쓴다 */
    s.qTime = QTIME + Math.round(mb.pvpTime || 0);
    s.left = s.qTime; s.qAt = now(); s.meaningHint = false; s.outOptions = [];
    if (s.q && s.q.answerMode === 'choseong') {
      for (var i = 0; i < s.q.answerLength; i++) s.tiles.push('');
      var cn = s.q.chips ? s.q.chips.length : 0;
      for (var c = 0; c < cn; c++) s.chipUsed.push(false);
    }
  }

  function onTick() {
    if (!s || s.phase !== 'battle') return;
    if (!s.graded) {
      var left = s.qTime - Math.floor((now() - s.qAt) / 1000);
      if (left !== s.left) {
        s.left = Math.max(0, left);
        paintTimer();
        if (s.left <= 0) grade('timeout');
      }
    }
  }

  /* ---------- 입력 ---------- */
  function filled() {
    if (!s || !s.q || s.q.answerMode !== 'choseong') return false;
    for (var i = 0; i < s.tiles.length; i++) if (!s.tiles[i]) return false;
    return true;
  }
  function fillChip(idx) {
    if (!s || s.graded || !s.q || s.q.answerMode !== 'choseong' || s.chipUsed[idx]) return false;
    for (var i = 0; i < s.tiles.length; i++) {
      if (!s.tiles[i] && !s.locked[i]) { s.tiles[i] = s.q.chips[idx]; s.chipUsed[idx] = true; auto(); return true; }
    }
    return false;
  }
  /* 칸을 다 채우면 잠깐 뒤 자동으로 채점한다(본 게임과 같은 규칙) */
  function auto() {
    if (timers.auto) { clearTimeout(timers.auto); timers.auto = null; }
    if (!s || s.graded || !filled()) return;
    timers.auto = setTimeout(function () { if (s && !s.graded && filled()) grade('submit'); }, 220);
  }
  function clearTile(i) {
    if (!s || s.graded || i < 0 || i >= s.tiles.length || s.locked[i] || !s.tiles[i]) return false;
    var ch = s.tiles[i];
    s.tiles[i] = '';
    for (var k = 0; k < s.chipUsed.length; k++) {
      if (s.chipUsed[k] && s.q.chips[k] === ch) { s.chipUsed[k] = false; break; }
    }
    return true;
  }
  function erase() {
    if (!s || s.graded) return;
    for (var i = 0; i < s.tiles.length; i++) if (!s.locked[i]) s.tiles[i] = '';
    for (var k = 0; k < s.chipUsed.length; k++) s.chipUsed[k] = false;
  }
  function setMode(m) { if (!s) return; s.input = m; Store.setSetting('input', m); }

  /* ---------- 아이템 사용 (PvP) ---------- */
  function useItem(kind) {
    if (!s || s.graded || s.phase !== 'battle') return false;
    if (kind === 'time') {
      if (!Store.useItem('time')) return false;
      s.left += 5;
      s.qAt += 5000;
      paintTimer();
      return true;
    }
    if (kind === 'double') {
      if (s.scoreMul) return false;
      if (!Store.useItem('double')) return false;
      s.scoreMul = 2;
      if (window.App) App.render();
      return true;
    }
    if (kind === 'meaning') {
      if (s.meaningHint) return false;
      if (!Store.useItem('meaning')) return false;
      s.meaningHint = true;
      if (window.App) App.render();
      return true;
    }
    if (kind === 'syll') {
      if (s.q.answerMode !== 'choseong') return false;
      if (!Store.useItem('syll')) return false;
      var ans = Array.from(s.q.answer);
      for (var i = 0; i < s.tiles.length; i++) {
        if (s.tiles[i] !== ans[i]) { s.tiles[i] = ans[i]; break; }
      }
      auto();
      if (window.App) App.render();
      return true;
    }
    if (kind === 'remove') {
      if (s.q.answerMode !== 'choice') return false;
      if (!Store.useItem('remove')) return false;
      var out = s.outOptions || (s.outOptions = []);
      var wrongs = s.q.choices.filter(function (c) { return c !== s.q.answer && out.indexOf(c) < 0; });
      wrongs.slice(0, 2).forEach(function (c) { out.push(c); });
      if (window.App) App.render();
      return true;
    }
    return false;
  }
  function combo() {
    if (!s) return 0;
    var n = 0;
    for (var i = s.answers.length - 1; i >= 0; i--) { if (!s.answers[i].ok) break; n += 1; }
    return n;
  }

  function grade(how) {
    if (!s || s.graded || !s.q) return;
    var q = s.q;
    var ok;
    if (q.answerMode === 'choseong') ok = s.tiles.join('') === q.answer;
    else ok = !!s.chosen && s.chosen === q.answer;
    if (how === 'giveup' || how === 'timeout') ok = false;

    /* v1.6.3 — 시간 +5초 뒤에는 qAt 가 5초 뒤로 밀려 경과 시간이 음수가 된다.
       속도 보너스는 0~50 사이로 자른다(전에는 50 을 넘어 최대 60까지 나왔다). */
    var elapsed = Math.max(0, now() - s.qAt);
    var speed = Math.max(0, Math.min(50, Math.round((s.qTime * 1000 - elapsed) / (s.qTime * 1000) * 50)));
    var mul = s.scoreMul || 1;
    var gain = ok ? (100 + speed) * mul : 0;
    /* 이 라운드를 누가 먼저 끝냈는지 — 내가 아직 안 끝낸 라운드면 내가 선착순이다 */
    var round = s.answers.length;
    var oppAhead = s.first[round] === 'opp';
    if (!s.first[round]) s.first[round] = 'me';
    s.score += gain;
    if (ok) s.correct += 1;
    s.answers.push({ id: q.id, ok: ok, gain: gain, first: oppAhead ? 'opp' : 'me' });

    /* 학습 기록에도 남긴다 — 오답노트·단어 도감·XP */
    Store.recordAnswer(q, ok, ok ? 'pvp' : (how || 'submit'));
    if (!ok) Store.addWrong(q, null);
    if (ok) Store.addXp(5 + (q.difficulty || 2));   /* v1.5.6 #6284 — 1:1 정답 XP도 절제 */

    s.graded = true;
    s.lastGrade = { ok: ok, how: how || 'submit', gain: gain, speed: speed, at: now(), oppFirst: oppAhead, mul: mul };
    s.lastGain = gain;
    s.flashAt = now();
    if (window.Sound) { if (ok) Sound.correct(); else Sound.wrong(); }
    if (transport) transport.submit(s.score, s.answers.length, s.answers.length >= QCOUNT);

    if (s.answers.length >= QCOUNT) {
      s.done = true;
      if (transport) transport.submit(s.score, QCOUNT, true);
      timers.next = setTimeout(function () {
        if (s && s.oppDone) finish();
        else if (s) { s.phase = 'waiting'; if (window.App) App.render(); }
      }, 700);
    }
    if (window.App) App.render();
  }

  function next() {
    if (!s) return;
    if (s.done) {
      if (s.oppDone) finish();
      else { s.phase = 'waiting'; App.render(); }
      return;
    }
    s.i += 1;
    loadQuestion();
    if (window.App) App.render();
  }

  function submit() { if (s && !s.graded && filled()) grade('submit'); }
  function giveup() { if (s && !s.graded) grade('giveup'); }
  function choose(v) {
    if (!s || s.graded) return;
    if (s.outOptions && s.outOptions.indexOf(v) >= 0) return;
    s.chosen = v;
    grade('submit');
  }

  /* ---------- 결과 ---------- */
  function finish() {
    if (!s || s.phase === 'result') return;
    clearTimers();
    if (transport && !s.ghost) transport.leave(s.matchId);
    var mb = Store.mascotBonus ? Store.mascotBonus() : { score: 0 };
    if (mb.score) s.score = Math.round(s.score * (1 + mb.score));
    var res = s.score > s.oppScore ? 'win' : (s.score < s.oppScore ? 'lose' : 'draw');
    var r = Store.applyPvpResult(res, s.opp ? s.opp.rating : 1000, s.ghost);
    /* v1.5.5 #6139 — 함께한 캐릭터의 1:1 대결 전적에 누적 */
    if (Store.bumpCharStats) {
      Store.bumpCharStats({ plays: 1, pvpPlays: 1, pvpWins: res === 'win' ? 1 : 0, bestScore: s.score || 0 });
    }
    var xp = res === 'win' ? 24 : res === 'draw' ? 12 : 6;   /* v1.5.6 #6284 — 대결 보상 XP 절제 */
    var xpInfo = Store.addXp(xp);
    /* v1.5.0 — 1:1 대결 패스 포인트 적립 + 보물상자 1개 */
    var passInfo = Store.addPvpPass ? Store.addPvpPass(res, s.correct) : { gain: 0, pts: 0, tier: 1, tierAfter: 1 };
    var drop = Store.rewardPlay ? Store.rewardPlay('pvp') : { ok: false };
    s.passGain = passInfo.gain;
    s.passPts = passInfo.pts;
    s.passTierUp = passInfo.tierAfter > passInfo.tier ? passInfo.tierAfter : 0;
    s.chest = (drop && drop.ok) ? { i: drop.i, tier: drop.tier.name, key: drop.tier.key } : null;
    s.result = res;
    s.delta = r.delta;
    s.ratingAfter = r.rating;
    /* v1.7.3 #7917 — 트로피 변동과 '광고 보고 하락 막기' 가능 여부 */
    s.trophyDelta = r.trophy || 0;
    s.trophySaved = false;
    s.xpGain = xp;
    s.levelUp = xpInfo.up ? { from: xpInfo.from, to: xpInfo.to } : null;
    s.phase = 'result';
    if (window.Analytics) Analytics.event('pvp_complete', { mode: s.mode || 'online', result: res, correct: s.correct, score: s.score, delta: r.delta, pass: s.passGain || 0 });
    if (window.Sync && Sync.pushUser) Sync.pushUser();
    if (window.App) App.render();
  }

  function cancel() {
    clearTimers();
    if (transport) transport.leave(s.matchId);
    s = null;
    if (window.App) App.go('home', { replace: true });
  }

  function again() { var m = (s && s.mode && s.mode !== 'select' && s.mode !== 'friend') ? s.mode : 'online'; begin(m); if (window.App) App.render(); }

  /* ---------- 화면 갱신 도우미 ---------- */
  function roundState(i) {
    var mine = s.answers[i] ? (s.answers[i].ok ? 'ok' : 'no') : '';
    var o = s.oppRounds[i];
    var opp = o ? (o.ok === true ? 'ok' : (o.ok === false ? 'no' : 'done')) : '';
    return { mine: mine, opp: opp, first: s.first[i] || '', now: i === s.i && !mine };
  }

  /* 라운드 스트립 한 칸의 클래스 — 화면(screens.js)과 실시간 갱신이 같은 규칙을 쓴다 */
  function roundClass(i) {
    var st = roundState(i);
    var cls = 'pr';
    if (st.mine) cls += ' ' + st.mine;
    if (st.opp) cls += ' fo' + (st.opp === 'ok' ? '1' : st.opp === 'no' ? '2' : '3');
    if (st.first === 'me') cls += ' frst'; else if (st.first === 'opp') cls += ' slw';
    if (st.now && !st.mine) cls += ' now';
    if (!st.mine && !st.opp) cls += ' idle';
    return cls;
  }

  function paintLive() {
    if (!s) return;
    var me = document.getElementById('pvpscore');
    if (me) me.textContent = s.score;
    var you = document.getElementById('pvpyou');
    if (you) you.textContent = s.oppScore;
    var p = document.getElementById('pvpbar');
    if (p) p.style.width = Math.round(s.answers.length / QCOUNT * 100) + '%';
    var o = document.getElementById('pvpbar2');
    if (o) o.style.width = Math.round(s.oppProgress / QCOUNT * 100) + '%';
    var myN = document.getElementById('pvpmeN');
    if (myN) myN.textContent = s.answers.length + '/' + QCOUNT;
    var opN = document.getElementById('pvpyouN');
    if (opN) opN.textContent = s.oppProgress + '/' + QCOUNT;
    var cells = document.querySelectorAll('#pvplive .pr');
    for (var i = 0; i < cells.length; i++) cells[i].className = roundClass(i);
    /* 상대가 방금 답한 것을 상태줄에 알려 준다 */
    var st = document.getElementById('pvpstatustext');
    if (st && !s.graded) st.textContent = statusText();

    /* 상대가 나보다 먼저 이 라운드를 끝낸 순간 — 상대 카드를 한 번 탁 튼다 */
    var round = s.answers.length;
    var oside = document.querySelector('.pvp-side.you');
    if (oside && !s.graded && round < QCOUNT && s.oppRounds[round] && s.seenOpp !== round) {
      s.seenOpp = round;
      oside.classList.remove('ping');
      void oside.offsetWidth;
      oside.classList.add('ping');
    }
  }

  function statusText() {
    if (!s) return '';
    if (s.oppProgress >= QCOUNT) return '상대가 5문제를 모두 마쳤어요';
    if (s.oppProgress > 0) return '상대가 ' + s.oppProgress + '문제를 마쳤어요 · 지금 ' + (s.oppProgress + 1) + '번째';
    return '상대도 같은 문제를 푸는 중이에요';
  }

  function paintTimer() {
    var t = document.getElementById('pvptime');
    if (t) t.textContent = String(s.left);
    var ring = document.getElementById('pvpring');
    if (ring) {
      var pct = Math.max(0, Math.min(100, s.left / (s.qTime || QTIME) * 100));
      ring.style.setProperty('--p', pct.toFixed(1));
      ring.classList.toggle('urgent', s.left <= 5);
    }
    var b = document.getElementById('pvptimebar');
    if (b) b.style.width = Math.round(s.left / (s.qTime || QTIME) * 100) + '%';
  }

  return {
    begin: begin, cancel: cancel, again: again,
    chooseMode: chooseMode, createRoom: createRoom, joinRoom: joinRoom, cancelRoom: cancelRoom, startMatch: startMatch,
    simulateFriend: simulateFriend, next: next, submit: submit, giveup: giveup, choose: choose,
    fillChip: fillChip, clearTile: clearTile, erase: erase, setMode: setMode, combo: combo, ghostNow: ghostNow, fail: fail, useItem: useItem, finish: finish,
    roundClass: roundClass, roundState: roundState, statusText: statusText,
    get state() { return s; },
    QCOUNT: QCOUNT, QTIME: QTIME,
    set ghostWaitMs(v) { WAIT_OVERRIDE = v; },
    set ghostSpeed(v) { GHOST_SPEED = v > 0 ? v : 1; }
  };
})();
