/* ============================================================
   screens.js — 화면 렌더러 (Q01~Q10) · v1.4.0 "담백한 파스텔"
   크림 바탕 · 흰 카드 · 1.5~2px 선 · 민트(정답) / 살구(CTA)
   각 화면은 HTML 문자열을 돌려준다. 이벤트는 app.js가 data-act로 위임받는다.
   ============================================================ */
var Screens = (function () {
  'use strict';
  var I = UI.icon, E = UI.esc;
  /* 웹 표시 버전 — 앱 versionName과 별도로 관리한다 */
  var APP_VERSION = '1.8.7';

  /* v1.6.2 #6837 — 정답 글자 수에 따른 초성 타일·정답 칸 축소 클래스.
     6글자부터 한 단계씩 작아지고, 12글자 이상은 len12 를 쓴다(4글자 이하는 기본값). */
  function lenCls(n) {
    n = n || 0;
    return n >= 12 ? ' len12' : (n >= 5 ? ' len' + n : '');
  }

  /* ---------- v1.7.0 캐릭터 레벨 표시 (성급 없음 — Lv.1~100) ---------- */
  function levelBar(c, cls) {
    if (!c) return '';
    var pct = Math.round(c.lv / c.cap * 100);
    return '<span class="lvb' + (cls ? ' ' + cls : '') + '" role="img" aria-label="Lv.' + c.lv + ' / ' + c.cap + '">' +
      '<i style="width:' + pct + '%"></i></span>';
  }
  /** 장착 캐릭터의 레벨 한 줄 */
  function charLine(id) {
    var c = Store.charState(id || Store.mascotId());
    if (!c) return '';
    return 'Lv.' + c.lv + ' / ' + c.cap;
  }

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
      pct: p.pct, solved: p.solved, total: p.total, fresh: p.fresh
    };
  }

  /* ---------- 공용 조각 ---------- */
  function nav(opts) {
    opts = opts || {};
    var left = opts.back === false ? '<span class="navsp"></span>' :
      '<button class="iconbtn plain" data-act="' + (opts.backAct || 'back') + '" aria-label="뒤로">' + I('back', 20, 2.2) + '</button>';
    var mid = opts.center ? '<div class="cnt">' + opts.center + '</div>' : '<div class="ttl">' + E(opts.title || '') + '</div>';
    var right = '';
    if (opts.right) right = '<div class="rt' + (opts.rightAct ? ' act' : '') + '"' + (opts.rightAct ? ' data-act="' + opts.rightAct + '"' : '') + '>' + opts.right + '</div>';
    return '<div class="nav">' + left + mid + right + '</div>';
  }
  function adslot() {
    return '<div class="adslot"><span class="adt">AD</span><span class="adx">제이씨랩 맞춤 배너</span></div>';
  }
  function badge(text, tone) {
    return '<span class="badge' + (tone ? ' ' + tone : '') + '">' + text + '</span>';
  }
  function choseongOf(text) {
    if (window.QUIZ_VARIANTS && QUIZ_VARIANTS.choseongOf) return QUIZ_VARIANTS.choseongOf(text);
    return '';
  }
  function choseongAt(word, i) {
    var CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
    var code = String(word).charCodeAt(i);
    if (code < 0xAC00 || code > 0xD7A3) return '';
    return CHO[Math.floor((code - 0xAC00) / 588)];
  }

  /* ---------- Q01 스플래시 ---------- */
  function splash() {
    return '<section class="scr on splash">' +
      '<div style="text-align:center">' +
        '<div class="hero-pet" aria-hidden="true">' + pet(Store.heroId(), 116, 'hero') + '</div>' +
        '<div class="logo" aria-hidden="true"><span class="lt">ㅊ</span><span class="lt">ㅅ</span></div>' +
        '<div class="nm">초성상식</div>' +
        '<div class="sb">초성으로 푸는 오늘의 상식</div>' +
      '</div>' +
      '<div class="ld"><div class="bar thin"><i style="width:0;transition:none"></i></div><div class="lb">문제를 불러오는 중</div></div>' +
      '<div class="ver">v' + APP_VERSION + ' · JC Lab</div>' +
      '</section>';
  }

  /* ---------- Q02 홈 (v1.5.3 무스크롤 로비) ---------- */
  /* 위에서부터: 상단 HUD(캐릭터 액자·Lv·XP·연속 불꽃·코인 주머니·설정) →
     일러스트 스테이지 맵 + 캐릭터 탑승 → 보물상자 4칸 → 게임 시작 PLAY(→ 게임 모드 선택)
     → 3칸 줄(오늘 결과 · 전체 랭킹 · 지난 문제).
     v1.7.7 #8433 — 맨 아래 3칸 타일(단어 도감·오답노트·내 등급)을 없애고 왼쪽 퀵메뉴 8종으로 옮겼다
     (편지함 · 가방 · 출석보상 · 오답노트 · 단어 도감 · 내 등급 · 상점 · 캐릭터). 빠진 타일 자리만큼
     지도를 키워 보물상자·게임 시작·3칸 줄을 아래로 내린다.
     v1.5.3(박종철 님 #5456) — 주제 칩 줄 · 1:1 VS 배너 · 지난 문제 줄을 걷어내고,
     어떤 기기 높이(412×800 · 360×680)에서도 홈에 세로 스크롤이 생기지 않게 압축했다.
     주제별·온라인·AI·친구는 '게임 시작'을 누르면 열리는 게임 모드 선택 화면으로 옮겼다.
     v1.6.4 #7086 — '오늘 결과 보기'는 따로 긴 줄로 두지 않고 3칸 줄 첫 칸으로 옮겼고
     (1:1 대결 패스 칸은 없앤다 — 대결 패스는 퀴즈패스 화면에서 연다),
     그만큼을 제일 아래 여백으로 두어 하단 배너에 버튼이 붙지 않게 했다(CSS .gscroll padding). */
  function home() {
    var t = UI.date.today();
    var day = Store.day(t);
    var rsum = Store.resultSummary ? Store.resultSummary() : { label: '' };
    var answered = day ? Math.min(day.results.length, 12) : 0;
    var done = !!(day && day.done);
    var streak = Store.streak();
    var lv = Store.levelInfo();
    var att = Store.attendanceState();
    var cs = Store.chests();
    var lc = Store.letterCounts();
    var cat = Store.CATS.indexOf(App.homeCat) >= 0 ? App.homeCat : Store.CATS[0];

    var chests = cs.slots.map(function (c) { return ChestUI.slotHTML(c); }).join('');

    /* v1.7.7 #8398·#8433 — 아래 타일 3칸을 없애고 왼쪽 퀵메뉴를 8종으로 합쳤다.
       v1.7.8 #8595 — 상단 HUD 의 출석(불꽃 N일) 아이콘을 빼고 그 자리에 '상점' 버튼을 옮겼다.
       왼쪽 퀵메뉴는 상점을 빼고 7종(편지함·가방·출석보상·오답노트·단어 도감·내 등급·캐릭터)으로 줄인다.
       v1.5.6 #6249 — 왼쪽 위 퀵메뉴를 세로 한 줄로 편다.
       v1.6.0 #6667 — 담백한 크림 카드 + 얇은 테두리 + 짙은 브라운 아이콘·글씨.
       v1.6.1 #6706 — 48×45 · 라벨 12px(CSS). v1.7.7 #8451 — 크기(48×45)·글씨(12px)는 그대로 유지. */
    var wrongN = Store.wrongList().length;
    var wordN = Store.learnedCount();
    var rankName = Store.rankOf(Store.state.stats.c).name;
    var quick = [
      { act: 'nav:mailbox', lbl: '편지함', ic: I('mail', 17, 2), badge: lc.unread ? String(lc.unread) : '' },
      { act: 'nav:bag', lbl: '가방', ic: I('bag', 17, 2), badge: Store.bagCount() ? String(Store.bagCount()) : '' },
      { act: 'att:open', lbl: '출석보상', ic: I('cal', 17, 2), badge: att.claimed ? '' : '1', hot: !att.claimed },
      { act: 'nav:wrong', lbl: '오답노트', ic: I('pencil', 17, 2), badge: String(wrongN) },
      { act: 'nav:wordbook', lbl: '단어 도감', ic: I('note', 17, 2), badge: String(wordN) },
      { act: 'nav:rank', lbl: '내 등급', ic: I('medal', 17, 2), badge: rankName },
      { act: 'nav:dex', lbl: '캐릭터', ic: I('grid', 17, 2), badge: '' }
    ].map(function (q) {
      var bcls = 'gqbadge' + (q.hot ? ' hot' : '');
      return '<button class="gqbtn" data-act="' + q.act + '" aria-label="' + E(q.lbl + (q.hot ? (' · 받을 보상 ' + q.badge + '개') : (q.badge !== '' && q.badge !== '0' ? (' · ' + q.badge) : ''))) + '">' +
        '<span class="gqic">' + q.ic + '</span>' +
        '<span class="gqlbl">' + q.lbl + '</span>' +
        (q.badge !== '' ? '<b class="' + bcls + '">' + E(q.badge) + '</b>' : '') +
        '</button>';
    }).join('');

    return '<section class="scr on gscr">' +
      '<div class="gscroll">' +
        stageBg() +

        '<header class="ghud">' +
          '<button class="gportrait" data-act="nav:profile" aria-label="프로필">' +
            '<span class="gframe">' + pet(Store.mascotId(), 44, 'pet g-hudpet') + '</span>' +
            '<span class="glvl">Lv.<b>' + lv.level + '</b></span>' +
          '</button>' +
          '<div class="gxpwrap">' +
            '<div class="gxpbar"><i style="width:' + lv.pct + '%"></i><span class="gxpstar">✦</span></div>' +
            '<span class="gxptxt">' + lv.cur + ' / ' + lv.need + ' XP</span>' +
          '</div>' +
          /* v1.7.8 #8595 — 상단 출석(불꽃 N일) 삭제, 그 자리에 상점 버튼(코인 칩 바로 옆) */
          '<button class="gshop" data-act="shop:open" aria-label="상점">' +
            '<span class="gshopic">' + I('coin', 17, 2) + '</span>' +
            '<b>상점</b></button>' +
          '<button class="gpurse" data-act="shop:open" aria-label="코인 상점">' +
            '<span class="gbag">' + coinBag() + '</span>' +
            '<b>' + Store.coins().toLocaleString('ko-KR') + '</b></button>' +
          '<button class="ggear" data-act="nav:settings" aria-label="설정">' + I('sliders', 17, 1.9) + '</button>' +
        '</header>' +

        homeMap(cat, done, quick) +

        '<section class="gchestzone">' +
          '<div class="gchesthead">' +
            '<span class="gpips">' + cs.slots.map(function (c) {
              return '<i class="' + (c.status === 'empty' ? '' : (c.status === 'ready' || c.status === 'opened' ? 'on hot' : 'on')) + '"></i>';
            }).join('') + '</span>' +
            '<span class="gchestcount' + (cs.ready ? ' hot' : '') + '">' + cs.filled + ' / ' + cs.total + '</span>' +
          '</div>' +
          '<div class="gchestrow">' + chests + '</div>' +
          '<div class="gchestnote">' + (cs.filled === 0 ? '판을 끝내면 상자가 생겨요'
            : (cs.ready ? '열 준비가 된 상자가 있어요! 상자를 눌러 주세요'
              : '상자를 누르면 열리는 타이머가 시작돼요')) +
            (Store.chestAutoActive && Store.chestAutoActive() ? ' · 자동 열기 ' + Store.chestAutoDaysLeft() + '일' : '') + '</div>' +
        '</section>' +

        '<section class="gplayzone">' +
          '<div class="gdailybar">' +
            '<span class="gdbsub">오늘의 12문제 · 약 3분</span>' +
            '<span class="gdbprog"><i style="width:' + Math.round(answered / 12 * 100) + '%"></i><b>' + answered + '<span> / 12</span></b></span>' +
          '</div>' +
          '<button class="gplay" data-act="nav:modes">' +
            '<span class="gpico">' + I('arrow', 17, 2.6) + '</span>' +
            '<span class="gptxt">게임 시작</span>' +
            '<span class="gpplay">5가지 모드</span>' +
            '<span class="gparrow">' + I('chev', 18, 2.8) + '</span>' +
          '</button>' +

          /* v1.6.4 #7086 — 따로 있던 가로 긴 '오늘 결과 보기' 줄을 없애고, 그 자리는 제일 아래 여백으로 돌린다.
             3칸 줄의 첫 칸은 1:1 대결 패스 대신 결과 칸이 들어간다(박종철 님 요청).
             v1.8.7 — '오늘 결과' → '지난 결과'. 오늘만이 아니라 어제·그저께 등 날짜별 기록을 연다. */
          '<div class="gduo">' +
            '<button class="gresrow" data-act="results:sheet" aria-label="지난 결과 열기 · ' + E(rsum.label) + '">' +
              '<span class="gdual"><b>지난 결과</b><em>' + E(rsum.label) + '</em></span>' +
              '<span class="gprbar' + (done ? ' mint' : '') + '"><i style="width:' +
                Math.round((done ? ((day ? day.correct : 0) / 12) : (answered / 12)) * 100) + '%"></i></span>' +
            '</button>' +
            '<button class="grankrow" data-act="nav:leaderboard">' +
              '<span class="gdual"><b>전체 랭킹</b><em>' + (Leaderboard.myRankText()) + '</em></span>' +
              '<span class="gprbar mint"><i style="width:' + Leaderboard.myRankPct() + '%"></i></span>' +
            '</button>' +
            '<button class="gpastrow" data-act="archive:sheet">' +
              '<span class="gdual"><b>지난 문제</b><em>풀었던 단계 다시 풀기</em></span>' +
              '<span class="gprbar idle" aria-hidden="true"></span>' +
            '</button>' +
          '</div>' +
        '</section>' +
      '</div>' +
      '</section>';
  }

  /* 홈 배경 — 한 장의 그림(언덕·구름·반짝이) */
  function stageBg() {
    return '<div class="gstagebg" aria-hidden="true">' +
      '<svg viewBox="0 0 412 620" preserveAspectRatio="xMidYMin slice">' +
        '<defs>' +
          '<linearGradient id="gSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFCF6"/><stop offset=".42" stop-color="#FDF6EA"/><stop offset="1" stop-color="#FAEEDA"/></linearGradient>' +
          '<radialGradient id="gSun" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#FFE9B8" stop-opacity=".95"/><stop offset=".5" stop-color="#FFE7B0" stop-opacity=".4"/><stop offset="1" stop-color="#FFE7B0" stop-opacity="0"/></radialGradient>' +
          '<linearGradient id="gHillFar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#EEF6F0"/><stop offset="1" stop-color="#E1EFE5"/></linearGradient>' +
          '<linearGradient id="gHillNear" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#DAEBE0"/><stop offset=".55" stop-color="#CFE3DA"/><stop offset="1" stop-color="#C9E0D4"/></linearGradient>' +
          '<linearGradient id="gFade" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#C9E0D4" stop-opacity="0"/><stop offset="1" stop-color="#FCF6EC" stop-opacity="1"/></linearGradient>' +
        '</defs>' +
        '<rect width="412" height="620" fill="url(#gSky)"/>' +
        '<circle cx="330" cy="140" r="126" fill="url(#gSun)"/>' +
        '<g class="gcloud c1" fill="#FFFFFF" opacity=".92"><ellipse cx="64" cy="120" rx="30" ry="16"/><ellipse cx="40" cy="126" rx="17" ry="10"/><ellipse cx="90" cy="127" rx="17" ry="9"/></g>' +
        '<g class="gcloud c2" fill="#FFFFFF" opacity=".78"><ellipse cx="250" cy="70" rx="24" ry="12"/><ellipse cx="230" cy="75" rx="13" ry="8"/><ellipse cx="270" cy="76" rx="14" ry="8"/></g>' +
        '<path d="M0 286 C 54 262 110 254 176 258 C 250 263 320 236 412 210 L412 620 L0 620 Z" fill="url(#gHillFar)"/>' +
        '<path d="M0 620 L0 278 C 60 274 116 268 176 258 C 244 247 318 228 412 206 L412 620 Z" fill="url(#gHillNear)"/>' +
        '<path d="M0 278 C 60 274 116 268 176 258 C 244 247 318 228 412 206" fill="none" stroke="#A9CFC0" stroke-width="3" stroke-linecap="round" opacity=".85"/>' +
        '<g fill="none" stroke="#BEDDCF" stroke-width="2.2" stroke-linecap="round" opacity=".7">' +
          '<path d="M40 320 q40 -8 84 -5"/><path d="M250 300 q44 -10 92 -16"/><path d="M120 420 q60 -12 128 -6"/><path d="M300 388 q50 -8 96 -4"/></g>' +
        '<g class="gtw" fill="#F3D089"><path class="t1" d="M38 196 l3.2 7.6 7.6 3.2 -7.6 3.2 -3.2 7.6 -3.2 -7.6 -7.6 -3.2 7.6 -3.2z"/>' +
          '<path class="t2" d="M228 126 l2.6 6.2 6.2 2.6 -6.2 2.6 -2.6 6.2 -2.6 -6.2 -6.2 -2.6 6.2 -2.6z"/>' +
          '<path class="t3" d="M330 236 l3 7 7 3 -7 3 -3 7 -3 -7 -7 -3 7 -3z"/></g>' +
        '<rect y="500" width="412" height="120" fill="url(#gFade)"/>' +
      '</svg></div>';
  }

  function coinBag() {
    return '<svg viewBox="0 0 46 36" width="40" height="31" aria-hidden="true">' +
      '<ellipse cx="23" cy="33" rx="15" ry="2.6" fill="#B4883C" opacity=".3"/>' +
      '<circle cx="36" cy="9" r="6.4" fill="#F2CE7A" stroke="#C08E3A" stroke-width="1.8"/>' +
      '<circle cx="36" cy="9" r="2.5" fill="#FBEFC0"/>' +
      '<path d="M12.5 11h19c4.4 0 7 3.4 7 8.4C38.5 27 32 31.4 22 31.4S5.5 27 5.5 19.4C5.5 14.4 8.1 11 12.5 11z" fill="#EBCB86" stroke="#B4883C" stroke-width="2.4" stroke-linejoin="round"/>' +
      '<path d="M12.5 12.6c3.2 2.6 16.8 2.6 20 0" fill="none" stroke="#FBF0DA" stroke-width="2.8" stroke-linecap="round" opacity=".95"/>' +
      '<path d="M14.5 11c1.6-3 4.4-4.6 7.5-4.6S28 8 29.5 11" fill="none" stroke="#B4883C" stroke-width="2.6" stroke-linecap="round"/>' +
      '<circle cx="22" cy="20" r="5" fill="#FBF0DA" stroke="#B4883C" stroke-width="2.2"/><circle cx="22" cy="20" r="1.8" fill="#D9A64F"/></svg>';
  }

  /* 스테이지 맵 — 길 위의 단계 노드 + 그 위에 탑승한 캐릭터 */
  function homeMap(cat, dayDone, quick) {
    /* v1.6.2 #6908 — 지도 노드는 주제 단계가 아니라 '단계별 게임' 진행도를 따른다.
       노드를 ①단계별 게임으로 다 고쳐 둔 뒤(1.5.6)에도 frontier(역사)를 보고 있어
       1레벨을 다 맞혀도 '지금 여기'가 1에 머물렀다. */
    var frontier = Store.dailyStageLevel();
    var clearedLv = Store.dailyStageCleared();
    /* v1.5.9 #6627 — 왼쪽 1열 퀵메뉴(오른쪽 끝 60px)가 지나간 단계 노드(POS[0])와 겹치지 않게
       그 노드를 20% → 27% 로 살짝 안쪽으로 옮긴다(v1.6.1 #6706 48px 폭에서 360px 폭도 76px 이격). */
    var POS = [{ l: 27, t: 86 }, { l: 47, t: 66 }, { l: 74, t: 44 }];
    /* v1.7.3 #7964 — 지도는 1단계~현재 도전 단계+1까지 있고, 좌우 드래그로 창을 밀어 과거 단계를 본다.
       기본은 현재 단계가 가운데(예: 2·3·4). v1.7.8 #8567 — 오른쪽으로 끌면 과거 쪽, 1단계까지 지도 가운데(POS[1])로
       올 수 있게 maxOff를 frontier-1까지 허용한다. n<1 노드는 아래에서 건너뛰어 빈 원이 생기지 않는다. */
    var off = Math.max(0, Math.floor(Number(App.mapOffset) || 0));
    var maxOff = Math.max(0, frontier - 1);
    if (off > maxOff) off = maxOff;
    var plan = [{ n: frontier - 1 - off, p: POS[0] }, { n: frontier - off, p: POS[1] }, { n: frontier + 1 - off, p: POS[2] }];
    var nodes = '';
    var heroPos = POS[1];
    plan.forEach(function (it) {
      var n = it.n, p = it.p;
      if (n < 1 || n > frontier + 1) return;
      var isNow = n === frontier;
      var isDone = n <= clearedLv;
      if (isNow) heroPos = p;
      var cls = isNow ? 'now' : (isDone ? 'done' : 'ahead');
      var stars = '';
      if (isDone) {
        var bestN = Store.dailyStageBest ? Store.dailyStageBest(n) : 0;
        /* v1.7.0 #7459 — 별은 12문제 만점 3 · 11문제 2 · 10문제 1 · 9문제 이하 0(미통과) */
        var cnt = Store.stageStars ? Store.stageStars(bestN, 12) : (bestN >= 12 ? 3 : (bestN >= 11 ? 2 : (bestN >= Store.STAGE_PASS ? 1 : 0)));
        if (cnt > 0) stars = '<span class="gstars">' + new Array(cnt + 1).join('<b></b>') + '</span>';
      }
      /* v1.5.6 #6262 — 홈 지도 노드를 누르면 특정 주제(역사 등) 단계가 아니라
         그 레벨의 '단계별 게임'(12개 주제 골고루 12문제)이 바로 시작된다.
         잠금 아이콘은 걷어낸다 — 어떤 노드를 눌러도 단계별 게임이 열리므로 잠긴 노드가 없다. */
      nodes += '<button class="gnode ' + cls + '" style="left:' + p.l + '%;top:' + p.t + '%" ' +
        'data-act="daily:start" data-n="' + n + '" aria-label="' + E('단계별 게임 시작 · ' + n + '단계') + '">' +
        (isNow ? '<span class="ghere">지금 여기</span>' : '') +
        '<span class="gnum">' + n + '</span>' + stars +
        '</button>';
    });

    var trophyN = Store.trophyCount ? Store.trophyCount() : 0;
    var pst = Store.passState ? Store.passState() : { pts: 0, level: 1 };
    var passPts = pst.pts;
    var pvpSt = Store.pvpPassState ? Store.pvpPassState() : { tier: 1, pts: 0 };
    var pvpClaim = Store.pvpPassClaimable ? Store.pvpPassClaimable() : 0;
    var passClaim = Store.passClaimable ? Store.passClaimable() : 0;
    /* v1.7.5 #8181 — 트로피·패스 P 칩을 누를 수 있는 버튼으로 키운다(40px 터치 높이).
       v1.7.7 #8362·#8378·#8393·#8433 — 트로피 → 1:1 대결 패스(pass:pvpopen) · 패스 P → 퀴즈 패스(pass:normalopen).
       각 버튼에 해당 패스의 현재 단계(1단계/5단계)와 받을 수 있는 보상 개수 배지(N, 0이면 없음)를 함께 보여 준다. */
    return '<section class="gmapwrap" aria-label="스테이지 맵">' +
      '<div class="gstats" aria-label="내 패스 바로가기">' +
        '<button class="gst tr" data-act="pass:pvpopen" aria-label="' +
          E('1:1 대결 패스 열기 · ' + pvpSt.tier + '단계 · 트로피 ' + trophyN.toLocaleString('ko-KR') + (pvpClaim > 0 ? (' · 받을 보상 ' + pvpClaim + '개') : '')) + '">' +
          I('medal', 15, 2.2) + '<span class="lbl">트로피</span><b>' + trophyN.toLocaleString('ko-KR') + '</b>' +
          '<span class="gslv">' + pvpSt.tier + '단계</span>' +
          (pvpClaim > 0 ? '<span class="gsbadge">' + pvpClaim + '</span>' : '') +
        '</button>' +
        '<button class="gst pp" data-act="pass:normalopen" aria-label="' +
          E('퀴즈 패스 열기 · ' + pst.level + '단계 · 패스 포인트 ' + passPts.toLocaleString('ko-KR') + (passClaim > 0 ? (' · 받을 보상 ' + passClaim + '개') : '')) + '">' +
          I('ticket', 15, 2.2) + '<span class="lbl">패스</span><b>' + passPts.toLocaleString('ko-KR') + '</b>P' +
          '<span class="gslv">' + pst.level + '단계</span>' +
          (passClaim > 0 ? '<span class="gsbadge">' + passClaim + '</span>' : '') +
        '</button>' +
      '</div>' +
      '<svg class="gtrail" viewBox="0 0 412 220" preserveAspectRatio="none" aria-hidden="true">' +
        '<path d="M111 189 C 140 172 166 152 194 145 C 236 140 270 112 305 96" fill="none" stroke="#D8C09E" stroke-width="24" stroke-linecap="round" opacity=".45"/>' +
        '<path d="M111 189 C 140 172 166 152 194 145 C 236 140 270 112 305 96" fill="none" stroke="#F9EEDC" stroke-width="17" stroke-linecap="round"/>' +
        '<path d="M111 189 C 140 172 166 152 194 145 C 236 140 270 112 305 96" fill="none" stroke="#EFE0C6" stroke-width="6" stroke-linecap="round" opacity=".55"/>' +
        '<g fill="#DCC7A6" opacity=".85"><ellipse cx="112" cy="178" rx="4.6" ry="2.6"/><ellipse cx="150" cy="163" rx="4" ry="2.4"/><ellipse cx="240" cy="133" rx="4.6" ry="2.6"/><ellipse cx="276" cy="112" rx="4" ry="2.4"/></g>' +
        '<g fill="#FBF3E4" opacity=".9"><ellipse cx="132" cy="174" rx="3.4" ry="2"/><ellipse cx="256" cy="122" rx="3.4" ry="2"/></g>' +
      '</svg>' +
      '<div class="gquick" aria-label="빠른 메뉴">' + quick + '</div>' +
      nodes +
      '<div class="ghero" style="left:' + heroPos.l + '%;top:' + heroPos.t + '%">' +
        (dayDone ? '<span class="gdone">오늘 완료!</span>' : '') +
        '<button class="gcharline" data-act="nav:char" aria-label="캐릭터 성장">' +
          '<span class="gcl-in"><b>Lv.' + ((Store.charState(Store.mascotId()) || { lv: 1 }).lv) + '</b></span></button>' +
        pet(Store.mascotId(), 66, 'pet gheropet') +
        '<span class="gride">' + rideBoard() + '</span>' +
      '</div>' +
      '<div class="gflagpole" aria-hidden="true"><span class="gpole"></span>' +
        '<svg class="gcloth" viewBox="0 0 40 26" width="40" height="26">' +
          '<path d="M2 2c8 4 14-2 22 2s10 4 14 3v13c-6 1-10-2-16-3S8 20 2 15z" fill="#F0A987" stroke="#C97A57" stroke-width="2.4" stroke-linejoin="round"/>' +
          '<path d="M20 8l1.6 3.6 3.8.4-2.9 2.6.7 3.8-3.2-1.9-3.2 1.9.7-3.8-2.9-2.6 3.8-.4z" fill="#FFF3CE"/></svg>' +
        '<span class="gbase"></span></div>' +
      '</section>';
  }

  /* 캐릭터가 타고 있는 널판 */
  function rideBoard() {
    return '<svg viewBox="0 0 70 26" width="70" height="26" aria-hidden="true">' +
      '<path d="M6 12h58a5 5 0 0 1 0 10H6a5 5 0 0 1 0-10z" fill="#8FC3B4" stroke="#53463D" stroke-width="2.6"/>' +
      '<path d="M14 12q21 4 42 0" fill="none" stroke="#CFE9E0" stroke-width="2.2" stroke-linecap="round"/>' +
      '<circle cx="14" cy="21" r="4" fill="#F0A987" stroke="#53463D" stroke-width="2"/>' +
      '<circle cx="56" cy="21" r="4" fill="#F0A987" stroke="#53463D" stroke-width="2"/></svg>';
  }

  /* ---------- Q02-b 게임 모드 선택 (v1.5.3 · 홈 '게임 시작'을 누르면 열린다) ---------- */
  /* 5가지 모드: ①단계별 게임(12주제 골고루 12문제, 바로 시작) ②주제별 게임(주제 칩 → 그 주제 단계 시작)
     ③온라인 대결 ④AI와 1:1 ⑤친구와 1:1. 아래 줄에 1:1 대결 패스 · 전체 랭킹 · 지난 문제. */
  function modes() {
    var lv = Store.levelInfo();
    var rec = Store.pvpRecord();
    var battles = rec.wins + rec.losses + rec.draws;
    var pp = Store.pvpPassState();
    var sel = Store.CATS.indexOf(App.modeCat) >= 0 ? App.modeCat : null;
    var frontier = sel ? Store.frontier(sel) : 1;
    var today = Store.day(UI.date.today());
    var done = !!(today && today.done);
    var solved = done ? Math.min(today.results.length, 12) : (today ? Math.min(today.results.length, 12) : 0);

    /* v1.5.4 #5877 — 주제를 누르면 그 주제 단계 게임이 바로 시작된다(고르기 버튼 없음) */
    var chips = Store.CATS.map(function (c) {
      return '<button class="mchip" data-act="mode:catstart" data-cat="' + E(c) + '"' +
        ' aria-label="' + E(c) + ' 단계 시작">' +
        '<span>' + E(c) + '</span><em>' + Store.frontier(c) + '단계 도전</em></button>';
    }).join('');

    var vss = [
      { v: 'online', cls: 'online', t: '온라인 대결', d: '실시간 1:1 매칭', ic: I('swords', 22, 1.9), badge: 'Lv.' + lv.level + ' 근처' },
      { v: 'ai', cls: 'ai', t: 'AI와 1:1', d: '기다림 없이 바로', ic: I('sparkle', 22, 1.9), badge: '바로 시작' },
      { v: 'friend', cls: 'friend', t: '친구와 1:1', d: '초대 코드 같은 방', ic: I('user', 22, 1.9), badge: '초대 코드' }
    ].map(function (c) {
      return '<button class="modecard mvs ' + c.cls + '" data-act="pvp:start" data-v="' + c.v + '">' +
        '<span class="mv-ic">' + c.ic + '</span>' +
        '<b>' + c.t + '</b><em>' + c.d + '</em>' +
        '<span class="mv-badge">' + c.badge + '</span></button>';
    }).join('');

    return '<section class="scr on mscr">' +
      '<div class="mscroll">' +
        '<header class="mhead">' +
          '<button class="mback" data-act="back" aria-label="홈으로">' + I('back', 20, 2.2) + '</button>' +
          '<div class="mtitle">게임 모드</div>' +
          '<span class="mlv">Lv.<b>' + lv.level + '</b></span>' +
        '</header>' +
        /* v1.6.2 #6815 — 부제목(.mlead)은 카드 묶음 밖으로 꺼내 헤더 바로 아래(간격 6 + margin 10 = 16px)에 둔다.
           ①②③ 카드(.mmain)만 남는 공간의 세로 가운데에 놓인다. */
        '<div class="mlead">어떤 게임으로 시작할까요?</div>' +
        '<div class="mmain">' +
        /* v1.5.9 #6581 — ①·②·③ 사이를 나누어 갖던 여백칸(.mgap)을 없앴다. 남는 위아래 여백은 .mmain 의
           justify-content:center 가 나누어 갖고, 카드는 28px 간격으로 한 묶음이 된다. */

        /* v1.5.4 #5986 — 세 영역(① 단계별 · ② 주제별 · ③ 1:1 대결)을 각각 다른 톤의 카드로 뚜렷이 구분 */
        '<button class="modecard mlevel" data-act="daily:start">' +
          '<span class="ml-tx">' +
            '<b><i class="mno">1</i>단계별 게임</b>' +
            /* v1.6.6 #7425 — 스테이지는 'Lv.n'이 아니라 'n단계'(박종철 님 "스테이지는 1단계 2단계 이렇게 할께") */
            '<em>' + Store.dailyStageLevel() + '단계 도전 · 12주제 골고루 12문제' + (solved ? ' · 오늘 ' + solved + '/12' : '') + '</em>' +
          '</span>' +
          '<span class="ml-go">바로 시작<i>›</i></span>' +
        '</button>' +

        '<section class="modecard mtopic">' +
          '<div class="mt-head"><b><i class="mno">2</i>주제별 게임</b><em>주제를 누르면 바로 시작</em></div>' +
          '<div class="mt-chips">' + chips + '</div>' +
        '</section>' +

        '<section class="modecard mpvp">' +
          '<div class="mt-head"><b><i class="mno">3</i>1:1 대결</b>' +
            '<em>' + (battles ? rec.wins + '승 ' + rec.losses + '패 · 레이팅 ' + rec.rating : '5문제 · 문제당 ' + (window.Pvp ? Pvp.QTIME : 15) + '초') + '</em></div>' +
          '<div class="mvsrow">' + vss + '</div>' +
        '</section>' +

        /* v1.5.4 #5887 — 보조 진입(대결 패스·전체 랭킹·지난 문제)은 홈으로 옮겼다.
           게임 모드는 단계별·주제별·온라인·AI·친구 5가지 시작 전용. */
        '</div>' +
      '</div>' +
      '</section>';
  }

  /* ---------- Q03·Q04 풀이 (v1.4.3 게임판) ---------- */
  /* 상단 HUD(나가기·캐릭터·진행도·콤보) → 진행 칸 → 문제 → 초성·정답 칸 → 안내 줄 → 키패드 → 도구.
     여백은 이 구간들이 화면 높이를 나눠 가지므로(space-between) 가운데 한 덩어리 빈 공간이 생기지 않는다. */
  function quiz() {
    var s = Session.get();
    if (!s) return '<section class="scr on"></section>';
    var q = s.q;
    var total = s.items.length;
    var lv = Store.levelInfo();
    var combo = Session.combo();
    var g = s.lastGrade;
    var mods = s.graded ? (g && g.ok ? ' ok' : ' no') : '';
    var title = (s.kind === 'daily' && s.date === UI.date.today()) ? '오늘의 12문제'
      : (s.title || (s.kind === 'stage' ? stageName(s.cat, s.stage) + ' ' + s.stage + '단계'
        : (s.kind === 'wrong' ? '오답 다시 풀기' : '지난 문제')));

    var right = s.timerTotal
      ? '<span class="qz-clock' + (s.timerLeft <= 5 ? ' warn' : '') + '" id="timer">' + s.timerLeft + '초</span>'
      : '<span class="qz-combo' + (combo > 1 ? ' on' : '') + '">콤보 ' + combo + '</span>';

    /* v1.5.4 — 남은 시간 카운트다운 바(스테이지 2레벨+). 숫자·바를 함께 크게 */
    var timePct = s.timerTotal ? Math.max(0, Math.min(100, Math.round(s.timerLeft / s.timerTotal * 100))) : 0;
    var timebar = s.timerTotal
      ? '<div class="qz-timebar' + (s.timerLeft <= 5 ? ' warn' : '') + '" role="timer" aria-label="남은 시간">' +
          '<i id="timebar" style="width:' + timePct + '%"></i></div>'
      : '';

    /* v1.6.6 #7388 — 상단 카드는 '이번에 도전 중인 단계'를 보여 준다(프로필 XP 레벨이 아니라).
       박종철 님 "레벨 2 스테이지에서 10개중 8개를 맞췄어. 그리고 홈에 왔는데 현재 스테이지가 3으로
       되어 있어. 게임에 들어가면 2스테이지로 되어있어." — 실제로는 3단계(23초)가 시작됐는데
       상단이 프로필 Lv.2 를 찍어 혼동이 생겼다. 어느 단계로 열린 판인지는 Session 의 playLevel
       (제한시간과 같은 기준)이 들고 있으므로 그것을 그대로 쓴다.
       v1.6.6 #7425 — 박종철 님 "프로필과 케릭터를 레벨로 표시하는데 스테이지도 레벨로 하면 헷깔릴것 같아.
       스테이지는 1단계 2단계 이렇게 할께" — 스테이지 표기는 모두 'n단계', 프로필·캐릭터만 'Lv.n'.
         단계별·주제별 게임 → {단계}단계 · 오답·지난 문제 → 지금 프로필 Lv. */
    var baseKind = (s.kind === 'again' && s.src) ? s.src.kind : s.kind;
    var playN = Math.max(1, Math.floor(s.playLevel || 1));
    var badge = (baseKind === 'daily' || baseKind === 'stage') ? playN + '단계' : 'Lv.' + lv.level;

    var head = '<div class="qz-hud">' +
      '<button class="pl-back" data-act="q:exit" aria-label="나가기">' + I('close', 16, 2.4) + '</button>' +
      '<div class="qz-card">' +
        '<span class="qz-pet">' + pet(Store.mascotId(), 44, 'pet') + '</span>' +
        '<span class="qz-me"><b>' + badge + '</b><em>' + E(title) + '</em></span>' +
      '</div>' +
      '<div class="qz-side">' +
        '<span class="qz-count"><b>' + (s.i + 1) + '</b><em>/' + total + '</em></span>' +
        right +
      '</div>' +
      '</div>';

    /* 진행도 — 지난 문제의 정오를 칸으로 보여 준다(빈 공간 대신 정보) */
    var segs = '';
    for (var k = 0; k < total && k < 12; k++) {
      var cls = 'qzseg';
      if (s.results[k]) cls += s.results[k].ok ? ' ok' : ' no';
      else if (k === s.i) cls += ' now';
      segs += '<i class="' + cls + '"></i>';
    }
    var prog = '<div class="qz-prog" aria-hidden="true">' + segs + '</div>';

    var qbubble = '<div class="qbubble qz-bubble">' +
      '<span class="qtag">' + E(q.category + (q.variant ? ' · ' + (q.variantMode === 'choice' ? '4지선다' : '초성') + ' 변형' : '')) + '</span>' +
      '<p' + (q.question.length > 40 ? ' class="long"' : '') + '>' + E(q.question) + '</p>' +
      '</div>';

    var answer;
    if (q.answerMode === 'choseong') {
      var cho = '';
      for (var i = 0; i < q.answerLength; i++) cho += '<span>' + E(choseongAt(q.answer, i)) + '</span>';
      answer = '<div class="qz-answer">' +
        (s.meaningHint ? meaningLine(q) : '') +
        '<div class="cho qz-cho' + lenCls(q.answerLength) + '">' + cho + '</div>' +
        '<div class="slots qz-slots' + lenCls(q.answerLength) + '">' + slotRow(s, q) + '</div>' +
        '</div>';
    } else {
      answer = '<div class="qz-answer choice">' +
        (s.meaningHint ? meaningLine(q) : '') + choicesArea(s, q) +
        '</div>';
    }

    return '<section class="scr on qz-scr">' +
      '<div class="pl qz' + mods + '">' +
        '<div class="qz-head">' + head + timebar + prog + '</div>' + qbubble + answer + hintLine(s, q) + padArea(s, q) +
        (s.graded ? gradedBar(s, q) : tools(s, q)) +
      '</div>' +
      '</section>';
  }

  /* 정답 칸 — 채운 칸·다음 칸·잠긴 칸·채점 결과를 한 줄로 */
  function slotRow(s, q) {
    var ansArr = q.answer ? Array.from(q.answer) : [];
    var firstEmpty = -1;
    for (var e0 = 0; e0 < s.tiles.length; e0++) { if (!s.tiles[e0] && firstEmpty < 0) firstEmpty = e0; }
    var reveal = s.graded && s.lastGrade && (s.lastGrade.how === 'giveup' || s.lastGrade.how === 'timeout');
    var slots = '';
    for (var t = 0; t < s.tiles.length; t++) {
      var val = s.tiles[t] || '';
      var cls = 'slot';
      if (s.graded) {
        cls += ' done';
        if (s.lastGrade && s.lastGrade.ok) { /* 전부 민트 */ }
        else if (reveal) cls += ' revealed';
        else if (s.tiles[t] !== ansArr[t]) cls += ' bad';
        val = ansArr[t] || '';
      } else if (val) cls += ' filled';
      else if (t === firstEmpty) cls += ' next';
      if (s.locked[t] && !s.graded) cls += ' locked';
      slots += '<button class="' + cls + '" style="--d:' + (t * 70) + 'ms" data-act="q:tile" data-i="' + t + '"' +
        (s.graded ? ' disabled aria-disabled="true"' : '') +
        ' aria-label="' + (t + 1) + '번째 칸"><span class="fill">' + E(val) + '</span></button>';
    }
    return slots;
  }

  /* 안내 줄 — 캐릭터가 지금 상태를 말해 준다 */
  function hintLine(s, q) {
    var empty = 0, used = 0;
    for (var e = 0; e < s.tiles.length; e++) if (!s.tiles[e]) empty++;
    for (var k = 0; k < s.chipUsed.length; k++) if (s.chipUsed[k]) used++;

    var hint, pts = '';
    if (s.graded) {
      hint = (s.lastGrade && s.lastGrade.ok) ? '정답입니다' : '아쉬워요 · 정답은 ' + q.answer;
      if (s.lastGrade && s.lastGrade.ok) {
        pts = '<span class="qz-pts">+' + (Store.SCORE_PER + (s.lastGrade.bonus || 0)) + '점</span>';
      }
    } else if (q.answerMode === 'choice') {
      hint = '정답이라고 생각하는 보기를 골라 보세요';
    } else if (used > 0 && empty > 0) {
      hint = empty + '칸 남았어요 · 음절 타일을 순서대로';
    } else {
      hint = '음절 타일을 순서대로 눌러 보세요';
    }

    var links = '';
    if (!s.graded && q.answerMode === 'choseong') {
      links = '<button class="miniLink" data-act="q:mode">' + (s.mode === 'chips' ? '직접 입력' : '음절 칩') + '</button>' +
        (used ? '<button class="miniLink" data-act="q:erase">지우기</button>' : '');
    }

    return '<div class="qz-line">' + pet(Store.mascotId(), 34, 'mini-pet') +
      '<span class="hb">' + E(hint) + '</span>' + pts + links + '</div>';
  }

  /* 음절 키패드 / 직접 입력 */
  function padArea(s, q) {
    if (q.answerMode !== 'choseong') return '';
    if (s.mode === 'keyboard' && !s.graded) {
      return '<div class="qz-pad">' +
        '<div class="kbdwrap">' +
        '<input class="kbdinput" id="kbd" type="text" inputmode="text" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="정답을 입력하고 Enter" aria-label="정답 입력">' +
        '<button class="linkbtn" data-act="q:submit">채점</button></div>' +
        '<div class="kbdhelp">한글 자판으로 입력 · 지우기는 백스페이스</div>' +
        '</div>';
    }
    var tiles = '';
    for (var c = 0; c < q.chips.length; c++) {
      tiles += '<button class="tile' + (s.chipUsed[c] ? ' used' : '') + '" data-act="q:chip" data-i="' + c + '">' + E(q.chips[c]) + '</button>';
    }
    return '<div class="qz-pad"><div class="tray' + (q.chips.length > 8 ? ' three' : '') + '">' + tiles + '</div></div>';
  }

  function pet(id, size, cls) {
    return (window.Mascot && Mascot.draw) ? Mascot.draw(id, size, cls) : '';
  }

  function meaningLine(q) {
    return '<div class="meaning">' + I('bulb', 13, 1.9) + '<span>' + E(q.explanation) + '</span></div>';
  }

  function tools(s, q) {
    var timed = !!(s && s.timerTotal);
    var hintLabel = q.answerMode === 'choice'
      ? (timed ? '힌트 · 오답' : '힌트 · 오답 하나')
      : '힌트 · 음절 하나';
    var timeBtn = timed
      ? '<button class="tool time" data-act="q:time" aria-label="시간 5초 연장">' + I('clock', 14, 1.9) +
        '시간 +5초<em class="tmore">' + Store.itemCount('time') + '</em></button>'
      : '';
    return '<div class="pl-tools' + (timeBtn ? ' three' : '') + '">' +
      '<button class="tool hint" data-act="q:hint">' + I('bulb', 14, 1.9) + hintLabel + '</button>' +
      timeBtn +
      '<button class="tool" data-act="q:giveup">모르겠어요</button>' +
      '</div>';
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
    var burst = '';
    var g = s.lastGrade || {};
    if (g.ok) {
      var conf = '';
      for (var i = 0; i < 18; i++) {
        var ang = (i / 18) * Math.PI * 2;
        var dist = 70 + (i % 3) * 28;
        conf += '<i style="--x:' + Math.round(Math.cos(ang) * dist) + 'px;--y:' + Math.round(Math.sin(ang) * dist + 30) +
          'px;--r:' + (90 + i * 41) + 'deg;--d:' + (i % 3) * 40 + 'ms"></i>';
      }
      burst = '<div class="pvanim-wrap" aria-hidden="true"><div class="confetti quiz-conf">' + conf + '</div></div>';
    }
    return burst + '<div class="gradedbar" role="group" aria-label="채점 완료">' +
      '<div class="gsum"><span class="gl">정답</span><b>' + E(q.answer) + '</b>' + mine + '</div>' +
      '<div class="grow">' +
        '<button class="fbtn gray" data-act="q:reopen">' + I('note', 14, 1.9) + '정답·해설 다시 보기</button>' +
        (!g.ok && !s.retryUsed ? '<button class="fbtn adretry" data-act="q:retryad">광고 보고 다시 풀기</button>' : '') +
        '<button class="cta small" data-act="q:next">' + (last ? '결과 보기' : '다음 문제') + ' ' + I('arrow', 15, 2.4) + '</button>' +
      '</div>' +
      '</div>';
  }

  function choicesArea(s, q) {
    var marks = ['A', 'B', 'C', 'D'];
    var out = '<div class="opts">';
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
    if (!s.graded) out += '<div class="inspo"><div class="bubble notail">정답이라고 생각하는 보기를 골라 보세요</div></div>';
    return out;
  }

  /* ---------- 채점 시트 (Q03-b) ---------- */
  function gradeSheet() {
    var s = Session.get();
    if (!s || !s.lastGrade) return '';
    var q = s.q, g = s.lastGrade, ok = g.ok;
    var verdict = ok ? '정답입니다'
      : (g.how === 'giveup' ? '정답을 확인했어요' : (g.how === 'timeout' ? '시간이 다 됐어요' : '아쉬워요, 틀렸어요'));

    var head = '<div class="sh-top">' +
      '<span class="check' + (ok ? '' : ' no') + '">' +
        '<svg viewBox="0 0 24 24" aria-hidden="true">' +
          (ok ? '<path d="M5 12.5l4.5 4.5L19 7.5"/>' : '<path d="M7 7l10 10M17 7L7 17"/>') +
        '</svg>' +
      '</span>' +
      '<span class="sh-word">' + E(q.answer) + '</span>' +
      '<span class="sh-pts' + (ok ? '' : ' zero') + '">' + (ok ? '+' + (Store.SCORE_PER + (g.bonus || 0)) + '점' : '+0점') + '</span>' +
      '</div>';

    var wrongLine = '';
    if (!ok) {
      wrongLine = '<div class="answerline">' + E(verdict) + ' · 정답은 <b>' + E(q.answer) + '</b>' +
        (q.answerMode === 'choseong' && s.tiles.join('') && s.tiles.join('') !== q.answer ? ' — 입력한 답 ' + E(s.tiles.join('')) : '') +
        '</div>';
    } else {
      wrongLine = '<div class="sh-verdict">' + E(verdict) + '</div>';
    }

    var full = App.fullOpen ? '<div class="explain full">' + E(q.explanationFull) + '</div>' : '';
    var more = '<button class="morebtn" data-act="q:more">' +
      (App.fullOpen ? '해설 접기' : '전체 해설 더 보기') +
      '<span style="display:inline-flex;transform:rotate(' + (App.fullOpen ? 270 : 90) + 'deg)">' + I('chev', 11, 2.4) + '</span></button>';

    var lastLabel = Session.isLast() ? '결과 보기' : '다음 문제';
    var combo = Session.combo();
    var lvUp = g.levelUp
      ? '<div class="sh-lv">' + I('xp', 14, 1.9) + '<span>Lv.' + g.levelUp.to + ' 달성 · 더 어려운 문제가 열렸어요</span></div>'
      : '';

    return '<div class="sheet-inner">' +
      head + wrongLine + lvUp +
      '<div class="sh-mean">' + E(q.explanation) + '</div>' +
      more + full +
      '<div class="sh-foot">' +
        '<span class="sh-combo' + (ok && combo > 1 ? ' pop' : '') + '">' + (ok ? '콤보 ' + combo : E(q.category)) + '</span>' +
        (ok ? '<span class="sh-xp">+' + (g.xp || 0) + ' XP</span>' : '') +
        (!ok && !s.retryUsed ? '<button class="sh-retry" data-act="q:retryad">광고 보고 다시 풀기</button>' : '') +
        '<button class="sh-next" data-act="q:next">' + lastLabel + ' ' + I('arrow', 14, 2.4) + '</button>' +
      '</div>' +
      '</div>';
  }

  /* ---------- Q05 결과 (v1.4.3 게임 결과판) ---------- */
  /* 캐릭터 표정·별점 연출·레벨/XP 진행을 넣고, 홈으로·한판 더를 52px 큰 버튼 두 개로 나란히 둔다. */
  function result() {
    var r = App.summary;
    if (!r) return '<section class="scr on"><div class="body"><div class="empty"><div class="t">결과가 없어요</div></div></div></section>';
    var total = r.total || Store.SET_SIZE;
    var correct = r.correct || 0;
    var ratio = total ? correct / total : 0;
    var passKind = r.kind === 'daily' || r.kind === 'stage' ||
      (r.kind === 'again' && (r.srcKind === 'daily' || r.srcKind === 'stage'));
    var stars = Store.stageStars(correct, total);
    var mood = stars >= 2 ? 'good' : (stars === 1 ? 'mid' : 'low');
    var starHtml = '';
    for (var i = 0; i < 3; i++) {
      starHtml += '<b class="' + (i < stars ? 'on' : 'off') + '" style="--i:' + i + '"></b>';
    }

    var bestCombo = 0, run = 0;
    (r.results || []).forEach(function (x) {
      run = x.ok ? run + 1 : 0;
      if (run > bestCombo) bestCombo = run;
    });

    var learned = [];
    (r.results || []).forEach(function (x) {
      if (!x.ok) return;
      var q = Store.q(x.id);
      if (!q) return;
      var h = Store.histOf(x.id);
      if (h && h.n === 1 && learned.indexOf(q.answer) < 0) learned.push(q.answer);
    });

    /* v1.6.6 #7425 — 스테이지 표기는 'n단계'(결과 화면 포함). */
    var label = r.kind === 'daily'
      ? ((r.stage ? Math.ceil(r.stage) + '단계 · ' : '') + (r.date === UI.date.today() ? '오늘의 12문제' : UI.date.shortDate(r.date) + ' 문제'))
      : (r.kind === 'stage' ? E(r.cat) + ' ' + Math.ceil(r.stage) + '단계'
        : (r.kind === 'wrong' ? '오답 다시 풀기' : (r.kind === 'again' ? '한판 더' : '지난 문제')));

    /* v1.6.6 #7414 — 별 1개부터 통과하므로 결과 문구도 통과/미통과를 나눠 알려 준다. */
    var grade = r.inProgress ? '이어 풀기 가능' : correct === total ? '완벽해요!'
      : (passKind ? (correct >= Store.STAGE_PASS ? '단계 통과!'
        : (ratio >= 0.4 ? '조금만 더' : '다시 한 번'))
      : (ratio >= 0.7 ? '오늘도 한 걸음' : (ratio >= 0.4 ? '조금만 더' : '다시 한 번')));

    var wrongs = (r.results || []).filter(function (x) { return !x.ok; });
    var rows = '';
    wrongs.slice(0, 3).forEach(function (x) {
      var q = Store.q(x.id);
      if (!q) return;
      rows += '<div class="rs-row"><span class="rs-c">' + E(choseongOf(q.answer) || '·') + '</span><span class="rs-w">' + E(q.answer) + '</span></div>';
    });
    if (wrongs.length > 3) rows += '<div class="rs-row more">외 ' + (wrongs.length - 3) + '문제는 오답노트에</div>';

    var chipsHtml = '';
    learned.slice(0, 4).forEach(function (w) { chipsHtml += '<span>' + E(w) + '</span>'; });
    if (learned.length > 4) chipsHtml += '<span class="more">+' + (learned.length - 4) + '</span>';
    if (!learned.length) chipsHtml = '<span class="more">새로 배운 단어가 없어요</span>';

    var lv = Store.levelInfo();
    var xp = r.xp || 0;
    /* v1.5.4 — 이번 판 XP 상승 게이지: 오르기 전 → 오른 뒤로 채워진다(#5669) */
    var afterXp = r.xpAfter || { level: lv.level, cur: lv.cur, need: lv.need, pct: lv.pct };
    var beforeXp = r.xpBefore || { level: afterXp.level, pct: afterXp.pct };
    var leveled = !!(r.levelUp && r.levelUp.to > r.levelUp.from);
    var fromPct = leveled ? 0 : Math.max(0, Math.min(100, beforeXp.pct || 0));
    var toPct = Math.max(0, Math.min(100, afterXp.pct || 0));
    var lvUp = leveled
      ? '<div class="rsz-up">' + I('crown', 15, 1.9) +
        '<span><b>Lv.' + r.levelUp.to + ' 달성!</b> 새 캐릭터가 열렸어요</span></div>'
      : '';
    /* v1.5.4 #6017 — 드랍은 상자를 열 때 '조각'으로 나온다. 결과에는 상자에 담긴 조각 수를 알려 준다. */
    var dropCard = '';
    if (r.chest && r.shardPieces > 0) {
      dropCard = '<div class="rs-drop">' +
        '<span class="rd-pet">' + I('chest', 26, 2) + '</span>' +
        '<span class="rd-tx"><b>캐릭터 조각 <em>' + r.shardPieces + '개</em></b>' +
        '<em>' + (r.shardPieces >= 3 ? '만점! 조각 3개가 든 상자' : (r.shardPieces === 2 ? '조각 2개가 든 상자' : '조각 1개가 든 상자')) + ' · 열어서 확인하세요</em></span>' +
        '<button class="rd-go" data-act="chest:open" data-i="' + (r.chest.i || 0) + '">열기</button></div>';
    }

    var prog = progressLine();
    var nextStage = '';
    if (r.kind === 'stage' && correct >= Store.STAGE_PASS) {
      nextStage = '<button class="sbtn wide" data-act="result:nextstage">' + E(stageName(r.cat, r.stage + 1)) + ' ' + (r.stage + 1) + '단계 도전 ' + I('arrow', 14, 2.2) + '</button>';
    }
    /* v1.7.3 #7851·#7856 — 보상형 광고 버튼: 코인 2배(판당 1회) · 아쉬운 실패 1문제 더 풀기(판당 1회) */
    var coinAd = '';
    if (r.coins > 0) {
      coinAd = r.coinDoubled
        ? '<div class="rs-adrow done">' + I('check', 14, 2.4) + '<span>코인 2배 받음</span><b>+' + (r.coinExtra || r.coins) + '</b></div>'
        : '<button class="rs-adrow" data-act="result:coindouble">' + I('coin', 15, 1.9) +
          '<span>광고 보고 코인 2배 받기</span><b>+' + r.coins + ' 코인</b></button>';
    }
    var extraAd = '';
    if (!r.reviewing && passKind && correct < Store.STAGE_PASS && (r.total || 12) >= 12 && !r.extraUsed) {
      extraAd = '<button class="rs-adrow extra" data-act="result:extraad">' + I('sparkle', 15, 1.9) +
        '<span>광고 보고 1문제 더 풀기</span><b>통과 도전</b></button>';
    }
    var adRows = (extraAd || coinAd)
      ? '<div class="rsz-ads">' + extraAd + coinAd + '</div>' : '';
    /* v1.7.3 #7917 — 상자가 4칸 다 찼을 때: 광고로 한 칸을 바로 열어 이번 판 상자를 받는다 */
    var chestFullAd = '';
    if (r.chestFull && !r.chestAdUsed) {
      chestFullAd = '<button class="rs-adrow extra" data-act="result:chestfull">' + I('gift', 15, 1.9) +
        '<span>광고 보고 상자 하나 바로 열기</span><b>+새 상자</b></button>';
      adRows = '<div class="rsz-ads">' + extraAd + coinAd + chestFullAd + '</div>';
    }

    return '<section class="scr on rsz-scr">' +
      '<div class="rs rsz">' +
        '<div class="rsz-top">' +
          '<div class="rs-kicker">' + label + (r.inProgress ? ' · 진행 중' : ' · 완료') + '</div>' +
          '<button class="iconbtn plain" data-act="result:home" aria-label="닫기">' + I('close', 16, 2.2) + '</button>' +
        '</div>' +
        '<div class="rsz-hero ' + mood + '">' +
          '<div class="rsz-pet">' +
            (stars === 3 ? '<span class="rsz-crown">' + I('crown', 20, 2) + '</span>' : '') +
            pet(Store.mascotId(), 92, 'pet') +
          '</div>' +
          '<div class="rsz-mid">' +
            '<div class="rs-stars rsz-stars">' + starHtml + '</div>' +
            '<div class="rs-score"><b>' + correct + '</b><em>/' + total + '</em></div>' +
            '<div class="rs-grade">' + E(grade) + '</div>' +
          '</div>' +
        '</div>' +
        '<div class="rs-stats">' +
          '<div><b>' + Math.round(ratio * 100) + '%</b><span>정답률</span></div>' +
          '<div><b>' + bestCombo + '</b><span>최장 콤보</span></div>' +
          '<div><b>' + learned.length + '</b><span>새 단어</span></div>' +
        '</div>' +
        adRows +
        '<div class="pvlv-card rsz-lv">' +
          '<div class="pvlv-top">' +
            '<b>' + (leveled && r.levelUp ? 'Lv.' + r.levelUp.from + ' → Lv.' + r.levelUp.to : 'Lv.' + lv.level) + '</b>' +
            '<em class="rsz-xp">' + (xp > 0 ? '+' + xp + ' XP' : 'XP 0') + '</em>' +
            '<span>다음 레벨까지 ' + lv.left + ' XP</span>' +
          '</div>' +
          '<div class="pvlv-bar xpgain" style="--from:' + fromPct + '%;--to:' + toPct + '%"><i></i></div>' +
          '<div class="xpgain-line"><span>' + afterXp.cur + ' / ' + afterXp.need + ' XP</span>' +
            '<b>' + (xp > 0 ? '+' + xp : '') + '</b></div>' +
        '</div>' +
        lvUp +
        dropCard +
        '<div class="rsz-words"><div class="rs-h">새로 배운 단어 ' + learned.length + '</div>' +
          '<div class="chips">' + chipsHtml + '</div></div>' +
        '<div class="rsz-wrong">' +
          (rows ? '<div class="rs-h">틀린 문제 ' + wrongs.length + '</div>' + rows
            : '<div class="rs-h">틀린 문제 없음</div><div class="rs-ok">모두 맞혔어요</div>') +
        '</div>' +
        (r.chest ? '<div class="rs-chest"><span class="rc-ic">' + I('gift', 16, 1.9) + '</span>' +
          '<span class="rc-t"><b>' + E(r.chest.tier) + ' 보물상자</b><em>홈에서 상자를 눌러 열어 보세요</em></span></div>' : '') +
        '<div class="rs-cap">다음 판에도 새 문제가 나와요</div>' +
        nextStage +
        '<div class="rsz-actions">' +
          '<button class="btn flat" data-act="result:home">홈으로</button>' +
          '<button class="cta" data-act="result:again">한판 더</button>' +
        '</div>' +
        '<div class="rsz-links">' +
          (wrongs.length ? '<button class="sbtn" data-act="result:retry">오답 다시 풀기</button>' : '') +
          '<button class="sbtn" data-act="result:share">공유하기</button>' +
        '</div>' +
      '</div>' +
      '</section>';
  }

  /* ---------- 구글 로그인 ---------- */
  function login() {
    var can = window.Auth ? Auth.available() : false;
    var webAuth = !!(window.Auth && Auth.isWeb && Auth.isWeb());
    return '<section class="scr on login">' +
      '<div class="lg">' +
        '<div class="lg-mark"><span class="lt">ㅊ</span><span class="lt">ㅅ</span></div>' +
        '<div class="lg-title">초성상식</div>' +
        '<div class="lg-sub">매일 12문제, 초성으로 푸는 상식</div>' +

        '<div class="lg-card">' +
          '<div class="lg-h">시작하기</div>' +
          '<button class="gbtn" data-act="auth:google">' +
            '<svg viewBox="0 0 48 48" width="18" height="18" aria-hidden="true">' +
              '<path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.6l6.7-6.7C35.6 2.6 30.1 0 24 0 14.6 0 6.4 5.4 2.5 13.2l7.8 6.1C12.2 13.1 17.6 9.5 24 9.5z"/>' +
              '<path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-2.9-.4-4.2H24v8.1h12.5c-.5 2.7-2.1 5-4.5 6.5l7.1 5.5c4.2-3.9 7-9.6 7-15.9z"/>' +
              '<path fill="#FBBC05" d="M10.3 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.8-6.1A23.9 23.9 0 0 0 0 24c0 3.9.9 7.5 2.5 10.8l7.8-6.1z"/>' +
              '<path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.1-5.5c-2 1.4-4.6 2.2-8.8 2.2-6.4 0-11.8-3.6-13.7-8.7l-7.8 6.1C6.4 42.6 14.6 48 24 48z"/>' +
            '</svg>Google로 시작하기</button>' +
          '<div class="lg-note">' + (can
            ? (webAuth
              ? '브라우저에서 구글 로그인 · 레벨·가방·편지함을 기기와 이어서'
              : '레벨·전적을 기기를 바꿔도 이어서 · 1:1 대결에 참여')
            : '앱에서 구글 로그인을 사용할 수 있어요. 미리보기에서는 둘러보기로 진행') + '</div>' +
        '</div>' +

        '<button class="linkbtn lg-skip" data-act="auth:guest">로그인 없이 둘러보기</button>' +
        '<div class="lg-foot">로그인하면 닉네임·레벨·전적만 저장해요</div>' +
      '</div>' +
      '</section>';
  }
  /* ---------- PvP 입구: 모드 선택 (온라인 · 친구 · AI) ---------- */
  function pvpModes() {
    var lv = Store.levelInfo();
    var rec = Store.pvpRecord();
    var battles = rec.wins + rec.losses + rec.draws;
    var pp = Store.pvpPassState();
    var cards = [
      { v: 'online', cls: 'online', t: '온라인 대결', d: '전체 사용자와 실시간 매칭 · 5문제',
        ic: I('swords', 26, 1.8), badge: 'Lv.' + lv.level + ' 근처' },
      { v: 'friend', cls: 'friend', t: '친구와 1:1', d: '초대 코드를 주고받아 같은 방에서 대결',
        ic: I('user', 26, 1.8), badge: '초대 코드' },
      { v: 'ai', cls: 'ai', t: 'AI와 1:1', d: '기다림 없이 바로 시작 · 연습에 좋아요',
        ic: I('sparkle', 26, 1.8), badge: '바로 시작' }
    ].map(function (c) {
      return '<button class="pmode ' + c.cls + '" data-act="pvp:mode" data-v="' + c.v + '">' +
        '<span class="pm-ic">' + c.ic + '</span>' +
        '<span class="pm-tx"><b>' + c.t + '</b><em>' + c.d + '</em></span>' +
        '<span class="pm-badge">' + c.badge + '</span></button>';
    }).join('');

    return '<section class="scr on pvp">' +
      '<div class="pvl">' +
        '<div class="pl-top">' +
          '<button class="pl-back" data-act="pvp:cancel" aria-label="나가기">' + I('close', 16, 2.4) + '</button>' +
          '<div class="pl-pill">1 : 1 대결</div>' +
          '<span class="combo on">' + (battles ? rec.wins + '승 ' + rec.losses + '패' : '첫 대결') + '</span>' +
        '</div>' +
        '<div class="pvpmodes">' +
          '<div class="pm-head"><b>어떤 대결로 할까요?</b>' +
            '<em>' + (battles ? '레이팅 ' + rec.rating + ' · ' + battles + '판' : '5문제 · 문제당 ' + Pvp.QTIME + '초') + '</em></div>' +
          cards +
        '</div>' +
        '<div class="pvp-quick">' +
          '<button class="pvl-row" data-act="nav:leaderboard">' +
            '<span class="plr-ic">' + I('medal', 18, 1.9) + '</span>' +
            '<span class="plr-tx"><b>전체 랭킹</b><em>' + Leaderboard.myRankText() + '</em></span>' +
            '<span class="plr-go">' + I('chev', 15, 2.4) + '</span></button>' +
          '<button class="pvl-row" data-act="pass:pvpopen">' +
            '<span class="plr-ic">' + I('ticket', 16, 2) + '</span>' +
            '<span class="plr-tx"><b>1:1 대결 패스</b><em>' + pp.tier + '단계 · ' + pp.pts + 'P</em></span>' +
            '<span class="plr-go">' + I('chev', 15, 2.4) + '</span></button>' +
        '</div>' +
      '</div>' +
      '</section>';
  }

  /* ---------- 친구와 1:1 — 방 만들기 / 코드 입력 / 대기 ---------- */
  function pvpFriend() {
    var st = Pvp.state;
    var phase = st.phase;
    var body;
    if (phase === 'friend-wait') {
      body = '<div class="pfriend wait">' +
        '<div class="pfr-k">초대 코드</div>' +
        '<button class="pfr-code" data-act="pvp:copycode" aria-label="초대 코드 복사">' + E(st.code) + '</button>' +
        '<div class="pfr-t">친구에게 이 코드를 알려 주세요</div>' +
        '<div class="pfr-s">친구가 코드를 넣으면 바로 시작해요 · 잠시 뒤에는 AI 친구와 시작합니다</div>' +
        '<div class="pfr-radar"><i class="r1"></i><i class="r2"></i><i class="r3"></i><span>기다리는 중…</span></div>' +
        '<div class="pfr-actions">' +
          '<button class="cta small" data-act="pvp:friendai">AI 친구와 바로 시작</button>' +
          '<button class="btn flat" data-act="pvp:roomcancel">그만두기</button>' +
        '</div>' +
      '</div>';
    } else if (phase === 'friend-join') {
      body = '<div class="pfriend wait">' +
        '<div class="pfr-k">친구 방 찾는 중</div>' +
        '<div class="pfr-code small">' + E(st.code) + '</div>' +
        '<div class="pfr-s">같은 코드를 넣은 친구와 연결하고 있어요</div>' +
        '<div class="pfr-radar"><i class="r1"></i><i class="r2"></i><i class="r3"></i><span>연결 중…</span></div>' +
        '<div class="pfr-actions">' +
          '<button class="btn flat" data-act="pvp:roomcancel">그만두기</button>' +
        '</div>' +
      '</div>';
    } else {
      body = '<div class="pfriend">' +
        '<div class="pfr-hero">' + I('user', 30, 1.7) + '</div>' +
        '<div class="pfr-t">친구와 1:1 대결</div>' +
        '<div class="pfr-s">방을 만들고 코드를 알려 주거나, 친구가 준 코드를 넣어 주세요</div>' +
        (st.roomError ? '<div class="pfr-err">' + E(st.roomError) + '</div>' : '') +
        '<button class="cta" data-act="pvp:roomcreate">방 만들기 · 초대 코드 생성</button>' +
        '<button class="btn flat" data-act="pvp:roomjoin">친구 코드 입력</button>' +
      '</div>';
    }
    return '<section class="scr on pvp">' +
      '<div class="pvl">' +
        '<div class="pl-top">' +
          '<button class="pl-back" data-act="pvp:roomcancel" aria-label="뒤로">' + I('back', 18, 2.2) + '</button>' +
          '<div class="pl-pill">친구와 1:1</div>' +
          '<span class="combo on">초대 코드</span>' +
        '</div>' + body +
      '</div>' +
      '</section>';
  }

  /* ---------- 전체 랭킹 ---------- */
  function leaderboard() {
    var sort = Leaderboard.sort();
    var list = Leaderboard.rows() || [];
    var SORTS = Leaderboard.SORTS;
    var tabs = SORTS.map(function (s) {
      return '<button class="tab' + (s.key === sort ? ' on' : '') + '" data-act="lb:sort" data-v="' + s.key + '">' + s.label + '</button>';
    }).join('');
    var mine = Leaderboard.myRow();
    var top = list.slice(0, 3).map(function (r, i) {
      return '<div class="lb-podium p' + (i + 1) + '">' +
        '<span class="lb-crown">' + (i === 0 ? I('crown', 18, 2) : (i + 1)) + '</span>' +
        '<span class="lb-pet">' + pet('char_' + ((i * 7 + 3) % 40 + 1 < 10 ? '0' : '') + ((i * 7 + 3) % 40 + 1), 44, 'pet') + '</span>' +
        '<span class="lb-nick">' + E(r.nick) + '</span>' +
        '<span class="lb-val">' + E(Leaderboard.valueText(r, sort)) + '</span>' +
        '</div>';
    }).join('');
    var rows = '';
    list.slice(3, 40).forEach(function (r, i) {
      rows += '<div class="lb-row' + (r.me ? ' me' : '') + '">' +
        '<span class="lb-rank">' + (i + 4) + '</span>' +
        '<span class="lb-nm"><b>' + E(r.nick) + '</b><em>Lv.' + (r.level || 1) + '</em></span>' +
        '<span class="lb-v">' + E(Leaderboard.valueText(r, sort)) + '</span>' +
        '</div>';
    });
    var myRow = mine ? '<div class="lb-me">' +
      '<span class="lb-rank">' + mine.rank + '</span>' +
      '<span class="lb-nm"><b>' + E(mine.row.nick) + ' · 나</b><em>Lv.' + (mine.row.level || 1) + '</em></span>' +
      '<span class="lb-v">' + E(Leaderboard.valueText(mine.row, sort)) + '</span>' +
      '</div>' : '';

    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">전체 랭킹</span>', right: list.length + '명' }) +
      '<div class="body" style="padding-top:2px">' +
        '<div class="tabs">' + tabs + '</div>' +
        '<div class="lb-lead">' + (Leaderboard.offline() ? '지금은 기기에 있는 기록으로 보여 드려요' : '레이팅·상식력·트로피 순위 · 1:1 대결과 오늘의 12문제로 올라요') + '</div>' +
        '<div class="lb-podium-wrap">' + top + '</div>' +
        '<div class="lb-list">' + rows + '</div>' +
        '<div class="lb-fixed">' + myRow + '</div>' +
        '<div style="height:10px"></div>' +
      '</div>' +
      '</section>';
  }

  /* ---------- PvP 대기실 (매칭 중 · 접속 폭주 안내) ---------- */
  function pvpLobby() {
    var st = Pvp.state;
    if (!st || st.phase === 'select') return pvpModes();
    if (st.phase === 'friend' || st.phase === 'friend-wait' || st.phase === 'friend-join') return pvpFriend();
    var lv = Store.levelInfo();
    var band = Store.levelBand(lv.level);
    var busy = !!(st && st.error);
    var body;
    if (busy) {
      var bTitle = (window.Remote && Remote.pvpBusyTitle) ? Remote.pvpBusyTitle() : '현재 접속자가 많아 온라인 대결이 잠시 대기 중이에요';
      var bBody = (window.Remote && Remote.pvpBusyBody) ? Remote.pvpBusyBody() : '혼자 푸는 스테이지·오늘의 12문제는 바로 이용하실 수 있어요';
      body = '<div class="lobby busy">' +
        '<div class="busyic">' + I('clock', 26, 1.8) + '</div>' +
        '<div class="lobby-t">' + E(bTitle).replace(/\n/g, '<br>') + '</div>' +
        '<div class="lobby-s">' + E(bBody).replace(/\n/g, '<br>') + '</div>' +
        '<div class="busybtn">' +
          '<button class="cta small" data-act="pvp:ghost">AI 상대와 대결</button>' +
          '<button class="btn flat" data-act="pvp:home">혼자 풀기</button>' +
        '</div>' +
        '<div class="lobby-note">5초 뒤 AI 상대와 자동으로 시작해요</div>' +
      '</div>';
    } else {
      body = '<div class="lobby">' +
        '<div class="radar"><span class="rme">Lv.' + lv.level + '</span><i class="r1"></i><i class="r2"></i><i class="r3"></i></div>' +
        '<div class="lobby-t">비슷한 레벨 상대를 찾는 중…</div>' +
        '<div class="lobby-s">Lv.' + band[0] + '~Lv.' + lv.level + ' 상대 · 5문제 · 문제당 ' + Pvp.QTIME + '초</div>' +
        '<div class="lobby-note">5초 안에 상대가 없으면 AI 상대와 시작해요</div>' +
      '</div>';
    }
    return '<section class="scr on pvp">' +
      '<div class="pvl">' +
        '<div class="pl-top">' +
          '<button class="pl-back" data-act="pvp:cancel" aria-label="나가기">' + I('close', 15, 2.4) + '</button>' +
          '<div class="pl-pill">1 : 1 대결</div>' +
          '<span class="combo on">Lv.' + lv.level + '</span>' +
        '</div>' +
        body +
        '<button class="linkbtn" data-act="pvp:cancel" style="align-self:center">그만두기</button>' +
      '</div>' +
      '</section>';
  }

  /* ---------- PvP 대전 ---------- */
  /* 상단 HUD — 왼쪽(나) / 가운데 VS·원형 타이머 / 오른쪽(상대).
     각자 점수와 게이지를 자기 카드 안에 두어 어느 막대가 누구 것인지 헷갈리지 않게 한다. */
  function pvpHud(st, opp) {
    var myPct = Math.round(st.answers.length / Pvp.QCOUNT * 100);
    var opPct = Math.round(st.oppProgress / Pvp.QCOUNT * 100);
    var ring = Math.max(0, Math.min(100, st.left / (st.qTime || Pvp.QTIME) * 100));
    var oppPetId = window.Mascot ? Mascot.forLevel(opp.level || 1).id : 'cat_1';
    return '<div class="pvp-head">' +
      '<div class="pvp-side me' + (st.score >= st.oppScore ? ' lead' : '') + '">' +
        '<div class="ps-top">' +
          '<span class="ps-pet">' + pet(Store.mascotId(), 42, 'pet') + '</span>' +
          '<span class="ps-id"><b>나</b><em>Lv.' + st.level + '</em></span>' +
        '</div>' +
        '<div class="ps-score"><b id="pvpscore">' + st.score + '</b><i class="ps-n" id="pvpmeN">' + st.answers.length + '/' + Pvp.QCOUNT + '</i></div>' +
        '<div class="ps-track"><i id="pvpbar" style="width:' + myPct + '%"></i></div>' +
      '</div>' +
      '<div class="pvp-vs">' +
        '<span class="vs-badge">VS</span>' +
        '<div class="pvring' + (st.left <= 5 ? ' urgent' : '') + '" id="pvpring" style="--p:' + ring.toFixed(1) + '">' +
          '<span id="pvptime">' + st.left + '</span>' +
        '</div>' +
        '<span class="pv-unit">초</span>' +
      '</div>' +
      '<div class="pvp-side you' + (st.oppScore > st.score ? ' lead' : '') + '">' +
        '<div class="ps-top">' +
          '<span class="ps-id you"><b>' + E(opp.nick) + '</b><em>Lv.' + (opp.level || 1) + '</em></span>' +
          '<span class="ps-pet">' + pet(oppPetId, 42, 'pet') + '</span>' +
        '</div>' +
        '<div class="ps-score you"><i class="ps-n" id="pvpyouN">' + st.oppProgress + '/' + Pvp.QCOUNT + '</i><b id="pvpyou">' + st.oppScore + '</b></div>' +
        '<div class="ps-track opp"><i id="pvpbar2" style="width:' + opPct + '%"></i></div>' +
      '</div>' +
      '</div>';
  }

  /* 5문제 라운드 스트립 — 내 결과(민트·살구)와 상대 완료(작은 점)를 한 줄에 */
  function pvpStrip() {
    var out = '';
    for (var i = 0; i < Pvp.QCOUNT; i++) out += '<span class="' + Pvp.roundClass(i) + '"><i>' + (i + 1) + '</i></span>';
    return '<div class="pvp-live" id="pvplive"><div class="pvstrip">' + out + '</div></div>';
  }

  function pvpBattle() {
    var st = Pvp.state;
    if (!st || !st.q) return '<section class="scr on"></section>';
    var q = st.q;
    var opp = st.opp || { nick: '상대', level: st.level };
    var head = pvpHud(st, opp);
    var strip = pvpStrip();

    if (st.phase === 'waiting') {
      return '<section class="scr on pvp"><div class="pl pvp-pl">' + head + strip +
        '<div class="pvpwait">' +
          '<div class="pw-ic">' + I('swords', 30, 1.7) + '</div>' +
          '<div class="pw-t">상대의 답을 기다리는 중…</div>' +
          '<div class="pw-score"><b>' + st.score + '</b><i>:</i><em>' + st.oppScore + '</em></div>' +
          '<div class="bar thin" style="margin-top:16px"><i style="width:' + Math.round(st.oppProgress / Pvp.QCOUNT * 100) + '%"></i></div>' +
          '<div class="pw-s">상대 ' + st.oppProgress + '/' + Pvp.QCOUNT + '문제 완료</div>' +
        '</div>' +
        '</div></section>';
    }

    var qbubble = '<div class="qbubble"><span class="qtag">' + E(q.category + ' · ' + (st.i + 1) + '/' + Pvp.QCOUNT) + '</span>' +
      '<p' + (q.question.length > 40 ? ' class="long"' : '') + '>' + E(q.question) + '</p></div>';

    var inner, pad;
    if (q.answerMode === 'choseong') {
      var cho = '';
      for (var c = 0; c < q.answerLength; c++) cho += '<span>' + E(choseongAt(q.answer, c)) + '</span>';
      inner = '<div class="cho' + lenCls(q.answerLength) + '">' + cho + '</div>' + pvpSlots(st, q);
      pad = pvpPad(st, q);
    } else {
      inner = pvpChoices(st, q);
      pad = '';
    }

    var g = st.lastGrade;
    var mods = st.graded ? ' graded' : '';
    if (g && g.how === 'timeout') mods += ' timeup';
    if (g && g.ok && !g.oppFirst) mods += ' first';

    var toolsRow = st.graded ? '' :
      '<div class="pl-tools">' +
        '<button class="tool hint" data-act="pvp:hint">' + I('bulb', 14, 1.9) + '아이템</button>' +
        '<button class="tool" data-act="pvp:giveup">모르겠어요</button>' +
      '</div>';

    return '<section class="scr on pvp"><div class="pl pvp-pl' + mods + '">' +
      head + strip +
      '<div class="pvq' + (q.answerMode === 'choice' ? ' choice' : '') + '">' + pvpGain(st) + qbubble + inner + '</div>' +
      (st.graded ? pvpFlash(st, q) : pvpStatus()) +
      toolsRow + pad + pvpAnim(st) +
      '</div></section>';
  }

  /* 정답 순간 점수 플로팅 — 문제 영역 여백에서 떠오른다 */
  function pvpGain(st) {
    var g = st.lastGrade;
    if (!g || !g.ok || !g.gain) return '';
    return '<span class="pv-gain" aria-hidden="true">+' + g.gain + '</span>';
  }

  function pvpSlots(st, q) {
    var ans = q.answer ? Array.from(q.answer) : [];
    var slots = '';
    for (var t = 0; t < st.tiles.length; t++) {
      var val = st.tiles[t] || '';
      var cls = 'slot';
      if (st.graded) {
        cls += ' done';
        if (!st.lastGrade.ok && st.tiles[t] !== ans[t]) cls += ' bad';
        val = ans[t] || '';
      } else if (val) cls += ' filled';
      slots += '<button class="' + cls + '" style="--d:' + (t * 70) + 'ms" data-act="pvp:tile" data-i="' + t + '"' +
        (st.graded ? ' disabled' : '') + '><span class="fill">' + E(val) + '</span></button>';
    }
    return '<div class="slots' + lenCls(q.answerLength) + '">' + slots + '</div>';
  }

  function pvpPad(st, q) {
    if (st.input === 'chips' || st.graded) {
      var tiles = '';
      for (var c = 0; c < q.chips.length; c++) {
        tiles += '<button class="tile' + (st.chipUsed[c] ? ' used' : '') + '" data-act="pvp:chip" data-i="' + c + '"' +
          (st.graded ? ' disabled' : '') + '>' + E(q.chips[c]) + '</button>';
      }
      return '<div class="tray' + (q.chips.length > 8 ? ' three' : '') + '">' + tiles + '</div>';
    }
    return '<div class="kbdwrap"><input class="kbdinput" id="pkbd" type="text" autocomplete="off" placeholder="정답을 입력하고 Enter">' +
      '<button class="linkbtn" data-act="pvp:submit">제출</button></div>';
  }

  function pvpChoices(st, q) {
    var marks = ['A', 'B', 'C', 'D'];
    var out = '<div class="opts">';
    for (var i = 0; i < q.choices.length; i++) {
      var c = q.choices[i];
      var cls = 'opt';
      var mark = '';
      if (st.graded && st.chosen) {
        if (c === q.answer) { cls += ' ok'; mark = '정답'; }
        else if (c === st.chosen) { cls += ' no'; mark = '내 답'; }
        else cls += ' dim';
      }
      out += '<button class="' + cls + '" data-act="pvp:opt" data-v="' + E(c) + '"' + (st.graded ? ' disabled' : '') + '>' +
        '<span class="k">' + marks[i] + '</span><span class="ot">' + E(c) + '</span>' +
        (mark ? '<span class="mark">' + mark + '</span>' : '') + '</button>';
    }
    out += '</div>';
    return out;
  }

  /* 채점 전 — 지금 누가 어디까지 왔는지 한 줄로 알려 준다(빈 공간 대신 정보) */
  function pvpStatus() {
    var txt = (window.Pvp && Pvp.statusText) ? Pvp.statusText() : '';
    return '<div class="pvstatus">' +
      '<span class="pvs-live"><i class="dot"></i><i id="pvpstatustext">' + E(txt) + '</i></span>' +
      '<span class="pvs-hint">빠를수록 점수↑</span>' +
      '</div>';
  }

  function pvpFlash(st, q) {
    var g = st.lastGrade;
    var cls = 'pvpflash', label, sub = '', ic = '';
    if (g.ok) {
      cls += g.oppFirst ? ' ok' : ' ok first';
      label = g.oppFirst ? '정답 +' + g.gain : '먼저 정답! +' + g.gain;
      sub = g.oppFirst ? '상대가 먼저 끝낸 문제' : '가장 먼저 맞혔어요';
      ic = g.oppFirst ? I('check', 16, 2.6) : I('crown', 16, 2);
    } else if (g.how === 'timeout') {
      cls += ' timeup';
      label = '시간 종료!';
      sub = '정답은 ' + q.answer;
      ic = I('clock', 16, 2.4);
    } else {
      cls += ' no';
      label = '아쉬워요';
      sub = '정답은 ' + q.answer;
    }
    return '<div class="' + cls + '">' +
      (ic ? '<span class="pf-ic">' + ic + '</span>' : '') +
      '<span class="pfr-tx"><b>' + E(label) + '</b>' + (sub ? '<i>' + E(sub) + '</i>' : '') + '</span>' +
      '<button class="linkbtn" data-act="pvp:next">' + (st.answers.length >= Pvp.QCOUNT ? '결과' : '다음') + '</button></div>';
  }

  /* 채점 순간 연출 — 컨페티(글자 없는 레이어)와 게이지·캐릭터 반응은 CSS가 맡는다 */
  function pvpAnim(st) {
    var g = st.lastGrade;
    if (!g || !g.ok || g.oppFirst) return '';
    var conf = '';
    for (var i = 0; i < 14; i++) {
      var ang = (i / 14) * Math.PI * 2;
      var dist = 70 + (i % 3) * 26;
      var x = Math.round(Math.cos(ang) * dist);
      var y = Math.round(Math.sin(ang) * dist + 40);
      conf += '<i style="--x:' + x + 'px;--y:' + y + 'px;--r:' + (90 + i * 37) + 'deg;--d:' + (i % 4) * 40 + 'ms"></i>';
    }
    return '<div class="pvanim-wrap" aria-hidden="true"><div class="confetti">' + conf + '</div></div>';
  }

  /* ---------- PvP 결과 ---------- */
  function pvpResult() {
    var st = Pvp.state;
    if (!st) return '<section class="scr on"><div class="rs"><div class="rs-kicker">결과가 없어요</div></div></section>';
    var word = st.result === 'win' ? '승리' : (st.result === 'lose' ? '패배' : '무승부');
    var tone = st.result === 'win' ? 'win' : (st.result === 'lose' ? 'lose' : 'draw');
    var opp = st.opp || { nick: '상대', level: 1 };
    var rec = Store.pvpRecord();
    var lv = Store.levelInfo();
    var myPet = pet(Store.mascotId(), 86, 'pet');
    var oppPet = pet(window.Mascot ? Mascot.forLevel(opp.level || 1).id : 'cat_1', 86, 'pet');
    var crown = I('crown', 22, 2);

    var cells = '';
    for (var i = 0; i < Pvp.QCOUNT; i++) {
      var a = st.answers[i];
      var o = st.oppRounds[i];
      var known = !!(o && (o.ok === true || o.ok === false));
      var cls = 'prc', mark = '–';
      if (a && known) {
        if (a.ok && o.ok) { cls += ' draw'; mark = '무'; }
        else if (a.ok) { cls += ' win'; mark = '승'; }
        else if (o.ok) { cls += ' lose'; mark = '패'; }
        else { cls += ' draw'; mark = '무'; }
      } else if (a) {
        cls += a.ok ? ' mine' : ' mine no';
        mark = a.ok ? 'O' : 'X';
      } else if (o) {
        cls += ' opp'; mark = '·';
      } else {
        cls += ' none';
      }
      cells += '<span class="' + cls + '"><i>' + (i + 1) + '</i><b>' + mark + '</b></span>';
    }

    var grade = st.result === 'win' ? '한 수 위였어요' : (st.result === 'lose' ? '다음엔 이겨요' : '막상막하예요');
    /* v1.7.3 #7917 — 패배 시 광고로 트로피 하락 막기(판당 1회) */
    var td = st.trophyDelta || 0;
    var trophyBtn = '';
    if (td < 0 && !st.trophySaved) {
      trophyBtn = '<button class="rs-adrow extra" data-act="pvp:trophydefend">' + I('shield', 15, 1.9) +
        '<span>광고 보고 트로피 하락 막기</span><b>트로피 ' + td + ' → 0</b></button>';
    } else if (td < 0 && st.trophySaved) {
      trophyBtn = '<div class="rs-adrow done">' + I('check', 14, 2.4) + '<span>트로피 방어 완료</span><b>0</b></div>';
    }

    return '<section class="scr on pvp pvres">' +
      '<div class="pvres-top">' +
        '<div class="rs-kicker">1:1 대결 · ' + E(opp.nick) + ' Lv.' + (opp.level || 1) + (st.ghost ? ' · AI' : '') + '</div>' +
        '<button class="iconbtn plain" data-act="pvp:home" aria-label="닫기">' + I('close', 16, 2.2) + '</button>' +
      '</div>' +
      '<div class="pvres-hero">' +
        '<div class="php me ' + (st.result === 'win' ? 'win' : (st.result === 'lose' ? 'lose' : 'draw')) + '">' +
          (st.result === 'win' ? '<span class="php-crown">' + crown + '</span>' : '') +
          '<span class="php-pet">' + myPet + '</span>' +
          '<span class="php-tag">나</span>' +
        '</div>' +
        '<div class="pvres-mid">' +
          '<div class="pvp-verdict ' + tone + '">' + word + '</div>' +
          '<div class="rs-score"><b>' + st.score + '</b><em>:' + st.oppScore + '</em></div>' +
          '<div class="rs-grade">' + grade + '</div>' +
        '</div>' +
        '<div class="php op ' + (st.result === 'lose' ? 'win' : (st.result === 'win' ? 'lose' : 'draw')) + '">' +
          (st.result === 'lose' ? '<span class="php-crown">' + crown + '</span>' : '') +
          '<span class="php-pet">' + oppPet + '</span>' +
          '<span class="php-tag">' + E(opp.nick) + '</span>' +
        '</div>' +
      '</div>' +
      '<div class="pvres-rounds">' +
        '<div class="pvres-strip">' + cells + '</div>' +
        '<div class="pvres-cap">1~5번 문제 · 승/패는 나와 상대 정답 비교</div>' +
      '</div>' +
      '<div class="rs-stats">' +
        '<div><b>' + (st.delta >= 0 ? '+' : '') + st.delta + '</b><span>레이팅</span></div>' +
        '<div><b>' + st.correct + ' / ' + Pvp.QCOUNT + '</b><span>정답</span></div>' +
        '<div><b>+' + st.xpGain + '</b><span>XP</span></div>' +
      '</div>' +
      '<div class="pvp-passcard">' +
        '<span class="ppc-l"><b>1:1 대결 패스</b><em>+' + (st.passGain || 0) + 'P · 모두 ' + (st.passPts || 0) + 'P</em></span>' +
        '<span class="ppc-r">' + (st.passTierUp ? st.passTierUp + '단계 열림!' : '계속 쌓아요') + '</span>' +
      '</div>' +
      (st.chest ? '<div class="rs-chest"><span class="rc-ic">' + I('gift', 16, 1.9) + '</span>' +
        '<span class="rc-t"><b>' + E(st.chest.tier) + ' 보물상자</b><em>홈에서 상자를 눌러 열어 보세요</em></span></div>' : '') +
      '<div class="pvlv-card">' +
        '<div class="pvlv-top"><b>Lv.' + lv.level + '</b><span>다음 레벨까지 ' + lv.left + ' XP</span></div>' +
        '<div class="pvlv-bar"><i style="width:' + lv.pct + '%"></i></div>' +
      '</div>' +
      (trophyBtn ? '<div class="pvres-trophy">' + trophyBtn + '</div>' : '') +
      '<div class="pvres-notes">' +
        '<div class="rs-ok">전적 ' + rec.wins + '승 ' + rec.losses + '패 ' + rec.draws + '무 · 레이팅 ' + rec.rating +
          (td > 0 ? ' · 트로피 +' + td : (td < 0 ? (st.trophySaved ? ' · 트로피 방어' : ' · 트로피 ' + td) : '')) + '</div>' +
        (st.levelUp ? '<div class="rs-ok up">레벨 업 Lv.' + st.levelUp.from + ' → Lv.' + st.levelUp.to + '</div>' : '') +
      '</div>' +
      '<div class="pvres-actions">' +
        '<button class="btn flat" data-act="pvp:home">홈으로</button>' +
        '<button class="cta" data-act="pvp:again">한판 더</button>' +
      '</div>' +
      '</section>';
  }

  /* ---------- 7일 출석 시트 ---------- */
  function attendanceSheet() {
    var st = Store.attendanceState();
    var cards = '';
    var lastDay = (st.lastDay === undefined) ? (st.claimed ? st.current : 0) : st.lastDay;
    st.rewards.forEach(function (r, i) {
      var day = i + 1;
      /* v1.6.3 — 지난 날짜는 '받음'. 오늘 아직 안 받아도 Day1~3 이 '대기'로 보이지 않는다 */
      var done = day <= lastDay;
      var isToday = !st.claimed && day === st.nextDay;
      var label = rewardLabel(r);
      cards += '<div class="att-day' + (day === 7 ? ' wide' : '') + (isToday ? ' today' : '') + (done ? ' done' : '') + '">' +
        '<span class="ad">Day ' + day + '</span>' +
        '<span class="arw">' + label + '</span>' +
        '<span class="ast">' + (done ? '받음' : (isToday ? '오늘' : '대기')) + '</span></div>';
    });
    var left = st.msLeft;
    var hh = Math.floor(left / 3600000), mm = Math.floor((left % 3600000) / 60000);
    var sr = Store.streakRestoreState();
    var restore = sr.available
      ? '<div class="att-restore"><b>' + sr.count + '일 연속 기록이 끊겼어요</b>' +
        '<em>광고를 보고 이어가면 오늘 출석부터 ' + sr.count + '일 연속으로 이어져요</em>' +
        '<button class="cta ad" data-act="att:restore">광고 보고 연속 기록 이어가기</button></div>'
      : '';
    return '<div class="sh-t">7일 출석</div>' +
      '<div class="sh-s">매일 한 번씩 받아요. Day 7은 두 배 보상!</div>' +
      '<div class="att-next">' + (st.claimed ? ('다음 보상까지 ' + hh + '시간 ' + mm + '분') : '오늘 보상을 받을 수 있어요') +
        (st.shield > 0 ? ' · 보호권 ' + st.shield + '개' : '') + '</div>' +
      '<div class="att-grid">' + cards + '</div>' +
      restore +
      (st.claimed
        ? '<div class="att-done">오늘 보상을 받았어요 · 내일 다시 만나요</div>'
        : '<button class="cta" data-act="att:claim">오늘 보상 받기 · Day ' + st.nextDay + '</button>' +
          (Store.attendanceAdUsed()
            ? '<div class="att-adnote">오늘 2배 보상을 이미 받았어요</div>'
            : '<button class="cta ad" data-act="att:claimad">광고 보고 2배 받기 · Day ' + st.nextDay + '</button>'));
  }
  function rewardLabel(r) {
    var parts = [];
    if (r.coins) parts.push('코인 ' + r.coins);
    if (r.items) {
      if (r.items.syll) parts.push('음절 ' + r.items.syll);
      if (r.items.remove) parts.push('오답 ' + r.items.remove);
      if (r.items.meaning) parts.push('뜻 ' + r.items.meaning);
      if (r.items.time) parts.push('시간 ' + r.items.time);
      if (r.items.double) parts.push('2배 ' + r.items.double);
      if (r.items.shield) parts.push('보호 ' + r.items.shield);
      if (r.items.key) parts.push('열쇠 ' + r.items.key);
      if (r.items.summon) parts.push('소환권 ' + r.items.summon);
      if (r.items.revive) parts.push('부활 ' + r.items.revive);
      for (var ti = 1; ti <= 5; ti++) { if (r.items['ticket' + ti]) parts.push(ti + '성 초월권 ' + r.items['ticket' + ti]); }
    }
    if (r.shard) parts.push('조각 ' + r.shard);
    if (r.chest) parts.push(({ normal: '노멀', rare: '희귀', epic: '에픽', legend: '전설', myth: '초월' }[r.chest] || r.chest) + ' 상자');
    if (r.xp) parts.push('XP ' + r.xp);
    if (r.trophy) parts.push('트로피 ' + r.trophy);
    return parts.join(' · ') || '보상';
  }

  /* ============================================================
     v1.5.1 — 편지함 · 가방 · 희귀 소환
     ============================================================ */

  function stampOf(at) {
    if (!at) return '오늘';
    var d = new Date(at);
    if (isNaN(d.getTime())) return '';
    return (d.getMonth() + 1) + '월 ' + d.getDate() + '일';
  }

  /** 편지함 — 운영자 편지·선물이 모인다. 받지 않은 선물은 배지로 표시. */
  function mailbox() {
    var list = Store.lettersVisible();
    var c = Store.letterCounts();
    var clearable = list.filter(function (l) { return Store.letterDeletable(l.id).ok; }).length;
    var rows = list.map(function (l) {
      var gift = l.gift ? rewardLabel(l.reward) : '';
      return '<button class="mb-item' + (l.read ? '' : ' new') + (l.claimed ? ' done' : '') + '"' +
        ' data-act="mail:open" data-id="' + E(l.id) + '">' +
        '<span class="mb-ic ' + (l.gift ? 'gift' : '') + '">' + I(l.gift ? 'gift' : 'mail', 20, 1.9) + '</span>' +
        '<span class="mb-tx"><b>' + E(l.title) + '</b>' +
          '<em>' + E(l.from) + ' · ' + E(stampOf(l.at)) + '</em>' +
          (gift ? '<span class="mb-gift">' + E(gift) + '</span>' : '') + '</span>' +
        '<span class="mb-tag">' + (l.gift ? (l.claimed ? '받음' : '선물') : (l.read ? '읽음' : '새 편지')) + '</span>' +
        '</button>';
    }).join('');

    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">편지함</span>',
        right: '<button class="mb-refresh" data-act="mail:refresh" aria-label="새로고침">' + I('refresh', 17, 2.2) + '</button>' }) +
      '<div class="body">' +
        '<div class="mb-head">' +
          '<span class="mb-num"><b>' + c.total + '</b>통</span>' +
          (c.unread ? '<span class="mb-new">새 편지 ' + c.unread + '</span>' : '') +
          (c.claimable ? '<span class="mb-wait">받을 선물 ' + c.claimable + '</span>' : '') +
          (clearable ? '<button class="mb-clear" data-act="mail:clearread">' + I('trash', 14, 1.9) + '읽은 편지 비우기</button>' : '') +
        '</div>' +
        (rows ? '<div class="mb-list">' + rows + '</div>' :
          '<div class="mb-empty"><span class="mb-eic">' + I('mail', 34, 1.6) + '</span>' +
          '<b>아직 편지가 없어요</b><em>운영자가 보낸 선물과 안내가 여기로 와요</em></div>') +
        '<div class="mb-note">' + I('info', 14, 2) + ' 선물이 있는 편지는 <b>선물 열기</b>를 눌러 상자를 까면 가방에 들어와요. 읽은 편지는 삭제할 수 있어요</div>' +
      '</div>' +
      '</section>';
  }

  /** 편지 한 통 — 본문과 선물, 받기·삭제 버튼 */
  function letterSheet(id) {
    var l = Store.letter(id);
    if (!l) return '<div class="sh-t">편지를 찾을 수 없어요</div>';
    Store.letterRead(id);
    var body = String(l.body || '').replace(/\n/g, '<br>');
    var rw = '';
    if (l.gift) {
      rw = '<div class="lt-gift"><span class="lt-gt">' + I('gift', 16, 2) + ' 선물</span>' +
        '<b>' + E(rewardLabel(l.reward)) + '</b></div>';
    }
    var delOk = Store.letterDeletable(id).ok;
    var del = delOk
      ? '<button class="sbtn lt-del" data-act="mail:delete" data-id="' + E(l.id) + '">' + I('trash', 14, 1.9) + '삭제</button>'
      : '';
    return '<div class="lt-head"><span class="lt-ic">' + I(l.gift ? 'gift' : 'mail', 20, 1.9) + '</span>' +
      '<div class="lt-h"><div class="sh-t" style="margin:0">' + E(l.title) + '</div>' +
      '<div class="sh-s" style="margin:2px 0 0">' + E(l.from) + ' · ' + E(stampOf(l.at)) + '</div></div></div>' +
      '<div class="lt-body">' + body + '</div>' + rw +
      (l.gift
        ? (l.claimed
          ? '<div class="lt-done">' + I('check', 16, 2.4) + ' 이미 받은 선물이에요</div>' + del
          : '<button class="cta" data-act="letter:open" data-id="' + E(l.id) + '">선물 열기</button>')
        : '<button class="btn" data-act="sheet:close">확인</button>' + del);
  }

  /** 가방 — v1.7.0 #7524·#7566: 5열 네모 슬롯 그리드 + 아이템 그림 */
  var BAG_SHORT = {
    syll: '음절', remove: '오답', meaning: '뜻', time: '시간', double: '2배',
    shield: '보호', key: '열쇠', summon: '소환', revive: '부활', ticket1: '초월권', chestspeed: '가속'
  };
  function bagSlot(it) {
    return '<button class="bg-slot ' + ItemIcon.tone(it.k) + '" data-act="bag:open" data-k="' + E(it.k) + '"' +
      ' aria-label="' + E(it.name + ' ' + it.n + '개') + '">' +
      '<span class="bs-art">' + ItemIcon.pic(it.k, 46) + '</span>' +
      '<b class="bs-n">x' + it.n + '</b>' +
      '<span class="bs-lb">' + E(BAG_SHORT[it.k] || it.name) + '</span></button>';
  }
  function bag() {
    var items = Store.bagItems().filter(function (it) { return it.n > 0; });
    var total = Store.bagCount();
    var grid = items.map(bagSlot).join('');
    var sum = '<div class="bag-sum">' +
        '<div class="bs-l"><span class="bs-ic">' + I('bag', 22, 1.9) + '</span>' +
          '<span class="bs-t"><b>보유 아이템 ' + total + '개</b><em>칸을 누르면 쓰는 방법이 나와요</em></span></div>' +
        '<div class="bs-r"><span>소환권 <b>' + Store.itemCount('summon') + '</b></span>' +
          '<span>열쇠 <b>' + Store.itemCount('key') + '</b></span></div>' +
      '</div>';
    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">가방</span>', right: '코인 ' + Store.coins().toLocaleString('ko-KR') }) +
      '<div class="body bagv2">' +
        sum +
        (items.length === 0
          ? '<div class="bag-empty">' +
              '<span class="be-ic">' + I('bag', 30, 1.8) + '</span>' +
              '<b>가방이 비어 있어요</b>' +
              '<em>상점에서 힌트·열쇠·소환권을 사서 채워 보세요</em>' +
              '<button class="btn" data-act="shop:open">상점 가기</button>' +
            '</div>'
          : '<div class="bg-grid">' + grid + '</div>' +
            '<div class="bag-note">' + I('info', 14, 2) + ' 아이템은 문제 화면의 <b>힌트</b> 버튼이나 1:1 대결에서 써요</div>') +
      '</div>' +
      '</section>';
  }
  /** 가방 아이템 상세 시트 */
  function bagSheet(kind) {
    var it = Store.bagItems().filter(function (x) { return x.k === kind; })[0];
    if (!it) return '<div class="sh-t">아이템을 찾을 수 없어요</div>';
    var act = '';
    if (it.k === 'summon') act = '<button class="cta" data-act="nav:summon">지금 소환하기</button>';
    else if (it.k === 'chestspeed') act = '<button class="cta" data-act="bag:usespeed">지금 상자에 쓰기</button>';
    else if (it.k === 'key') act = '<button class="cta" data-act="nav:home">상자에 쓰러 가기</button>';
    else if (it.use) act = '<button class="cta" data-act="nav:home">문제에서 쓰기</button>';
    else act = '<button class="cta" data-act="nav:char">캐릭터에서 쓰기</button>';
    return '<div class="bsh">' +
      '<span class="bsh-art ' + ItemIcon.tone(kind) + '">' + ItemIcon.pic(kind, 72) + '</span>' +
      '<div class="sh-t">' + E(it.name) + '</div>' +
      '<div class="sh-s">' + E(it.desc) + '</div>' +
      '<div class="bsh-n">보유 <b>' + it.n + '</b>개</div>' +
      act +
      '<button class="linkbtn" data-act="sheet:close">닫기</button></div>';
  }

  /** 희귀 이상 캐릭터 소환 — 확률을 그대로 보여 주고, 중복은 코인으로 돌려준다 */
  function summon() {
    var price = Store.summonPrice();
    var rates = Store.summonRates();
    var tickets = Store.itemCount('summon');
    var res = App.summonResult;
    var maxPct = rates[0].pct;
    var tierColor = { rare: '#DFF2EB', epic: '#EAE3F7', legend: '#FCE9D2', myth: '#FADFE8' };
    var tierInk = { rare: '#4A7F70', epic: '#6A549B', legend: '#9A6A2E', myth: '#9C4A69' };

    var rateRows = rates.map(function (r) {
      return '<div class="sm-rate">' +
        '<span class="sm-rt" style="background:' + tierColor[r.key] + ';color:' + tierInk[r.key] + '">' + r.name + '</span>' +
        '<span class="sm-bar"><i style="width:' + Math.round(r.pct / maxPct * 100) + '%;background:' + tierInk[r.key] + '"></i></span>' +
        '<b class="sm-rp">' + r.pct + '%</b></div>';
    }).join('');

    var ownedRows = rates.map(function (r) {
      var tierItems = (window.Mascot && Store.mascotList ? Store.mascotList().filter(function (m) { return Mascot.tier(m.id).key === r.key; }) : []);
      var own = tierItems.filter(function (m) { return Store.isMascotUnlocked(m.id); }).length;
      return '<div class="sm-orow"><span class="sm-orn" style="background:' + tierColor[r.key] + ';color:' + tierInk[r.key] + '">' + r.name + '</span>' +
        '<b>' + own + ' / ' + tierItems.length + '</b></div>';
    }).join('');
    var resultHtml = '';
    if (res && res.results) {
      var cards = res.results.map(function (r, i) {
        if (!r) return '';
        var t = (window.Mascot ? Mascot.tierList().filter(function (x) { return x.key === r.tier; })[0] : null) || { bg: '#F4EFE6', edge: '#E4DACA', ink: '#6B6156', name: r.tierName };
        return '<div class="sm-card pop" style="--smb:' + t.bg + ';--sme:' + t.edge + ';--smk:' + t.ink + ';animation-delay:' + (i * 90) + 'ms">' +
          '<span class="sm-crar">' + E(r.tierName) + '</span>' +
          '<span class="sm-cpet">' + pet(r.mascot ? r.mascot.id : Store.mascotId(), 52, 'pet') + '</span>' +
          '<span class="sm-cnm">' + E(r.mascot ? r.mascot.name : '—') + '</span>' +
          (r.dup ? '<span class="sm-cdup">중복 · 코인 +' + r.refund + '</span>' : '<span class="sm-cnew">새 캐릭터!</span>') +
          '</div>';
      }).join('');
      resultHtml = '<div class="sm-result"><div class="sm-rh">소환 결과</div>' +
        '<div class="sm-grid">' + cards + '</div>' +
        '<button class="btn" data-act="summon:close">확인</button></div>';
    }

    var one = '코인 ' + price.coin.toLocaleString('ko-KR');
    var ten = '코인 ' + price.tenCoin.toLocaleString('ko-KR');

    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">희귀 캐릭터 소환</span>', right: '코인 ' + Store.coins().toLocaleString('ko-KR') }) +
      '<div class="body">' +
        '<div class="sm-hero">' +
          '<span class="sm-orbit"><span class="sm-orb">' + I('sparkle', 30, 1.7) + '</span></span>' +
          '<div class="sm-ht"><b>희귀 이상 캐릭터가 나와요</b><em>이미 가진 캐릭터가 나오면 코인으로 돌려드려요</em></div>' +
        '</div>' +
        '<div class="sm-rates"><div class="sm-rh">등급별 확률</div>' + rateRows +
          '<div class="sm-pity">' + I('info', 13, 2) + ' ' + price.pity + '회 안에 전설 이상 1종 보장 · 10회 소환은 에픽 이상 1종 보장</div></div>' +
        '<div class="sm-buys">' +
          '<button class="sm-buy one" data-act="summon:go" data-n="1"><span class="sm-bl">1회 소환</span><span class="sm-bp">' + one + '</span></button>' +
          '<button class="sm-buy ten" data-act="summon:go" data-n="10"><span class="sm-bl">10회 소환</span><span class="sm-bp">' + ten + '</span></button>' +
        '</div>' +
        '<div class="sm-have">보유 소환권 <b>' + tickets + '</b>개 · 소환하면 소환권부터 써요</div>' +
        '<div class="sm-own">' +
          '<div class="sm-oh">등급별 보유 현황</div>' +
          ownedRows + '</div>' +
        '<div class="sm-tip"><span class="sm-tiprow">' + I('info', 13, 2) + '<span>소환권은 상점에서 코인 300 또는 ₩1,900에 살 수 있어요</span></span>' +
          '<button class="sm-shop" data-act="shop:open">상점에서 소환권 사기</button></div>' +
        resultHtml +
      '</div>' +
      '</section>';
  }

  /* ---------- 퀴즈 패스 (일반 · 1:1 대결 두 트랙) ---------- */
  function pass() {
    var tab = App.passTab === 'pvp' ? 'pvp' : 'normal';
    var head = '<div class="passtabs">' +
      '<button class="passtab' + (tab === 'normal' ? ' on' : '') + '" data-act="pass:tab" data-v="normal">일반 패스</button>' +
      '<button class="passtab' + (tab === 'pvp' ? ' on' : '') + '" data-act="pass:tab" data-v="pvp">1:1 대결 패스</button>' +
      '</div>';
    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">퀴즈 패스</span>', right: tab === 'pvp' ? Store.pvpPassState().pts + 'P' : ('Lv.' + Store.passState().level + ' / ' + Store.passState().max) }) +
      '<div class="body" style="padding-top:4px">' + head +
        (tab === 'pvp' ? pvpPassBody() : normalPassBody()) +
        '<div style="height:12px"></div>' +
      '</div>' +
      '</section>';
  }

  function normalPassBody() {
    var st = Store.passState();
    var claimable = Store.passClaimable();
    var rows = '';
    st.tiers.forEach(function (t) {
      var freeState = t.freeClaimed ? 'claimed' : (t.unlocked ? 'ready' : 'lock');
      var paidState = t.paidClaimed ? 'claimed' : (!st.premium ? 'lockprem' : (t.unlocked ? 'ready' : 'lock'));
      rows += '<div class="tier' + (t.unlocked ? ' on' : '') + '">' +
        '<div class="tlv">Lv.' + t.level + '</div>' +
        '<button class="rw ' + freeState + '" data-act="pass:claim" data-tier="' + t.tier + '" data-paid="0"' + (freeState === 'ready' ? '' : ' disabled') + '>' +
          '<span class="rwl">무료</span><span class="rwv">' + rewardLabel(t.free) + '</span>' +
          '<span class="rws">' + (t.freeClaimed ? I('check', 12, 2.6) : (t.unlocked ? '받기' : I('lock', 12, 2.2))) + '</span></button>' +
        '<button class="rw paid ' + paidState + '" data-act="pass:claim" data-tier="' + t.tier + '" data-paid="1"' + (paidState === 'ready' ? '' : ' disabled') + '>' +
          '<span class="rwl">프리미엄</span><span class="rwv">' + rewardLabel(t.paid) + '</span>' +
          '<span class="rws">' + (t.paidClaimed ? I('check', 12, 2.6) : (!st.premium ? I('lock', 12, 2.2) : (t.unlocked ? '받기' : I('lock', 12, 2.2)))) + '</span></button>' +
        '</div>';
    });
    return '<div class="pass-head">' +
        '<div class="ph-l"><div class="ph-k">' + E(st.seasonLabel) + '</div>' +
        '<div class="ph-t">' + E(st.range) + ' · D-' + st.dday + ' · 패스 포인트가 쌓이면 단계가 열려요</div></div>' +
        '<div class="ph-r"><b>' + st.level + ' / ' + st.max + '</b><span>패스 레벨</span></div>' +
      '</div>' +
      '<div class="pass-pts"><span>패스 포인트 <b>' + st.pts.toLocaleString('ko-KR') + '</b>P</span>' +
        '<em>' + (st.maxed ? '이번 시즌 최고 단계 달성!' : ('다음 단계까지 ' + st.nextLeft + 'P')) + '</em></div>' +
      (claimable > 0
        ? '<div class="pass-ready"><span>받을 수 있는 보상이 <b>' + claimable + '개</b> 있어요</span>' +
          '<button class="pass-all" data-act="pass:claimall">모두 받기 (' + claimable + ')</button></div>'
        : '') +
      '<div class="pass-cols"><span>무료 보상</span><span>' + (st.premium ? '프리미엄 · 해제됨' : '프리미엄 · 잠금') + '</span></div>' +
      '<div class="tiers">' + rows + '</div>' +
      (st.premium
        ? '<div class="pass-buy done">프리미엄 패스 사용 중</div>'
        : '<button class="cta" data-act="pass:premium">프리미엄 해제 · ₩4,900 (테스트)</button>');
  }

  function pvpPassBody() {
    var st = Store.pvpPassState();
    var rows = '';
    st.tiers.forEach(function (t, idx) {
      var need = (idx + 1) * Store.PVP_PASS_STEP;
      var freeState = t.freeClaimed ? 'claimed' : (t.unlocked ? 'ready' : 'lock');
      var paidState = t.paidClaimed ? 'claimed' : (!st.premium ? 'lockprem' : (t.unlocked ? 'ready' : 'lock'));
      rows += '<div class="tier' + (t.unlocked ? ' on' : '') + '">' +
        '<div class="tlv">' + (idx + 1) + '</div>' +
        '<button class="rw ' + freeState + '" data-act="pvppass:claim" data-tier="' + t.tier + '" data-paid="0"' + (freeState === 'ready' ? '' : ' disabled') + '>' +
          '<span class="rwl">무료</span><span class="rwv">' + rewardLabel(t.free) + '</span>' +
          '<span class="rws">' + (t.freeClaimed ? I('check', 12, 2.6) : (t.unlocked ? '받기' : need + 'P')) + '</span></button>' +
        '<button class="rw paid ' + paidState + '" data-act="pvppass:claim" data-tier="' + t.tier + '" data-paid="1"' + (paidState === 'ready' ? '' : ' disabled') + '>' +
          '<span class="rwl">프리미엄</span><span class="rwv">' + rewardLabel(t.paid) + '</span>' +
          '<span class="rws">' + (t.paidClaimed ? I('check', 12, 2.6) : (!st.premium ? I('lock', 12, 2.2) : (t.unlocked ? '받기' : need + 'P'))) + '</span></button>' +
        '</div>';
    });
    return '<div class="pass-head pvp">' +
        '<div class="ph-l"><div class="ph-k">시즌 1 · 1:1 대결</div>' +
        '<div class="ph-t">대결을 한 판 끝낼 때마다 포인트가 쌓여요</div></div>' +
        '<div class="ph-r"><b>' + st.pts + '</b><span>대결 포인트</span></div>' +
      '</div>' +
      '<div class="pvp-passbar">' +
        '<div class="ppb-top"><span>' + st.tier + '단계</span>' +
          '<em>' + (st.maxed ? '마지막 단계 완료' : '다음 단계까지 ' + st.nextLeft + 'P') + '</em></div>' +
        '<div class="bar"><i style="width:' + Math.round((st.into / st.step) * 100) + '%"></i></div>' +
        '<div class="ppb-cap">참가 +10P · 정답 1개 +3P · 승리 +15P · 무승부 +8P · 패배 +3P</div>' +
      '</div>' +
      '<div class="pass-cols"><span>무료 보상</span><span>' + (st.premium ? '프리미엄 · 해제됨' : '프리미엄 · 잠금') + '</span></div>' +
      '<div class="tiers">' + rows + '</div>' +
      (st.premium
        ? '<div class="pass-buy done">프리미엄 패스 사용 중 · 대결 보상에도 적용</div>'
        : '<button class="cta" data-act="pass:premium">프리미엄 해제 · ₩4,900 (테스트)</button>');
  }

  /* ---------- 상점 (v1.7.0 #7551 — 3열 네모 카드 타일) ---------- */
  /* 섹션 배너 아래 3열 타일. 큰 상품(올인원 광고 스킵·패스)은 가로 와이드 특가 카드로 따로 둔다. */
  var SHOP_SEC = [
    { key: 'item', title: '힌트 아이템', sub: '문제를 풀 때 바로 써요',
      ids: ['syll1', 'syll5', 'remove5', 'meaning5', 'time5', 'double3', 'shield2', 'chestspeed', 'chestauto7'] },
    { key: 'char', title: '캐릭터 · 조각', sub: '조각을 모아 레벨업',
      ids: ['summon_ticket', 'shard10', 'shard30', 'char_epic', 'char_legend', 'char_myth'] },
    { key: 'etc', title: '꾸미기', sub: '테마와 스킨', ids: ['theme-paper'] }
  ];
  var SHOP_ICON = {
    syll1: 'syll', syll5: 'syll', remove5: 'remove', meaning5: 'meaning', time5: 'time',
    double3: 'double', shield2: 'shield', summon_ticket: 'summon', shard10: 'shard', shard30: 'shard',
    char_epic: 'summon', char_legend: 'summon', char_myth: 'summon', 'theme-paper': 'meaning',
    pass: 'pass', chestspeed: 'chestspeed', chestauto7: 'chestauto', skipallads: 'ads'
  };
  /* v1.7.9 #8651 — 광고(보상형) 표시 문구: 진행 전에는 필요 횟수, 진행 중에는 누적 진행도 */
  function shopAdLabel(prog, need) {
    return (prog > 0) ? ('광고 ' + prog + '/' + need) : ('광고 ' + need + '회');
  }
  /* v1.7.9 #8651 — 타일 안에 코인·현금 금액을 둘 다, 광고로 살 수 있으면 광고 아이콘+횟수까지 표시.
     타일을 누르면 바텀시트에서 결제 수단(코인 · 현금 · 보상형 광고)을 고른다. */
  function shopTile(p) {
    var coin = p.coinPrice || (p.currency === 'coin' ? p.price : p.coin) || 0;
    var krw = p.krw || (p.currency === 'krw' ? p.price : 0) || 0;
    var canCoin = coin > 0 && !p.cashOnly;
    var labels = '';
    if (canCoin) labels += '<span class="st-b coin"><i>' + I('coin', 12, 2) + '</i>' + Number(coin).toLocaleString('ko-KR') + '</span>';
    if (krw > 0) labels += '<span class="st-b krw">₩' + Number(krw).toLocaleString('ko-KR') + '</span>';
    if (!labels) labels = '<span class="st-b coin">구매</span>';
    var dual = canCoin && krw > 0;
    var adNeed = p.ad ? 1 : 0;
    var k = SHOP_ICON[p.id] || (p.item || 'coin');
    return '<button class="st-tile ' + ItemIcon.tone(k) + '" data-act="shop:tile" data-id="' + E(p.id) + '" aria-label="' + E(p.name) + '">' +
      (p.badge ? '<span class="st-badge">' + E(p.badge) + '</span>' : '') +
      (adNeed ? '<span class="st-ad">' + I('ad', 11, 2) + '<b>광고 ' + adNeed + '회</b></span>' : '') +
      '<span class="st-name">' + E(p.name) + '</span>' +
      '<span class="st-art">' + ItemIcon.pic(k, 46) + '</span>' +
      (p.item ? '<span class="st-own">보유 ' + Store.itemCount(p.item) + '</span>' : '') +
      '<span class="st-bs' + (dual ? ' dual' : '') + '">' + labels + '</span></button>';
  }
  /* v1.7.2 #7764 — 상점 캐릭터·조각 섹션의 '오늘의 특정 캐릭터 조각' 3칸 + 갱신 버튼
     v1.7.9 #8651 — 등급별 차등 가격(노멀 < 희귀 < 에픽 < 전설 < 초월) · 코인+현금 금액 병기 ·
     광고로 살 수 있는 등급(노멀 1 · 희귀 3 · 에픽 5회)은 광고 아이콘과 필요 횟수/진행도 표시 */
  function shopOfferBlock() {
    var os = Store.shopOfferState();
    var cd = os.cooldownLeft > 0;
    var btnTxt = cd ? ('남은 ' + Store.mmss(os.cooldownLeft)) : ('갱신 ' + os.dayLeft + '/' + os.max);
    var tiles = os.list.map(function (o) {
      var t = o.tier || { bg: '#F4EFE6', edge: '#E4DACA', ink: '#6B6156', name: '노멀' };
      var adTxt = shopAdLabel(o.prog, o.adNeed);
      return '<button class="of-tile' + (o.sold ? ' sold' : '') + '" data-act="shop:offer" data-i="' + o.i + '"' +
        ' style="--obg:' + t.bg + ';--oedge:' + t.edge + ';--oink:' + t.ink + '" aria-label="' + E(o.name) + ' 조각 ' + o.n + '개">' +
        '<span class="of-tier">' + E(t.name || '노멀') + '</span>' +
        ((o.adNeed && !o.sold) ? '<span class="of-ad' + (o.prog > 0 ? ' on' : '') + '" aria-label="' + adTxt + '">' + I('ad', 10, 2.2) + '<b>' + E(adTxt) + '</b></span>' : '') +
        '<span class="of-pet">' + pet(o.id, 42, 'pet') + '</span>' +
        '<span class="of-name">' + E(o.name) + '</span>' +
        '<span class="of-n">' + o.n + '조각</span>' +
        (o.sold
          ? '<span class="of-done">' + I('check', 11, 2.4) + '구매 완료</span>'
          : '<span class="of-prices">' +
              '<span class="of-price coin"><i>' + I('coin', 10, 2.2) + '</i>' + Number(o.coin).toLocaleString('ko-KR') + '</span>' +
              '<span class="of-price krw">₩' + Number(o.krw).toLocaleString('ko-KR') + '</span>' +
            '</span>') +
        '</button>';
    }).join('');
    return '<div class="of-block">' +
      '<div class="of-head"><span class="of-ttl">' + I('sparkle', 13, 2) + '오늘의 캐릭터 조각</span>' +
        '<em>1회 구매</em>' +
        '<button class="of-refresh' + (cd ? ' cd' : '') + '" data-act="shop:offerrefresh">' +
          I('refresh', 13, 2) + '<b>' + E(btnTxt) + '</b></button></div>' +
      '<div class="of-grid">' + tiles + '</div></div>';
  }
  /* v1.7.9 #8651 — 캐릭터 조각 상세 설명(해금 + Lv.1~100 레벨업 능력치 상승) */
  function shardGuide(extra) {
    return '<div class="sh-guide">' +
      '<div class="sg-t">' + I('sparkle', 13, 2) + '캐릭터 조각은 이렇게 쓰여요</div>' +
      '<ul class="sg-l">' +
        '<li><b>미보유 캐릭터</b> — 조각을 등급별 필요 수만큼 모으면 <b>해금</b>돼요. (노멀 10 · 희귀 20 · 에픽 30 · 전설 40 · 초월 50개)</li>' +
        '<li><b>보유 중인 캐릭터</b> — 조각과 코인으로 <b>Lv.1~100 레벨업</b>에 쓰이고, 레벨이 오를수록 <b>능력치가 상승</b>해요(점수·코인·콤보·대결 시간).</li>' +
        (extra ? '<li>' + extra + '</li>' : '') +
      '</ul></div>';
  }
  /* v1.7.3 #7851 — 상점 맨 위 일일 무료 보상 배너(광고 보고 받기 · 하루 3회) */
  function shopAdBanner() {
    var st = Store.shopAdState();
    return '<div class="shop-adfree' + (st.left ? '' : ' done') + '">' +
      '<span class="saf-ic">' + I('gift', 20, 1.9) + '</span>' +
      '<span class="saf-tx"><b>광고 보고 무료 보상 받기</b><em>코인 +' + st.coins + ' & 랜덤 조각 +1 · 오늘 ' + st.used + ' / ' + st.max + '</em></span>' +
      (st.left
        ? '<button class="saf-btn" data-act="shop:adfree">보기</button>'
        : '<span class="saf-done">완료</span>') +
      '</div>';
  }
  function shop() {
    var items = Store.shopItems();
    var byId = {};
    items.forEach(function (p) { byId[p.id] = p; });
    var wide = ['skipallads', 'pass'].map(function (id) {
      var p = byId[id];
      if (!p) return '';
      var krw = p.krw || (p.currency === 'krw' ? p.price : 0) || 0;
      return '<button class="st-wide ' + ItemIcon.tone(SHOP_ICON[id]) + '" data-act="shop:buy" data-id="' + E(p.id) + '" data-method="krw">' +
        '<span class="sw-art">' + ItemIcon.pic(SHOP_ICON[id], 46) + '</span>' +
        '<span class="sw-tx"><b>' + E(p.name) + '</b><em>' + E(p.desc) + '</em></span>' +
        '<span class="sw-p">₩' + Number(krw).toLocaleString('ko-KR') + '</span></button>';
    }).join('');
    var secs = SHOP_SEC.map(function (sec) {
      var tiles = sec.ids.map(function (id) { return byId[id] ? shopTile(byId[id]) : ''; }).join('');
      if (!tiles) return '';
      return '<div class="st-sec"><div class="st-head"><b>' + E(sec.title) + '</b><em>' + E(sec.sub) + '</em></div>' +
        (sec.key === 'char' ? shopOfferBlock() : '') +
        '<div class="st-grid">' + tiles + '</div></div>';
    }).join('');
    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">상점</span>', right: '코인 ' + Store.coins().toLocaleString('ko-KR') }) +
      '<div class="body shopv2">' +
        shopAdBanner() +
        '<div class="shop-wallet"><span class="sw-i">' + I('coin', 16, 1.8) + '</span>' +
          '<b>' + Store.coins().toLocaleString('ko-KR') + '</b><span class="sw-l">코인</span>' +
          '<div class="sw-h"><span>음절 ' + Store.itemCount('syll') + '</span><span>오답 ' + Store.itemCount('remove') + '</span>' +
            '<span>뜻 ' + Store.itemCount('meaning') + '</span><span>시간 ' + Store.itemCount('time') + '</span>' +
            '<span>2배 ' + Store.itemCount('double') + '</span><span>보호 ' + Store.itemCount('shield') + '</span>' +
            '<span>소환권 ' + Store.itemCount('summon') + '</span></div></div>' +
        '<div class="st-sec"><div class="st-head"><b>특가</b><em>한 번에 챙기는 상품</em></div>' +
          '<div class="st-wides">' + wide + '</div></div>' +
        secs +
        '<div class="shop-note">패스는 현금 결제 전용 · 아이템은 코인·현금·광고로 받을 수 있어요<br>결제는 스토어 등록 전이라 테스트 구매로 동작합니다</div>' +
        '<div style="height:12px"></div>' +
      '</div>' +
      '</section>';
  }
  /* 상품 하나의 결제 수단 고르기 시트 (#7750) */
  function shopSheet(id) {
    var p = Store.shopItems().filter(function (x) { return x.id === id; })[0];
    if (!p) return '<div class="sh-t">상점</div>';
    var coin = p.coinPrice || (p.currency === 'coin' ? p.price : p.coin) || 0;
    var krw = p.krw || (p.currency === 'krw' ? p.price : 0) || 0;
    var k = SHOP_ICON[p.id] || (p.item || 'coin');
    var opts = '';
    if (coin > 0 && !p.cashOnly) opts +=
      '<button class="shopopt coin" data-act="shop:buy" data-id="' + E(p.id) + '" data-method="coin">' +
        '<span class="so-l"><i>' + I('coin', 16, 1.9) + '</i>코인으로 구매</span><b>' + Number(coin).toLocaleString('ko-KR') + ' 코인</b></button>';
    if (krw > 0) opts +=
      '<button class="shopopt krw" data-act="shop:buy" data-id="' + E(p.id) + '" data-method="krw">' +
        '<span class="so-l">현금으로 구매</span><b>₩' + Number(krw).toLocaleString('ko-KR') + '</b></button>';
    if (p.ad) opts +=
      '<button class="shopopt ad" data-act="shop:ad" data-k="' + E(p.ad) + '">' +
        '<span class="so-l"><i>' + I('ad', 16, 2) + '</i>광고 보고 받기</span><b>무료</b></button>';
    /* v1.7.9 #8651 — 캐릭터 조각 상품(10개/30개) 상세 시트에 조각 쓰임 설명 */
    var guide = p.shard ? shardGuide('이 상품은 <b>지금 장착한 캐릭터</b>의 조각 ' + p.shard + '개를 바로 드려요.') : '';
    return '<div class="sh-t">상품 구매</div>' +
      '<div class="sh-prod ' + ItemIcon.tone(k) + '"><span class="sp-art">' + ItemIcon.pic(k, 54) + '</span>' +
        '<span class="sp-tx"><b>' + E(p.name) + '</b><em>' + E(p.desc) + '</em>' +
        (p.item ? '<span class="sp-own">보유 ' + Store.itemCount(p.item) + '개</span>' : '') + '</span></div>' +
      guide +
      '<div class="shopopt-wrap">' + opts + '</div>' +
      (p.krw > 0 ? '<div class="shopopt-note">현금 결제는 스토어 등록 전이라 테스트 구매로 동작해요</div>' : '') +
      '<div class="btnrow" style="margin-top:12px"><button class="btn flat" data-act="sheet:close">닫기</button></div>';
  }
  /* 오늘의 특정 캐릭터 조각 상세 시트 (#7764 · v1.7.9 #8651) */
  function shopOfferSheet(i) {
    var o = Store.shopOfferList().filter(function (x) { return x.i === Number(i); })[0];
    if (!o) return '<div class="sh-t">캐릭터 조각</div>';
    var t = o.tier || { name: '노멀' };
    if (o.sold) {
      return '<div class="sh-t">' + E(o.name) + ' 조각</div>' +
        '<div class="sh-s">오늘은 이미 구매했어요 · 갱신하면 다시 살 수 있어요</div>' +
        '<div class="btnrow" style="margin-top:12px"><button class="btn flat" data-act="sheet:close">닫기</button></div>';
    }
    var guide = o.unlocked
      ? shardGuide('<b>' + E(o.name) + '</b> — 보유 중(Lv.' + o.lv + ' / 100) · 다음 레벨까지 조각 ' + Store.charShardNeed(o.lv, o.rarity) + '개가 필요해요. 지금 보유 조각 ' + o.shards + '개.')
      : shardGuide('<b>' + E(o.name) + '</b> — 아직 보유하지 않았어요. ' + E(t.name) + ' 등급 해금까지 조각 ' + o.need + '개 중 지금 <b>' + o.shards + '개</b>를 모았어요. 해금한 뒤에도 조각은 <b>Lv.1~100 레벨업</b>에 쓰여요.');
    var opts = '';
    if (o.adNeed > 0) {
      var adTxt = shopAdLabel(o.prog, o.adNeed);
      opts +=
        '<button class="shopopt ad" data-act="shop:offerad" data-i="' + o.i + '">' +
          '<span class="so-l"><i>' + I('ad', 16, 2) + '</i>광고 보고 받기</span>' +
          '<b class="so-prog">진행 ' + o.prog + ' / ' + o.adNeed + '</b></button>';
    }
    opts +=
      '<button class="shopopt coin" data-act="shop:offerbuy" data-i="' + o.i + '" data-method="coin">' +
        '<span class="so-l"><i>' + I('coin', 16, 1.9) + '</i>코인으로 구매</span><b>' + Number(o.coin).toLocaleString('ko-KR') + ' 코인</b></button>' +
      '<button class="shopopt krw" data-act="shop:offerbuy" data-i="' + o.i + '" data-method="krw">' +
        '<span class="so-l">현금으로 구매</span><b>₩' + Number(o.krw).toLocaleString('ko-KR') + '</b></button>';
    return '<div class="sh-t">' + E(o.name) + ' 조각 ' + o.n + '개</div>' +
      '<div class="sh-s">' + E(t.name) + ' 등급 · ' +
        (o.unlocked ? ('Lv.' + o.lv + ' 캐릭터 · 보유 중') : ('미보유 · 해금까지 ' + o.shards + ' / ' + o.need + '조각')) +
        ' · 1회 구매</div>' +
      guide +
      '<div class="shopopt-wrap">' + opts + '</div>' +
      '<div class="shopopt-note">' +
        (o.adNeed > 0 ? ('광고를 ' + o.adNeed + '회 끝까지 보면 ' + E(o.name) + ' 조각 ' + o.n + '개를 받아요 · 진행도는 저장돼요<br>') : ('전설·초월 등급은 광고 구매 없이 코인으로만 살 수 있어요<br>')) +
        '구매하면 ' + E(o.name) + ' 조각 ' + o.n + '개가 바로 들어와요</div>' +
      '<div class="btnrow" style="margin-top:12px"><button class="btn flat" data-act="sheet:close">닫기</button></div>';
  }
  /* 캐릭터 조각 갱신 시트 — 코인 150 또는 보상형 광고 (#7764) */
  function shopRefreshSheet() {
    var os = Store.shopOfferState();
    if (os.cooldownLeft > 0) {
      return '<div class="sh-t">갱신 대기 중</div>' +
        '<div class="sh-s">하루 10번 갱신해서 1시간 뒤에 다시 갱신할 수 있어요</div>' +
        '<div class="of-cd">' + I('clock', 16, 2) + '<b>남은 시간 ' + Store.mmss(os.cooldownLeft) + '</b></div>' +
        '<div class="btnrow" style="margin-top:12px"><button class="btn flat" data-act="sheet:close">닫기</button></div>';
    }
    return '<div class="sh-t">캐릭터 조각 갱신</div>' +
      '<div class="sh-s">오늘 ' + os.dayLeft + ' / ' + os.max + '번 남았어요 · 새 캐릭터 3칸으로 바뀌어요</div>' +
      '<div class="shopopt-wrap">' +
        '<button class="shopopt coin" data-act="shop:offerrefreshok" data-how="coin">' +
          '<span class="so-l"><i>' + I('coin', 16, 1.9) + '</i>코인으로 갱신</span><b>' + Number(os.coin).toLocaleString('ko-KR') + ' 코인</b></button>' +
        '<button class="shopopt ad" data-act="shop:offerrefreshok" data-how="ad">' +
          '<span class="so-l">광고 보고 갱신</span><b>무료</b></button>' +
      '</div>' +
      '<div class="shopopt-note">하루 10번 갱신하고 나면 1시간 뒤에 다시 열려요 · 날짜가 바뀌면 초기화</div>' +
      '<div class="btnrow" style="margin-top:12px"><button class="btn flat" data-act="sheet:close">닫기</button></div>';
  }

  /* ---------- 프로필 ---------- */
  function profile() {
    var p = Store.profileStats();
    /* #5483 — 로그인한 구글 이메일(어드민이 이메일로 편지를 보낼 때 쓰는 값)을 보여 준다 */
    var myEmail = (Store.myEmail ? Store.myEmail() : '') || '';
    var rows = [
      ['레벨', 'Lv.' + p.level, 'xp'],
      ['총 상식력', p.score.toLocaleString('ko-KR'), 'sparkle'],
      ['대결 수', p.battles, 'swords'],
      ['승리 수', p.wins, 'medal'],
      ['승률', p.winRate + '%', 'chart'],
      ['정확도', p.accuracy + '%', 'check'],
      ['트로피', p.trophies, 'ticket'],
      ['도감 해금', p.words + ' / ' + p.total, 'note']
    ];
    var grid = rows.map(function (r) {
      return '<div class="pf-cell"><span class="pf-i">' + I(r[2], 14, 1.9) + '</span>' +
        '<span class="pfr-k">' + r[0] + '</span><b class="pf-v">' + r[1] + '</b></div>';
    }).join('');
    var tier = p.tier || { name: '노멀', bg: '#F4EFE6', edge: '#E4DACA', ink: '#6B6156' };
    var bon = p.bonus || {};
    var bonTxt = [];
    if (bon.score) bonTxt.push('점수 +' + Math.round(bon.score * 100) + '%');
    if (bon.coins) bonTxt.push('코인 +' + Math.round(bon.coins * 100) + '%');
    if (bon.combo) bonTxt.push('콤보 +' + Math.round(bon.combo * 100) + '%');
    if (bon.pvpTime) bonTxt.push('시간 +' + (Math.round(bon.pvpTime * 10) / 10) + '초');
    /* v1.5.5 #6079 — 40종 캐릭터 도감 그리드는 독립 화면('캐릭터 도감')으로 옮기고,
       프로필에는 지금 장착한 캐릭터 요약과 바로가기만 남긴다. */
    var my = p.char || Store.charState(Store.mascotId()) || {};
    var myBonus = Store.charBonus(Store.mascotId()) || {};
    var myStats = Store.charStats ? Store.charStats(Store.mascotId()) : {};
    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">프로필</span>', right: '코인 ' + p.coins.toLocaleString('ko-KR') }) +
      '<div class="body" style="padding-top:4px">' +
        '<div class="pfr-top">' +
          '<div class="pf-av" style="background:' + tier.bg + ';border-color:' + tier.edge + '">' + pet(p.mascot, 68, 'pet pf-pet') + '</div>' +
          '<div class="pfr-tierrow"><span class="pfr-tier" style="background:' + tier.bg + ';color:' + tier.ink + ';border-color:' + tier.edge + '">' + E(tier.name) + '</span>' +
            '<span class="pf-bonus">' + E(bonTxt.join(' · ') || '능력치 없음') + '</span></div>' +
          '<button class="pf-nick" data-act="profile:nick">' + E(p.nick) + I('pencil', 13, 1.9) + '</button>' +
          '<button class="pf-id" data-act="profile:copy" title="ID 복사">ID ' + E(String(p.uid).slice(0, 18)) + I('copy', 13, 1.9) + '</button>' +
          '<div class="pf-mail' + (myEmail ? '' : ' guest') + '">' + I('mail', 13, 1.9) + '<span>' + E(myEmail || '게스트(미로그인)') + '</span></div>' +
          '<div class="pf-xp"><div class="bar"><i style="width:' + Math.round(p.xpCur / p.xpNeed * 100) + '%"></i></div>' +
            '<span>' + p.xpCur + ' / ' + p.xpNeed + ' XP</span></div>' +
        '</div>' +
        '<button class="pvl-row" data-act="nav:leaderboard" style="margin:0 0 10px">' +
          '<span class="plr-ic">' + I('medal', 18, 1.9) + '</span>' +
          '<span class="plr-tx"><b>전체 랭킹</b><em>' + Leaderboard.myRankText() + '</em></span>' +
          '<span class="plr-go">' + I('chev', 15, 2.4) + '</span></button>' +
        '<div class="pf-grid">' + grid + '</div>' +
        '<div class="pf-hero">' +
          '<span class="ph-b">대표 캐릭터(앱 아이콘·인트로)</span>' +
          '<span class="ph-n">' + E(Store.charName(Store.heroId())) + '</span>' +
          '<button class="ph-btn" data-act="profile:hero">지금 캐릭터로 바꾸기</button>' +
        '</div>' +
        '<div class="pf-char">' +
          '<div class="pfc-h"><b>내 캐릭터</b><span>' + p.mascotCount + ' / ' + p.mascotTotal + ' 해금</span></div>' +
          '<div class="pfc-main">' +
            '<span class="pfc-av">' + pet(Store.mascotId(), 54, 'pet') + '</span>' +
            '<span class="pfc-tx"><b>' + E(my.name || '내 캐릭터') + '</b>' +
              '<em>Lv.' + (my.lv || 1) + ' / ' + (my.cap || 100) + '</em>' +
              '<span>점수 +' + Math.round((myBonus.score || 0) * 100) + '% · 코인 +' + Math.round((myBonus.coins || 0) * 100) + '% · 시간 +' + (Math.round((myBonus.pvpTime || 0) * 10) / 10) + '초' +
                (myStats.plays ? ' · ' + myStats.plays + '판 함께' : '') + '</span></span>' +
          '</div>' +
          '<div class="pfc-btns">' +
            '<button class="pfc-b" data-act="nav:char">' + I('xp', 15, 2) + '캐릭터 성장</button>' +
            '<button class="pfc-b" data-act="nav:dex">' + I('grid', 16, 2) + '캐릭터 도감</button>' +
          '</div>' +
        '</div>' +
        '<div class="pf-foot">' + (Store.state.skipAllAds ? '올인원 광고 스킵 사용 중 · ' : '') + (p.premium ? '프리미엄 패스 사용 중' : '무료 이용 중') + '</div>' +
        '<div style="height:12px"></div>' +
      '</div>' +
      '</section>';
  }

  /* ============================================================
     v1.5.5 #6079 — 캐릭터 도감 (프로필에서 분리한 독립 화면)
     · 40종 전체를 등급별로 묶고, 보유/미보유·조각 진행률·★성급·Lv 를 한눈에
     · 모든 칸은 Store.charState(id) 의 최신 값을 그대로 읽는다 → 레벨업·초월·조각 완성 뒤
       돌아오면(그리고 render() 때마다) 바로 갱신된다 (#6113)
     · 칸을 누르면 상세 시트에서 장착·성장으로 이동 (#6128 이름도 여기서 보인다)
     ============================================================ */
  /** v1.7.2 #7655 — 도감 카드·캐릭터 정보 시트의 조각 줄: `보유 / 필요` (미해금=해금 조각, 만렙=MAX) */
  function shardLineOf(id) {
    var c = Store.charState(id);
    if (!c) return '';
    if (!Store.isMascotUnlocked(id)) return Store.shardCount(id) + ' / ' + Store.shardNeed(id);
    if (c.maxed) return 'MAX';
    return c.shards + ' / ' + c.shardNeed;
  }
  function dex() {
    var M = window.Mascot;
    var list = Store.charList ? Store.charList() : [];
    var total = list.length || 40;
    var got = list.filter(function (c) { return c.unlocked; }).length;
    var equipped = Store.mascotId();
    var my = Store.charState(equipped);
    var mb = Store.charBonus(equipped) || {};
    var ms = Store.charStats ? Store.charStats(equipped) : {};
    var shards = {};
    (Store.shardList ? Store.shardList() : []).forEach(function (x) { shards[x.id] = x; });
    var shardKinds = Object.keys(shards).length;

    var tiers = (M && M.tierList) ? M.tierList() : [];
    var secs = tiers.map(function (t) {
      var rows = list.filter(function (c) { return c.rarity === t.key; });
      if (!rows.length) return '';
      var have = rows.filter(function (c) { return c.unlocked; }).length;
      var cells = rows.map(function (c) {
        var on = c.id === equipped;
        var locked = !c.unlocked;
        /* #7655 — 도감 카드는 Lv.14 만 ( / 100 없이), 그 아래에 보유 / 필요 조각 */
        var sub = locked ? ('Lv.' + c.unlockLevel + ' 해금') : ('Lv.' + c.lv);
        var shTxt = locked
          ? (Store.shardCount(c.id) + ' / ' + Store.shardNeed(c.id))
          : (c.maxed ? 'MAX' : (c.shards + ' / ' + c.shardNeed));
        return '<button class="pet-cell' + (on ? ' on' : '') + (locked ? ' locked' : '') + '"' +
          ' data-act="dex:open" data-id="' + E(c.id) + '"' +
          ' style="--pbg:' + t.bg + ';--pedge:' + t.edge + '" aria-label="' + E(c.name) + '">' +
          '<span class="pc-num">' + c.num + '</span>' +
          '<span class="pc-pet">' + pet(c.id, 42, 'pet') + '</span>' +
          '<span class="pc-n">' + E(c.name) + '</span>' +
          '<span class="pc-t" style="color:' + t.ink + '">' + E(sub) + '</span>' +
          '<span class="pc-sh">' + E(shTxt) + '</span>' +
          (locked ? '<span class="pc-lock">' + I('lock', 11, 2.2) + '</span>' : '') +
          (on ? '<span class="pc-check">' + I('check', 11, 2.6) + '</span>' : '') +
          '</button>';
      }).join('');
      return '<section class="dx-sec">' +
        '<div class="dx-h" style="--tbg:' + t.bg + ';--tedge:' + t.edge + ';--tink:' + t.ink + '">' +
          '<span class="dx-t">' + E(t.name) + '</span>' +
          '<span class="dx-c">' + have + ' / ' + rows.length + ' 해금</span></div>' +
        '<div class="pet-grid">' + cells + '</div></section>';
    }).join('');

    var head = my
      ? '<div class="dx-top">' +
          '<span class="dx-av">' + pet(equipped, 52, 'pet') + '</span>' +
          '<span class="dx-tx"><b>' + E(my.name) + '</b>' +
            '<em>Lv.' + my.lv + ' 장착 중</em>' +
            '<span class="dx-sh">조각 ' + E(shardLineOf(equipped)) + '</span>' +
            '<span>점수 +' + Math.round((mb.score || 0) * 100) + '% · 코인 +' + Math.round((mb.coins || 0) * 100) + '% · 시간 +' + (Math.round((mb.pvpTime || 0) * 10) / 10) + '초' +
              (ms.plays ? ' · ' + ms.plays + '판 함께' : '') + '</span></span>' +
          '<button class="dx-go" data-act="nav:char">성장</button>' +
        '</div>'
      : '';

    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">캐릭터 도감</span>', right: got + ' / ' + total + ' 해금' }) +
      '<div class="body" style="padding-top:4px">' +
        head +
        '<div class="dx-guide">' + I('info', 13, 2) +
          '<span>' + (shardKinds ? shardKinds + '종 조각을 모으는 중이에요 · ' : '') +
            '캐릭터를 누르면 장착·성장으로 이동해요</span></div>' +
        secs +
        '<div style="height:14px"></div>' +
      '</div>' +
      '</section>';
  }

  /* 캐릭터 하나의 상세 시트 — 장착 · 성장 이동 · 조각 완성 */
  function dexSheet(id) {
    var c = Store.charState(id);
    if (!c) return '<div class="sh-t">캐릭터</div>';
    var t = c.tier || { name: '노멀', bg: '#F4EFE6', edge: '#E4DACA', ink: '#6B6156' };
    var b = Store.charBonus(id) || {};
    var st = Store.charStats ? Store.charStats(id) : {};
    var sh = Store.shardCount(id), need = Store.shardNeed(id);
    var locked = !Store.isMascotUnlocked(id);
    var on = Store.mascotId() === id;
    var full = sh >= need;

    var info = '<div class="dsh">' +
      '<span class="dsh-av" style="background:' + t.bg + ';border-color:' + t.edge + '">' + pet(id, 72, 'pet') + '</span>' +
      '<div class="dsh-tx">' +
        '<div class="dsh-top"><b>' + E(c.name) + '</b>' +
          '<span class="dsh-tier" style="background:' + t.bg + ';color:' + t.ink + ';border-color:' + t.edge + '">' + E(t.name) + '</span></div>' +
        '<em>' + (on ? '장착 중 · ' : '') + 'Lv.' + c.lv + ' / ' + c.cap + '</em>' +
        '<span class="dsh-sh">조각 ' + E(shardLineOf(id)) + '</span>' +
        '<span>점수 +' + Math.round((b.score || 0) * 100) + '% · 코인 +' + Math.round((b.coins || 0) * 100) + '% · 시간 +' + (Math.round((b.pvpTime || 0) * 10) / 10) + '초</span>' +
      '</div></div>';

    var rows = '<div class="ds-sec"><div class="ch-sh"><b>이 캐릭터 전적</b>' +
      '<span>' + (st.plays ? '함께한 ' + st.plays + '판' : '아직 기록이 없어요') + '</span></div>' +
      charRecord(st) + '</div>';

    var state = locked
      ? '<div class="dsn">' + I('lock', 13, 2.2) + '<span>' +
          (sh > 0
            ? (full ? '조각을 다 모았어요 — 아래에서 완성하면 바로 쓸 수 있어요'
                    : '조각 ' + sh + ' / ' + need + '개 · ' + (need - sh) + '개 더 모으면 완성돼요')
            : ('Lv.' + c.unlockLevel + '에 열려요 · 상자를 열면 조각이 나와요')) +
        '</span></div>' + (sh > 0
          ? '<div class="dsb"><i style="width:' + Math.min(100, Math.round(sh / need * 100)) + '%"></i></div>' : '')
      : '';

    var btns = '';
    if (!locked && !on) btns += '<button class="cta" data-act="dex:equip" data-id="' + E(id) + '">이 캐릭터 장착하기</button>';
    if (locked && full) btns += '<button class="cta" data-act="char:sharddone" data-id="' + E(id) + '">조각 완성하기</button>';
    if (!locked) btns += '<button class="btn flat" style="margin-top:8px" data-act="dex:char" data-id="' + E(id) + '">캐릭터 성장 보기</button>';

    return '<div class="sh-t">캐릭터 정보</div>' +
      info + state + rows +
      '<div style="margin-top:12px">' + btns + '</div>';
  }

  /* 캐릭터 전적 한 묶음 — 성장 화면과 도감 시트가 같은 모양을 쓴다 (#6139·#6147) */
  function recCell(k, v, sub) {
    return '<div class="ch-rec-c"><span>' + E(k) + '</span><b>' + E(String(v)) + '</b>' +
      (sub ? '<em>' + E(String(sub)) + '</em>' : '') + '</div>';
  }
  function modeRow(k, v) {
    return '<div class="ch-mode"><span>' + E(k) + '</span><b>' + E(String(v)) + '</b></div>';
  }
  function charRecord(st, opts) {
    opts = opts || {};
    var lose = Math.max(0, st.pvpPlays - st.pvpWins);
    var cells = recCell('함께한 판', st.plays + '판') +
      recCell('정답률', st.accuracy + '%') +
      recCell('최고 콤보', st.bestCombo) +
      recCell('1:1 전적', st.pvpWins + '승 ' + lose + '패', '승률 ' + st.pvpRate + '%') +
      recCell('누적 코인', Number(st.coins).toLocaleString('ko-KR')) +
      recCell('최고 점수', st.bestScore);
    var rows = modeRow('단계별 게임', st.stagePlays + '판 · 클리어 ' + st.stageClears + ' · 정답률 ' + st.stageRate + '%') +
      modeRow('주제별 게임', st.catPlays + '판 · 정답률 ' + st.catRate + '% · 주력 ' + (st.catMain || '—')) +
      modeRow('1:1 대결', st.pvpPlays + '판 · ' + st.pvpWins + '승 ' + lose + '패 · 승률 ' + st.pvpRate + '%');
    return '<div class="ch-rec">' + cells + '</div><div class="ch-modes">' + rows + '</div>';
  }

  /* ============================================================
     v1.5.4 — 캐릭터 성장 (1~6성 · 레벨 1~100 · 합성/초월권)
     ============================================================ */
  /* ---------- 캐릭터 성장 (v1.7.0 #7551 — 성급 없이 Lv.1~100, 조각+코인 레벨업) ---------- */
  function char() {
    var sel = (App.charSel && Store.charState(App.charSel)) ? Store.charState(App.charSel) : Store.charState(Store.mascotId());
    if (!sel) return '<section class="scr on">' + nav({ center: '<span class="ttl">캐릭터</span>' }) + '<div class="body"><div class="empty"><div class="t">캐릭터가 없어요</div></div></div></section>';
    var b = Store.charBonus(sel.id);
    var tier = sel.tier || { name: '노멀', bg: '#F4EFE6', edge: '#E4DACA', ink: '#6B6156' };
    var equipped = Store.mascotId() === sel.id;
    var cost = Store.charLevelCost(sel.id);
    var krw = Store.charLevelKrw();
    var adLeft = Store.charAdLeft();
    var need = sel.shardNeed, have = sel.shards;
    var pct = Math.min(100, Math.round(have / Math.max(1, need) * 100));
    var atCap = sel.lv >= sel.cap;
    var canUp = !atCap && have >= need;
    var needShard = Math.max(0, need - have);

    var stats = '<div class="ch2-stats">' +
      '<span class="c2s mint"><b>+' + Math.round(b.score * 100) + '%</b><em>점수</em></span>' +
      '<span class="c2s butter"><b>+' + Math.round(b.coins * 100) + '%</b><em>코인</em></span>' +
      '<span class="c2s peach"><b>+' + (Math.round((b.pvpTime || 0) * 10) / 10) + '초</b><em>시간</em></span></div>';

    var hero = '<div class="ch2-hero" style="--cbg:' + tier.bg + ';--cedge:' + tier.edge + ';--cink:' + tier.ink + '">' +
      '<div class="ch2-toprow"><span class="ch2-tier">' + E(tier.name) + '</span>' +
        (equipped ? '<span class="ch2-eq">장착 중</span>' : '<button class="ch2-eqb" data-act="char:equip" data-id="' + E(sel.id) + '">장착</button>') + '</div>' +
      '<div class="ch2-art">' + pet(sel.id, 104, 'pet') + '</div>' +
      '<div class="ch2-name">' + E(sel.name) +
        '<button class="ch2-ren" data-act="char:rename" data-id="' + E(sel.id) + '" aria-label="이름 바꾸기">' + I('pencil', 12, 2) + '</button></div>' +
      stats +
      '<div class="ch2-lvrow"><b>Lv.' + sel.lv + '</b><em>/ ' + sel.cap + '</em></div>' +
      '</div>';

    var shardCard = '<div class="ch2-shard">' +
      '<div class="c2s-top"><b>' + (atCap ? '최고 레벨' : '레벨업 조각') + '</b>' +
        '<em>' + (atCap ? 'Lv.' + sel.cap + ' 완료'
          : (have >= need ? '조각 ' + have + '개 · 레벨업 가능' : have + ' / ' + need)) + '</em></div>' +
      '<div class="c2s-bar"><i style="width:' + (atCap ? 100 : pct) + '%"></i></div>' +
      (atCap
        ? '<div class="ch2-cap">' + I('check', 15, 2.4) + '<span>Lv.' + sel.cap + ' · 최고 레벨이에요</span></div>'
        : '<button class="ch2-up' + (canUp ? '' : ' off') + '" data-act="char:lvlcoin" data-id="' + E(sel.id) + '">' +
            '<span class="cu-l">레벨업</span>' +
            '<span class="cu-p">' + (canUp ? '코인 ' + Number(cost).toLocaleString('ko-KR') : '조각 ' + needShard + '개 더') + '</span></button>') +
      (atCap ? '' : '<div class="ch2-subs">' +
        '<button class="ch2-sub ad' + (adLeft <= 0 ? ' off' : '') + '" data-act="char:lvlad" data-id="' + E(sel.id) + '">' +
          '<b>광고로 레벨업</b><em>' + (adLeft > 0 ? '오늘 ' + (Store.GROWTH.adPerDay - adLeft) + '/' + Store.GROWTH.adPerDay + '회' : '내일 다시') + '</em></button>' +
        '<button class="ch2-sub cash" data-act="char:lvlkrw" data-id="' + E(sel.id) + '">' +
          '<b>현금으로</b><em>₩' + Number(krw).toLocaleString('ko-KR') + '</em></button>' +
        '</div>') +
      '</div>';

    /* 보유·컬렉션 — 네모 카드 그리드 */
    var list = Store.charList();
    var cards = list.map(function (c) {
      var t = c.tier || tier;
      var lv = c.lv || 1;
      var sc = c.shards || 0;
      var sn = c.unlocked ? (c.maxed ? 0 : c.shardNeed) : Store.shardNeed(c.id);
      var can = c.unlocked && lv < c.cap && sc >= sn;
      var pctCard = c.unlocked && c.maxed ? 100 : Math.min(100, Math.round(sc / Math.max(1, sn) * 100));
      return '<button class="c2-card' + (c.id === sel.id ? ' on' : '') + (!c.unlocked ? ' lock' : '') + (Store.mascotId() === c.id ? ' eq' : '') + '"' +
        ' data-act="char:sel" data-id="' + E(c.id) + '" style="--cbg:' + t.bg + ';--cedge:' + t.edge + '">' +
        '<span class="c2-t">' + E(t.name) + '</span>' +
        (can ? '<span class="c2-up">▲</span>' : '') +
        '<span class="c2-art">' + pet(c.id, 46, 'pet') + '</span>' +
        '<b class="c2-lv">' + (c.unlocked ? 'Lv.' + lv : '미보유') + '</b>' +
        (c.unlocked
          ? '<span class="c2-bar"><i style="width:' + pctCard + '%"></i></span>' +
            '<span class="c2-sc">' + (c.maxed ? 'MAX' : (sc + '/' + sn)) + '</span>'
          : '<span class="c2-bar"><i style="width:' + pctCard + '%"></i></span>' +
            '<span class="c2-sc">조각 ' + sc + '/' + sn + '</span>') +
        (c.id === sel.id || !c.unlocked ? '' : '<span class="c2-sel"></span>') +
        '</button>';
    }).join('');

    var gr = Store.charRates(sel.id);
    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">캐릭터</span>', right: '코인 ' + Store.coins().toLocaleString('ko-KR') }) +
      '<div class="body ch2v">' +
        hero + shardCard +
        '<div class="ch2-note">' + I('info', 13, 2) +
          '<span>모든 캐릭터가 Lv.1~' + sel.cap + '까지 자라요. 만렙이면 점수·코인 +' +
          Math.round(gr.max * 100) + '% · 시간 +' + gr.maxTime + '초</span></div>' +
        '<div class="ch-sec"><div class="ch-sh"><b>이 캐릭터 전적</b>' +
          '<span>' + (Store.charStats(sel.id).plays ? '함께한 ' + Store.charStats(sel.id).plays + '판' : '아직 기록이 없어요') + '</span></div>' +
          charRecord(Store.charStats(sel.id)) + '</div>' +
        '<div class="c2-head"><b>보유 · 컬렉션</b><em>' + Store.charList().filter(function (c) { return c.unlocked; }).length + ' / ' + list.length + ' 해금</em></div>' +
        '<div class="c2-grid">' + cards + '</div>' +
        '<div style="height:14px"></div>' +
      '</div>' +
      '</section>';
  }

  /* ---------- 아이템 사용 시트 (퀴즈 · PvP 공용) ---------- */
  function itemSheet(kind) {
    var pvp = kind === 'pvp';
    var html = '<div class="sh-t">' + (pvp ? '아이템 쓰기' : '힌트 · 아이템') + '</div><div class="sh-s">' +
      (pvp ? '보유한 아이템으로 한 번 도와드려요' : '무료 힌트·광고 힌트·보유 아이템 중에서 골라 주세요') + '</div>';
    if (!pvp) {
      var s = Session.get();
      var free = s ? s.freeHint : 0;
      html += '<button class="itemuse" data-act="q:hintfree">' +
        '<span class="iu-t">무료 힌트</span><span class="iu-d">음절 하나를 열어 드려요</span>' +
        '<span class="iu-n">' + free + '</span></button>';
      html += '<button class="itemuse" data-act="q:hintad">' +
        '<span class="iu-t">광고 보고 힌트</span><span class="iu-d">짧은 광고를 보면 한 번 더</span>' +
        '<span class="iu-n">AD</span></button>';
    }
    var rows = [
      { k: 'syll', n: Store.itemCount('syll'), t: '음절 공개권', d: '정답 한 글자를 공개해요' },
      { k: 'remove', n: Store.itemCount('remove'), t: '오답 절반 제거권', d: '4지선다에서 오답 2개를 지워요' },
      { k: 'meaning', n: Store.itemCount('meaning'), t: '뜻 힌트권', d: '해설을 먼저 볼 수 있어요' }
    ];
    if (pvp) {
      rows.push({ k: 'time', n: Store.itemCount('time'), t: '시간 +5초 연장', d: '이번 문제 시간을 늘려요' });
      rows.push({ k: 'double', n: Store.itemCount('double'), t: '점수 2배', d: '이번 판 점수를 2배로' });
    } else {
      /* v1.5.4 — 시간제한이 있는 스테이지(2레벨+)에서는 퀴즈 중에도 시간 +5초를 바로 쓴다 */
      var sq = Session.get();
      if (sq && sq.timerTotal) rows.push({ k: 'time', n: Store.itemCount('time'), t: '시간 +5초', d: '이번 문제 남은 시간을 늘려요' });
    }
    rows.forEach(function (r) {
      html += '<button class="itemuse' + (r.n ? '' : ' off') + '" data-act="' + (pvp ? 'pvp:item' : 'q:item') + '" data-k="' + r.k + '" data-src="' + kind + '">' +
        '<span class="iu-t">' + r.t + '</span><span class="iu-d">' + r.d + '</span>' +
        '<span class="iu-n">' + r.n + '</span></button>';
    });
    html += '<button class="linkbtn" data-act="shop:open" style="margin-top:10px">상점에서 더 사기</button>';
    return html;
  }
  function wordbook() {
    var all = Store.learnedWords();
    var filter = App.wordFilter || '전체';
    var list = filter === '전체' ? all : all.filter(function (w) { return w.cat === filter; });

    var present = [];
    all.forEach(function (w) { if (present.indexOf(w.cat) < 0) present.push(w.cat); });
    var tabs = ['전체'].concat(present).map(function (c) {
      return '<button class="tab' + (c === filter ? ' on' : '') + '" data-act="wb:filter" data-cat="' + E(c) + '">' + E(c) + '</button>';
    }).join('');

    var cards = '';
    if (!list.length) {
      cards = '<div class="empty"><span class="medal">' + I('note', 26, 1.8) + '</span>' +
        '<div class="t">' + (all.length ? '이 주제 단어는 아직 없어요' : '단어 도감이 비어 있어요') + '</div>' +
        '<div class="s">문제를 맞히면 그 단어가 여기에 쌓여요</div></div>';
    } else {
      list.forEach(function (w) {
        var q = Store.q(w.id);
        if (!q) return;
        var open = App.openWord === w.id;
        cards += '<button class="wbook' + (open ? ' open' : '') + '" data-act="wb:toggle" data-id="' + E(w.id) + '">' +
          '<span class="wtop"><span class="w">' + E(q.answer) + '</span>' +
          '<span class="wc">' + E(q.category) + '</span></span>' +
          '<span class="wd">' + E(q.explanation) + '</span>' +
          '<span class="wfull">' + E(q.explanationFull) + '</span>' +
          '</button>';
      });
    }

    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">단어 도감</span>', right: all.length ? all.length + '단어' : '0단어' }) +
      '<div class="body" style="padding-top:4px">' +
        (all.length ? '<div class="tabs">' + tabs + '</div>' : '') +
        '<div class="wb-lead">맞힌 문제의 단어를 모아 둡니다 · 카드를 누르면 설명이 펼쳐져요</div>' +
        '<div class="wblist">' + cards + '</div>' +
        '<div style="height:8px"></div>' +
      '</div>' +
      '</section>';
  }

  /* ---------- Q07 주제별 ---------- */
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
        list += '<div class="cathead"><span class="n">' + E(cat) + '</span>' +
          '<span class="cap">' + Store.topicDone(cat) + '단계 통과 · 무한</span>' +
          '<button class="linkbtn" data-act="topic:tab" data-cat="' + E(cat) + '">모아 보기</button></div>';
      }
      for (var n = 1; n <= stageRows(cat); n++) {
        list += stageCard(cat, n);
      }
    });

    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">전체 단계</span>', right: Store.CATS.length + '개 주제 · 무한' }) +
      '<div class="body" style="padding-top:4px">' +
        '<div class="tabs">' + tabs + '</div>' +
        '<div class="prog-card">' +
          '<div class="prog-line"><span class="t">' + totalSel + '개 중 ' + doneSel + '개 완료</span>' +
            badge(pctSel + '%', 'mint') + '</div>' +
          '<div class="bar thin"><i style="width:' + pctSel + '%"></i></div>' +
        '</div>' +
        '<div class="stage-list">' + list + '</div>' +
        '<div class="cap" style="text-align:center;padding:6px 0 12px">' + Store.SET_SIZE + '문제 중 ' + Store.STAGE_PASS + '문제 이상 맞히면 다음 단계가 열려요 · 단계는 끝없이 이어집니다</div>' +
      '</div>' +
      '</section>';
  }

  function stageCard(cat, n) {
    var st = Store.stageState(cat, n);
    var name = stageName(cat, n);
    var sub = st.unlocked
      ? ('12문제 · ' + (st.best === null ? '아직 안 풀었어요' : '최고 ' + st.best + '문제') + (n > STAGES_PER ? ' · 무한 변형' : ''))
      : '앞 단계를 먼저 통과하세요';
    var right = '';
    if (!st.unlocked) right = badge(I('lock', 11, 2) + '잠김', 'dim');
    else if (st.done) right = badge(st.best + ' / 12', 'mint');
    else if (st.best !== null) right = badge(st.best + ' / 12');

    return '<button class="stage' + (st.unlocked ? '' : ' locked') + '" data-act="stage:play" data-cat="' + E(cat) + '" data-n="' + n + '">' +
      '<span class="code">' + (st.unlocked ? n : I('lock', 14, 2.2)) + '</span>' +
      '<span class="l"><span class="tt">' + E(name) + ' <span class="cap" style="font-weight:600">' + n + '단계</span></span>' +
      '<span class="ss">' + E(sub) + '</span></span>' + right + '</button>';
  }

  /* ---------- Q08 오답노트 ---------- */
  function wrong() {
    var all = Store.wrongList();
    var filter = App.wrongFilter || '전체';
    var list = filter === '전체' ? all : all.filter(function (w) { return w.cat === filter; });

    var present = [];
    all.forEach(function (w) { if (present.indexOf(w.cat) < 0) present.push(w.cat); });
    var tabs = ['전체'].concat(present).map(function (c) {
      return '<button class="tab' + (c === filter ? ' on' : '') + '" data-act="wrong:filter" data-cat="' + E(c) + '">' + E(c) + '</button>';
    }).join('');

    var cards = '';
    if (!list.length) {
      cards = '<div class="empty"><span class="medal">' + I('note', 26, 1.8) + '</span>' +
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

    var retry = all.length
      ? '<div class="ctasticky"><button class="cta" data-act="wrong:retry">' + I('refresh', 15, 2.2) + ' 오답 ' + Math.min(10, all.length) + '문제 다시 풀기</button></div>'
      : '';

    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">오답노트</span>', right: all.length ? all.length + '문제' : '' }) +
      '<div class="body" style="padding-top:4px">' +
        (all.length ? '<div class="tabrow"><div class="tabs" style="flex:1">' + tabs + '</div>' +
          '<button class="linkbtn" data-act="wrong:clear">비우기</button></div>' : '') +
        '<div style="margin-top:8px">' + cards + '</div>' +
        retry +
      '</div>' +
      '</section>';
  }

  /* ---------- Q09 등급·기록 ---------- */
  function rank() {
    var totalC = Store.state.stats.c;
    var info = Store.rankInfo(totalC);
    var answered = Store.state.stats.a;
    var acc = Store.accuracy();

    var ladder = Store.RANKS.map(function (r, i) {
      var cls = i < info.idx ? 'pass' : (i === info.idx ? 'now' : '');
      var lead = i < Store.RANKS.length - 1 ? '<span class="lead"></span>' : '';
      return '<div class="st ' + cls + '"><span class="dot"></span><span>' + r.name + '</span>' +
        '<span class="min">' + r.min + '+</span></div>' + lead;
    }).join('');

    var week = '';
    var t = UI.date.today();
    for (var i = 6; i >= 0; i--) {
      var k = UI.date.keyOf(UI.date.addDays(UI.date.parseKey(t), -i));
      var on = !!Store.attendance()[k];
      week += '<div class="d' + (on ? ' on' : '') + (i === 0 ? ' today' : '') + '">' +
        '<div class="b">' + (on ? I('check', 13, 2.8) : '') + '</div>' +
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
      ? '<div class="stat2">' +
        '<div class="c"><div class="k">총 푼 문제</div><div class="v">' + answered + '</div></div>' +
        '<div class="c"><div class="k">정답률</div><div class="v">' + acc + '%</div></div></div>' : '';

    return '<section class="scr on">' +
      nav({ center: '<span class="ttl">등급·기록</span>', right: (new Date().getMonth() + 1) + '월 기록' }) +
      '<div class="body" style="padding-top:4px">' +
        '<button class="cta small" data-act="nav:leaderboard" style="margin-bottom:10px">' +
          I('medal', 17, 1.9) + ' 전체 랭킹 보기</button>' +
        '<div class="card">' +
          '<div class="rankhead">' +
            '<span class="medal">' + info.rank.mono + '</span>' +
            '<div class="rh-l"><div class="rh-n">' + info.rank.name + '</div>' +
            '<div class="cap">누적 정답 ' + totalC + '문제' + (answered ? ' · 정답률 ' + acc + '%' : '') + '</div></div>' +
          '</div>' +
          '<div class="rankbar"><span class="cap">' + (info.next ? '다음 등급까지 ' + info.need + '문제' : '최고 등급이에요') + '</span>' +
            '<span class="cap">' + totalC + (info.next ? ' / ' + info.next.min : '') + '</span></div>' +
          '<div class="bar"><i style="width:' + info.pct + '%"></i></div>' +
          '<div class="ladder">' + ladder + '</div>' +
        '</div>' +

        '<div class="grp">최근 7일 출석</div>' +
        '<div class="card tight"><div class="week">' + week + '</div></div>' +
        stat2 +

        '<div class="grp">주제별 정답률</div>' +
        '<div class="card tight"><div class="catbar">' + cats + '</div></div>' +
        '<div class="cap" style="padding:12px 4px 4px">기록은 이 기기에만 저장돼요 · 기기를 바꾸거나 앱을 지우면 초기화됩니다</div>' +
        '<div style="height:6px"></div>' +
      '</div>' +
      '</section>';
  }

  /* ---------- Q10 설정 ---------- */
  function settings() {
    var st = Store.state.settings;
    var vib = !!(navigator.vibrate || (window.AndroidBridge && window.AndroidBridge.vibrate));
    var meta = Store.bankMeta();
    var me = window.Auth ? Auth.current() : null;
    var lv = Store.levelInfo();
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
        '<div class="grp">계정</div>' +
        '<div class="list">' +
          (me
            ? srow('auth:signout', me.nick || '구글 계정', (me.email || '') + ' · Lv.' + lv.level, badge('로그아웃', 'dim'))
            : srow('auth:signin', '구글 로그인', '레벨·전적을 기기를 바꿔도 이어서', I('chev', 14, 2.2))) +
        '</div>' +

        '<div class="grp">재생</div>' +
        '<div class="list">' +
          srow('set:sound', '소리', '정답·오답 효과음', toggle(st.sound)) +
          srow('set:vibrate', '진동', vib ? '정답일 때 짧게' : '이 기기는 진동을 지원하지 않아요', toggle(st.vibrate)) +
          srow('set:timer', '시간 보너스', st.timer ? '남은 시간만큼 점수 보너스' : '스테이지 2단계부터 문제당 제한시간이 있어요', toggle(st.timer)) +
        '</div>' +

        '<div class="grp">알림</div>' +
        '<div class="list">' +
          '<button class="srow" data-act="set:notify"><span class="l"><span class="t">알림 받기</span>' +
            '<span class="s">' + (st.notify ? '오늘의 12문제·공지 푸시를 받아요' : '꺼 두면 푸시가 오지 않아요') + '</span></span>' +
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
          srow('open:report', '문제 오류 신고', 'jclabkorea@gmail.com', I('mail', 17, 1.8)) +
          srow('about:version', '버전', '문제은행 ' + meta.count + '문항 · ' + meta.updatedAt, '<span class="v">v' + APP_VERSION + '</span>') +
        '</div>' +

        '<div class="grp">기타</div>' +
        '<div class="list">' +
          '<button class="srow danger" data-act="data:reset"><span class="l"><span class="t">데이터 초기화</span>' +
            '<span class="s">오답노트·점수·등급·출석을 모두 지워요</span></span>' + I('trash', 17, 1.8) + '</button>' +
        '</div>' +
        '<div class="cap" style="text-align:center;padding:16px 0 8px">초성상식 v' + APP_VERSION + ' · JC Lab</div>' +
      '</div>' +
      '</section>';
  }

  /* ---------- 지난 문제 시트 (v1.7.3 #7827) ----------
     달력 대신 내가 풀었던 단계(1단계, 2단계, …)를 카드로 보여 주고
     누르면 그 단계를 바로 다시 푼다. 카드에 최고 정답 수와 별점을 보여 준다. */
  function stageCardRow(o) {
    var stars = Store.stageStars(o.best, 12);
    var starHtml = '';
    for (var i = 0; i < 3; i++) starHtml += '<b class="' + (i < stars ? 'on' : 'off') + '">★</b>';
    return '<button class="pst-card" data-act="' + o.act + '" data-n="' + o.n + '"' +
      (o.cat ? ' data-cat="' + E(o.cat) + '"' : '') + ' aria-label="' + E(o.label + ' 다시 풀기') + '">' +
      '<span class="pst-no">' + E(o.label) + '</span>' +
      '<span class="pst-mid"><span class="pst-best">최고 <b>' + o.best + '</b> / 12</span>' +
      '<span class="pst-stars" aria-label="별 ' + stars + '개">' + starHtml + '</span></span>' +
      '<span class="pst-go">다시 풀기' + I('chev', 14, 2.4) + '</span></button>';
  }
  function archiveSheet() {
    /* 단계별 게임 — 푼 적이 있는 단계만 */
    var board = Store.state.dailyStageBest || {};
    var maxN = Store.dailyStageCleared();
    Object.keys(board).forEach(function (k) { var n = Number(k); if (n > maxN) maxN = n; });
    maxN = Math.min(maxN, 60);
    var rows = '';
    for (var n = 1; n <= maxN; n++) {
      var bestN = Store.dailyStageBest(n);
      if (!bestN) continue;
      rows += stageCardRow({ act: 'stage:replay', n: n, label: n + '단계', best: Math.min(12, bestN) });
    }
    if (!rows) {
      rows = '<div class="pst-empty"><span class="pst-eic">' + I('medal', 30, 1.8) + '</span>' +
        '<b>아직 풀었던 단계가 없어요</b><em>1단계부터 도전하고, 푼 단계는 여기서 다시 풀 수 있어요</em>' +
        '<button class="cta" data-act="stage:replay" data-n="1">1단계 도전</button></div>';
    }
    /* 주제별 단계 — 주제별 게임에서 통과한 단계가 있으면 함께 */
    var stRows = '';
    var stages = Store.state.stages || {};
    Store.CATS.forEach(function (cat) {
      Object.keys(stages).filter(function (k) { return k.indexOf(cat + ':') === 0; }).map(function (k) {
        var x = stages[k] || {};
        return { n: Number(k.split(':')[1]) || 0, best: x.best || 0, done: !!x.done };
      }).filter(function (x) { return x.done && x.n > 0; }).sort(function (a, b) { return a.n - b.n; })
        .forEach(function (x) {
          stRows += stageCardRow({ act: 'stage:replaytopic', n: x.n, cat: cat, label: cat + ' ' + x.n + '단계', best: Math.min(12, x.best || 0) });
        });
    });
    return '<div class="sh-t">지난 문제</div>' +
      '<div class="sh-s">내가 풀었던 단계를 눌러 바로 다시 풀어요</div>' +
      '<div class="grp">단계별 게임</div>' +
      '<div class="pst-list">' + rows + '</div>' +
      (stRows ? '<div class="grp">주제별 단계</div><div class="pst-list">' + stRows + '</div>' : '') +
      '<div class="cap" style="text-align:center;margin-top:10px">이미 통과한 단계를 다시 풀어도 다음 단계는 그대로예요</div>';
  }

  /* ---------- v1.8.7 — 지난 결과 (오늘·어제·그저께 … 날짜별 결과) ----------
     홈 3칸 줄 첫 칸('지난 결과')이 여는 시트. 날짜 최신순으로 단계·맞힌 개수/12·별점·
     점수/XP/코인을 보여 주고, 누르면 그날 상세(오답·다시 풀기)를 연다. */
  function resultDayLabel(k) {
    var t = UI.date.today();
    var back = UI.date.daysBetween(k, t);
    if (k === t) return '오늘';
    if (back === 1) return '어제';
    if (back === 2) return '그저께';
    return UI.date.shortDate(k);
  }
  function resultStarsHtml(n) {
    var s = '';
    for (var i = 0; i < 3; i++) s += '<b class="' + (i < n ? 'on' : 'off') + '">★</b>';
    return s;
  }
  function resultLogRow(r) {
    var near = UI.date.daysBetween(r.date, UI.date.today()) <= 2;
    var sub = near ? (UI.date.shortDate(r.date) + ' ' + UI.date.weekday(r.date)) : (UI.date.weekday(r.date) + '요일');
    return '<button class="rl-row" data-act="results:day" data-d="' + E(r.date) + '" aria-label="' + E(resultDayLabel(r.date) + ' 결과 보기 · ' + r.correct + '/' + r.total) + '">' +
      '<span class="rl-date"><b>' + E(resultDayLabel(r.date)) + '</b><em>' + E(sub) + '</em></span>' +
      '<span class="rl-mid"><span class="rl-sc">' + r.stage + '단계 · <b>' + r.correct + '</b>/' + r.total + '</span>' +
      '<span class="rl-stars" aria-label="별 ' + r.stars + '개">' + resultStarsHtml(r.stars) + '</span></span>' +
      '<span class="rl-val"><b>' + (r.score || 0).toLocaleString('ko-KR') + '</b><em>XP ' + (r.xp || 0) + ' · ' + (r.coins || 0) + '코인</em></span>' +
      '<span class="rl-go">' + I('chev', 14, 2.4) + '</span></button>';
  }
  function resultsSheet() {
    var rs = Store.resultSummary ? Store.resultSummary() : { log: [], days: 0 };
    var log = rs.log || [];
    var best = 0, bestDate = '';
    log.forEach(function (r) { if (r.correct > best) { best = r.correct; bestDate = r.date; } });
    var rows = log.map(resultLogRow).join('');
    if (!rows) {
      rows = '<div class="pst-empty"><span class="pst-eic">' + I('medal', 30, 1.8) + '</span>' +
        '<b>아직 결과가 없어요</b><em>게임을 한 판 끝내면 날짜별 결과가 여기에 쌓여요</em>' +
        '<button class="cta" data-act="nav:modes">지금 게임 시작</button></div>';
    }
    return '<div class="sh-t">지난 결과</div>' +
      '<div class="sh-s">오늘·어제·그저께까지, 풀었던 판을 날짜별로 다시 봐요</div>' +
      (log.length ? '<div class="rl-sum"><span>총 <b>' + (rs.days || log.length) + '일</b> 기록</span>' +
        (best ? '<span>최고 <b>' + best + '</b>/12 · ' + E(resultDayLabel(bestDate)) + '</span>' : '') + '</div>' : '') +
      '<div class="rl-list">' + rows + '</div>' +
      (log.length ? '<div class="cap" style="text-align:center;margin-top:10px">날짜를 누르면 그날 점수·오답과 다시 풀기를 볼 수 있어요</div>' : '');
  }

  function resultDetailSheet(dateKey) {
    var rs = Store.resultSummary ? Store.resultSummary() : { log: [] };
    var r = null;
    (rs.log || []).forEach(function (x) { if (x.date === dateKey) r = x; });
    if (!r) return '<div class="sh-t">지난 결과</div><div class="sh-s">그날 기록을 찾을 수 없어요</div>';
    var d = Store.day(dateKey);
    var results = (d && d.results) ? d.results : [];
    var wrongs = results.filter(function (x) { return !x.ok; });
    var rows = '';
    wrongs.slice(0, 6).forEach(function (x) {
      var q = Store.q(x.id);
      if (!q) return;
      rows += '<div class="rs-row"><span class="rs-c">' + E(choseongOf(q.answer) || '·') + '</span><span class="rs-w">' + E(q.answer) + '</span></div>';
    });
    if (wrongs.length > 6) rows += '<div class="rs-row more">외 ' + (wrongs.length - 6) + '문제는 오답노트에</div>';
    var back = UI.date.daysBetween(dateKey, UI.date.today());
    var canReplay = back >= 1 && back <= 14;
    return '<div class="sh-t">' + E(resultDayLabel(dateKey)) + ' 결과</div>' +
      '<div class="sh-s">' + E(UI.date.shortDate(dateKey) + ' ' + UI.date.weekday(dateKey) + '요일 · ' + r.stage + '단계') + '</div>' +
      '<div class="rl-detail">' +
        '<div class="rl-big"><b>' + r.correct + '</b><span>/ ' + r.total + '</span>' +
          '<span class="rl-stars" aria-label="별 ' + r.stars + '개">' + resultStarsHtml(r.stars) + '</span></div>' +
        '<div class="rl-kv">' +
          '<div><em>별점</em><b>' + r.stars + ' / 3</b></div>' +
          '<div><em>점수</em><b>' + (r.score || 0).toLocaleString('ko-KR') + '</b></div>' +
          '<div><em>XP</em><b>+' + (r.xp || 0) + '</b></div>' +
          '<div><em>코인</em><b>+' + (r.coins || 0) + '</b></div>' +
        '</div>' +
      '</div>' +
      (results.length ? (wrongs.length ? '<div class="grp">틀린 문제 ' + wrongs.length + '개</div><div class="rs-rows">' + rows + '</div>'
        : '<div class="cap" style="text-align:center;margin-top:8px">틀린 문제가 없어요 · 완벽한 판!</div>')
        : '<div class="cap" style="text-align:center;margin-top:8px">이 기기에는 그날 문제·오답 기록이 없어요. 계정 기록(점수·XP·코인)만 보여요</div>') +
      '<div class="rl-btns">' +
        (wrongs.length ? '<button class="sbtn" data-act="results:wrong" data-d="' + E(dateKey) + '">오답 ' + wrongs.length + '문제 다시 풀기</button>' : '') +
        (canReplay ? '<button class="sbtn wide" data-act="results:replay" data-d="' + E(dateKey) + '">그날 문제 다시 풀기' + I('arrow', 14, 2.2) + '</button>' : '') +
      '</div>' +
      (!canReplay && back > 14 ? '<div class="cap" style="text-align:center;margin-top:8px">다시 풀기는 14일 전까지 할 수 있어요</div>' : '');
  }

  /* ---------- v1.7.3 #7917 — 게임 시작 전 부스터 선택 시트 ----------
     광고 1회로 이번 판에만 적용되는 부스터 2종(시간 +10초 · 음절 힌트 5개) 중 하나를 고른다. */
  function boosterSheet(kind, info) {
    info = info || {};
    var name = kind === 'stage' ? (E(info.cat || '') + ' ' + (info.n || 1) + '단계') : ((info.level || 1) + '단계');
    return '<div class="sh-t">이번 판 부스터</div>' +
      '<div class="sh-s">' + name + ' · 광고를 보면 이번 판에만 부스터가 적용돼요</div>' +
      '<div class="bst-list">' +
        '<button class="bst-opt" data-act="booster:pick" data-k="time">' +
          '<span class="bst-ic">' + I('clock', 20, 1.9) + '</span>' +
          '<span class="bst-tx"><b>광고 보고 이번 판 시간 +10초</b><em>이번 판 제한시간이 문제마다 10초 늘어나요</em></span>' +
          '<span class="bst-ad">AD</span></button>' +
        '<button class="bst-opt" data-act="booster:pick" data-k="hint">' +
          '<span class="bst-ic">' + I('bulb', 20, 1.9) + '</span>' +
          '<span class="bst-tx"><b>광고 보고 이번 판 음절 힌트 5개</b><em>이번 판에서 무료 힌트를 5번 더 써요</em></span>' +
          '<span class="bst-ad">AD</span></button>' +
      '</div>' +
      '<button class="btn flat bst-none" data-act="booster:pick" data-k="none">부스터 없이 바로 시작</button>' +
      '<div class="cap" style="text-align:center;margin-top:8px">부스터는 이번 판이 끝나면 사라져요</div>';
  }

  /* ---------- 이용 제한 ---------- */
  function blocked() {
    return '<section class="scr on splash" style="padding-bottom:0">' +
      '<div style="text-align:center;max-width:300px">' +
        '<div class="logo dim"><span class="lt">ㅊ</span><span class="lt">ㅅ</span></div>' +
        '<div class="nm" style="font-size:22px">이용이 제한되었습니다</div>' +
        '<div class="sb" style="font-size:13px;line-height:1.65;margin-top:12px">운영 정책에 따라 잠시 이용이 제한되었어요.\n문의 주시면 바로 확인할게요.</div>' +
        '<div class="cap" style="margin-top:16px">문의 jclabkorea@gmail.com</div>' +
      '</div>' +
      '<div class="ver">v' + APP_VERSION + ' · JC Lab</div>' +
      '</section>';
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
        '<div class="logo dim"><span class="lt">ㅊ</span><span class="lt">ㅅ</span></div>' +
        '<div class="nm" style="font-size:23px">점검 중이에요</div>' +
        '<div class="sb" style="font-size:13.5px;line-height:1.65;margin-top:12px">' + E(msg).replace(/\n/g, '<br>') + '</div>' +
        untilTxt +
        '<div style="margin-top:26px"><button class="cta small" data-act="mt:retry">다시 시도</button></div>' +
        '<div class="cap" style="margin-top:12px">문의 jclabkorea@gmail.com</div>' +
      '</div>' +
      '<div class="ver">v' + APP_VERSION + ' · JC Lab</div>' +
      '</section>';
  }

  /* ---------- 업데이트 안내 ---------- */
  function updateSheet(status) {
    var v = (window.Remote && Remote.state) ? Remote.state.version : { latestCode: 0, minCode: 0 };
    var force = status === 'force';
    var need = force ? v.minCode : v.latestCode;
    /* v1.5.1 — 어드민 '버전 통제'에서 입력한 제목·내용을 그대로 쓴다(비면 기본 문구) */
    var t = (v.title || '').trim();
    var m = (v.message || '').trim();
    if (!t) t = force ? '업데이트가 필요해요' : '새 버전이 나왔어요';
    if (!m) m = force ? '지금 버전으로는 더 이상 플레이할 수 없어요. 아래 버튼으로 업데이트해 주세요.'
                     : '새 버전에서 더 편해졌어요. 지금 업데이트하면 바로 적용됩니다.';
    return '<div class="sh-t">' + E(t) + '</div>' +
      '<div class="sh-s" style="margin-top:8px">' + E(m).replace(/\n/g, '<br>') + '</div>' +
      '<div class="updbox">' +
        '<span class="medal">ㅊ</span>' +
        '<div style="min-width:0"><div style="font-size:14px;font-weight:700">초성상식 새 버전' + (need ? ' (버전코드 ' + E(String(need)) + ')' : '') + '</div>' +
        '<div class="cap" style="margin-top:2px">' + (force ? '강제 업데이트 · 이 버전 미만은 이용할 수 없어요' : '권장 업데이트 · 지금 하면 바로 적용') + '</div></div>' +
      '</div>' +
      (force ? '' : '<div class="btnrow" style="margin-top:16px"><button class="btn flat" data-act="upd:later">나중에</button>' +
        '<button class="cta small" data-act="upd:go">업데이트</button></div>') +
      (force ? '<div style="margin-top:16px"><button class="cta small" data-act="upd:go">업데이트하기</button></div>' : '');
  }

  return {
    splash: splash, login: login, home: home, quiz: quiz, result: result, topics: topics,
    wrong: wrong, rank: rank, settings: settings, wordbook: wordbook,
    pvpLobby: pvpLobby, pvpBattle: pvpBattle, pvpResult: pvpResult, leaderboard: leaderboard,
    pvpModes: pvpModes, pvpFriend: pvpFriend, modes: modes,
    attendanceSheet: attendanceSheet, pass: pass, shop: shop, shopSheet: shopSheet,
    shopOfferSheet: shopOfferSheet, shopRefreshSheet: shopRefreshSheet, profile: profile, itemSheet: itemSheet,
    mailbox: mailbox, letterSheet: letterSheet, bag: bag, summon: summon, char: char,
    dex: dex, dexSheet: dexSheet,
    maintenance: maintenance, updateSheet: updateSheet, blocked: blocked,
    gradeSheet: gradeSheet, archiveSheet: archiveSheet, gradedBar: gradedBar, boosterSheet: boosterSheet,
    resultsSheet: resultsSheet, resultDetailSheet: resultDetailSheet,
    STAGE_NAMES: STAGE_NAMES, stageName: stageName, progressLine: progressLine, APP_VERSION: APP_VERSION,
    rewardLabel: rewardLabel, levelBar: levelBar, charLine: charLine, bagSheet: bagSheet
  };
})();
