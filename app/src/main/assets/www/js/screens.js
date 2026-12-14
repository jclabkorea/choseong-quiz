/* ============================================================
   screens.js — 화면 렌더러 (Q01~Q10) · v1.3.2 토스 블루 스타일
   각 화면은 HTML 문자열을 돌려준다. 이벤트는 app.js가 data-act로 위임받는다.
   ============================================================ */
var Screens = (function () {
  'use strict';
  var I = UI.icon, E = UI.esc;
  /* 앱 버전 — app/build.gradle.kts 의 versionName 과 같게 둔다 */
  var APP_VERSION = '1.3.2';

  var STAGE_NAMES = {
    '역사': ['선사와 고대', '삼국과 남북국', '고려와 조선', '조선 후기와 개항'],
    '과학·자연': ['생활 속 과학', '우주와 지구', '생물과 인체', '환경과 기후'],
    '사회·상식': ['정치와 행정', '법과 권리', '경제와 생활', '안전과 정보'],
    '사자성어': ['뜻을 새기다', '고사에서 배우다', '삶의 지혜', '태도와 처세'],
    '속담': ['일상의 지혜', '노력과 인내', '관계와 말', '경계와 교훈']
  };
  var STAGES_PER = 4;

  /* 단계 이름 — 4단계 뒤로는 같은 이름을 회차로 이어 붙인다(무한 단계) */
  function stageName(cat, n) {
    var arr = STAGE_NAMES[cat] || [];
    var base = arr[(n - 1) % STAGES_PER] || (n + '단계');
    var round = Math.floor((n - 1) / STAGES_PER);
    return round > 0 ? base + ' ' + (round + 1) + '회차' : base;
  }
  /* 화면에 보여 줄 단계 수: 기본 4단계 + 지금 도전할 다음 단계 */
  function stageRows(cat) { return Math.max(STAGES_PER, Store.frontier(cat) + 1); }

  /* 무한 출제 현황 한 줄 — 홈·결과 화면 공용 */
  function progressLine() {
    var p = Store.progress();
    return {
      text: '신규 ' + p.fresh + '문항 / 전체 ' + p.total + '문항 정복',
      pct: p.pct,
      solved: p.solved,
      total: p.total,
      fresh: p.fresh
    };
  }
  /* 무한 출제 현황 — 오늘 카드 안의 한 줄 */
  function progressMeta() {
    var p = progressLine();
    return '<div class="hero-meta"><b>' + E(p.text) + '</b> · 무한 출제 가동 중</div>';
  }

  /* ---------- 공용 조각 ---------- */
  function nav(opts) {
    opts = opts || {};
    var left = opts.back === false ? '' :
      '<button class="iconbtn plain" data-act="' + (opts.backAct || 'back') + '" aria-label="뒤로">' + I('back', 20, 2.4) + '</button>';
    var mid = opts.center ? '<div class="cnt">' + opts.center + '</div>' : '<div class="ttl">' + E(opts.title || '') + '</div>';
    var right = '';
    if (opts.right) right = '<div class="rt' + (opts.rightAct ? ' act' : '') + '"' + (opts.rightAct ? ' data-act="' + opts.rightAct + '"' : '') + '>' + opts.right + '</div>';
    return '<div class="nav">' + left + mid + right + '</div>';
  }

  function tabbar(active) {
    var tabs = [
      { k: 'home', n: '홈', ic: 'home', act: 'nav:home' },
      { k: 'topics', n: '주제별', ic: 'grid', act: 'nav:topics' },
      { k: 'wrong', n: '오답노트', ic: 'note', act: 'nav:wrong' },
      { k: 'rank', n: '등급·기록', ic: 'chart', act: 'nav:rank' }
    ];
    return '<div class="tabbar">' + tabs.map(function (t) {
      return '<button class="t' + (active === t.k ? ' on' : '') + '" data-act="' + t.act + '">' +
        '<span class="tic">' + I(t.ic, 21, active === t.k ? 2.2 : 1.9) + '</span><span>' + t.n + '</span></button>';
    }).join('') + '</div>';
  }
  function adslot() {
    return '<div class="adslot"><span class="adt">AD</span><span class="adx">제이씨랩 맞춤 배너</span></div>';
  }
  function dock(active, withAd) {
    return '<div class="dock">' + (withAd === false ? '' : adslot()) + tabbar(active) + '</div>';
  }

  /* ---------- Q01 스플래시 ---------- */
  function splash() {
    return '<section class="scr on splash">' +
      '<div style="text-align:center">' +
        '<div class="logo" aria-hidden="true"><span class="lt">ㅊ</span><span class="lt">ㅅ</span></div>' +
        '<div class="nm">초성상식</div>' +
        '<div class="sb">초성으로 푸는 오늘의 상식</div>' +
      '</div>' +
      '<div class="ld"><div class="bar thin"><i style="width:38%"></i></div><div class="lb">문제를 불러오는 중</div></div>' +
      '<div class="ver">v' + APP_VERSION + ' · JC Lab</div>' +
      '</section>';
  }

  /* ---------- Q02 홈 ---------- */
  function home() {
    var t = UI.date.today();
    var day = Store.day(t);
    var set = Store.dailySet(t);
    var answered = day ? Math.min(day.results.length, 10) : 0;
    var done = !!(day && day.done);
    var inprog = !!(day && day.results.length > 0 && !day.done);
    var correct = day ? day.correct : 0;
    var streak = Store.streak();
    var totalCorrect = Store.state.stats.c;
    var rank = Store.rankOf(totalCorrect);
    var topics = Store.topicsOfSet(set);

    var btnLabel = done ? '결과 보기' : (inprog ? (answered + 1) + '번째 문제부터 이어서' : '오늘 문제 풀기');
    var btnAct = done ? 'result:today' : 'daily:start';

    var bars = '';
    for (var i = 0; i < 10; i++) {
      bars += '<i class="' + (i < answered ? 'on' : '') + '"></i>';
    }

    var streakPill = streak > 0
      ? '<span class="streak">' + I('flame', 13, 0) + streak + '일 연속</span>'
      : '';

    var miss = missedBanner();

    return '<section class="scr on">' +
      '<div class="pad" style="padding-top:calc(10px + env(safe-area-inset-top))">' +
        '<div class="home-top">' +
          '<div>' +
            '<div class="date">' + UI.date.labelDate(t) + '</div>' +
            '<div class="wordmark">초성상식</div>' +
          '</div>' +
          '<div class="topr">' + streakPill +
            '<button class="avatar" data-act="nav:rank" aria-label="등급 ' + E(rank.name) + '">' + rank.mono + '</button>' +
          '</div>' +
        '</div>' +
      '</div>' +

      '<div class="body" style="padding-top:12px">' +
        '<div class="attend">' +
          '<div class="att-h">' +
            '<span class="att-t">연속 출석</span>' +
            '<span class="att-chip">' + I('flame', 12, 0) + (streak > 0 ? streak + '일째' : '오늘부터 시작') + '</span>' +
          '</div>' + weekStrip() +
        '</div>' +

        '<div class="hero">' +
          '<div class="hero-top">' +
            '<div>' +
              '<div class="h">오늘의 10문제</div>' +
              '<div class="sub">' + E(topics.join(' · ')) + ' · 약 3분</div>' +
            '</div>' +
            '<div class="tnum"><b>' + (done ? correct : answered) + '</b><s>/10</s></div>' +
          '</div>' +
          '<div class="dots10">' + bars + '</div>' +
          progressMeta() +
          '<button class="cta" data-act="' + btnAct + '">' + btnLabel + I('arrow', 17, 2.4) + '</button>' +
        '</div>' +

        '<div class="list" style="margin-top:10px">' +
          row('nav:topics', 'grid', 'blue', '주제별', '역사 · 과학·자연 · 사자성어', '<span class="badge blue">' + Store.CATS.length + '개</span>') +
          wrongRow() +
          row('nav:rank', 'medal', 'amber', '등급·기록', '누적 정답 ' + totalCorrect + '문제', '<span class="badge blue">' + rank.name + '</span>') +
          row('nav:settings', 'sliders', 'purple', '설정', '소리 · 진동 · 입력 방식', '') +
        '</div>' +

        '<div style="margin-top:10px">' + miss + '</div>' +

        '<div style="text-align:center;padding:18px 0 6px;font-size:12px;font-weight:500;color:var(--ink4)">문제는 매일 0시에 바뀝니다</div>' +
      '</div>' +
      dock('home') +
      '</section>';
  }

  /* 홈 '연속 출석' — 요일 7칸 */
  function weekStrip() {
    var t = UI.date.today();
    var out = '';
    for (var i = 6; i >= 0; i--) {
      var k = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(t), -i));
      var on = !!(Store.attendance()[k] || (Store.day(k) && Store.day(k).done));
      out += '<div class="d' + (on ? ' on' : '') + (i === 0 ? ' today' : '') + '">' +
        '<div class="b">' + (on ? I('check', 14, 2.8) : '') + '</div>' +
        '<div class="lb">' + (i === 0 ? '오늘' : UI.date.weekday(k)) + '</div></div>';
    }
    return '<div class="week">' + out + '</div>';
  }

  function row(act, ic, tone, title, sub, right) {
    return '<button class="row" data-act="' + act + '">' +
      '<span class="ic ' + tone + '">' + I(ic, 20, 1.8) + '</span>' +
      '<span class="l"><span class="t">' + E(title) + '</span><span class="s">' + E(sub) + '</span></span>' +
      (right || '') + '<span class="chev">' + I('chev', 14, 2.2) + '</span></button>';
  }
  function wrongRow() {
    var n = Store.wrongList().length;
    var sub = n ? '틀린 문제 다시 풀기' : '아직 틀린 문제가 없어요';
    var badge = n ? '<span class="badge blue">' + n + '문제</span>' : '';
    return '<button class="row" data-act="nav:wrong">' +
      '<span class="ic red">' + I('note', 20, 1.8) + '</span>' +
      '<span class="l"><span class="t">오답노트</span><span class="s">' + sub + '</span></span>' +
      badge + '<span class="chev">' + I('chev', 14, 2.2) + '</span></button>';
  }

  function missedBanner() {
    var t = UI.date.today();
    var first = Store.firstDay();
    var free = null, older = null;
    var d = UI.date.parseKey(t);
    for (var i = 1; i <= 14; i++) {
      var k = UI.date.keyOf(UI.date.addDays(d, -i));
      if (k < first) break;
      var day = Store.day(k);
      if (day && day.done) continue;
      if (i <= 3) { if (!free) free = { k: k, i: i }; }
      else if (!older) older = { k: k, i: i };
    }
    var icon = '<span class="ic blue" style="width:30px;height:30px;flex:0 0 30px">' + I('clock', 19, 1.8) + '</span>';
    if (free) {
      return '<button class="missbanner" data-act="archive:open" data-date="' + free.k + '">' + icon +
        '<span class="txt">' + (free.i === 1 ? '어제 문제를 놓쳤어요' : free.i + '일 전 문제를 놓쳤어요') + '</span>' +
        '<span class="go">무료로 열기</span><span class="chev" style="color:var(--blue)">' + I('chev', 13, 2.4) + '</span></button>';
    }
    if (older) {
      return '<button class="missbanner" data-act="archive:sheet">' + icon +
        '<span class="txt">지난 문제 달력</span>' +
        '<span class="go">4~14일 전 열기</span><span class="chev" style="color:var(--blue)">' + I('chev', 13, 2.4) + '</span></button>';
    }
    /* 놓친 문제가 없어도 지난 문제로 들어갈 수 있게 항상 둔다(홈 화면 아래쪽이 비지 않게) */
    var done7 = 0;
    for (var n = 1; n <= 7; n++) {
      var kN = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(t), -n));
      if (Store.day(kN) && Store.day(kN).done) done7++;
    }
    return '<button class="missbanner" data-act="archive:sheet">' + icon +
      '<span class="txt">지난 문제 다시 풀기</span>' +
      '<span class="go">최근 7일 중 ' + done7 + '일 완료</span>' +
      '<span class="chev" style="color:var(--blue)">' + I('chev', 13, 2.4) + '</span></button>';
  }

  /* ---------- Q03·Q04 풀이 ---------- */
  function quiz() {
    var s = Session.get();
    if (!s) return '<section class="scr on"></section>';
    var q = s.q;
    var headLabel = s.kind === 'daily' && s.date !== UI.date.today()
      ? '<small>' + UI.date.shortDate(s.date) + '</small>'
      : (s.kind === 'stage' ? '<small>' + E(s.cat) + '</small>' : '');

    var timer = s.timerTotal
      ? '<span class="rt" id="timer" style="font-variant-numeric:tabular-nums;color:' + (s.timerLeft <= 5 ? 'var(--red-d)' : 'var(--ink3)') + '">' + s.timerLeft + '초</span>'
      : '';
    var st0 = Store.streak();
    var right = timer || (st0 > 0 ? '<span class="streak" style="height:26px;font-size:12px">' + I('flame', 13, 0) + st0 + '</span>' : '');

    var segs = '';
    for (var i = 0; i < s.items.length; i++) {
      segs += '<i class="' + (i < s.i ? 'done' : (i === s.i ? 'on' : '')) + '"></i>';
    }

    var top = '';
    top += '<div class="qmeta">' +
      '<span class="badge blue">' + E(q.category) + '</span>' +
      (q.variant ? '<span class="badge amber">' + (q.variantMode === 'choice' ? '4지선다 변형' : '초성 변형') + '</span>' : '') +
      UI.dots(q.difficulty, 5) + '</div>';
    top += '<h1 class="qtext' + (q.question.length > 34 ? ' long' : '') + '">' + E(q.question) + '</h1>';
    var modeBtn = q.answerMode === 'choseong'
      ? '<button class="fbtn gray" data-act="q:mode">' + I(s.mode === 'chips' ? 'keyboard' : 'grid', 15, 1.9) +
        (s.mode === 'chips' ? '직접 입력' : '음절 칩') + '</button>'
      : '';
    var foot = '<div class="footbar">' +
      '<button class="fbtn" data-act="q:hint">' + I('bulb', 15, 1.9) +
        (s.freeHint > 0 ? '힌트 · 무료 1회' : '광고 보고 힌트') + '</button>' +
      modeBtn +
      '<button class="fbtn skip" data-act="q:giveup">모르겠어</button>' +
      '</div>';

    /* 채점이 끝난 문제는 죽은 버튼 대신 '완료 바'를 보여 준다.
       채점 시트를 닫고 돌아와도 다음 문제로 넘어갈 길이 항상 남아 있게. */
    var bottom = '';
    if (q.answerMode === 'choseong') top += answerBoard(s, q);
    else top += choicesArea(s, q);
    if (s.graded) bottom = gradedBar(s, q);
    else if (q.answerMode === 'choseong') bottom = answerInput(s, q, foot);
    else bottom = foot;

    return '<section class="scr on">' +
      nav({ backAct: 'q:exit', center: (s.i + 1) + ' / ' + s.items.length + headLabel, right: right }) +
      '<div class="seg">' + segs + '</div>' +
      '<div class="body qbody" style="padding-top:2px">' +
        '<div class="qmain">' + top + '</div>' +
        '<div class="qfoot">' + bottom + '</div>' +
      '</div>' +
      '</section>';
  }

  function answerBoard(s, q) {
    var chips = '';
    for (var i = 0; i < q.answerLength; i++) {
      chips += '<span class="cho">' + choseongAt(q.answer, i) + '</span>';
    }
    var tiles = '';
    var firstEmpty = -1;
    for (var e0 = 0; e0 < s.tiles.length; e0++) { if (!s.tiles[e0] && firstEmpty < 0) firstEmpty = e0; }
    var ansArr = s.graded ? Array.from(q.answer) : null;
    /* 포기·시간초과는 맞힌 칸이 없으므로 정답을 중립 색으로 보여 준다 */
    var reveal = s.graded && s.lastGrade && (s.lastGrade.how === 'giveup' || s.lastGrade.how === 'timeout');
    for (var t = 0; t < s.tiles.length; t++) {
      var cls = 'tile';
      var val = s.tiles[t] || '';
      if (s.graded) {
        /* 채점 뒤에는 내가 쓴 글자 대신 정답 글자를 보여 준다(맞힌 칸 초록·틀린 칸 빨강) */
        if (ansArr[t]) {
          cls += ' done' + (reveal ? ' revealed' : (s.tiles[t] === ansArr[t] ? ' ok' : ' no'));
          val = ansArr[t];
        }
      } else if (s.tiles[t]) cls += ' filled';
      else if (t === firstEmpty) cls += ' next';
      if (s.locked[t] && !s.graded) cls += ' hinted';
      tiles += '<button class="' + cls + '" data-act="q:tile" data-i="' + t + '"' +
        (s.graded ? ' disabled aria-disabled="true"' : '') +
        ' aria-label="' + (t + 1) + '번째 칸">' +
        E(val) + '</button>';
    }
    var empty = 0;
    for (var e = 0; e < s.tiles.length; e++) if (!s.tiles[e]) empty++;
    var filled = s.tiles.length - empty;
    var used = s.chipUsed.filter(Boolean).length;
    var statusRow = s.graded ? '' :
      '<div class="statusrow">' +
        '<span class="rest">' + (empty ? '남은 칸 ' + empty + '개' : '채점 중') + '</span>' +
        (used ? '<button class="linkbtn" data-act="q:erase">' + I('eraser', 13, 1.9) + ' 지우기</button>' : '') +
      '</div>';

    /* 힌트 한 줄 — 몇 글자 맞혔는지 알려 준다 */
    var tip = s.graded ? '' :
      (filled > 0 && empty > 0
        ? filled + '글자는 채웠어요 · 나머지 ' + empty + '글자를 골라 보세요'
        : '초성을 보고 정답을 완성해 보세요');
    var inspo = tip ? '<div class="inspo"><div class="bubble">' + E(tip) + '</div></div>' : '<div class="inspo"></div>';

    return '<div class="qfill"></div><div class="answerboard">' +
      '<div class="chips">' + chips + '<span class="len">' + q.answerLength + '자</span></div>' +
      '<div class="tiles">' + tiles + '</div>' + statusRow +
      '</div>' + inspo + '<div class="qfill"></div>';
  }

  function answerInput(s, q, foot) {
    var inner = '';
    if (s.mode === 'chips') {
      var keys = '';
      for (var k = 0; k < q.chips.length; k++) {
        keys += '<button class="chipkey' + (s.chipUsed[k] ? ' used' : '') + '" data-act="q:chip" data-i="' + k + '">' + E(q.chips[k]) + '</button>';
      }
      inner = '<div class="keypad">' + keys + '</div>';
    } else {
      inner = '<div class="kbdwrap">' +
        '<input class="kbdinput" id="kbd" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" ' +
        'placeholder="정답을 입력하고 Enter" aria-label="정답 입력">' +
        '<button class="linkbtn" data-act="q:submit">채점</button></div>' +
        '<div class="cap" style="text-align:center;margin:8px 0 2px">한글 자판으로 입력하세요 · 지우기는 백스페이스</div>';
    }
    return '<div class="keysheet">' + inner + (foot || '') + '</div>';
  }

  function choseongAt(word, i) {
    var CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
    var code = String(word).charCodeAt(i);
    if (code < 0xAC00 || code > 0xD7A3) return '';
    return CHO[Math.floor((code - 0xAC00) / 588)];
  }

  /* 채점 완료 바 — 정답 요약 + 정답·해설 다시 보기 + 다음 문제(마지막은 결과 보기) */
  function gradedBar(s, q) {
    var last = Session.isLast();
    var mine = '';
    if (q.answerMode === 'choseong') {
      var typed = s.tiles.join('');
      if (typed && typed !== q.answer) mine = '<span class="gmine">내 답 ' + E(typed) + '</span>';
    } else if (s.chosen && s.chosen !== q.answer) {
      mine = '<span class="gmine">내 답 ' + E(s.chosen) + '</span>';
    }
    return '<div class="gradedbar" role="group" aria-label="채점 완료">' +
      '<div class="gsum"><span class="gl">정답</span><b>' + E(q.answer) + '</b>' + mine + '</div>' +
      '<div class="grow">' +
        '<button class="fbtn gray" data-act="q:reopen">' + I('note', 15, 1.9) + '정답·해설 다시 보기</button>' +
        '<button class="btn gnext" data-act="q:next">' + (last ? '결과 보기' : '다음 문제') + ' ' + I('arrow', 16, 2.4) + '</button>' +
      '</div>' +
      '</div>';
  }

  function choicesArea(s, q) {
    var marks = ['A', 'B', 'C', 'D'];
    var out = '<div class="qfill"></div><div class="opts">';
    for (var i = 0; i < q.choices.length; i++) {
      var c = q.choices[i];
      var cls = 'opt';
      var mark = '';
      if (s.graded && s.chosen) {
        if (c === q.answer) { cls += ' ok'; mark = '정답'; }
        else if (c === s.chosen) { cls += ' no'; mark = '내 답'; }
        else cls += ' dim';
      }
      if (s.outOptions && s.outOptions.indexOf(c) >= 0) { cls += ' out'; mark = '힌트 제외'; }
      out += '<button class="' + cls + '" data-act="q:opt" data-v="' + E(c) + '"' +
        (s.graded ? ' disabled aria-disabled="true"' : '') + '>' +
        '<span class="k">' + marks[i] + '</span><span class="ot">' + E(c) + '</span>' +
        (mark ? '<span class="mark">' + mark + '</span>' : '') +
        '</button>';
    }
    out += '</div>';
    out += '<div class="inspo choice">' +
      (s.graded ? '' : '<div class="bubble notail">정답이라고 생각하는 보기를 골라 보세요</div>') +
      '</div><div class="qfill"></div>';
    return out;
  }

  /* ---------- 채점 시트 (Q03-b) ---------- */
  function gradeSheet() {
    var s = Session.get();
    if (!s || !s.lastGrade) return '';
    var q = s.q, g = s.lastGrade, ok = g.ok;
    var head = '<div class="resulthead">' +
      '<span class="verdict' + (ok ? '' : ' no') + '" aria-hidden="true">' + I(ok ? 'check' : 'close', 19, 2.6) + '</span>' +
      '<div><div class="rt-t">' + (ok ? '정답입니다' : (g.how === 'giveup' ? '정답을 확인했어요' : (g.how === 'timeout' ? '시간이 다 됐어요' : '아쉬워요, 틀렸어요'))) + '</div>' +
      '<div class="rt-s">' + E(q.category) + ' · 난이도 ' + q.difficulty + '</div></div>' +
      (ok ? '<span class="pt">+' + (Store.SCORE_PER + (g.bonus || 0)) + '점</span>' : '<span class="pt zero">+0점</span>') +
      '</div>';

    var tiles = '';
    if (q.answerMode === 'choseong') {
      var ans = Array.from(q.answer);
      var reveal = (g.how === 'giveup' || g.how === 'timeout');
      for (var i = 0; i < ans.length; i++) {
        var mine = s.tiles[i] || '';
        var right = (mine === ans[i]);
        tiles += '<span class="tile done ' + (reveal ? 'revealed' : (right ? 'ok' : 'no')) + '">' + E(ans[i]) + '</span>';
      }
      tiles = '<div class="tiles" style="margin-top:14px">' + tiles + '</div>';
    }

    var wrongLine = '';
    if (!ok) {
      wrongLine = '<div class="answerline">정답은 <b>' + E(q.answer) + '</b>' +
        (q.answerMode === 'choseong' && s.tiles.join('') && s.tiles.join('') !== q.answer ? ' — 입력한 답 ' + E(s.tiles.join('')) : '') +
        '</div>';
    }

    var full = App.fullOpen ? '<div class="explain full">' + E(q.explanationFull) + '</div>' : '';
    var more = '<button class="morebtn" data-act="q:more">' +
      (App.fullOpen ? '해설 접기' : '전체 해설 더 보기') +
      '<span style="display:inline-flex;transform:rotate(' + (App.fullOpen ? 270 : 90) + 'deg)">' + I('chev', 12, 2.4) + '</span></button>';

    var lastLabel = Session.isLast() ? '결과 보기' : '다음 문제';

    return '<div class="sheet-inner">' +
      head + tiles + wrongLine +
      '<div class="explain" style="margin-top:14px">' + E(q.explanation) + '</div>' +
      more + full +
      '<div style="margin-top:18px"><button class="btn" data-act="q:next">' + lastLabel + ' ' + I('arrow', 17, 2.4) + '</button></div>' +
      '</div>';
  }

  /* ---------- Q05 결과 ---------- */
  function result() {
    var r = App.summary;
    if (!r) return '<section class="scr on"><div class="body"><div class="empty"><div class="t">결과가 없어요</div></div></div></section>';
    var total = r.total || 10;
    var correct = r.correct || 0;
    var ratio = total ? correct / total : 0;
    var C = 2 * Math.PI * 60;
    var rankInfo = Store.rankInfo(Store.state.stats.c);
    var wrongN = r.results.filter(function (x) { return !x.ok; }).length;

    var ox = r.results.map(function (x) {
      return '<span class="' + (x.ok ? 'y' : 'n') + '">' + I(x.ok ? 'check' : 'close', 15, 2.8) + '</span>';
    }).join('');

    var label = r.kind === 'daily'
      ? (r.date === UI.date.today() ? '오늘의 10문제' : UI.date.shortDate(r.date) + ' 문제')
      : (r.kind === 'stage' ? E(r.cat) + ' ' + Math.ceil(r.stage) + '단계' : (r.kind === 'wrong' ? '오답 다시 풀기' : '지난 문제'));

    var cheer = correct === total ? '완벽해요!' : (correct >= Math.ceil(total * 0.7) ? '잘했어요!' : '한 번 더 해 볼까요?');

    var rankBlock = '<div class="card tight" style="margin-top:12px">' +
      '<div style="display:flex;align-items:center;gap:12px">' +
        '<span class="medal" style="width:38px;height:38px;font-size:14px">' + rankInfo.rank.mono + '</span>' +
        '<div><div style="font-size:14px;font-weight:700;letter-spacing:-0.02em">' + rankInfo.rank.name + '</div>' +
        '<div class="cap">' + (rankInfo.next ? '다음 등급까지 ' + rankInfo.need + '문제' : '최고 등급이에요') + '</div></div>' +
      '</div>' +
      '<div class="bar" style="margin-top:12px"><i style="width:' + rankInfo.pct + '%"></i></div>' +
      '<div class="cap" style="margin-top:6px">' + rankInfo.total + (rankInfo.next ? ' / ' + rankInfo.next.min : '') + '문제</div>' +
      '</div>';

    var wrongLine = wrongN
      ? '<div class="card tight" style="margin-top:9px;background:var(--red-t);box-shadow:none">' +
        '<div style="font-size:12.5px;font-weight:600;color:var(--red-d)">틀린 ' + wrongN + '문제는 오답노트에 저장됐어요</div></div>'
      : '<div class="card tight" style="margin-top:9px;background:var(--blue-t);box-shadow:none">' +
        '<div style="font-size:12.5px;font-weight:600;color:var(--blue-d)">오늘은 모두 맞혔어요</div></div>';

    var retry = wrongN ? '<button class="btn ghost sm" data-act="result:retry">' + I('refresh', 16, 2) + ' 오답 다시 풀기</button>' : '';

    var prog = progressLine();
    var nextStage = '';
    if (r.kind === 'stage' && correct >= Store.STAGE_PASS) {
      nextStage = '<div style="margin-top:9px"><button class="btn ghost sm" data-act="result:nextstage">' +
        E(stageName(r.cat, r.stage + 1)) + ' ' + (r.stage + 1) + '단계 도전 ' + I('arrow', 15, 2.2) + '</button></div>';
    }

    return '<section class="scr on">' +
      nav({ backAct: 'result:home', right: '<button class="iconbtn plain" data-act="result:home" aria-label="닫기">' + I('close', 18, 2.2) + '</button>' }) +
      '<div class="body" style="padding-top:2px">' +
        '<div class="result-title">' + label + '</div>' +
        '<div style="margin-top:14px">' +
          '<div class="ring">' +
            '<svg width="140" height="140" viewBox="0 0 140 140">' +
              '<circle cx="70" cy="70" r="60" fill="none" stroke="#EDF0F3" stroke-width="12"/>' +
              '<circle cx="70" cy="70" r="60" fill="none" stroke="var(--blue)" stroke-width="12" stroke-linecap="round" ' +
                'stroke-dasharray="' + C + '" stroke-dashoffset="' + (C * (1 - ratio)) + '" transform="rotate(-90 70 70)"/>' +
            '</svg>' +
            '<div class="num"><b>' + correct + '</b><span>/' + total + '</span></div>' +
          '</div>' +
        '</div>' +
        '<div class="bubble notail" style="margin:12px auto 0;max-width:240px;font-size:13px;font-weight:600;color:var(--ink2)">' + cheer + '</div>' +
        '<div class="score"><b>' + (r.score || 0) + '</b>점</div>' +
        '<div class="ox" style="margin-top:12px">' + ox + '</div>' +
        '<div class="cap" style="text-align:center;margin-top:12px">신규 ' + prog.fresh + '문항 / 전체 ' + prog.total + '문항 정복 · 무한 출제 가동 중</div>' +
        rankBlock + wrongLine + nextStage +
        '<div class="btnrow" style="margin-top:12px">' +
          (retry || '<button class="btn ghost sm" data-act="result:share">' + I('share', 16, 2) + ' 공유하기</button>') +
          (retry ? '<button class="btn ghost sm" style="flex:0 0 54px" data-act="result:share" aria-label="공유">' + I('share', 17, 2) + '</button>' : '') +
        '</div>' +
        '<div style="margin-top:9px"><button class="btn" data-act="result:home">홈으로</button></div>' +
        '<div style="height:10px"></div>' +
      '</div>' +
      '</section>';
  }

  /* ---------- Q06 주제별 ---------- */
  function topics() {
    var sel = App.topic || '전체';
    var cats = sel === '전체' ? Store.CATS : [sel];
    var tabs = ['전체'].concat(Store.CATS).map(function (c) {
      return '<button class="tab' + (c === sel ? ' on' : '') + '" data-act="topic:tab" data-cat="' + E(c) + '">' + E(c) + '</button>';
    }).join('');

    var doneAll = Store.CATS.reduce(function (n, c) { return n + Store.topicDone(c); }, 0);
    var totalStages = Store.CATS.reduce(function (n, c) { return n + stageRows(c); }, 0);
    var doneSel = sel === '전체' ? doneAll : Store.topicDone(sel);
    var totalSel = sel === '전체' ? totalStages : stageRows(sel);
    var pctSel = totalSel ? Math.round(doneSel / totalSel * 100) : 0;

    var list = '';
    cats.forEach(function (cat) {
      if (sel === '전체') {
        list += '<div style="display:flex;align-items:center;gap:8px;padding:14px 4px 9px">' +
          '<span style="font-size:15px;font-weight:700;letter-spacing:-0.03em">' + E(cat) + '</span>' +
          '<span class="cap">' + Store.topicDone(cat) + '단계 통과 · 무한</span>' +
          '<button class="linkbtn" style="margin-left:auto" data-act="topic:tab" data-cat="' + E(cat) + '">모아 보기</button></div>';
      }
      for (var n = 1; n <= stageRows(cat); n++) {
        list += stageCard(cat, n);
      }
    });

    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">주제별</span>', right: Store.CATS.length + '개 주제 · 무한 단계' }) +
      '<div class="body" style="padding-top:4px">' +
        '<div class="tabs">' + tabs + '</div>' +
        '<div class="prog-card" style="margin-top:6px">' +
          '<div class="prog-line"><span class="t">' + totalSel + '개 중 ' + doneSel + '개 완료</span>' +
            '<span class="badge blue b">' + pctSel + '%</span></div>' +
          '<div class="bar thin" style="margin-top:10px"><i style="width:' + pctSel + '%"></i></div>' +
        '</div>' +
        '<div style="margin-top:12px">' + list + '</div>' +
        '<div class="cap" style="text-align:center;padding:6px 0 10px">10문제 중 7문제 이상 맞히면 다음 단계가 열려요 · 단계는 끝없이 이어집니다</div>' +
      '</div>' +
      dock('topics') +
      '</section>';
  }

  function stageCard(cat, n) {
    var st = Store.stageState(cat, n);
    var name = stageName(cat, n);
    var sub = st.unlocked
      ? ('10문제 · ' + (st.best === null ? '아직 안 풀었어요' : '최고 ' + st.best + '문제') + (n > STAGES_PER ? ' · 무한 변형' : ''))
      : '앞 단계를 먼저 통과하세요';
    var badge = '';
    if (!st.unlocked) badge = '<span class="badge" style="gap:3px">' + I('lock', 11, 2) + '잠김</span>';
    else if (st.done) badge = '<span class="badge green">' + st.best + ' / 10</span>';
    else if (st.best !== null) badge = '<span class="badge">' + st.best + ' / 10</span>';

    return '<button class="stage' + (st.unlocked ? '' : ' locked') + '" data-act="stage:play" data-cat="' + E(cat) + '" data-n="' + n + '">' +
      '<span class="code">' + (st.unlocked ? n : I('lock', 15, 2.2)) + '</span>' +
      '<span class="l"><span class="tt">' + E(name) + ' <span class="cap" style="font-weight:600">' + n + '단계</span></span><span class="ss">' + E(sub) + '</span></span>' +
      badge + '</button>';
  }

  /* ---------- Q07 오답노트 ---------- */
  function wrong() {
    var all = Store.wrongList();
    var filter = App.wrongFilter || '전체';
    var list = filter === '전체' ? all : all.filter(function (w) { return w.cat === filter; });

    var present = [];
    all.forEach(function (w) { if (present.indexOf(w.cat) < 0) present.push(w.cat); });
    var tabs = ['전체'].concat(present.length ? present : []).map(function (c) {
      return '<button class="tab' + (c === filter ? ' on' : '') + '" data-act="wrong:filter" data-cat="' + E(c) + '">' + E(c) + '</button>';
    }).join('');

    var cards = '';
    if (!list.length) {
      cards = '<div class="empty">' + '<span class="medal" style="width:62px;height:62px;margin:0 auto">' + I('note', 28, 1.8) + '</span>' +
        '<div class="t">' + (all.length ? '이 주제의 오답은 없어요' : '오답노트가 비어 있어요') + '</div>' +
        '<div class="s">문제를 틀리면 여기에 모여 다시 풀 수 있어요</div></div>';
    } else {
      list.forEach(function (w) {
        var q = Store.q(w.id);
        if (!q) return;
        var open = App.openWrong === w.id;
        cards += '<button class="wcard' + (open ? ' open' : '') + '" data-act="wrong:toggle" data-id="' + E(w.id) + '">' +
          '<span class="q">' + E(q.question) + '</span>' +
          '<span class="meta"><span class="ans">' + E(q.answer) + '</span>' +
          '<span class="dt">' + UI.date.shortDate(w.date) + '</span></span>' +
          '<span class="full">' + E(q.explanationFull) + '</span>' +
          '</button>';
      });
    }

    var cta = all.length
      ? '<div class="ctasticky"><button class="btn" data-act="wrong:retry">' + I('refresh', 16, 2) + ' 오답 ' + Math.min(10, all.length) + '문제 다시 풀기</button></div>'
      : '';

    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">오답노트</span>', right: all.length ? all.length + '문제' : '' }) +
      '<div class="body" style="padding-top:4px">' +
        (all.length ? '<div style="display:flex;align-items:center"><div class="tabs" style="flex:1">' + tabs + '</div>' +
          '<button class="linkbtn" style="color:var(--ink3)" data-act="wrong:clear">비우기</button></div>' : '') +
        '<div style="margin-top:8px">' + cards + '</div>' +
        cta +
      '</div>' +
      dock('wrong') +
      '</section>';
  }

  /* ---------- Q08 등급·기록 ---------- */
  function rank() {
    var totalC = Store.state.stats.c;
    var info = Store.rankInfo(totalC);
    var answered = Store.state.stats.a;
    var acc = Store.accuracy();

    var ladder = Store.RANKS.map(function (r, i) {
      var cls = i < info.idx ? 'pass' : (i === info.idx ? 'now' : '');
      var lead = i < Store.RANKS.length - 1 ? '<span class="lead"></span>' : '';
      return '<div class="st ' + cls + '"><span class="dot"></span><span>' + r.name + '</span>' +
        '<span style="margin-left:auto;font-variant-numeric:tabular-nums">' + r.min + '+</span></div>' + lead;
    }).join('');

    /* 최근 7일 출석 */
    var week = '';
    var t = UI.date.today();
    for (var i = 6; i >= 0; i--) {
      var k = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(t), -i));
      var on = !!Store.attendance()[k];
      week += '<div class="d' + (on ? ' on' : '') + (i === 0 ? ' today' : '') + '">' +
        '<div class="b">' + (on ? I('check', 14, 2.8) : '') + '</div>' +
        '<div class="lb">' + (i === 0 ? '오늘' : UI.date.weekday(k)) + '</div></div>';
    }

    var cats = Store.CATS.map(function (c) {
      var s = Store.catStats(c);
      var p = s.a ? Math.round(s.c / s.a * 100) : 0;
      var low = s.a < 5;
      return '<div class="r"><span class="n">' + E(c) + '</span><span class="b"><i style="width:' + (low ? 0 : p) + '%"></i></span>' +
        '<span class="p">' + (low ? '—' : p + '%') + '</span></div>';
    }).join('');

    var stat2 = answered
      ? '<div class="stat2" style="margin-top:10px">' +
        '<div class="c"><div class="k">총 푼 문제</div><div class="v">' + answered + '</div></div>' +
        '<div class="c"><div class="k">정답률</div><div class="v">' + acc + '%</div></div></div>' : '';

    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">등급·기록</span>', right: (new Date().getMonth() + 1) + '월 기록' }) +
      '<div class="body" style="padding-top:4px">' +
        '<div class="card">' +
          '<div style="display:flex;align-items:center;gap:14px">' +
            '<span class="medal" style="width:62px;height:62px;font-size:24px">' + info.rank.mono + '</span>' +
            '<div style="flex:1;min-width:0">' +
              '<div style="font-size:17px;font-weight:800;letter-spacing:-0.035em">' + info.rank.name + '</div>' +
              '<div class="cap" style="margin-top:3px">누적 정답 ' + totalC + '문제' + (answered ? ' · 정답률 ' + acc + '%' : '') + '</div>' +
            '</div>' +
          '</div>' +
          '<div style="display:flex;align-items:baseline;margin-top:14px">' +
            '<span class="cap">' + (info.next ? '다음 등급까지 ' + info.need + '문제' : '최고 등급이에요') + '</span>' +
            '<span style="margin-left:auto;font-size:12px;font-weight:600;color:var(--ink4)">' + totalC + (info.next ? ' / ' + info.next.min : '') + '</span></div>' +
          '<div class="bar" style="margin-top:8px"><i style="width:' + info.pct + '%"></i></div>' +
          '<div class="ladder" style="margin-top:16px">' + ladder + '</div>' +
        '</div>' +

        '<div class="grp">최근 7일 출석</div>' +
        '<div class="card tight"><div class="week">' + week + '</div></div>' +
        stat2 +

        '<div class="grp">주제별 정답률</div>' +
        '<div class="card tight"><div class="catbar">' + cats + '</div></div>' +
        '<div class="cap" style="padding:12px 4px 4px">기록은 이 기기에만 저장돼요 · 기기를 바꾸거나 앱을 지우면 초기화됩니다</div>' +
        '<div style="height:6px"></div>' +
      '</div>' +
      dock('rank') +
      '</section>';
  }

  /* ---------- Q09 설정 ---------- */
  function settings() {
    var st = Store.state.settings;
    var vib = !!(navigator.vibrate || (window.AndroidBridge && window.AndroidBridge.vibrate));
    var meta = Store.bankMeta();
    var F = (window.Remote && Remote.state) ? Remote.state.flags : { directInput: true, bigText: true, infiniteVariation: true };

    var toggle = function (on) {
      return '<span class="tg' + (on ? ' on' : '') + '" role="switch" aria-checked="' + (on ? 'true' : 'false') + '"><i></i></span>';
    };
    var srow = function (act, title, sub, right) {
      return '<button class="srow" data-act="' + act + '"><span class="l"><span class="t">' + E(title) + '</span>' +
        (sub ? '<span class="s">' + E(sub) + '</span>' : '') + '</span>' + (right || '') + '</button>';
    };

    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">설정</span>' }) +
      '<div class="body" style="padding-top:2px">' +
        '<div class="grp">재생</div>' +
        '<div class="list">' +
          srow('set:sound', '소리', '정답·오답 효과음', toggle(st.sound)) +
          srow('set:vibrate', '진동', vib ? '정답일 때 짧게' : '이 기기는 진동을 지원하지 않아요', toggle(st.vibrate)) +
          srow('set:timer', '타이머', st.timer ? '문제당 25초 · 남은 시간만큼 보너스' : '문제당 25초', toggle(st.timer)) +
        '</div>' +

        '<div class="grp">알림</div>' +
        '<div class="list">' +
          '<button class="srow" data-act="set:notify"><span class="l"><span class="t">알림 받기</span>' +
            '<span class="s">' + (st.notify ? '오늘의 10문제·공지 푸시를 받아요' : '꺼 두면 푸시가 오지 않아요') + '</span></span>' +
            toggle(st.notify) + '</button>' +
        '</div>' +

        '<div class="grp">표시</div>' +
        '<div class="list">' +
          (F.bigText === false ? '' : srow('set:big', '큰 글씨', '글자와 칸을 1.12배로', toggle(st.big))) +
          (F.directInput === false ? '' :
          '<div class="srow"><span class="l"><span class="t">입력 방식</span><span class="s">다음 문제부터 적용돼요</span></span>' +
            '<span class="segmented">' +
              '<button class="' + (st.input === 'chips' ? 'on' : '') + '" data-act="set:input" data-v="chips">음절 칩</button>' +
              '<button class="' + (st.input === 'keyboard' ? 'on' : '') + '" data-act="set:input" data-v="keyboard">직접 입력</button>' +
            '</span></div>') +
          (F.infiniteVariation === false ? '' :
            srow('set:variant', '무한 변형', st.variant === false ? '꺼짐 · 같은 유형으로 반복 출제' : '푼 문항을 반대 유형으로 다시 출제', toggle(st.variant !== false))) +
        '</div>' +

        '<div class="grp">앱 정보</div>' +
        '<div class="list">' +
          srow('open:privacy', '개인정보처리방침', '앱 전용 방침 · 외부 브라우저로 열기', I('chev', 14, 2.2)) +
          srow('open:report', '문제 오류 신고', 'jclabkorea@gmail.com', I('mail', 18, 1.8)) +
          srow('about:version', '버전', '문제은행 ' + meta.count + '문항 · ' + meta.updatedAt, '<span class="v">v' + APP_VERSION + '</span>') +
          srow('about:removeads', '광고 제거', '다음 버전에서 열려요', '<span class="badge">준비 중</span>') +
        '</div>' +

        '<div class="grp">기타</div>' +
        '<div class="list">' +
          '<button class="srow danger" data-act="data:reset"><span class="l"><span class="t">데이터 초기화</span>' +
            '<span class="s">오답노트·점수·등급·출석을 모두 지워요</span></span>' + I('trash', 18, 1.8) + '</button>' +
        '</div>' +
        '<div class="cap" style="text-align:center;padding:16px 0 8px">초성상식 v' + APP_VERSION + ' · JC Lab</div>' +
      '</div>' +
      '</section>';
  }

  /* ---------- Q10 지난 문제 시트 ---------- */
  function archiveSheet() {
    var t = UI.date.today();
    var base = App.archiveMonth ? UI.date.parseKey(App.archiveMonth) : UI.date.parseKey(t);
    var y = base.getFullYear(), m = base.getMonth();
    var first = new Date(y, m, 1);
    var daysInMonth = new Date(y, m + 1, 0).getDate();
    var lead = first.getDay();

    var cells = '';
    for (var i = 0; i < lead; i++) cells += '<div class="cd blank"></div>';
    for (var d = 1; d <= daysInMonth; d++) {
      var k = y + '-' + UI.date.pad(m + 1) + '-' + UI.date.pad(d);
      var back = UI.date.daysBetween(k, t);
      var future = back < 0;
      var isToday = k === t;
      var done = !!(Store.day(k) && Store.day(k).done);
      var free = back >= 1 && back <= 3;
      var openable = back >= 1 && back <= 14 && k >= Store.firstDay();
      var opened = Store.isOpened(k);
      var cls = 'cd';
      if (future) cls += ' future';
      else if (isToday) cls += ' today';
      else if (back > 14) cls += ' past';
      else if (free) cls += ' free';
      if (App.archiveSel === k) cls += ' sel';
      var dot = done ? '<i></i>' : (openable && !opened && !free ? '<i style="background:#E1E5EA"></i>' : (opened ? '<i></i>' : ''));
      cells += '<button class="' + cls + '" data-act="archive:pick" data-date="' + k + '"' + (openable && !done ? '' : ' disabled') + '>' +
        '<b>' + d + '</b>' + dot + '</button>';
    }

    var sel = App.archiveSel || '';
    var selCard = '';
    if (sel) {
      var sday = Store.day(sel);
      var sopen = Store.isOpened(sel) || (sday && sday.done);
      selCard = '<div class="card tight" style="margin-top:12px;background:var(--soft);box-shadow:none">' +
        '<div style="display:flex;align-items:center"><span style="font-size:14px;font-weight:700">' + UI.date.labelDate(sel) + '</span>' +
        '<span class="badge ' + (sopen ? 'blue' : 'amber') + '" style="margin-left:auto">' + (sopen ? '열림' : '광고 1회') + '</span></div>' +
        '<div class="cap" style="margin-top:5px">' + (sopen ? '이 날의 10문제를 바로 풀 수 있어요' : '보상형 광고를 보면 이 날의 10문제가 열려요') + '</div>' +
        '</div>';
    }

    var btn = '';
    if (sel) {
      var d2 = UI.date.daysBetween(sel, t);
      var opened2 = Store.isOpened(sel) || (Store.day(sel) && Store.day(sel).done);
      if (opened2) btn = '<button class="btn" data-act="archive:play">이 날 문제 풀기</button>';
      else if (d2 >= 1 && d2 <= 3) btn = '<button class="btn" data-act="archive:play">무료로 열고 풀기</button>';
      else btn = '<button class="btn" data-act="archive:ad">광고 보고 열기</button>';
    }

    return '<div class="sh-t">지난 문제</div>' +
      '<div class="sh-s">최근 3일은 무료, 4~14일 전은 광고 1회로 열 수 있어요. 15일이 지난 문제는 제공하지 않아요.</div>' +
      '<div style="display:flex;align-items:center;justify-content:space-between;margin-top:14px">' +
        '<button class="iconbtn plain" data-act="archive:month" data-d="-1" aria-label="이전 달" style="transform:rotate(180deg)">' + I('chev', 16, 2.4) + '</button>' +
        '<div style="font-size:14px;font-weight:700">' + y + '년 ' + (m + 1) + '월</div>' +
        '<button class="iconbtn plain" data-act="archive:month" data-d="1" aria-label="다음 달">' + I('chev', 16, 2.4) + '</button>' +
      '</div>' +
      '<div class="cal-h"><span class="sun">일</span><span>월</span><span>화</span><span>수</span><span>목</span><span>금</span><span>토</span></div>' +
      '<div class="cal-g">' + cells + '</div>' +
      selCard +
      (btn ? '<div style="margin-top:14px">' + btn + '</div>' : '') +
      '<div class="cap" style="text-align:center;margin-top:10px">지난 문제를 풀어도 연속 출석은 늘지 않아요</div>';
  }

  /* ---------- 점검 모드 ---------- */
  function maintenance() {
    var msg = (window.Remote && Remote.maintenanceMessage) ? Remote.maintenanceMessage() : '지금은 서버 점검 중이에요.';
    var until = (window.Remote && Remote.maintenanceUntil) ? Remote.maintenanceUntil() : '';
    var untilTxt = '';
    if (until) {
      var d = new Date(until);
      if (!isNaN(d.getTime())) {
        untilTxt = '<div class="cap" style="margin-top:10px">' + (d.getMonth() + 1) + '월 ' + d.getDate() + '일 ' +
          UI.date.pad(d.getHours()) + ':' + UI.date.pad(d.getMinutes()) + ' 까지</div>';
      }
    }
    return '<section class="scr on splash" style="padding-bottom:0">' +
      '<div style="text-align:center;max-width:300px">' +
        '<div class="logo" style="background:#8B95A1"><span class="lt">ㅊ</span><span class="lt">ㅅ</span></div>' +
        '<div class="nm" style="font-size:23px">점검 중이에요</div>' +
        '<div class="sb" style="font-size:13.5px;line-height:1.65;margin-top:12px;color:var(--ink2)">' + E(msg).replace(/\n/g, '<br>') + '</div>' +
        untilTxt +
        '<div style="margin-top:26px"><button class="btn flat sm" data-act="mt:retry">다시 시도</button></div>' +
        '<div class="cap" style="margin-top:12px">문의 jclabkorea@gmail.com</div>' +
      '</div>' +
      '<div class="ver">v' + APP_VERSION + ' · JC Lab</div>' +
      '</section>';
  }

  /* ---------- 업데이트 안내 ---------- */
  function updateSheet(status) {
    var v = (window.Remote && Remote.state) ? Remote.state.version : { latest: '', min: '' };
    var force = status === 'force';
    var ver = force ? v.min : v.latest;
    return '<div class="sh-t">' + (force ? '업데이트가 필요해요' : '새 버전이 나왔어요') + '</div>' +
      '<div class="sh-s" style="margin-top:8px">' +
        (force ? '지금 버전으로는 더 이상 플레이할 수 없어요. 아래 버튼으로 업데이트해 주세요.'
               : 'v' + E(String(ver || '')) + '에서 더 편해졌어요. 지금 업데이트하면 바로 적용됩니다.') +
      '</div>' +
      '<div style="display:flex;align-items:center;gap:10px;margin-top:16px;padding:14px 16px;background:var(--soft);border-radius:16px">' +
        '<span class="medal" style="width:40px;height:40px;flex:0 0 40px;font-size:15px">ㅊ</span>' +
        '<div style="min-width:0"><div style="font-size:14px;font-weight:700">초성상식 v' + E(String(ver || '')) + '</div>' +
        '<div class="cap" style="margin-top:2px">토스 블루 디자인 · 버그 수정</div></div>' +
      '</div>' +
      (force ? '' : '<div class="btnrow" style="margin-top:16px"><button class="btn flat" data-act="upd:later">나중에</button>' +
        '<button class="btn" data-act="upd:go">업데이트</button></div>') +
      (force ? '<div style="margin-top:16px"><button class="btn" data-act="upd:go">업데이트하기</button></div>' : '');
  }

  return {
    splash: splash, home: home, quiz: quiz, result: result, topics: topics,
    wrong: wrong, rank: rank, settings: settings, maintenance: maintenance, updateSheet: updateSheet,
    gradeSheet: gradeSheet, archiveSheet: archiveSheet, gradedBar: gradedBar,
    STAGE_NAMES: STAGE_NAMES, stageName: stageName, progressLine: progressLine, APP_VERSION: APP_VERSION
  };
})();
