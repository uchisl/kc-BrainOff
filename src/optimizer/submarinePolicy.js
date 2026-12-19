'use strict';

const { STYPE } = require('../engine/constants');
const sub = t => t === STYPE.SS || t === STYPE.SSV;
const allSubs = ships => !!ships?.length && ships.every(s => sub(s.stype));

function leadingSubSize(rows) {
  const first = rows.reduce((a, b) => !a || b.rankScore > a.rankScore ||
    (b.rankScore === a.rankScore && b.rankReach > a.rankReach) ? b : a, null);
  const ships = first?.cand.slots.map(sl => sl.ship);
  return allSubs(ships) ? ships.length : 0;
}

function requiresSubs(fixed, task, port) {
  if (fixed?.length) return allSubs(fixed.slice(0, 6));
  if (allSubs(port.ships)) return true;
  let ss = 0, ssv = 0, both = 0;
  for (const t of task?.counters || []) {
    if (t.kind !== 'stype' || t.op === '<=' || !t.stypes.every(sub)) continue;
    if (t.stypes.length > 1) both = Math.max(both, t.n);
    else if (t.stypes[0] === STYPE.SS) ss = Math.max(ss, t.n);
    else ssv = Math.max(ssv, t.n);
  }
  return Math.max(both, ss + ssv) >= (task?.maxShips || 6);
}

const combat = { costPerS: 'bossS', costPerKill: 'kills', costPerNodeS: 'nodeS', costPerTpClear: 'tp' };
function combatOptions(c) {
  const out = { ...c, objective: combat[c.objective] || c.objective || 'bossS', pareto: false };
  delete out.minRate;
  delete out.minS;
  delete out.maxSorties;
  return out;
}

// Keep the actual costs for reporting, including paired trial data.
const subTrials = new WeakSet();
function markTrials(result, ships) {
  if (allSubs(ships)) subTrials.add(result);
}
module.exports = { allSubs, requiresSubs, combatOptions, markTrials, subTrials, leadingSubSize };
