'use strict';

// Alternative loadouts for the Pass A leader. Work with physical pool indices
// throughout so the normal inventory, expansion and LBAS constraints still apply.
const { STYPE, ETYPE: T, TURBINE_ID, ENH_BOILER_ID, NEW_BOILER_ID } = require('../engine/constants');
const { canEquipInSlot, canEquipMaster } = require('../data/portLoader');
const { isCarrier, nightPlaneKind: kind, canCarrierNightAirAttack } = require('../engine/combat');

const speedGear = e => !!e && [TURBINE_ID, ENH_BOILER_ID, NEW_BOILER_ID].includes(e.id);
const protectedGear = e => !!e && [T.MIDGET_SUB, T.SONAR, T.LARGE_SONAR, T.DEPTH_CHARGE,
  T.LANDING_CRAFT, T.DRUM, T.DAMCON, T.COMMAND_FACILITY].includes(e.type2);
function keepPriority(e) {
  if (!e || speedGear(e)) return 0;
  if (protectedGear(e)) return 100;
  if ([T.SMALL_RADAR, T.LARGE_RADAR, T.LARGE_RADAR_2].includes(e.type2)) return 90;
  if (kind(e)) return 70;
  if ([T.AA_GUN, T.BULGE_M, T.BULGE_L, T.TORPEDO].includes(e.type2)) return 1;
  return 5;
}

// Generate rosters from the already filtered port. The caller must also check
// quest, flagship, locked roster and equipment constraints before simulation.
function rosters(ships, usable, mapId, fixed, pool = []) {
  const speed = [ships];
  const economy = [];
  if (fixed) return { speed, economy };
  const select = (type, count) => usable.filter(s => s.stype === type && s.baseSpeed >= 10)
    .sort((a, b) => Number(!!b.exSlotOpened) - Number(!!a.exSlotOpened) || b.slotCount - a.slotCount || b.lv - a.lv)
    .slice(0, count);
  if (mapId === '3-2') {
    const dds = select(STYPE.DD, 5);
    const cls = select(STYPE.CL, usable.length);
    const cl = cls.find(s => s.exSlotOpened && pool.some(e => e.type2 === T.MIDGET_SUB && canEquipMaster(s, e))) || cls[0];
    if (cl && dds.length === 5) speed.push([cl, ...dds]);
    const six = select(STYPE.DD, 6);
    if (six.length === 6) speed.push(six);
  }
  const supply = s => s.fuelMax + s.ammoMax;
  const bb = s => [STYPE.BB, STYPE.FBB].includes(s.stype);
  const costly = ships.filter(bb).sort((a, b) => supply(b) - supply(a))[0];
  if (costly) {
    const cheaper = usable.filter(s => bb(s) && !ships.includes(s) && supply(s) < supply(costly))
      .sort((a, b) => supply(a) - supply(b) || b.lv - a.lv);
    for (const alt of cheaper.slice(0, 2)) economy.push(ships.map(s => s === costly ? alt : s));
  }
  if (mapId === '1-3') {
    const dd = select(STYPE.DD, 4);
    const cv = select(STYPE.CVL, 1);
    const cl = select(STYPE.CL, 1);
    if (dd.length === 4 && cv.length && cl.length) {
      economy.push([...cv, ...cl, ...dd]);
      const carriers = select(STYPE.CVL, 2);
      if (carriers.length === 2) economy.push([...carriers, ...dd]);
      const fastBB = select(STYPE.FBB, usable.length).sort((a, b) => supply(a) - supply(b) || b.lv - a.lv);
      if (fastBB.length) economy.push([fastBB[0], ...cv, ...dd]);
    }
  }
  return { speed, economy };
}

function alternatives(leader, pool, clone, usedIds, easy, fits = canEquipInSlot) {
  const out = [];
  const seen = new Set();
  for (const mode of ['guns', 'fba', 'night', 'nightPair', 'combined']) {
    const guns = easy && (mode === 'guns' || mode === 'combined');
    if (!guns && mode === 'guns') continue;
    const c = clone(leader);
    const used = usedIds(c);
    const changes = [];
    const eq = (s, k) => pool[s.equipIds[k]];
    const capacity = (s, k) => s.ship.slotPlanes[k] || 0;
    function best(s, k, match, score) {
      let pick = null, high = -Infinity;
      pool.forEach((e, p) => {
        if (used.has(p) || !match(e) || !fits(s.ship, e, k)) return;
        const v = score(e) + (e.lv || 0) * 0.1 + (e.alv || 0) * 0.2;
        if (v > high) { high = v; pick = p; }
      });
      return pick;
    }
    function put(s, k, p) {
      used.delete(s.equipIds[k]);
      s.equipIds[k] = p;
      used.add(p);
    }
    if (guns) for (const s of c.slots) {
      if (s.ship.stype !== STYPE.DD) continue;
      const at = s.equipIds.map((_, k) => k).filter(k => eq(s, k)?.type2 === T.TORPEDO);
      if (at.length < 2) continue;
      const original = s.equipIds.slice();
      let radar = original.some(p => [T.SMALL_RADAR, T.LARGE_RADAR].includes(pool[p]?.type2));
      let n = 0;
      for (const k of at) {
        let p = null;
        if (n >= 2 && !radar) {
          p = best(s, k, e => e.type2 === T.SMALL_RADAR, e => (e.acc || 0) * 2 + (e.los || 0));
          if (p != null) radar = true;
        }
        if (p == null) p = best(s, k, e => e.type2 === T.SMALL_GUN,
          e => (e.fp || 0) * 2 + (e.acc || 0) + (e.aa || 0) * 0.1);
        if (p != null) { put(s, k, p); n++; }
      }
      if (n < 2) { for (const k of at) put(s, k, original[k]); }
      else changes.push(s.ship.name + ' 昼战主炮');
    }
    const cvs = c.slots.filter(s => isCarrier(s.ship));
    const order = s => s.equipIds.map((_, k) => k).filter(k => capacity(s, k) > 0)
      .sort((a, b) => capacity(s, b) - capacity(s, a));
    const night = (s, ids) => canCarrierNightAirAttack({ ...s.ship, planes: s.ship.slotPlanes,
      hp: s.ship.maxHp, equips: ids.map(p => pool[p] || null) });
    if (mode.startsWith('night') || mode === 'combined') for (const s of cvs) {
      const nt = x => x.equipIds.findIndex(p => kind(pool[p]) === 'NTB');
      const donor = nt(s) >= 0 ? s : cvs.find(x => nt(x) >= 0 && !night(x, x.equipIds));
      const pos = donor ? nt(donor) : -1;
      for (const k of order(s)) {
        const old = eq(s, k);
        if (![T.TORP_BOMBER, T.DIVE_BOMBER].includes(old?.type2) || kind(old)) continue;
        if (donor === s && capacity(s, pos) >= capacity(s, k)) break;
        const p = donor ? donor.equipIds[pos] : best(s, k, e => kind(e) === 'NTB', e => e.torp || 0);
        if (p == null || !fits(s.ship, pool[p], k) || (donor && !fits(donor.ship, old, pos))) continue;
        const proposed = s.equipIds.slice();
        proposed[k] = p;
        if (donor === s) proposed[pos] = s.equipIds[k];
        if (!night(s, proposed)) continue;
        if (donor) [s.equipIds[k], donor.equipIds[pos]] = [p, s.equipIds[k]];
        else put(s, k, p);
        changes.push(s.ship.name + ' 夜攻大格');
        if (mode !== 'night' && !s.equipIds.some(id => kind(pool[id]) === 'NF')) {
          for (const j of order(s).reverse()) {
            const e = eq(s, j);
            if (capacity(s, j) >= capacity(s, k) || kind(e) || ![T.FIGHTER, T.TORP_BOMBER, T.DIVE_BOMBER].includes(e?.type2)) continue;
            if (e.type2 === T.DIVE_BOMBER && s.equipIds.filter(p => pool[p]?.type2 === T.DIVE_BOMBER).length === 1) continue;
            const nf = best(s, j, x => kind(x) === 'NF', x => x.aa || 0);
            if (nf != null) { put(s, j, nf); break; }
          }
        }
        break;
      }
    }
    if (mode === 'fba' || mode === 'combined') for (const s of cvs) {
      // Fill missing parts of FBA only with surplus torpedo bombers. Keep
      // the largest TB slot and any night planes, recon or special gear.
      const tb = order(s).filter(k => eq(s, k)?.type2 === T.TORP_BOMBER);
      const spare = tb.slice(1).reverse().filter(k => !kind(eq(s, k)));
      const missing = [T.FIGHTER, T.DIVE_BOMBER].filter(t => !order(s).some(k => eq(s, k)?.type2 === t));
      if (!missing.length || spare.length < missing.length) continue;
      const swaps = [];
      for (const t of missing) {
        const fighter = t === T.FIGHTER;
        for (const k of spare) {
          if (swaps.some(x => x.k === k) || (!fighter && capacity(s, k) < 8)) continue;
          const p = best(s, k, e => e.type2 === t && (fighter || e.bomb > 0), e => fighter ? e.aa || 0 : e.bomb);
          if (p != null) { swaps.push({ k, p }); break; }
        }
      }
      if (swaps.length !== missing.length) continue;
      for (const { k, p } of swaps) put(s, k, p);
      changes.push(s.ship.name + ' 战攻爆');
    }
    const key = JSON.stringify(c.slots.map(s => s.equipIds));
    if (!changes.length || seen.has(key)) continue;
    seen.add(key);
    c.moves.push(changes.join(' + '));
    out.push(c);
  }
  return out;
}

function prefer(a, b, objective, economy = false) {
  const x = a.rates, y = b.rates;
  if (!(x[objective] >= y[objective] && x.bossReach >= y.bossReach && x.bossS >= y.bossS)) return false;
  // The composite already values buckets and natural repairs using the user's
  // cost weights. Don't charge buckets a second time for economical rosters.
  if (economy) return a.avgCost.compositeCost < b.avgCost.compositeCost;
  if (x[objective] > y[objective] || x.bossS > y.bossS) return true;
  return a.avgCost.compositeCost <= b.avgCost.compositeCost && a.avgCost.buckets <= b.avgCost.buckets;
}

module.exports = { alternatives, prefer, rosters, protectedGear, speedGear, keepPriority };
