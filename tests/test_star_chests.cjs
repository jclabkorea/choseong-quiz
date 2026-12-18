const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const context = { window: {}, UI: { date: { today: () => '2026-12-17' } }, Math: Object.create(Math) };
vm.createContext(context);
vm.runInContext(fs.readFileSync(__dirname + '/../app/src/main/assets/www/js/store.js', 'utf8'), context);
const store = context.Store;
assert.equal(store.rewardPlay("daily", 0, 0).reason, "no_stars");
for (const [stars, expected] of [
  [1, {normal:60, rare:40}], [2, {rare:60, epic:40}],
  [3, {epic:60, legend:30, myth:10}], [null, {normal:42, rare:28, epic:17, legend:9, myth:4}]
]) {
  const counts = {};
  for (let i = 0; i < 100; i++) {
    store.state.chestSlots = [];
    context.Math.random = () => (i + 0.5) / 100;
    const key = store.rewardPlay(stars === null ? 'pvp' : 'daily', 0, stars).tier.key;
    counts[key] = (counts[key] || 0) + 1;
  }
  assert.deepEqual(counts, expected);
}
for (let n = 0; n <= 12; n++) assert.equal(store.stageStars(n, 12), Math.max(0, n - 9));
for (let i = 0; i < 3; i++) store.dropChest('normal');
assert.equal(store.rewardPlay('stage', 0, 3).reason, 'full');
assert.equal(store.chestAdOpenDrop(0, 3).drop.key, 'myth');
const full = JSON.stringify(store.state.chestSlots);
assert.equal(store.rewardPlay('again', 0, 0).reason, 'no_stars');
assert.equal(store.chestAdOpenDrop(0, 0).reason, 'no_stars');
assert.equal(JSON.stringify(store.state.chestSlots), full);

// 광고 도전은 미통과인 9/12에서만 한 번 제공한다.
for (const kind of ['daily', 'stage', 'again']) {
  for (let correct = 0; correct <= 12; correct++) {
    const r = {kind, srcKind: 'stage', total: 12, correct};
    assert.equal(store.canExtraQuestion(r), correct === 9);
    assert.equal(store.canExtraQuestion({...r, extraUsed: true}), false);
  }
}
assert.equal(store.canExtraQuestion({kind: 'wrong', total: 10, correct: 9}), false);

// 복습 정답 보상은 판이 끝날 때 한 번만 정산된다.
vm.runInContext(fs.readFileSync(__dirname + '/../app/src/main/assets/www/js/quiz.js', 'utf8'), context);
const session = context.Session;
context.Math.random = () => 0.5;
function review(length, correct, again = false) {
  const items = Array.from({length}, (_, i) => ({
    id: 'review' + i, category: '역사', answerMode: 'choice', answer: '가', choices: ['가', '나'], difficulty: 1
  }));
  const s = session.start({kind: again ? 'again' : 'wrong', src: again ? {kind: 'wrong'} : null, items});
  const before = [store.coins(), store.state.xp, store.state.passPts];
  for (let i = 0; i < length; i++) {
    session.choose(i < correct ? '가' : '나');
    if (i + 1 < length) session.next();
  }
  assert.deepEqual([store.coins(), store.state.xp, store.state.passPts], before);
  const result = session.finish();
  assert.equal(session.finish(), result);
  const won = correct >= 10;
  assert.equal(result.coins, won ? Math.round(s.reviewCoins * 0.6) : 0);
  assert.equal(result.xp, won ? Math.round(s.reviewXp * 0.6) : 0);
  assert.equal(store.state.passPts - before[2], won ? Math.round(correct * 0.6) : 0);
  assert.equal(result.chestStars, Math.max(0, correct - 9));
  return result;
}
store.state.chestSlots = [];
assert.equal(review(1, 0).chest, null);
assert.equal(review(9, 9).chest, null);
assert.equal(review(10, 9, true).chest, null);
assert.equal(review(10, 10).chest.key, 'normal');
store.chestDebugReady(0);
const prize = store.chestOpen(0).reward;
assert.equal(prize.coins, 36);
assert.equal(prize.xp, 6);
for (let i = 0; i < 3; i++) store.dropChest('normal');
const retry = review(10, 10, true);
assert.equal(retry.chestFull, true);
const replacement = store.chestAdOpenDrop(0, retry.chestStars, retry.isReview);
assert.equal(store.state.chestSlots[replacement.drop.i].review, true);

// '한판 더'를 반복해도 날짜와 주제, 단계가 첫 판과 일치한다.
Object.assign(context.UI.date, {parseKey: Date.parse, addDays: (t, d) => t + d * 86400000, keyOf: t => new Date(t).toISOString().slice(0, 10)});
for (const kind of ['daily', 'stage']) {
  const date = '2026-12-17';
  const items = Array.from({length: 12}, (_, i) => ({
    id: 'stage' + i, category: '역사', answerMode: 'choice', answer: '가', choices: ['가', '나']
  }));
  let opts = {kind, date, cat: '역사', stage: 1, items};
  for (const count of [8, 9, 12]) {
    session.start(opts);
    for (let i = 0; i < items.length; i++) {
      session.choose(i < count ? '가' : '나');
      if (i < 11) session.next();
    }
    const r = session.finish();
    assert.equal(r.stage, 1);
    assert.equal(r.date, date);
    assert.equal(r.cat, '역사');
    opts = {kind: 'again', items, src: {kind: r.srcKind || r.kind, date: r.date, cat: r.cat, stage: r.stage}};
  }
  if (kind === 'daily') assert.equal(store.dailyStageLevel(), 2);
  else assert.equal(store.state.stages['역사:1'].best, 12);
}
assert.equal(store.state.stages['null:null'], undefined);

for (const [correct, key] of [[9, null], [10, 'normal'], [11, 'rare'], [12, 'epic']]) {
  store.state.chestSlots = [];
  const result = review(12, correct, true);
  assert.equal(result.chest && result.chest.key, key);
  if (key) {
    store.chestDebugReady(0);
    const opened = store.chestOpen(0);
    assert.equal(opened.reward.coins, Math.round(opened.tier.coins * 0.6));
    assert.equal(opened.reward.xp, Math.round(opened.tier.xp * 0.6));
  }
}

// 중단 전 지급액은 정산에 포함하되 잔액에는 다시 더하지 않는다.
for (const stop of [6, 12]) {
  const date = '2026-12-' + (stop + 10);
  const items = Array.from({length: 12}, (_, i) => ({
    id: 'resume' + i, category: '역사', answerMode: 'choice', answer: '가', choices: ['가', '나']
  }));
  const before = [store.coins(), store.state.xp];
  session.start({kind: 'daily', date, stage: 1, items});
  for (let i = 0; i < 12; i++) {
    session.choose('가');
    if (i + 1 === stop) {
      const results = JSON.parse(JSON.stringify(store.day(date).results));
      session.clear();
      session.start({kind: 'daily', date, stage: 1, items, start: Math.min(stop, 11), results});
    } else if (i < 11) session.next();
  }
  const result = session.finish();
  assert.equal(result.coins, 24);
  assert.equal(result.coins, store.coins() - before[0]);
  assert.equal(result.xp, store.state.xp - before[1]);
  assert.equal(store.state.dayResults[date].xp, result.xp);
}

// 최고 기록을 갱신하지 못한 판과 동기화는 기존 오답을 덮어쓰지 않는다.
{
  const date = '2026-12-15';
  function record(stage, count, score) {
    const results = Array.from({length: 12}, (_, n) => ({id: stage + '-' + n, ok: n < count}));
    store.saveDayProgress(date, 12, results);
    store.finishDay(date, count, score, {stage, total: 12});
  }
  record(1, 11, 1700);
  record(2, 8, 1800);
  assert.deepEqual([...store.resultWrongIds(date)], ['1-11']);
  assert.equal(store.resultLog().find(r => r.date === date).score, 1700);
  store.mergeCloudDayResults(store.dayResultsState());
  assert.deepEqual([...store.resultWrongIds(date)], ['1-11']);
  record(3, 11, 1750);
  assert.deepEqual([...store.resultWrongIds(date)], ['3-11']);
  store.mergeCloudDayResults({[date]: {stage: 4, correct: 12, total: 12, score: 2000, done: true}});
  assert.equal(store.resultWrongIds(date), null);
  record(5, 12, 2100);
  record(6, 8, 1200);
  assert.deepEqual([...store.resultWrongIds(date)], []);
}
