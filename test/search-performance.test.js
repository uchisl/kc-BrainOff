'use strict';

// Offline comparison. Set KC_SNAPSHOT_PATH and POI_BATTLE_DIR to the same
// fixtures used for the benchmark. The snapshot needs hulls 911, 546, 506,
// 428, 144 and 656, a large radar and an AP shell. No fixture is committed.
// node test/search-performance.test.js <unmodified-1.1.0-directory> [--all-maps]
// End-to-end: run in both directories with KCSIM_BACKEND=auto, KC_MULTI_START=2
// node src/cli.js opt 5-5 --global --budget 6.5 --workers 6 --trials 3000 --seed 42 --max-wall 0
const assert = require('node:assert/strict');
const path = require('node:path');
assert(process.argv[2], 'Usage: node test/search-performance.test.js <stock-1.1.0>');
const reference = path.resolve(process.argv[2]);
assert.notEqual(reference, path.resolve(__dirname, '..'));
const stock = file => require(path.join(reference, 'src', file));
const data = require('../src/data/portLoader');
const bonus = require('../src/data/equipBonuses');
const kernel = require('../src/sim/kernelSim');
const { MAPS, ENEMIES } = require('../src/data/maps');
const { runMonteCarlo } = require('../src/sim/sortie');
const port = data.loadPort(null, { quiet: true });
const options = {
  trials: 1024, seed: 42, fullHpStart: true, condOverride: 49,
  collectTrials: true, hqLevel: port.admiral.level, useEmpirical: true,
  empiricalCompWeights: require('../src/data/empiricalComps').getCompTable(),
};

function checkEquipment() {
  const ref = stock('data/portLoader');
  const refBonus = stock('data/equipBonuses');
  const items = [...new Map(port.warehouse.map(e => [e.id, { ...e }])).values()];
  assert(items.length);
  let count = 0;
  for (const ship of port.ships) {
    for (const eq of items) {
      assert.equal(data.canEquipMaster(ship, eq), ref.canEquipMaster(ship, eq));
      for (let slot = 0; slot < 5; slot++) {
        assert.equal(data.canEquipInSlot(ship, eq, slot), ref.canEquipInSlot(ship, eq, slot));
      }
      assert.equal(data.canEquipExSlotMaster(ship, eq), ref.canEquipExSlotMaster(ship, eq));
      const expected = refBonus.calcEquipFitScoreBonus(ship, eq);
      assert.equal(bonus.calcEquipFitScoreBonus(ship, eq), expected);
      assert.equal(bonus.calcEquipFitScoreBonus(ship, eq), expected);
      count++;
    }
  }
  // Exercise object reuse across equipment changes and the marriage threshold.
  const item = {};
  for (const ship of port.ships.slice(0, 12)) {
    for (const eq of items) {
      Object.assign(item, eq);
      for (const lv of [99, 100]) {
        const hull = { ...ship, lv };
        item.lv = lv === 99 ? 0 : 10;
        assert.equal(bonus.calcEquipFitScoreBonus(hull, item), refBonus.calcEquipFitScoreBonus(hull, item));
      }
    }
  }
  console.log('Equipment pairs checked', count);
}

function checkParallelEquip(ships) {
  const { createMcPool } = require('../src/optimizer/mcPool');
  const { autoEquipFleet } = stock('optimizer/optimizer');
  const workers = createMcPool(3);
  assert(workers);
  const hq = options.hqLevel;
  const profiles = [
    {}, { ddNoTCI: true }, { fleetAir: false }, { keepExSlot: true },
    { reservedUids: new Set([0, 3, 7]) }, { aimASPlus: true }, { antiSub: 'hybrid' },
  ];
  const requests = profiles.map((profile, i) => ({ ships: i % 2 ? ships.slice().reverse() : ships, profile }));
  const check = (mapId, inventory) => {
    const expected = requests.map(r => autoEquipFleet(r.ships, MAPS[mapId], inventory, hq, { ...r.profile })
      .map(s => ({ equips: s.equips.map(e => e?._uid), ex: s.exEquip?._uid, exEquipAdded: !!s.exEquipAdded })));
    assert.deepEqual(workers.equipBatch(mapId, hq, inventory, requests), expected);
  };
  try {
    const inventory = port.warehouse.map((e, _poolId) => ({ ...e, _poolId }));
    check('5-5', inventory);
    check('1-4', inventory);
    check('7-2-1', inventory.slice().reverse().map((e, _poolId) => ({ ...e, _poolId })));
    console.log('Worker loadouts and expansion slots matched stock');
  } finally {
    workers.close();
  }
}

function checkSearchIndex(ships) {
  const EA = require('../src/optimizer/equipAssign');
  const GO = require('../src/optimizer/globalOptimizer');
  const pool = port.warehouse.map((e, _poolId) => ({ ...e, _poolId }));
  const plain = pool.slice();
  EA.indexSearchPool(pool);
  const blocked = new Set(pool.map((_, i) => i).filter(i => i % 4 === 0));
  for (const ship of port.ships) {
    for (const ex of [false, true]) {
      const allowed = ex ? data.canEquipExSlotMaster : data.canEquipMaster;
      const expected = plain.filter(e => allowed(ship, e)).map(e => e._poolId);
      assert.deepEqual(EA.legalPoolIds(pool, ship, ex), expected);
    }
    for (const allowDamcon of [false, true]) {
      const pick = items => GO.pickExPid(ship, items, blocked, { allowDamcon }, ships);
      assert.equal(pick(pool), pick(plain));
    }
  }
  const ids = require('../src/optimizer/optimizer').autoEquipIds(ships, MAPS['5-5'], pool, options.hqLevel, {});
  const solve = (items, reserved) => {
    const slots = ids.map((s, i) => ({ ship: ships[i], equipIds: s.equips.slice(), exEquipPoolId: s.ex }));
    const used = new Set(slots.flatMap(s => [...s.equipIds, s.exEquipPoolId]).filter(i => i != null));
    EA.reassignCandidateByKind({ slots }, items, used, { reserved });
    return slots.map(s => s.equipIds);
  };
  for (const reserved of [[], blocked]) assert.deepEqual(solve(pool, reserved), solve(plain, reserved));
  console.log('Indexed item selection and reassignment matched the full scan');
}

function checkTouch(ships) {
  const ref = stock('sim/kernelSim');
  const map = MAPS['5-5'];
  const radar = port.warehouse.find(e => e.type2 === 13);
  const shell = port.warehouse.find(e => e.type2 === 19);
  assert(radar && shell, 'Use a fixture with a large radar and an AP shell');
  let previous;
  for (const gear of [[], [shell], [shell, radar], [radar], []]) {
    const flagship = { ...ships[0], equips: gear, exEquip: null };
    const fleet = [{ ships: [flagship, ...ships.slice(1)], formation: 1, nodeFormations: { S: 4 } }];
    const actual = kernel.compile(map, fleet, options).FP;
    const expected = ref.compile(map, fleet, options).FP;
    assert.deepEqual(actual, expected);
    if (previous) assert.notDeepEqual(actual, previous);
    previous = actual;
  }
  // Vary the nonparticipants, then turn the two-ship touch into a
  // three-ship touch if the optional partner is present.
  const destroyers = port.ships.filter(s => s.stype === 2 && s.maxHp >= 10);
  const variants = [];
  for (let i = 0; i < Math.min(6, destroyers.length - 3); i++) {
    variants.push([...ships.slice(0, 2), ...destroyers.slice(i, i + 4)]);
  }
  const nagato = port.ships.find(s => s.masterId === 541);
  if (nagato) variants.push([ships[0], ships[1], nagato, ...ships.slice(3)]);
  if (variants.length) {
    const fleets = variants.map(lineup => ({ ships: lineup, formation: 4, nodeFormations: {} }));
    assert.deepEqual(kernel.compile(map, fleets, options).FP, ref.compile(map, fleets, options).FP);
  }
  console.log('Touch loadouts matched stock');
}

function checkInventory(ships) {
  const optimizer = require('../src/optimizer/optimizer');
  const reference = stock('optimizer/optimizer');
  const pool = port.warehouse.slice();
  const compare = profile => {
    const run = engine => engine.autoEquipFleet(ships, MAPS['5-5'], pool, options.hqLevel, { ...profile });
    assert.deepEqual(run(optimizer), run(reference));
  };
  compare({});
  compare({ reservedUids: new Set(pool.map((_, i) => i).filter(i => i % 3 === 0)) });
  // The same array can be reused after inventory changes, including same-length edits.
  pool.reverse();
  compare({});
  pool.splice(0, Math.floor(pool.length / 3));
  compare({});
  console.log('Inventory reselection matched stock');
}

function checkAggregation(ships, mapId, report) {
  const map = MAPS[mapId];
  const batch = kernel.compile(map, [{ ships, formation: 1, nodeFormations: {} }], options);
  const { trials, seed } = options;
  const rec = kernel.records(batch, seed, trials, 0, report);
  const read = kernel.trialSource(rec, batch, 0, trials, 0, ships, map, options, report);
  if (mapId === '5-5') assert.equal(typeof read.aggregateMain, report ? 'undefined' : 'function');
  const run = (source, segment) => runMonteCarlo(ships, map, ENEMIES, {
    ...options, _trialSource: source, _mainRecord: !report, ...segment,
  });
  // One argument decodes all metadata on each trial, as in stock 1.1.0.
  const expected = run(t => read(t));
  assert(expected.empiricalCompNodes.length + expected.fallbackCompNodes.length > 0,
    'The fixture must exercise empirical or fallback node data');
  assert.deepEqual(run(read), expected);
  assert.deepEqual(run(read), expected);
  assert.deepEqual(run(t => read(t)), expected);
  const half = trials / 2;
  const first = run(read, { trials: half, segKeep: true });
  assert.deepEqual(run(read, { segFrom: half, segInit: first._seg }), expected);
  console.log('Replayed', mapId, report ? 'report' : 'main');
}

// Check nonzero batch offsets and nonzero trial bases, including the sums
// the optimizer carries forward and its per-trial cost tie-breakers.
function checkSegments(ships, extra) {
  const map = MAPS['5-5'];
  const opts = { ...options, ...extra, trials: 2304, segKeep: true };
  const fleet = { ships, formation: 1, nodeFormations: { S: 4 } };
  const batch = kernel.compile(map, [{ ...fleet, formation: 3 }, fleet], opts);
  const run = (source, segment) => runMonteCarlo(ships, map, ENEMIES, {
    ...opts, ...segment, _trialSource: source, _mainRecord: true,
  });
  let init;
  for (const [from, to] of [[0, 160], [160, 400], [400, opts.trials]]) {
    const n = to - from;
    const rec = kernel.records(batch, opts.seed, n, from, false);
    const read = kernel.trialSource(rec, batch, 1, n, from, ships, map, opts, false);
    let hits = 0;
    const packed = read.aggregateMain;
    read.aggregateMain = (...args) => { hits++; return packed(...args); };
    const segment = { segFrom: from, segInit: init, trials: to };
    const expected = run(t => read(t), segment);
    const result = run(read, segment);
    assert.equal(hits, extra.metricTargets ? 0 : 1);
    assert.deepEqual(result, expected);
    init = result._seg;
  }
  console.log('Segment comparison passed', Object.keys(extra));
}

function checkAllMaps(ships) {
  const original = stock('sim/sortie');
  const pick = (stype, n) => port.ships.filter(s => s.stype === stype).slice(0, n);
  const special = {
    '1-6': [...pick(3, 1), ...pick(2, 5)],
    '6-3': [...pick(3, 1), ...pick(2, 4), ...pick(16, 1)],
  };
  const opts = { ...options, trials: 333, segKeep: true, formation: 4 };
  let packed = 0;
  for (const [id, map] of Object.entries(MAPS)) {
    const fleet = special[id] || ships;
    assert.equal(fleet.length, 6, 'Missing hulls for ' + id);
    const batch = kernel.compile(map, [{ ships: fleet, formation: 4, nodeFormations: {} }], opts);
    const rec = kernel.records(batch, opts.seed, opts.trials, 0, false);
    const src = kernel.trialSource(rec, batch, 0, opts.trials, 0, fleet, map, opts, false);
    const expected = original.runMonteCarlo(fleet, map, ENEMIES, {
      ...opts, _trialSource: t => src(t), _mainRecord: true,
    });
    const reader = src.aggregateMain;
    if (reader) src.aggregateMain = (...args) => { packed++; return reader(...args); };
    const result = runMonteCarlo(fleet, map, ENEMIES, { ...opts, _trialSource: src, _mainRecord: true });
    assert.deepEqual(result, expected, id);
  }
  console.log('Map stages checked', Object.keys(MAPS).length, 'packed', packed);
}

try {
  const ships = [911, 546, 506, 428, 144, 656].map(id => {
    const ship = port.ships.find(s => s.masterId === id);
    assert(ship, 'Missing benchmark hull ' + id);
    return ship;
  });
  checkEquipment();
  checkInventory(ships);
  checkParallelEquip(ships);
  checkSearchIndex(ships);
  checkTouch(ships);
  for (const map of ['5-5', '1-4', '7-2-1']) {
    for (const report of [false, true]) checkAggregation(ships, map, report);
  }
  checkSegments(ships, {});
  checkSegments(ships, { collectTrials: false, useEmpirical: false });
  checkSegments(ships, { bucketRule: 'legacy', bucketMinMinutes: 30 });
  checkSegments(ships, { metricTargets: { nodes: [{ node: 'S', minRank: 'A' }] } });
  if (process.argv.includes('--all-maps')) checkAllMaps(ships);
} finally {
  kernel.closeAll();
}
