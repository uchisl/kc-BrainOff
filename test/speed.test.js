'use strict';
const assert = require('node:assert/strict');
const { tryUpgradeFleetToSpeed, candHasDuplicatePoolIds } = require('../src/optimizer/globalOptimizer');
const { calcEffectiveSpeed } = require('../src/engine/combat');
const { STYPE } = require('../src/engine/constants');
const { rosters, protectedGear } = require('../src/optimizer/surfaceLoadouts');

const ship = { masterId: 461, stype: STYPE.CL, slotCount: 3, slotPlanes: [1, 1, 1],
  baseSpeed: 10, exSlotOpened: true, rawExSlot: '已开未装' };
const pool = [[50, 2], [315, 12], [309, 22], [33, 17], [34, 17], [34, 17], [34, 17]]
  .map(([id, type2]) => ({ id, type2, lv: 0 }));
function start() {
  return { slots: [{ ship, equipIds: [0, 1, 2], exEquipPoolId: null, exEquipAdded: false }],
    defaultFormation: 1, nodeFormations: {}, label: 'test', moves: [] };
}
const a = start();
assert(tryUpgradeFleetToSpeed(a, pool, 15, true));
assert.deepEqual(a.slots[0].equipIds, [4, 1, 2]);
assert.equal(a.slots[0].exEquipPoolId, 3);
assert.equal(calcEffectiveSpeed(ship, [4, 1, 2, 3].map(p => pool[p])), 15);
assert(!candHasDuplicatePoolIds(a));
const upgraded = structuredClone(a);
assert(!tryUpgradeFleetToSpeed(a, pool, 20, true));
assert.deepEqual(a, upgraded);
const b = start();
b.slots[0].ship = { ...ship, exSlotOpened: false, rawExSlot: null };
const closed = structuredClone(b);
assert(!tryUpgradeFleetToSpeed(b, pool, 15, true));
assert.deepEqual(b, closed);
const c = start();
assert(!tryUpgradeFleetToSpeed(c, pool.slice(0, 4), 15, true));
assert.deepEqual(c, start());
const d = start();
d.slots[0].equipIds = [0, null, null];
assert(tryUpgradeFleetToSpeed(d, pool, 15, true));
assert(tryUpgradeFleetToSpeed(d, pool, 20, true));
assert(!candHasDuplicatePoolIds(d));
assert.equal(calcEffectiveSpeed(ship, [...d.slots[0].equipIds, d.slots[0].exEquipPoolId].map(p => pool[p])), 20);
assert(!tryUpgradeFleetToSpeed(start(), pool, 15, true, 4));
// 3-2: the four radar ships and the CL's midget used to lose all five
// pieces when speed gear simply occupied the last slot on each hull.
const full = start();
const stock = pool.slice(0, 5);
for (let i = 0; i < 5; i++) {
  const n = stock.length;
  stock.push({ id: 122, type2: 1 }, { id: 122, type2: 1 },
    i < 3 ? { id: 315, type2: 12 } : { id: 15, type2: 5 }, { id: 33, type2: 17 }, { id: 34, type2: 17 });
  full.slots.push({ ship: { ...ship, masterId: 144, stype: STYPE.DD }, equipIds: [n, n + 1, n + 2],
    exEquipPoolId: null, exEquipAdded: false });
}
const initial = structuredClone(full);
assert(!tryUpgradeFleetToSpeed(full, stock.slice(0, -1), 15, true));
assert.deepEqual(full, initial);
assert(tryUpgradeFleetToSpeed(full, stock, 15, true));
assert.equal(full.slots.filter(sl => sl.equipIds.some(p => stock[p]?.id === 315)).length, 4);
assert(full.slots[0].equipIds.includes(2));
assert(!candHasDuplicatePoolIds(full));
for (const sl of full.slots) {
  assert.equal(calcEffectiveSpeed(sl.ship, [...sl.equipIds, sl.exEquipPoolId].map(p => stock[p])), 15);
}
for (const type2 of [14, 15, 22, 24, 30, 40]) assert(protectedGear({ type2 }));
const expensive = { stype: STYPE.FBB, fuelMax: 250, ammoMax: 300 };
const cheap = { stype: STYPE.FBB, fuelMax: 100, ammoMax: 120 };
assert.deepEqual(rosters([expensive], [cheap], '1-3', true).economy, []);
assert.deepEqual(rosters([expensive], [cheap], '1-3', false).economy, [[cheap]]);
console.log('Speed, rollback and roster tests passed');
