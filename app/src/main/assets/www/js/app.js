/* ============================================================
   app.js — 라우터·이벤트·세션 연결·부팅
   ============================================================ */
var App = (function () {
  'use strict';

  var state = {
    screen: 'splash',
    stack: [],
    topic: '전체',
    wrongFilter: '전체',
    openWrong: null,
    archiveMonth: null,
    archiveSel: null,
    summary: null,
    fullOpen: false
  };
  var autoTimer = null;
  var els = {};
  var updateShown = false;
  var homeStatSent = false;

  /* 점검 모드 — 켜져 있으면 어떤 화면으로도 들어갈 수 없다 */
  function maintenance() {
    return !!(window.Remote && Remote.maintenanceActive && Remote.maintenanceActive());
  }

  /* ---------- 렌더 ---------- */
  function render() {
    var html;
    if (maintenance()) state.screen = 'maintenance';
    if (state.screen === 'splash') html = Screens.splash();
    else if (state.screen === 'maintenance') html = Screens.maintenance();
    else if (state.screen === 'home') html = Screens.home();
    else if (state.screen === 'quiz') html = Screens.quiz();
    else if (state.screen === 'result') html = Screens.result();
    else if (state.screen === 'topics') html = Screens.topics();
    else if (state.screen === 'wrong') html = Screens.wrong();
    else if (state.screen === 'rank') html = Screens.rank();
    else if (state.screen === 'settings') html = Screens.settings();
    else html = Screens.home();

    els.screens.innerHTML = html;
    applyChrome();
    mount();
    if (state.screen === 'home' && !homeStatSent) {
      homeStatSent = true;
      if (window.Remote && Remote.stat) Remote.stat('home_view', {});
    }
  }

  function applyChrome() {
    var app = document.getElementById('app');
    app.classList.toggle('big', !!Store.state.settings.big);
    app.classList.toggle('nativebanner', UI.bridge.native);
    var adsBanner = !(window.Remote && Remote.adsOn && !Remote.adsOn('banner'));
    var withAds = ['home', 'topics', 'wrong', 'rank'].indexOf(state.screen) >= 0 && adsBanner;
    UI.bridge.showBanner(withAds);
  }

  function mount() {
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
    if (maintenance() && name !== 'maintenance') { name = 'maintenance'; opts = { replace: true }; }
    if (!opts.replace && state.screen !== name) state.stack.push(state.screen);
    state.screen = name;
    if (name !== 'quiz') { clearTimeout(autoTimer); }
    render();
  }
  function back() {
    if (UI.sheetOpen()) { UI.closeSheet(); return; }
    if (state.screen === 'quiz') { leaveQuiz(); return; }
    if (state.stack.length) {
      var prev = state.stack.pop();
      state.screen = prev;
      render();
      return;
    }
    if (state.screen !== 'home') go('home', { replace: true });
  }
  function leaveQuiz() {
    Session.stopTimer();
    Session.clear();
    state.screen = 'home';
    state.stack = [];
    render();
  }

  /* ---------- 세트 시작 ---------- */
  function startDaily(dateKey) {
    if (maintenance()) { go('maintenance', { replace: true }); return; }
    var day = Store.day(dateKey);
    if (day && day.done) { openResultFor(dateKey); return; }
    var start = day ? Math.min(day.results.length, 9) : 0;
    var results = day ? day.results.slice() : [];
    Store.beginDay(dateKey);
    UI.bridge.logEvent('daily_start', { date: dateKey, resume: start > 0 ? 1 : 0 });
    if (window.Remote && Remote.stat) Remote.stat('quiz_start', { kind: 'daily' });
    Session.start({
      kind: 'daily', date: dateKey, items: Store.dailySet(dateKey),
      start: start, results: results, freeHint: results.length ? 0 : 1,
      title: UI.date.shortDate(dateKey) + ' 문제'
    });
    go('quiz', { replace: true });
  }
  function startStage(cat, n) {
    if (maintenance()) { go('maintenance', { replace: true }); return; }
    var st = Store.stageState(cat, n);
    if (!st.unlocked) { UI.toast('앞 단계를 7문제 이상 맞히면 열려요'); return; }
    UI.bridge.logEvent('stage_start', { category: cat, stage: n });
    if (window.Remote && Remote.stat) Remote.stat('quiz_start', { kind: 'stage', category: cat, stage: n });
    Session.start({ kind: 'stage', cat: cat, stage: n, items: Store.stageSet(cat, n), freeHint: 1, title: cat + ' ' + n + '단계' });
    go('quiz', { replace: true });
  }
  function startWrong(ids) {
    var items = ids.map(function (id) { return Store.q(id); }).filter(Boolean).slice(0, 10);
    if (!items.length) { UI.toast('다시 풀 오답이 없어요'); return; }
    Session.start({ kind: 'wrong', items: items, freeHint: 1, title: '오답 다시 풀기' });
    go('quiz', { replace: true });
  }
  function startArchive(dateKey) {
    var today = UI.date.today();
    var back_ = UI.date.daysBetween(dateKey, today);
    if (back_ < 1 || back_ > 14) { UI.toast('14일 전까지만 열 수 있어요'); return; }
    Store.markOpened(dateKey);
    Store.beginDay(dateKey);
    Session.start({ kind: 'archive', date: dateKey, items: Store.dailySet(dateKey), freeHint: 1, title: UI.date.shortDate(dateKey) + ' 문제' });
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
    }
    openGradeSheet();
    if (state.screen === 'quiz') render();   // 뒤에 깔린 풀이 화면도 채점 상태로 정리
  }

  function openGradeSheet() {
    var html = Screens.gradeSheet();
    if (!html) return;
    if (UI.sheetOpen()) {
      var box = document.querySelector('#layer .sheet');
      if (box) { box.innerHTML = '<div class="grab"></div>' + html; return; }
    }
    UI.sheet(html, { onClose: function () { /* 시트를 닫아도 답은 그대로 */ } });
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
    state.summary = Session.finish();
    var sum = state.summary;
    Session.clear();
    state.stack = [];
    if (sum) Sound.finish();
    if (sum) {
      UI.bridge.logEvent('set_complete', {
        kind: sum.kind, correct: sum.correct, total: sum.total, score: sum.score
      });
      if (window.Remote && Remote.stat) Remote.stat('set_complete', { kind: sum.kind, correct: sum.correct, total: sum.total });
    }
    /* 홈에 돌아가면 상태가 바뀌어 있어야 하므로 결과 화면으로 */
    go('result', { replace: true });
  }

  function openResultFor(dateKey) {
    var d = Store.day(dateKey);
    if (!d) return;
    state.summary = {
      kind: 'daily', date: dateKey, items: Store.dailySet(dateKey),
      results: d.results.slice(), correct: d.correct, score: d.score, total: 10
    };
    go('result');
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
    var plays = Store.state.plays;
    var interval = (window.Remote && Remote.interstitialInterval) ? Remote.interstitialInterval() : 2;
    var adsOn = !(window.Remote && Remote.adsOn && !Remote.adsOn('interstitial'));
    if (adsOn && interval > 0 && plays > 0 && plays % interval === 0) {
      if (window.Remote && Remote.stat) Remote.stat('ad_interstitial', {});
      UI.bridge.interstitial(function () { go('home', { replace: true }); });
    } else {
      go('home', { replace: true });
    }
  }

  /* ---------- 힌트 ---------- */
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
      '<textarea class="rep-ta" id="repMsg" rows="4" maxlength="1000" placeholder="예: 정답이 ‘훈민정음’인데 ‘훈민정음’이 보기에 없어요"></textarea>' +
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

  /* ---------- 액션 ---------- */
  function handle(act, el) {
    var d = el.dataset;
    switch (act) {
      /* 이동 */
      case 'back': back(); break;
      case 'nav:home': state.stack = []; go('home'); break;
      case 'nav:topics': go('topics'); break;
      case 'nav:wrong': go('wrong'); break;
      case 'nav:rank': go('rank'); break;
      case 'nav:settings': go('settings'); break;

      /* 홈 */
      case 'daily:start': startDaily(UI.date.today()); break;
      case 'result:today': openResultFor(UI.date.today()); break;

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
      case 'q:hint': useHint(); break;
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
      case 'result:retry': retryWrong(); break;
      case 'result:share': shareResult(); break;
      case 'result:nextstage':
        var sm = state.summary;
        if (sm && sm.kind === 'stage') startStage(sm.cat, sm.stage + 1);
        break;

      /* 점검·업데이트 */
      case 'mt:retry':
        if (maintenance()) { UI.toast('아직 점검이 끝나지 않았어요'); render(); }
        else { state.stack = []; go('home', { replace: true }); }
        break;
      case 'upd:go':
        UI.bridge.openExternal((window.Remote && Remote.storeUrl) ? Remote.storeUrl() : 'https://jclabkorea.github.io/choseong-quiz/releases/');
        break;
      case 'upd:later': UI.closeSheet(true); break;

      /* 주제 */
      case 'topic:tab': state.topic = d.cat; render(); break;
      case 'stage:play': startStage(d.cat, +d.n); break;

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
        var on = !Store.state.settings.notify;
        Store.setSetting('notify', on);
        render();
        if (on) {
          UI.bridge.requestNotify();
          UI.bridge.setTopics(true);
          UI.toast('알림을 켰어요');
        } else {
          UI.bridge.setTopics(false);
          UI.toast('알림을 껐어요');
        }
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
      case 'about:removeads': UI.toast('광고 제거는 v1.1에서 열려요'); break;
      case 'data:reset':
        confirmSheet({
          title: '기록을 모두 지울까요?', body: '오답노트·점수·등급·출석이 사라져요. 되돌릴 수 없어요.', ok: '지우기', danger: true, act: 'data:resetok'
        });
        break;
      case 'data:resetok':
        Store.resetData(); UI.closeSheet(true); state.summary = null; go('home', { replace: true }); UI.toast('기록을 지웠어요'); break;

      /* 지난 문제 */
      case 'archive:sheet': openArchive(null); break;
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
      default: break;
    }
  }

  /* ---------- 원격 설정 반영: 점검·업데이트 ---------- */
  function onRemote() {
    if (maintenance()) { state.stack = []; render(); return; }
    var status = (window.Remote && Remote.updateStatus) ? Remote.updateStatus() : 'none';
    if (status === 'none' || updateShown) return;
    showUpdate(status);
  }

  function showUpdate(status) {
    if (!status || status === 'none') return;
    updateShown = true;
    if (UI.sheetOpen()) UI.closeSheet(true);
    UI.sheet(Screens.updateSheet(status), {
      onClose: function () {
        if (status !== 'force') return;
        /* 강제 업데이트는 닫아도 다시 뜬다 */
        setTimeout(function () {
          if (window.Remote && Remote.updateStatus && Remote.updateStatus() === 'force' && !UI.sheetOpen()) {
            updateShown = false;
            showUpdate('force');
          }
        }, 80);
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
      if (UI.sheetOpen()) { UI.closeSheet(); return true; }
      if (state.screen === 'quiz') { leaveQuiz(); return true; }
      if (state.screen !== 'home' && state.screen !== 'splash') { go('home', { replace: true }); return true; }
      return false;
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
      }
    };

    UI.bridge.logEvent('app_launch', { version: (window.AndroidBridge && AndroidBridge.appVersion) ? AndroidBridge.appVersion() : 'web' });

    /* 앱이 백그라운드로 가면 타이머를 멈추고, 돌아오면 남은 시간에서 다시 센다 */
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) { Session.pauseTimer(); return; }
      if (state.screen === 'quiz' && Session.active() && Session.get().timerTotal && !Session.get().graded) {
        Session.startTimer(onTimeUp);
      }
    });

    /* 타이머 표시만 갱신 */
    window.QuizTimerTick = function (left) {
      var t = document.getElementById('timer');
      if (!t) return;
      t.textContent = left + '초';
      t.style.color = left <= 5 ? 'var(--red)' : 'var(--ink3)';
    };

    state.screen = 'splash';
    render();
    setTimeout(function () {
      if (state.screen === 'splash' && !maintenance()) go('home', { replace: true });
    }, 1200);
  }

  return {
    get state() { return state; },
    get screen() { return state.screen; },
    get summary() { return state.summary; },
    set summary(v) { state.summary = v; },
    get topic() { return state.topic; },
    get wrongFilter() { return state.wrongFilter; },
    get openWrong() { return state.openWrong; },
    get archiveMonth() { return state.archiveMonth; },
    get archiveSel() { return state.archiveSel; },
    get fullOpen() { return state.fullOpen; },
    go: go, back: back, boot: boot, render: render, onRemote: onRemote, showUpdate: showUpdate
  };
})();

document.addEventListener('DOMContentLoaded', function () { App.boot(); });
