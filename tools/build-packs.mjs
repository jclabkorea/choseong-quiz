#!/usr/bin/env node
/**
 * tools/build-packs.mjs — v1.7.1 레벨 확장 팩(Lv.11~12, 240문항) 생성
 *
 *   npm run build:packs
 *
 * 로컬 문제은행은 Lv.1~10 (12주제 · 1,700문항)이다. 10단계에 들어서거나
 * 프로필 Lv.10을 다 풀면 이 스크립트가 만든 팩 240문항을 앱이 백그라운드로 받아 이어 간다.
 *
 * 팩 구성 — 12주제 × 10문항 × 2레벨 = 240문항
 *   · Lv.11 120문항(12주제 × 10) · Lv.12 120문항(12주제 × 10)
 *   · 가장 어려운 레벨(9·10) 문항을 유형을 뒤집어(초성 ↔ 4지선다) 다시 낸다.
 *   · 기존 팩(lv11.json)에 있던 검증된 문항(같은 레벨·주제)은 먼저 쓰고, 모자란 칸만 채운다.
 *
 * 생성·검증 로직은 tools/question-tools.js(buildPack·validatePack)에 있다 —
 * Node 없는 환경은 tests/tools/build_packs_in_chromium.py 가 같은 코드를 Chromium에서 돌린다.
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
const oldPack = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, 'utf8')) : null;

const built = T.buildPack(bank, oldPack, V, { addedAt: '2026-12-16', version: '1.1.0' });
const pack = built.pack;

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(pack, null, 1) + '\n', 'utf8');

const result = T.validatePack(pack);
const s = result.stats;
console.log(`팩 생성 — ${pack.count}문항 · Lv.11 ${s.byLevel[11] || 0} · Lv.12 ${s.byLevel[12] || 0}`);
console.log(`  초성형 ${s.choseong} · 4지선다 ${s.choice}`);
console.log('  ' + OUT);
if (built.errors.length) {
  console.error(`빌드 오류 ${built.errors.length}건`);
  built.errors.slice(0, 20).forEach((e) => console.error(' - ' + e));
  process.exit(1);
}
if (!result.ok) {
  console.error(`팩 검증 오류 ${result.errors.length}건`);
  result.errors.slice(0, 30).forEach((e) => console.error(' - ' + e));
  process.exit(1);
}
console.log('✅ 팩 검증 통과');
