#!/usr/bin/env node
/**
 * tools/build-packs.mjs — v1.5.1 레벨 확장 팩(11~12레벨, 200문항) 생성
 *
 *   npm run build:packs
 *
 * 로컬 문제은행은 Lv.1~10 (1,000문항)이다. 10레벨을 다 풀었거나 11레벨 이상에
 * 도전하면 이 스크립트가 만든 팩 200문항을 앱이 백그라운드로 받아 이어 간다.
 *
 * 팩은 가장 어려운 레벨(9·10) 문항을 유형을 뒤집어(초성 ↔ 4지선다) 다시 낸다.
 * 같은 사실을 반대 유형으로 묻기 때문에 완전히 새로운 문제가 되고,
 * 초성·보기·칩은 variants.js(앱과 같은 코드)가 결정적으로 만든다.
 *
 * 결과: app/src/main/assets/www/data/packs/lv11.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const V = require('../app/src/main/assets/www/js/variants.js');
const T = require('./question-tools.js');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const BANK = path.join(ROOT, 'app/src/main/assets/www/data/questions.json');
const OUT_DIR = path.join(ROOT, 'app/src/main/assets/www/data/packs');
const OUT = path.join(OUT_DIR, 'lv11.json');

const bank = JSON.parse(fs.readFileSync(BANK, 'utf8'));
const byCat = {};
bank.items.forEach((q) => { (byCat[q.category] = byCat[q.category] || []).push(q); });

/* 가장 어려운 두 레벨(9·10)에서 200문항을 고른다 */
const hard = bank.items.filter((q) => q.level >= 9);
const picked = hard.slice(0, 200);

const items = picked.map((src, i) => {
  const level = i < 100 ? 11 : 12;
  const want = src.answerMode === 'choice' ? 'choseong' : 'choice';
  let item = V.make(src, want, byCat[src.category] || []) || src;
  /* 만들 수 없는 문항(숫자·영문 정답 등)은 원래 유형 그대로 쓴다 */
  const id = 'PK-' + String(i + 1).padStart(4, '0');
  const out = {
    id,
    category: item.category,
    level,
    answerMode: item.answerMode,
    difficulty: 5,
    question: src.question,
    answer: src.answer,
    aliases: src.aliases,
    choices: item.answerMode === 'choice' ? item.choices : null,
    hints: src.hints,
    explanation: src.explanation,
    explanationFull: src.explanationFull,
    tags: src.tags,
    source: '자동 생성(유형 변형)',
    verified: true,
    addedAt: '2026-12-15',
    prompt: item.answerMode === 'choseong' ? item.prompt : null,
    answerLength: T.countChars(src.answer),
    chips: item.answerMode === 'choseong' ? item.chips : null,
    hintOrder: item.answerMode === 'choseong' ? item.hintOrder : null,
    from: src.id
  };
  return out;
});

/* 팩 자체 검증 — 필수 필드·보기 4개·초성 일치 */
const errors = [];
items.forEach((q, i) => {
  const at = '#' + i + ' ' + q.id;
  if (!q.question || q.question.length < 8) errors.push(at + ': question');
  if (!q.answer) errors.push(at + ': answer');
  if (q.answerMode === 'choice') {
    if (!Array.isArray(q.choices) || q.choices.length !== 4) errors.push(at + ': choices 4개 아님');
    else if (!q.choices.some((c) => c === q.answer)) errors.push(at + ': choices에 정답 없음');
    if (new Set(q.choices).size !== 4) errors.push(at + ': choices 중복');
  } else {
    const want = T.choseongOf(q.answer);
    if (q.prompt !== want) errors.push(at + ': 초성 불일치');
    const target = T.chipTarget(q.answerLength);
    if (!Array.isArray(q.chips) || q.chips.length !== target) errors.push(at + ': chips 개수');
  }
});

const pack = {
  schemaVersion: 1,
  updatedAt: '2026-12-15',
  version: '1.0.0',
  levels: [11, 12],
  count: items.length,
  items
};

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(pack, null, 1) + '\n', 'utf8');

const byLevel = {};
items.forEach((q) => { byLevel[q.level] = (byLevel[q.level] || 0) + 1; });
console.log(`팩 생성 — ${items.length}문항 · Lv.11 ${byLevel[11] || 0} · Lv.12 ${byLevel[12] || 0}`);
console.log('  ' + OUT);
if (errors.length) {
  console.error(`팩 검증 오류 ${errors.length}건`);
  errors.slice(0, 20).forEach((e) => console.error(' - ' + e));
  process.exit(1);
}
console.log('✅ 팩 검증 통과');
