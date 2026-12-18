'use strict';
const assert = require('node:assert/strict');
const { alternatives, prefer } = require('../src/optimizer/surfaceLoadouts');
const { STYPE } = require('../src/engine/constants');

function run(slots, pool, easy = true, fits = () => true, reserved = []) {
  const c = { slots, moves: [] };
  const before = structuredClone(c);
  const all = alternatives(c, pool, structuredClone,
    x => new Set([...reserved, ...x.slots.flatMap(s => s.equipIds)]), easy, fits);
  assert.deepEqual(c, before);
  for (const x of all) {
    const ids = [...reserved, ...x.slots.flatMap(s => s.equipIds)];
    assert.equal(new Set(ids).size, ids.length);
  }
  return all.map(x => x.slots.map(s => s.equipIds));
}
const torp = { type2: 5 };
const gun = { type2: 1, fp: 3 };
const radar = { type2: 12, acc: 4 };
const dd = { ship: { stype: STYPE.DD, name: 'DD' }, equipIds: [0, 1, 2] };
const gear = [torp, torp, torp, gun, gun, radar];
assert.deepEqual(run([dd], gear), [[[3, 4, 5]]]);
assert.deepEqual(run([dd], gear, false), []);
assert.deepEqual(run([dd], gear, true, undefined, [4]), []);
assert.deepEqual(run([dd], gear, true, (_, e) => e !== gun), []);
const tb = { id: 52, type2: 8, torp: 9 };
const cv = { ship: { name: 'CV', stype: STYPE.CV, masterId: 100, maxHp: 60, slotPlanes: [20, 36, 18, 6, 2] },
  equipIds: [0, 1, 2, 3, 4] };
const planes = [tb, tb, tb, tb, tb, { id: 319, type2: 7, bomb: 10 }, { id: 157, type2: 6, aa: 12 }];
assert.deepEqual(run([cv], planes), [[[0, 1, 5, 3, 6]]]);
assert.deepEqual(run([cv], planes, true, undefined, [6]), []);
assert.deepEqual(run([cv], planes, true, (_, e, k) => k !== 2), [[[5, 1, 2, 3, 6]]]);
const sara = { ship: { ...cv.ship, masterId: 545, slotPlanes: [32, 24, 18, 6] }, equipIds: [0, 1, 2, 3] };
const air = [tb, tb, tb, { id: 373, type2: 8 }, { id: 338, type2: 6, icon: 45 }];
assert.deepEqual(run([sara], air), [[[3, 1, 2, 0]], [[3, 1, 2, 4]]]);
const donor = { ship: { ...sara.ship, masterId: 100 }, equipIds: [5, 6, 7, 3] };
const pair = [{ ...sara, equipIds: [0, 1, 2, 8] }, donor];
assert.deepEqual(run(pair, [...air, tb, tb, tb, tb]), [
  [[3, 1, 2, 8], [5, 6, 7, 0]], [[3, 1, 2, 4], [5, 6, 7, 0]],
]);
const partial = { ...cv, equipIds: [0, 1, 5, 3, 4] };
assert.deepEqual(run([partial], planes), [[[0, 1, 5, 3, 6]]]);
const result = (bossS, compositeCost, bossReach = 100) => ({
  rates: { bossS, bossA: 100, bossReach }, avgCost: { compositeCost, buckets: 0.1 },
});
assert(prefer(result(100, 170), result(100, 171), 'bossS'));
assert(!prefer(result(98, 140), result(99, 171), 'bossA'));
assert(!prefer(result(98, 140, 99), result(98, 171), 'bossS'));
assert(!prefer(result(98, 180), result(98, 171), 'bossS'));
const cheap = result(100, 350);
cheap.avgCost.buckets = 0.37;
assert(prefer(cheap, result(100, 570), 'bossS', true));
assert(!prefer(cheap, result(100, 570), 'bossS'));
assert(!prefer(result(99, 300), result(100, 570), 'bossS', true));
console.log('Surface loadout tests passed');
