#!/usr/bin/env node
/**
 * tools/validate-questions.mjs — 초성상식 문제은행 검증기 (schema v3)
 *
 *   npm run validate                # 기본 경로 app/src/main/assets/www/data/questions.json
 *   npm run validate -- <file.json>
 *   node tools/validate-questions.mjs <file.json> --json
 *
 * 검사 항목 (전부 오류 0건이어야 배포)
 *   · 스키마·필수 필드·id 접두(HIS/SCI/SOC/IDM/PRV)·중복
 *   · 초성형: prompt === answer의 유니코드 초성, answerLength 일치, 정답이 질문에 노출되지 않음
 *   · 초성형: chips 8칸(4×2)/12칸(4×3)이고 정답 음절이 (중복 개수까지) 모두 포함
 *   · 4지선다: 보기 4개·정답 포함·중복 없음
 *   · 구성: 초성형 75~85%, 카테고리 5종 모두 존재, 150문항 이상
 *
 * 규칙 본체는 tools/question-tools.js 에 있다(브라우저 검증 하네스와 같은 코드).
 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const T = require('./question-tools.js');

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const args = process.argv.slice(2);
const asJson = args.includes('--json');
const fileArg = args.find((a) => !a.startsWith('--'));
const FILE = fileArg
  ? path.resolve(process.cwd(), fileArg)
  : path.join(ROOT, 'app/src/main/assets/www/data/questions.json');

if (!fs.existsSync(FILE)) {
  console.error(`파일을 찾을 수 없음: ${FILE}`);
  process.exit(2);
}

const bank = JSON.parse(fs.readFileSync(FILE, 'utf8'));
/* v1.7.1 — 레벨 확장 팩(lv11.json, levels: [11, 12])은 팩 전용 검증기를 쓴다 */
const isPack = Array.isArray(bank && bank.levels);
const result = isPack ? T.validatePack(bank) : T.validateBank(bank);
const s = result.stats;

if (asJson) {
  console.log(JSON.stringify({ file: FILE, ...result }, null, 2));
} else {
  console.log(`파일: ${path.relative(ROOT, FILE)}`);
  console.log(`총 문항: ${s.total} · 초성형 ${s.choseong} (${(s.ratio * 100).toFixed(1)}%) · 4지선다 ${s.choice}`);
  if (isPack) console.log(`레벨별: ${JSON.stringify(s.byLevel)} · 주제×레벨 칸: ${JSON.stringify(s.byLevelCat)}`);
  else console.log(`초성-정답 일치 검사: ${s.choseongChecked}건 · 칩 포함 검사: ${s.chipsChecked}건`);
  console.table(s.byCategory);
  console.table(s.byDiff);
  if (result.warnings.length) {
    console.warn(`\n경고 ${result.warnings.length}건`);
    result.warnings.slice(0, 30).forEach((w) => console.warn(' -', w));
  }
  if (result.errors.length) {
    console.error(`\n오류 ${result.errors.length}건`);
    result.errors.slice(0, 50).forEach((e) => console.error(' -', e));
  } else {
    console.log('\n✅ 검증 통과');
  }
}

process.exit(result.ok ? 0 : 1);
