/* ============================================================
   variants.js — 문제 유형 자동 교차 변형 (초성형 ↔ 4지선다형)
   ------------------------------------------------------------
   같은 문항을 다른 유형으로 다시 낼 때 쓰는 순수 함수 모음.
   앱(www/js) · 관리자(admin/) · 검증 스크립트가 같은 코드를 쓴다.

     var v = window.QUIZ_VARIANTS.make(item, 'choice', pool)
       item : 원본 문항 {id, category, answerMode, question, answer, ...}
       'choice' | 'choseong' : 만들 유형
       pool : 같은 카테고리 문항 배열 (오답 보기·음절 칩 재료)

   · 4지선다 변형: 같은 주제의 다른 정답 3개를 오답 보기로 자동 구성
   · 초성 변형: 정답에서 초성·음절 칩 8칸(≤4글자)/12칸(5글자 이상) 기계적 생성
   결과는 항상 결정적(같은 입력 → 같은 출력)이라 세트가 흔들리지 않는다.
   ============================================================ */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.QUIZ_VARIANTS = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  var CHO = ['ㄱ', 'ㄲ', 'ㄴ', 'ㄷ', 'ㄸ', 'ㄹ', 'ㅁ', 'ㅂ', 'ㅃ', 'ㅅ', 'ㅆ', 'ㅇ', 'ㅈ', 'ㅉ', 'ㅊ', 'ㅋ', 'ㅌ', 'ㅍ', 'ㅎ'];

  function choseongOf(text) {
    var out = '';
    String(text || '').normalize('NFC').split('').forEach(function (ch) {
      var code = ch.charCodeAt(0);
      if (code >= 0xAC00 && code <= 0xD7A3) out += CHO[Math.floor((code - 0xAC00) / 588)];
      else if (/[\u3131-\u314E]/.test(ch)) out += ch;
    });
    return out;
  }

  function syllables(text) {
    return String(text || '').normalize('NFC').replace(/\s/g, '').split('').filter(function (ch) {
      return /[가-힣]/.test(ch);
    });
  }
  function answerLength(text) {
    return Array.from(String(text || '').normalize('NFC').replace(/\s/g, '')).length;
  }
  function isPureHangul(text) { return /^[가-힣]+$/.test(String(text || '').normalize('NFC')); }

  /** 이 문항을 mode 로 변형할 수 있는가 — 초성형은 한글 음절 1~8자만 가능하다 */
  function can(item, mode) {
    if (!item || !item.answer) return false;
    if (mode !== 'choseong') return true;
    return isPureHangul(item.answer) && answerLength(item.answer) >= 1 && answerLength(item.answer) <= 8;
  }

  function hash(str) {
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

  function normPool(pool, item) {
    var list = Array.isArray(pool) ? pool : [];
    if (!list.length && item) list = [item];
    return list.filter(function (x) { return x && x.answer; });
  }

  /* ---------- 오답 보기 3개 ---------- */
  function distractors(item, pool, r) {
    var seen = {};
    seen[item.answer] = 1;
    var others = normPool(pool, item).filter(function (x) { return x.id !== item.id && x.answer !== item.answer; });
    others = shuffle(others, r);
    var len = syllables(item.answer).length || String(item.answer).length;
    others.sort(function (a, b) {
      var la = Math.abs(syllables(a.answer).length - len);
      var lb = Math.abs(syllables(b.answer).length - len);
      if (la !== lb) return la - lb;
      return 0;
    });
    var out = [];
    for (var i = 0; i < others.length && out.length < 3; i++) {
      var ans = String(others[i].answer);
      if (seen[ans]) continue;
      seen[ans] = 1;
      out.push(ans);
    }
    var filler = ['모름', '해당 없음', '정답 아님'];
    for (var f = 0; f < filler.length && out.length < 3; f++) {
      if (!seen[filler[f]]) { seen[filler[f]] = 1; out.push(filler[f]); }
    }
    return out.slice(0, 3);
  }

  /* ---------- 음절 칩 ---------- */
  function chipSet(item, pool, r) {
    var ans = syllables(item.answer);
    var need = ans.length <= 4 ? 8 : 12;
    var chars = ans.slice();
    var have = {};
    chars.forEach(function (c) { have[c] = (have[c] || 0) + 1; });
    var extras = [];
    var others = shuffle(normPool(pool, item).filter(function (x) { return x.id !== item.id; }), r);
    for (var i = 0; i < others.length && chars.length + extras.length < need; i++) {
      var syl = syllables(others[i].answer);
      for (var k = 0; k < syl.length && chars.length + extras.length < need; k++) {
        if (!have[syl[k]]) { have[syl[k]] = 1; extras.push(syl[k]); }
      }
    }
    /* 재료가 모자라면 정답 글자를 한 번 더 (칩 중복 허용) */
    if (chars.length + extras.length < need) {
      for (var c = 0; chars.length + extras.length < need; c++) extras.push(ans[c % ans.length]);
    }
    return shuffle(chars.concat(extras), r).slice(0, need);
  }

  /**
   * item 을 mode 유형으로 변형한 새 문항을 돌려준다.
   * mode 가 원래 유형과 같으면 item 을 그대로 돌려준다.
   */
  function make(item, mode, pool) {
    if (!item || !item.answer) return item;
    var target = mode === 'choice' ? 'choice' : 'choseong';
    if (item.answerMode === target && !item.variant) return item;
    if (!can(item, target)) return item;   /* 숫자·영문 정답은 초성형으로 만들 수 없다 */
    var r = rng(hash(String(item.id) + '|' + target));
    var clone = JSON.parse(JSON.stringify(item));
    clone.variant = true;
    clone.variantMode = target;
    clone.baseMode = item.baseMode || item.answerMode;
    clone.answerMode = target;
    clone.answerLength = answerLength(item.answer);
    if (target === 'choseong') {
      clone.prompt = choseongOf(item.answer);
      clone.chips = chipSet(item, pool, r);
      clone.choices = null;
      /* hintOrder 는 '정답 글자 위치'를 섞은 순서 — 힌트가 칸을 하나씩 정확히 채운다 */
      var order = [];
      for (var i = 0; i < clone.answerLength; i++) order.push(i);
      clone.hintOrder = shuffle(order, r);
    } else {
      var wrong = distractors(item, pool, r);
      clone.choices = shuffle([String(item.answer)].concat(wrong), r);
      clone.prompt = null;
      clone.chips = null;
      clone.hintOrder = null;
    }
    return clone;
  }

  /** 원본 문항의 반대 유형 (초성형→4지선다, 4지선다→초성형) */
  function opposite(item) {
    return (item && item.answerMode === 'choice') ? 'choseong' : 'choice';
  }

  return {
    CHO: CHO,
    choseongOf: choseongOf,
    syllables: syllables,
    answerLength: answerLength,
    isPureHangul: isPureHangul,
    can: can,
    hash: hash,
    rng: rng,
    shuffle: shuffle,
    chipSet: chipSet,
    distractors: distractors,
    make: make,
    opposite: opposite
  };
});
