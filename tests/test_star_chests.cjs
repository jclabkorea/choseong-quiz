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
