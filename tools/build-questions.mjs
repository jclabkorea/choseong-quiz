#!/usr/bin/env node
/**
 * tools/build-questions.mjs — 문항 원본(data/source/*.json) → 배포용 문제은행 생성
 *
 *   npm run build:questions
 *
 * 하는 일
 *   1. data/source/*.json (사람이 쓴 최소 필드) 을 읽어 카테고리별로 합친다
 *   2. 파생 필드를 기계적으로 계산한다 — prompt(초성)·answerLength·aliases·chips·hintOrder
 *      (사람이 초성을 손으로 적다 틀리는 사고를 구조적으로 없앤다)
 *   3. app/src/main/assets/www/data/questions.json 을 쓴다 (검증·아카이브용 원본)
 *   4. 같은 내용을 app/src/main/assets/www/js/questions-data.js 로 번들한다
 *      (file:// 에서도 fetch 없이 뜨도록 script 태그용 전역 변수)
 *   5. 생성 직후 스스로 검증하고, 오류가 있으면 0이 아닌 코드로 끝난다
 *
 * 파생 값은 이 스크립트만 만든다. questions.json 을 직접 고치지 말 것.
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('./question-tools.js');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const SRC_DIR = path.join(ROOT, 'data/source');
const OUT_JSON = path.join(ROOT, 'app/src/main/assets/www/data/questions.json');
const OUT_JS = path.join(ROOT, 'app/src/main/assets/www/js/questions-data.js');

const metaPath = path.join(SRC_DIR, '_meta.json');
const meta = fs.existsSync(metaPath) ? JSON.parse(fs.readFileSync(metaPath, 'utf8')) : {};

const parts = fs.readdirSync(SRC_DIR)
  .filter((f) => f.endsWith('.json') && !f.startsWith('_'))
  .sort()
  .map((f) => JSON.parse(fs.readFileSync(path.join(SRC_DIR, f), 'utf8')));

const bank = T.buildBank(parts, meta);

fs.mkdirSync(path.dirname(OUT_JSON), { recursive: true });
fs.mkdirSync(path.dirname(OUT_JS), { recursive: true });
fs.writeFileSync(OUT_JSON, JSON.stringify(bank, null, 2) + '\n', 'utf8');
fs.writeFileSync(OUT_JS, T.toBundle(bank), 'utf8');

const result = T.validateBank(bank);
const s = result.stats;
console.log(`빌드 완료 — 총 ${s.total}문항 · 초성형 ${s.choseong} (${(s.ratio * 100).toFixed(1)}%) · 4지선다 ${s.choice}`);
console.log(`  ${OUT_JSON}`);
console.log(`  ${OUT_JS}`);
if (result.warnings.length) {
  console.warn(`경고 ${result.warnings.length}건`);
  result.warnings.slice(0, 20).forEach((w) => console.warn(' -', w));
}
if (!result.ok) {
  console.error(`검증 오류 ${result.errors.length}건`);
  result.errors.slice(0, 40).forEach((e) => console.error(' -', e));
  process.exit(1);
}
console.log('✅ 검증 통과');
