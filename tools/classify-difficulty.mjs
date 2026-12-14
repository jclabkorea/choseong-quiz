#!/usr/bin/env node
/**
 * tools/classify-difficulty.mjs — 문항 난이도(difficulty 1~5) 기계 분류
 *
 *   node tools/classify-difficulty.mjs          # data/source/*.json 에 난이도 기록
 *   node tools/classify-difficulty.mjs --check  # 바꾸지 않고 분포만 확인
 *
 * 규칙(결정적 — 같은 문항이면 언제나 같은 난이도)
 *   · 답 길이:  짧은 낱말일수록 쉽다. 단 속담·사자성어는 길이만으로 어렵게 보지 않는다(상한 1.4).
 *   · 주제:     과학·자연/사회·상식의 일상 어휘가 가장 쉽고, 역사가 중간, 사자성어가 가장 어렵다.
 *   · 문제·해설 길이: 조건이 많고 설명이 긴 문항은 심화로 올린다.
 *   1 = 일상 낱말(산소·수성), 2 = 기초 상식·기초 역사, 3 = 중급, 4 = 고급, 5 = 최고급 사자성어·심화
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC = path.join(ROOT, 'data/source');
const CHECK_ONLY = process.argv.includes('--check');

const BASE = { '과학·자연': 0.0, '사회·상식': 0.1, '역사': 0.5, '속담': 0.1, '사자성어': 1.0 };

function syllables(text) {
  return Array.from(String(text || '').replace(/\s/g, '')).length;
}

export function difficultyOf(item, category) {
  const syl = syllables(item.answer);
  let ans = syl <= 2 ? 0 : syl === 3 ? 0.6 : syl === 4 ? 1.2 : syl === 5 ? 1.8 : syl === 6 ? 2.2 : 2.6;
  if (category === '속담' || category === '사자성어') ans = Math.min(ans, 1.4);

  const q = String(item.question || '').length;
  const e = String(item.explanation || '').length;

  let s = (BASE[category] === undefined ? 0.5 : BASE[category]) + ans;
  s += q <= 28 ? 0 : q <= 40 ? 0.4 : q <= 55 ? 0.8 : 1.2;
  s += e <= 40 ? 0 : e <= 60 ? 0.4 : 0.9;
  if (category === '사자성어') s += 1.0;

  return Math.max(1, Math.min(5, Math.round(1 + s)));
}

const files = fs.readdirSync(SRC).filter((f) => f.endsWith('.json') && !f.startsWith('_')).sort();
const dist = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
const byCat = {};
let changed = 0;

for (const file of files) {
  const full = path.join(SRC, file);
  const doc = JSON.parse(fs.readFileSync(full, 'utf8'));
  if (!Array.isArray(doc.items)) continue;
  byCat[doc.category] = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  doc.items.forEach((item) => {
    const d = difficultyOf(item, doc.category);
    dist[d] += 1;
    byCat[doc.category][d] += 1;
    if (item.difficulty !== d) {
      changed += 1;
      if (!CHECK_ONLY) item.difficulty = d;
    }
  });
  if (!CHECK_ONLY && changed) fs.writeFileSync(full, JSON.stringify(doc, null, 2) + '\n', 'utf8');
}

console.log((CHECK_ONLY ? '난이도 분포(확인만)' : '난이도 기록 완료') + ` — 바뀐 문항 ${changed}개`);
console.log('전체:', Object.entries(dist).map(([k, v]) => `L${k} ${v}`).join(' · '));
for (const [cat, d] of Object.entries(byCat)) {
  console.log('  ' + cat + ':', Object.entries(d).map(([k, v]) => `L${k} ${v}`).join(' · '));
}
if (CHECK_ONLY && changed) process.exit(2);
