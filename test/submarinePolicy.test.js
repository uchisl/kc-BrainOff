'use strict';
const assert = require('node:assert/strict');
const { STYPE } = require('../src/engine/constants');
const { compileTaskConstraints } = require('../src/optimizer/fleetConstraints');
const { classifyPairedImprovement } = require('../src/optimizer/globalOptimizer');
const { requiresSubs, combatOptions, markTrials } = require('../src/optimizer/submarinePolicy');
const ss = { stype: STYPE.SS }, ssv = { stype: STYPE.SSV }, dd = { stype: STYPE.DD };
const port = { ships: [ss, ssv, dd] };
const forced = c => requiresSubs(null, compileTaskConstraints(c), port);
assert.ok(requiresSubs([ss, ssv], null, port));
assert.ok(!requiresSubs([ss, dd], null, port));
assert.ok(forced({ requireStype: 'SS/SSV=6' }));
assert.ok(forced({ requireStype: 'SS>=2,SSV=2', maxShips: 4 }));
assert.ok(!forced({ requireStype: 'SS>=3,SS/SSV>=3' }));
assert.ok(!forced({ requireStype: 'SS/SSV<=6' }));
assert.ok(!forced({ requireStype: 'SS/DD=6' }));
for (const [objective, expected] of Object.entries({
  costPerS: 'bossS', costPerNodeS: 'nodeS', costPerKill: 'kills', costPerTpClear: 'tp',
  bossA: 'bossA', bossFlagKill: 'bossFlagKill', kills: 'kills',
})) {
  const input = { objective, pareto: true, minRate: 1, maxSorties: 4, minS: 80, targetStype: 'CV' };
  assert.deepEqual(combatOptions(input), { objective: expected, pareto: false, targetStype: 'CV' });
  assert.equal(input.objective, objective);
}
function sample(cost, wins) {
  return { rates: { bossS: wins }, trialMetrics: {
    bossS: Array.from({length: 100}, (_, i) => +(i < wins)),
    compositeCost: Array.from({length: 100}, (_, i) => cost + i % cost),
  } };
}
const a = sample(100, 70), b = sample(10, 70);
const compare = next => classifyPairedImprovement(a, next, 'bossS', {});
markTrials(a, [ss, dd]);
assert.equal(compare(b), 'costTieBreak');
markTrials(b, [ss, ssv]);
assert.equal(compare(b), null);
markTrials(a, [ss, ssv]);
assert.equal(compare(sample(300, 90)), 'primary');
const { leadingSubSize } = require('../src/optimizer/submarinePolicy');
const ranked = (ships, rankScore, rankReach) => ({
  cand: { slots: ships.map(ship => ({ ship })) }, rankScore, rankReach,
});
assert.equal(leadingSubSize([]), 0);
assert.equal(leadingSubSize([ranked([ss, ssv], 2, 80), ranked([dd], 2, 90)]), 0);
assert.equal(leadingSubSize([ranked([dd], 1, 90), ranked([ss, ssv], 2, 80)]), 2);
