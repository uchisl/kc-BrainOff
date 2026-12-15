'use strict';

// Offline integration test with a local port snapshot containing the 5-1 fleet.
const assert = require('node:assert/strict');
const { loadPort, canEquipInSlot } = require('../src/data/portLoader');
const { MAPS } = require('../src/data/maps');
const EA = require('../src/optimizer/equipAssign');
const G = require('../src/optimizer/globalOptimizer');
const port = loadPort();
const ships = [200, 546, 911, 553, 189, 506].map(id => {
  const ship = [...port.shipByRosterId.values()].find(s => s.masterId === id);
  assert.ok(ship, 'Snapshot must contain ship ' + id);
  return ship;
});
const baseline = [{ name: '5-1' }];
const profiles = EA.openingProfiles(ships, port.warehouse, baseline, {});
const ids = [ships[0].rosterId, ships[5].rosterId];
assert.deepEqual(profiles.map(p => p.openingIds), [undefined, ids, [ids[0]], [ids[1]]]);
assert.equal(EA.openingProfiles(ships, port.warehouse, baseline, { isPureASWMap: true }), baseline);
assert.equal(EA.openingProfiles(ships, [], baseline, {}), baseline);

function check(items, profile, expected) {
  const pool = items.map((e, _poolId) => ({ ...e, _poolId }));
  const c = G.buildCandidateFromAutoEquip(ships, MAPS['5-1'], pool, 116, profile);
  assert.equal(G.candHasDuplicatePoolIds(c), false);
  for (const sl of c.slots) {
    if ([546, 911, 553].includes(sl.ship.masterId)) assert.ok(sl.equipIds[4] != null, sl.ship.name);
    sl.equipIds.forEach((pid, k) => {
      if (pid != null) assert.ok(canEquipInSlot(sl.ship, pool[pid], k), sl.ship.name);
    });
  }
  const equipped = c.slots.filter(sl => sl.equipIds.some(pid => EA.isMidgetSub(pool[pid])));
  assert.deepEqual(equipped.map(sl => sl.ship.rosterId), expected);
}
for (const p of profiles) check(port.warehouse, p, p.openingIds || []);
check(port.warehouse, { ...profiles[1], airTarget: 0 }, ids);
const ordinary = port.warehouse.filter(e => !EA.isMidgetSub(e));
check(ordinary, profiles[1], []);
check([...ordinary, port.warehouse.find(EA.isMidgetSub)], profiles[1], [ids[0]]);
console.log('5-1 loadout checks passed');
