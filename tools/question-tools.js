/* ============================================================
   question-tools.js — 초성상식 문제은행 공용 도구 (UMD)
   ------------------------------------------------------------
   이 파일 하나에 ① 한글 초성 분해 ② 칩 생성 ③ 문항 파생 ④ 검증이 모두 들어 있다.
   Node(npm 스크립트)와 브라우저(검증 하네스)에서 같은 코드를 그대로 쓴다.
   그래서 "빌드는 Node로, 검증은 브라우저로" 같은 이중 구현이 생기지 않는다.

     node  : const T = require('./question-tools.js')
     브라우저: <script src="question-tools.js"></script> → window.QuestionTools

   규칙의 핵심: 초성형(choseong) 문항의 prompt는 answer의 초성을 유니코드로
   분해한 값과 100% 일치해야 하고, chips에는 정답 음절이 (중복 개수까지) 모두 들어 있어야 한다.
   ============================================================ */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.QuestionTools = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  /* ── 1. 한글 분해 ─────────────────────────────────────────── */
  var CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];
  var SYL_BASE = 0xAC00;
  var SYL_LAST = 0xD7A3;
  var JUNG_COUNT = 21;
  var JONG_COUNT = 28;

  function decomposeHangul(text) {
    var out = [];
    var s = String(text == null ? '' : text).normalize('NFC');
    for (var i = 0; i < s.length; i++) {
      var ch = s[i];
      var code = ch.charCodeAt(0);
      if (code >= SYL_BASE && code <= SYL_LAST) {
        out.push(CHO[Math.floor((code - SYL_BASE) / (JUNG_COUNT * JONG_COUNT))]);
      } else if (/[\u3131-\u314E]/.test(ch)) {
        out.push(ch);                 // 이미 낱자 초성이면 그대로
      } else if (/\s/.test(ch)) {
        continue;                     // 공백은 글자 칸에 넣지 않는다
      } else {
        out.push(ch);                 // 숫자·영문·한자 → 불일치로 잡히게 그대로 둔다
      }
    }
    return out;
  }

  function choseongOf(text) { return decomposeHangul(text).join(''); }
  function countChars(text) { return Array.from(String(text == null ? '' : text).normalize('NFC').replace(/\s/g, '')).length; }
  function isPureHangul(text) { return /^[가-힣]+$/.test(String(text == null ? '' : text).normalize('NFC')); }

  /* ── 2. 결정적 난수 (모든 사용자가 같은 판을 보게) ─────────── */
  function fnv1a(str) {
    var h = 0x811c9dc5;
    for (var i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h >>> 0;
  }
  function mulberry32(seed) {
    var a = seed >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      var t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function seededShuffle(arr, rnd) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(rnd() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  /* ── 3. 칩 후보 ──────────────────────────────────────────────
     같은 초성의 다른 음절을 우선 섞는다. 그래야 "ㅈ" 자리에 ㅈ 계열만 보고도
     소거가 되고, 초성을 모르는 사람에게는 여전히 어렵다. */
  var DECOYS = {
    'ㄱ': ['가', '거', '고', '구', '기', '각', '건', '검', '계', '공', '교', '군', '금', '김'],
    'ㄲ': ['까', '꼬', '꾸', '끼', '깨', '꽃', '꿈', '끝'],
    'ㄴ': ['나', '너', '노', '누', '니', '난', '날', '남', '내', '냉', '녀', '념', '농', '뉴'],
    'ㄷ': ['다', '더', '도', '두', '디', '단', '달', '담', '당', '대', '덕', '동', '두', '등'],
    'ㄸ': ['따', '떠', '또', '뚜', '띠', '딸', '뜻'],
    'ㄹ': ['라', '러', '로', '루', '리', '락', '란', '랑', '량', '력', '련', '령', '론', '류'],
    'ㅁ': ['마', '머', '모', '무', '미', '만', '말', '망', '매', '머', '면', '명', '목', '문', '물'],
    'ㅂ': ['바', '버', '보', '부', '비', '반', '발', '방', '배', '백', '법', '병', '복', '봉', '북'],
    'ㅃ': ['빠', '뻐', '뽀', '뿌', '삐', '빵', '뼈'],
    'ㅅ': ['사', '서', '소', '수', '시', '산', '살', '상', '새', '생', '석', '선', '설', '성', '세', '속', '송', '수', '술', '승'],
    'ㅆ': ['싸', '써', '쏘', '쑤', '씨', '쌀', '썰'],
    'ㅇ': ['아', '어', '오', '우', '이', '안', '암', '약', '양', '언', '열', '영', '예', '완', '요', '용', '우', '원', '월', '유', '윤', '음', '의', '인', '일'],
    'ㅈ': ['자', '저', '조', '주', '지', '작', '잔', '잠', '장', '재', '전', '절', '점', '정', '제', '족', '종', '죽', '중', '즉', '진', '질', '집'],
    'ㅉ': ['짜', '쩌', '쪽', '쭈', '찌', '짬'],
    'ㅊ': ['차', '처', '초', '추', '치', '착', '찬', '찰', '창', '채', '천', '철', '첨', '청', '체', '초', '촌', '총', '최', '추', '축', '춘', '출', '충', '취', '층', '치', '칠', '침'],
    'ㅋ': ['카', '커', '코', '쿠', '키', '칼', '캠', '컵', '켠', '코', '콩', '쾌', '쿼', '크'],
    'ㅌ': ['타', '터', '토', '투', '티', '탁', '탄', '탈', '탑', '탕', '태', '택', '터', '토', '통', '퇴', '투', '특'],
    'ㅍ': ['파', '퍼', '포', '푸', '피', '판', '팔', '패', '팽', '편', '평', '포', '폭', '표', '풍', '프', '필'],
    'ㅎ': ['하', '허', '호', '후', '히', '학', '한', '할', '함', '합', '항', '해', '행', '향', '현', '혈', '형', '혜', '호', '혼', '홍', '화', '확', '환', '황', '회', '효', '후', '훈', '훼', '휘', '흉', '흑', '희']
  };

  /* 칩 개수: 정답 4글자 이하 → 8칸(4×2), 5글자 이상 → 12칸(4×3) */
  function chipTarget(n) { return n <= 4 ? 8 : 12; }

  function makeChips(item) {
    var answer = String(item.answer);
    var chars = Array.from(answer);
    var n = chars.length;
    var target = chipTarget(n);
    var rnd = mulberry32(fnv1a('chips|' + item.id + '|' + answer));

    var chips = chars.slice();
    var used = {};
    chars.forEach(function (c) { used[c] = (used[c] || 0) + 1; });

    // (1) 같은 초성의 다른 음절 — 자리마다 하나씩
    var perPos = [];
    chars.forEach(function (c) {
      var ini = choseongOf(c);
      var pool = (DECOYS[ini] || []).filter(function (d) { return d !== c; });
      perPos.push(seededShuffle(pool, rnd));
    });
    var guard = 0;
    while (chips.length < target && guard++ < 200) {
      var progressed = false;
      for (var i = 0; i < n && chips.length < target; i++) {
        var pick = perPos[i].shift();
        if (!pick) continue;
        progressed = true;
        chips.push(pick);
      }
      if (!progressed) break;
    }
    // (2) 그래도 모자라면 정답 음절 복제(같은 글자가 두 번 필요한 문제와 같은 모양)
    var k = 0;
    while (chips.length < target) { chips.push(chars[k % n]); k++; }

    return seededShuffle(chips, rnd);
  }

  /* ── 3-b. 레벨(1~10)과 난이도 ───────────────────────────────
     v1.5.1 부터 문항마다 '몇 레벨 문항인지'(level 1~10)를 가진다.
     · 레벨당 100문항 · 주제 5종 × 20문항씩 고르게.
     · 11레벨 이상은 원격 확장 팩(data/packs)에서 내려받는다(레벨 11~12).
     난이도(1~5)는 레벨에서 기계적으로 나온다: Lv.1~2→1, 3~4→2, 5~6→3, 7~8→4, 9+→5 */
  var LEVELS = 10;
  function difficultyOfLevel(level) {
    var lv = Math.max(1, Math.round(Number(level) || 1));
    return Math.max(1, Math.min(5, Math.ceil(lv / 2)));
  }

  /* ── 4. 파생 필드 ──────────────────────────────────────────── */
  function deriveItem(src, addedAt) {
    var answer = String(src.answer);
    var mode = src.choices ? 'choice' : 'choseong';
    var lv = (src.level != null) ? Math.max(1, Math.round(Number(src.level) || 1)) : null;
    var item = {
      id: src.id,
      category: src.category,
      level: lv,
      answerMode: mode,
      difficulty: lv ? difficultyOfLevel(lv) : src.difficulty,
      question: src.question,
      answer: answer,
      aliases: (src.aliases && src.aliases.length) ? src.aliases.slice() : [answer],
      choices: src.choices ? src.choices.slice() : null,
      hints: (src.hints && src.hints.length) ? src.hints.slice() : ['정답을 떠올려 보세요'],
      explanation: src.explanation,
      explanationFull: src.explanationFull,
      tags: src.tags || [],
      source: src.source || '자체 작성',
      verified: src.verified !== false,
      addedAt: src.addedAt || addedAt
    };
    if (mode === 'choseong') {
      item.prompt = choseongOf(answer);
      item.answerLength = countChars(answer);
      item.chips = makeChips(item);
      var idx = Array.from({ length: item.answerLength }, function (_, i) { return i; });
      item.hintOrder = seededShuffle(idx, mulberry32(fnv1a('hint|' + item.id + '|' + answer)));
    } else {
      item.prompt = null;
      item.answerLength = countChars(answer);
      item.chips = null;
      item.hintOrder = null;
    }
    return item;
  }

  /**
   * 레벨이 비어 있는 문항(예전 200문항)에 레벨을 나눠 준다.
   * 한 주제 안에서 난이도가 낮은 문항부터 Lv.1 → Lv.10 으로 차곡차곡 넣고,
   * 새로 쓴 문항이 이미 채운 칸(20칸)은 건너뛰다. 그래서 결과는 언제나
   * "레벨 × 주제 = 20문항"으로 떨어진다(작성자가 한 칸을 빠뜨리면 그 자리는 옛 문항이 메운다).
   */
  function assignLevels(items, perCell) {
    var cap = perCell || 20;
    var byCat = {};
    items.forEach(function (q) { (byCat[q.category] = byCat[q.category] || []).push(q); });
    Object.keys(byCat).forEach(function (cat) {
      var list = byCat[cat];
      var used = {};
      list.forEach(function (q) { if (q.level) used[q.level] = (used[q.level] || 0) + 1; });
      var rest = list.filter(function (q) { return !q.level; })
        .sort(function (a, b) {
          if ((a.difficulty || 0) !== (b.difficulty || 0)) return (a.difficulty || 0) - (b.difficulty || 0);
          return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
        });
      var k = 0;
      for (var lv = 1; lv <= LEVELS && k < rest.length; lv++) {
        while ((used[lv] || 0) < cap && k < rest.length) {
          var q = rest[k++];
          q.level = lv;
          q.difficulty = q.difficulty || difficultyOfLevel(lv);
          used[lv] = (used[lv] || 0) + 1;
        }
      }
    });
    return items;
  }

  function buildBank(sources, meta) {
    var addedAt = (meta && meta.addedAt) || '2026-12-14';
    var items = [];
    sources.forEach(function (part) {
      (part.items || []).forEach(function (src) {
        var s = Object.assign({}, src, { category: src.category || part.category });
        items.push(deriveItem(s, addedAt));
      });
    });
    items.sort(function (a, b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
    assignLevels(items, (meta && meta.perCell) || 20);
    return {
      schemaVersion: 4,
      updatedAt: addedAt,
      version: (meta && meta.version) || '1.0.0',
      levels: LEVELS,
      items: items
    };
  }

  /* 자산 번들: file:// 에서도 fetch 없이 쓰도록 window 전역으로 내보낸다 */
  function toBundle(bank) {
    return '/* 자동 생성 파일 — 직접 고치지 마세요.\n' +
      '   원본: app/src/main/assets/www/data/questions.json\n' +
      '   생성: npm run build:questions  (tools/build-questions.mjs)\n' +
      '   갱신일: ' + bank.updatedAt + ' · 문항 ' + bank.items.length + '개 */\n' +
      'window.QUESTIONS_BANK = ' + JSON.stringify(bank) + ';\n';
  }

  /* ── 5. 검증 ──────────────────────────────────────────────── */
  /* v1.7.0 — 주제 12개(기존 5 + 신규 7). 주제가 늘어도 id 접두·레벨 편성 규칙은 그대로다. */
  var PREFIX_BY_CATEGORY = {
    '역사': 'HIS',
    '과학·자연': 'SCI',
    '사회·상식': 'SOC',
    '사자성어': 'IDM',
    '속담': 'PRV',
    '맞춤법·우리말': 'KOR',
    '지리·세계': 'GEO',
    '경제·금융': 'ECO',
    '문화·예술': 'ART',
    'IT·기술': 'TEC',
    '스포츠': 'SPT',
    '나라의 수도': 'CAP'
  };
  var MODES = { choseong: 1, choice: 1 };
  var MIN_CHOESONG_RATIO = 0.75;
  var MAX_CHOESONG_RATIO = 0.85;

  function norm(s) {
    return String(s == null ? '' : s).normalize('NFC').replace(/\s+/g, '')
      .replace(/[.,?!'"`~·ㆍ()\[\]<>«»“”‘’]/g, '').toLowerCase();
  }

  function validateBank(bank) {
    var errors = [];
    var warnings = [];
    var ids = {};
    var questions = {};
    var choseongChecked = 0;
    var chipsChecked = 0;
    var byMode = {}, byCategory = {}, byDiff = {};
    var items = (bank && bank.items) || [];

    if (!bank || (bank.schemaVersion !== 3 && bank.schemaVersion !== 4)) errors.push('schemaVersion이 3/4가 아님: ' + (bank && bank.schemaVersion));
    if (!/^\d{4}-\d{2}-\d{2}$/.test((bank && bank.updatedAt) || '')) errors.push('updatedAt 형식 오류: ' + (bank && bank.updatedAt));
    if (!items.length) errors.push('items 배열이 비어 있음');

    var fullBank = items.length >= 500;          /* 전수 검증 모드(1,000문항 은행) */
    var byLevel = {}, byLevelCat = {};
    var maxLevel = Number(bank && bank.levels) || 10;

    items.forEach(function (q, i) {
      var at = '#' + i + ' ' + (q.id || '(id 없음)');

      ['id', 'category', 'answerMode', 'difficulty', 'question', 'answer', 'aliases',
        'hints', 'explanation', 'explanationFull', 'tags', 'source', 'verified', 'addedAt'
      ].forEach(function (f) {
        if (q[f] === undefined || q[f] === null) errors.push(at + ': 필드 누락 ' + f);
      });

      var prefix = PREFIX_BY_CATEGORY[q.category];
      if (!prefix) errors.push(at + ': 알 수 없는 category ' + q.category);
      else if (q.id && !new RegExp('^' + prefix + '-\\d{4}$').test(q.id))
        errors.push(at + ': id 접두가 category와 불일치(기대 ' + prefix + '-####)');
      if (ids[q.id]) errors.push(at + ': id 중복');
      ids[q.id] = 1;

      if (!MODES[q.answerMode]) errors.push(at + ': answerMode 오류 ' + q.answerMode);
      if (!(Number.isInteger(q.difficulty) && q.difficulty >= 1 && q.difficulty <= 5))
        errors.push(at + ': difficulty는 1~5 정수');
      /* level — v1.5.1 부터 필수(레벨당 100문항 편성의 기준) */
      if (q.level == null) {
        if (fullBank) errors.push(at + ': level 누락');
      } else if (!(Number.isInteger(q.level) && q.level >= 1 && q.level <= maxLevel)) {
        errors.push(at + ': level은 1~' + maxLevel + ' 정수');
      } else {
        byLevel[q.level] = (byLevel[q.level] || 0) + 1;
        var lc = q.category + '|' + q.level;
        byLevelCat[lc] = (byLevelCat[lc] || 0) + 1;
      }
      if (typeof q.question !== 'string' || q.question.length < 8)
        errors.push(at + ': question 길이');
      if (q.question && q.question.indexOf('  ') >= 0) warnings.push(at + ': question에 연속 공백');
      if (questions[norm(q.question)]) errors.push(at + ': 질문 중복');
      questions[norm(q.question)] = 1;
      if (!Array.isArray(q.aliases) || !q.aliases.some(function (a) { return norm(a) === norm(q.answer); }))
        errors.push(at + ': aliases에 정답 원형이 없음');
      if (!q.answer) errors.push(at + ': answer 없음');
      if (q.answerMode === 'choseong' && (countChars(q.answer) < 1 || countChars(q.answer) > 8))
        errors.push(at + ': 초성형 answer는 1~8글자여야 함(' + q.answer + ')');
      if (String(q.answer) !== String(q.answer).normalize('NFC')) errors.push(at + ': answer가 NFC 정규화되지 않음');
      if (!Array.isArray(q.hints) || q.hints.length < 1) errors.push(at + ': hints는 1개 이상');

      if (q.answerMode === 'choseong') {
        if (q.answerLength !== countChars(q.answer))
          errors.push(at + ': answerLength(' + q.answerLength + ') ≠ answer 글자수(' + countChars(q.answer) + ')');
        if (!isPureHangul(q.answer)) {
          errors.push(at + ': 초성형 answer는 한글 음절만 허용(' + q.answer + ')');
        } else {
          var expected = choseongOf(q.answer);
          var given = String(q.prompt || '').replace(/\s/g, '');
          choseongChecked++;
          if (expected !== given)
            errors.push(at + ': 초성 불일치 — answer "' + q.answer + '"의 초성은 "' + expected + '"인데 prompt는 "' + given + '"');
          if (!/^[\u3131-\u314E]+$/.test(given))
            errors.push(at + ': prompt에 초성 이외 문자가 있음(' + q.prompt + ')');
        }
        if (norm(q.question).indexOf(norm(q.answer)) >= 0)
          errors.push(at + ': question에 정답이 그대로 노출됨');

        if (q.hintOrder != null) {
          var bad = !Array.isArray(q.hintOrder) || q.hintOrder.some(function (n) {
            return !Number.isInteger(n) || n < 0 || n >= q.answerLength;
          });
          if (bad) errors.push(at + ': hintOrder 범위 오류');
          else if (new Set(q.hintOrder).size !== q.hintOrder.length) errors.push(at + ': hintOrder 중복');
        }

        /* 칩: 8칸(4×2) 또는 12칸(4×3)이고, 정답 음절이 (중복 개수까지) 모두 들어 있어야 한다 */
        if (!Array.isArray(q.chips)) {
          errors.push(at + ': chips 누락');
        } else {
          var target = chipTarget(q.answerLength);
          chipsChecked++;
          if (q.chips.length !== target)
            errors.push(at + ': chips는 ' + target + '개여야 함(현재 ' + q.chips.length + ')');
          if (q.chips.some(function (c) { return !/^[가-힣]$/.test(c); }))
            errors.push(at + ': chips에 한글 한 글자가 아닌 값이 있음');
          var need = {}, have = {};
          Array.from(q.answer).forEach(function (c) { need[c] = (need[c] || 0) + 1; });
          q.chips.forEach(function (c) { have[c] = (have[c] || 0) + 1; });
          Object.keys(need).forEach(function (c) {
            if ((have[c] || 0) < need[c])
              errors.push(at + ': 칩에 "' + c + '"이(가) ' + need[c] + '개 필요한데 ' + (have[c] || 0) + '개뿐');
          });
        }
      } else {
        if (!Array.isArray(q.choices) || q.choices.length !== 4) errors.push(at + ': choices는 4개');
        else {
          if (!q.choices.some(function (c) { return norm(c) === norm(q.answer); }))
            errors.push(at + ': choices에 정답 없음');
          if (new Set(q.choices.map(norm)).size !== 4) errors.push(at + ': choices 중복');
          if (q.choices.some(function (c) { return countChars(c) > 20; })) warnings.push(at + ': 보기가 20자를 넘음');
        }
        if (q.prompt != null) warnings.push(at + ': choice 문항에 prompt가 있음');
        if (q.chips != null) warnings.push(at + ': choice 문항에 chips가 있음');
        if (q.hintOrder != null) warnings.push(at + ': choice 문항에 hintOrder는 쓰지 않음');
      }

      if (String(q.explanation || '').length < 20) warnings.push(at + ': explanation 20자 미만');
      if (String(q.explanationFull || '').length < 60) warnings.push(at + ': explanationFull 60자 미만');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(q.addedAt || '')) errors.push(at + ': addedAt 형식');
      (q.tags || []).forEach(function (t) { if (t.length > 10) warnings.push(at + ': tag 길이 ' + t); });

      byMode[q.answerMode] = (byMode[q.answerMode] || 0) + 1;
      byCategory[q.category] = (byCategory[q.category] || 0) + 1;
      byDiff[q.difficulty] = (byDiff[q.difficulty] || 0) + 1;
    });

    var total = items.length;
    var ratio = total ? (byMode.choseong || 0) / total : 0;
    if (total >= 50 && (ratio < MIN_CHOESONG_RATIO || ratio > MAX_CHOESONG_RATIO))
      warnings.push('초성형 비중 ' + (ratio * 100).toFixed(1) + '% — 목표 75~85%');
    if (total && total < 150) warnings.push('문항이 150개 미만(' + total + ')');
    Object.keys(PREFIX_BY_CATEGORY).forEach(function (cat) {
      if (!byCategory[cat]) errors.push('카테고리 누락: ' + cat);
    });

    /* 레벨 편성 검사 — 주제마다 레벨 1~maxLevel 칸이 같은 수로 채워져야 한다.
       v1.7.0: 주제마다 편성 규모가 다를 수 있다(기존 5주제 Lv당 20 · 신규 7주제 Lv당 10).
       그래서 '전체 칸이 모두 같은 수'가 아니라 '같은 주제 안에서 레벨마다 같은 수'를 본다. */
    var perCell = 0;
    if (fullBank) {
      var cats = Object.keys(PREFIX_BY_CATEGORY);
      cats.forEach(function (cat) {
        var first = byLevelCat[cat + '|1'] || 0;
        if (!first) errors.push(cat + ' Lv.1 문항이 없음');
        if (first && !perCell) perCell = first;
        for (var lv = 1; lv <= maxLevel; lv++) {
          var n = byLevelCat[cat + '|' + lv] || 0;
          if (n !== first) errors.push('Lv.' + lv + ' ' + cat + ' ' + n + '문항 — 이 주제 기대 ' + first);
        }
      });
      for (var lvAll = 1; lvAll <= maxLevel; lvAll++) {
        if (!(byLevel[lvAll] || 0)) errors.push('Lv.' + lvAll + ' 문항이 하나도 없음');
      }
    }

    return {
      ok: errors.length === 0,
      errors: errors,
      warnings: warnings,
      stats: {
        total: total,
        choseong: byMode.choseong || 0,
        choice: byMode.choice || 0,
        ratio: ratio,
        choseongChecked: choseongChecked,
        chipsChecked: chipsChecked,
        byCategory: byCategory,
        byDiff: byDiff,
        byLevel: byLevel,
        perCell: perCell
      }
    };
  }

  /* ── 6. 레벨 확장 팩 (v1.7.1) ───────────────────────────────
     Lv.11 · Lv.12 각각 주제 12종 × 10문항 = 240문항.
     로컬 은행의 최상위 레벨(9·10) 문항을 반대 유형으로 뒤집어(초성 ↔ 4지선다) 만든다.
     기존 팩(lv11.json)에 검증되어 있던 문항(같은 레벨·같은 주제)은 먼저 쓰고,
     모자란 칸만 원본 은행에서 새로 채운다. */
  var PACK_LEVELS = [11, 12];
  var PACK_PER_CELL = 10;

  function buildPack(bank, oldPack, V, opts) {
    opts = opts || {};
    var addedAt = opts.addedAt || '2026-12-16';
    var items = (bank && bank.items) || [];
    var oldItems = (oldPack && oldPack.items) || [];
    var cats = Object.keys(PREFIX_BY_CATEGORY);
    var byId = {}, byCat = {};
    items.forEach(function (q) {
      if (!q || !q.id) return;
      byId[q.id] = q;
      (byCat[q.category] = byCat[q.category] || []).push(q);
    });
    var oldByCell = {};
    oldItems.forEach(function (q) {
      if (!q || !q.category || !q.level) return;
      var k = q.level + '|' + q.category;
      (oldByCell[k] = oldByCell[k] || []).push(q);
    });
    function byIdNum(a, b) { return String(a.id) < String(b.id) ? -1 : String(a.id) > String(b.id) ? 1 : 0; }
    var usedFrom = {};
    var out = [], errors = [];
    PACK_LEVELS.forEach(function (level) {
      cats.forEach(function (cat) {
        var cell = [];
        /* 1) 기존 팩에서 같은 레벨·같은 주제의 검증된 문항을 그대로 쓴다 */
        (oldByCell[level + '|' + cat] || []).slice().sort(byIdNum).forEach(function (q) {
          if (cell.length >= PACK_PER_CELL) return;
          var from = q.from;
          if (!from || !byId[from] || usedFrom[from]) return;
          usedFrom[from] = 1;
          var copy = JSON.parse(JSON.stringify(q));
          copy.level = level;
          copy.category = cat;
          cell.push(copy);
        });
        /* 2) 모자란 칸은 원본 은행에서 — 11단계는 9레벨, 12단계는 10레벨 문항을 반대 유형으로 */
        var srcLv = level === 11 ? 9 : 10;
        var altLv = srcLv === 9 ? 10 : 9;
        var pool = (byCat[cat] || []).filter(function (q) { return q && q.level === srcLv && !usedFrom[q.id]; })
          .concat((byCat[cat] || []).filter(function (q) { return q && q.level === altLv && !usedFrom[q.id]; }));
        pool.forEach(function (src) {
          if (cell.length >= PACK_PER_CELL || usedFrom[src.id]) return;
          usedFrom[src.id] = 1;
          var want = src.answerMode === 'choice' ? 'choseong' : 'choice';
          var made = (V && V.make) ? (V.make(src, want, byCat[cat]) || src) : src;
          cell.push({
            id: '',
            category: src.category,
            level: level,
            answerMode: made.answerMode,
            difficulty: 5,
            question: src.question,
            answer: src.answer,
            aliases: src.aliases,
            choices: made.answerMode === 'choice' ? made.choices : null,
            hints: src.hints,
            explanation: src.explanation,
            explanationFull: src.explanationFull,
            tags: src.tags,
            source: '자동 생성(유형 변형)',
            verified: true,
            addedAt: addedAt,
            prompt: made.answerMode === 'choseong' ? made.prompt : null,
            answerLength: countChars(src.answer),
            chips: made.answerMode === 'choseong' ? made.chips : null,
            hintOrder: made.answerMode === 'choseong' ? made.hintOrder : null,
            from: src.id
          });
        });
        if (cell.length < PACK_PER_CELL)
          errors.push('Lv.' + level + ' ' + cat + ' ' + cell.length + '문항 — ' + PACK_PER_CELL + '문항을 채우지 못함');
        cell.slice(0, PACK_PER_CELL).forEach(function (q) { out.push(q); });
      });
    });
    out.forEach(function (q, i) { q.id = 'PK-' + String(i + 1).padStart(4, '0'); });
    return {
      pack: {
        schemaVersion: 1,
        updatedAt: addedAt,
        version: opts.version || '1.1.0',
        levels: PACK_LEVELS.slice(),
        count: out.length,
        items: out
      },
      errors: errors
    };
  }

  function validatePack(pack) {
    var errors = [], warnings = [];
    var items = (pack && pack.items) || [];
    var ids = {}, questions = {}, froms = {};
    var byMode = {}, byCategory = {}, byDiff = {}, byLevel = {}, byLevelCat = {};
    if (!pack || typeof pack !== 'object') errors.push('팩 객체가 아님');
    if (!pack || pack.schemaVersion !== 1) errors.push('팩 schemaVersion은 1이어야 함');
    if (!/^\d{4}-\d{2}-\d{2}$/.test((pack && pack.updatedAt) || '')) errors.push('updatedAt 형식 오류');
    if (!pack || !Array.isArray(pack.levels) || pack.levels.join(',') !== '11,12') errors.push('levels는 [11, 12]');
    if (!pack || pack.count !== items.length) errors.push('count(' + (pack && pack.count) + ') ≠ items(' + items.length + ')');
    if (items.length !== 240) errors.push('문항은 240개여야 함(현재 ' + items.length + ')');

    items.forEach(function (q, i) {
      var at = '#' + i + ' ' + (q.id || '(id 없음)');
      ['id', 'category', 'answerMode', 'difficulty', 'question', 'answer', 'aliases',
        'hints', 'explanation', 'explanationFull', 'tags', 'source', 'verified', 'addedAt', 'from'
      ].forEach(function (f) {
        if (q[f] === undefined || q[f] === null) errors.push(at + ': 필드 누락 ' + f);
      });
      if (!/^PK-\d{4}$/.test(q.id || '')) errors.push(at + ': id는 PK-#### 형식');
      if (ids[q.id]) errors.push(at + ': id 중복');
      ids[q.id] = 1;
      if (!PREFIX_BY_CATEGORY[q.category]) errors.push(at + ': 알 수 없는 category ' + q.category);
      if (q.level !== 11 && q.level !== 12) errors.push(at + ': level은 11 또는 12');
      if (!MODES[q.answerMode]) errors.push(at + ': answerMode 오류 ' + q.answerMode);
      if (!(Number.isInteger(q.difficulty) && q.difficulty >= 1 && q.difficulty <= 5))
        errors.push(at + ': difficulty는 1~5 정수');
      if (typeof q.question !== 'string' || q.question.length < 8) errors.push(at + ': question 길이');
      if (q.question && q.question.indexOf('  ') >= 0) warnings.push(at + ': question에 연속 공백');
      if (questions[norm(q.question)]) errors.push(at + ': 질문 중복');
      questions[norm(q.question)] = 1;
      if (!Array.isArray(q.aliases) || !q.aliases.some(function (a) { return norm(a) === norm(q.answer); }))
        errors.push(at + ': aliases에 정답 원형이 없음');
      if (!q.answer) errors.push(at + ': answer 없음');
      if (q.answerMode === 'choseong' && (countChars(q.answer) < 1 || countChars(q.answer) > 8))
        errors.push(at + ': 초성형 answer는 1~8글자여야 함(' + q.answer + ')');
      if (String(q.answer) !== String(q.answer).normalize('NFC')) errors.push(at + ': answer가 NFC 정규화되지 않음');
      if (!Array.isArray(q.hints) || q.hints.length < 1) errors.push(at + ': hints는 1개 이상');
      if (!/^[A-Z]+-\d+$/.test(String(q.from || ''))) errors.push(at + ': from(원본 문항 id) 형식 오류');
      if (froms[q.from]) errors.push(at + ': from 중복 ' + q.from);
      froms[q.from] = 1;

      if (q.answerMode === 'choseong') {
        if (q.answerLength !== countChars(q.answer))
          errors.push(at + ': answerLength(' + q.answerLength + ') ≠ answer 글자수(' + countChars(q.answer) + ')');
        if (!isPureHangul(q.answer)) {
          errors.push(at + ': 초성형 answer는 한글 음절만 허용(' + q.answer + ')');
        } else {
          var expected = choseongOf(q.answer);
          var given = String(q.prompt || '').replace(/\s/g, '');
          if (expected !== given)
            errors.push(at + ': 초성 불일치 — answer "' + q.answer + '"의 초성은 "' + expected + '"인데 prompt는 "' + given + '"');
          if (!/^[\u3131-\u314E]+$/.test(given))
            errors.push(at + ': prompt에 초성 이외 문자가 있음(' + q.prompt + ')');
        }
        if (norm(q.question).indexOf(norm(q.answer)) >= 0)
          errors.push(at + ': question에 정답이 그대로 노출됨');
        if (q.hintOrder != null) {
          var bad = !Array.isArray(q.hintOrder) || q.hintOrder.some(function (n) {
            return !Number.isInteger(n) || n < 0 || n >= q.answerLength;
          });
          if (bad) errors.push(at + ': hintOrder 범위 오류');
          else if (new Set(q.hintOrder).size !== q.hintOrder.length) errors.push(at + ': hintOrder 중복');
        }
        if (!Array.isArray(q.chips)) {
          errors.push(at + ': chips 누락');
        } else {
          var target = chipTarget(q.answerLength);
          if (q.chips.length !== target)
            errors.push(at + ': chips는 ' + target + '개여야 함(현재 ' + q.chips.length + ')');
          if (q.chips.some(function (c) { return !/^[가-힣]$/.test(c); }))
            errors.push(at + ': chips에 한글 한 글자가 아닌 값이 있음');
          var need = {}, have = {};
          Array.from(q.answer).forEach(function (c) { need[c] = (need[c] || 0) + 1; });
          q.chips.forEach(function (c) { have[c] = (have[c] || 0) + 1; });
          Object.keys(need).forEach(function (c) {
            if ((have[c] || 0) < need[c])
              errors.push(at + ': 칩에 "' + c + '"이(가) ' + need[c] + '개 필요한데 ' + (have[c] || 0) + '개뿐');
          });
        }
      } else {
        if (!Array.isArray(q.choices) || q.choices.length !== 4) errors.push(at + ': choices는 4개');
        else {
          if (!q.choices.some(function (c) { return norm(c) === norm(q.answer); }))
            errors.push(at + ': choices에 정답 없음');
          if (new Set(q.choices.map(norm)).size !== 4) errors.push(at + ': choices 중복');
        }
        if (q.prompt != null) warnings.push(at + ': choice 문항에 prompt가 있음');
        if (q.chips != null) warnings.push(at + ': choice 문항에 chips가 있음');
        if (q.hintOrder != null) warnings.push(at + ': choice 문항에 hintOrder는 쓰지 않음');
      }
      if (String(q.explanation || '').length < 20) warnings.push(at + ': explanation 20자 미만');
      if (String(q.explanationFull || '').length < 60) warnings.push(at + ': explanationFull 60자 미만');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(q.addedAt || '')) errors.push(at + ': addedAt 형식');
      (q.tags || []).forEach(function (t) { if (t.length > 10) warnings.push(at + ': tag 길이 ' + t); });

      byMode[q.answerMode] = (byMode[q.answerMode] || 0) + 1;
      byCategory[q.category] = (byCategory[q.category] || 0) + 1;
      byDiff[q.difficulty] = (byDiff[q.difficulty] || 0) + 1;
      byLevel[q.level] = (byLevel[q.level] || 0) + 1;
      var lc = q.category + '|' + q.level;
      byLevelCat[lc] = (byLevelCat[lc] || 0) + 1;
    });

    Object.keys(PREFIX_BY_CATEGORY).forEach(function (cat) {
      PACK_LEVELS.forEach(function (lv) {
        var n = byLevelCat[cat + '|' + lv] || 0;
        if (n !== PACK_PER_CELL)
          errors.push('Lv.' + lv + ' ' + cat + ' ' + n + '문항 — ' + PACK_PER_CELL + '문항이어야 함');
      });
    });
    PACK_LEVELS.forEach(function (lv) {
      if ((byLevel[lv] || 0) !== 120) errors.push('Lv.' + lv + ' ' + (byLevel[lv] || 0) + '문항 — 120문항이어야 함');
    });

    var total = items.length;
    return {
      ok: errors.length === 0,
      errors: errors,
      warnings: warnings,
      stats: {
        total: total,
        choseong: byMode.choseong || 0,
        choice: byMode.choice || 0,
        ratio: total ? (byMode.choseong || 0) / total : 0,
        byCategory: byCategory, byDiff: byDiff, byLevel: byLevel, byLevelCat: byLevelCat
      }
    };
  }

  return {
    CHO: CHO,
    decomposeHangul: decomposeHangul,
    choseongOf: choseongOf,
    countChars: countChars,
    isPureHangul: isPureHangul,
    fnv1a: fnv1a,
    mulberry32: mulberry32,
    seededShuffle: seededShuffle,
    chipTarget: chipTarget,
    makeChips: makeChips,
    deriveItem: deriveItem,
    buildBank: buildBank,
    assignLevels: assignLevels,
    difficultyOfLevel: difficultyOfLevel,
    LEVELS: LEVELS,
    toBundle: toBundle,
    validateBank: validateBank,
    buildPack: buildPack,
    validatePack: validatePack,
    PACK_LEVELS: PACK_LEVELS,
    PACK_PER_CELL: PACK_PER_CELL,
    PREFIX_BY_CATEGORY: PREFIX_BY_CATEGORY
  };
});
