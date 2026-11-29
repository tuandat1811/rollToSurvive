// Event Catalog Batch 01: the seven events that were still missing.
import { describe, expect, it } from 'vitest';
import { EVENTS } from '../src/content/events.js';
import { WEAK_POINT_DAMAGE } from '../src/content/events-batch01.js';
import { resolveCheck } from '../src/engine/check.js';
import { Ctx, count } from '../src/engine/ctx.js';
import { fire } from '../src/engine/director.js';
import { chooseEvent, newGame, performAction } from '../src/engine/game.js';
import { advanceSlots } from '../src/engine/time.js';
import type { GameState } from '../src/engine/types.js';
import { buildView } from '../src/engine/view.js';

const ATTRS = { STR: 2, AGI: 2, END: 2, INT: 2, PER: 2 };
const fresh = (seed = 42) => {
  const s = newGame('Test', ATTRS, seed);
  delete s.flags.tutorial;
  return s;
};
const withBase = (s: GameState) => {
  s.baseRegion = 'coast';
  s.structures.push({ uid: 900, id: 'lean_to', region: 'coast', integrity: 80 });
  return s;
};
const objectKey = (s: GameState, kind: string, action: string) => {
  const o = (s.objects ?? []).find((x) => x.kind === kind)!;
  return `object:${o.uid}:${kind}:${action}`;
};
/** fire an event card and return the state with it pending */
const show = (s: GameState, id: string) => {
  const ctx = new Ctx(s);
  fire(ctx, EVENTS[id]);
  ctx.sync();
  return s;
};

describe('weather & disasters', () => {
  it('a flash flood needs days of heavy rain, cuts a river route and sweeps the traps away', () => {
    const s = fresh();
    s.location = 'river';
    s.world.weather = 'rain';
    s.flags.rainStreak = 1;
    expect(EVENTS.flash_flood.eligible!(s)).toBe(false);
    s.flags.rainStreak = 2;
    expect(EVENTS.flash_flood.eligible!(s)).toBe(true);
    s.traps.push({ uid: 7, region: 'river', kind: 'snare', readyAt: 0 } as GameState['traps'][number]);
    show(s, 'flash_flood');
    expect(s.routes.filter((r) => ['coast-river', 'jungle-river'].includes(r.id) && r.status === 'blocked').length).toBe(1);
    expect(s.traps.some((t) => t.region === 'river')).toBe(false);
    expect(s.regions.river.water).toBe('muddy');
    expect(buildView('t', s).pending!.choices.map((c) => c.id)).toEqual(['high_ground', 'save_gear']);
  });

  it('days of rain build a streak; a dry day resets it', () => {
    const s = fresh();
    const ctx = new Ctx(s);
    for (const w of ['rain', 'storm', 'clear'] as const) {
      s.slot = 3;
      s.world.tomorrow = w;
      advanceSlots(ctx, 1);
      if (w === 'rain') expect(s.flags.rainStreak).toBe(1);
      if (w === 'storm') expect(s.flags.rainStreak).toBe(2);
      if (w === 'clear') expect(s.flags.rainStreak).toBeUndefined();
    }
  });

  it('a long drought halves the beach seep until the rain returns', () => {
    const s = fresh();
    s.day = 9;
    s.world.lastRainDay = 2;
    s.world.weather = 'clear';
    expect(EVENTS.long_drought.eligible!(s)).toBe(true);
    expect(EVENTS.long_drought.cause!(s)).toMatch(/7 ngày/);
    show(s, 'long_drought');
    s.pending = null;
    s.regions.coast.found.push('seep');
    s.inventory = s.inventory.filter((x) => x.id !== 'water_safe' && x.id !== 'water_raw');
    const after = performAction(s, 'collect_water:seep').state;
    expect(count(after.inventory, 'water_raw')).toBe(1);
    // rain ends it
    const ctx = new Ctx(s);
    s.slot = 3;
    s.world.tomorrow = 'rain';
    advanceSlots(ctx, 1);
    expect(s.flags.drought).toBeUndefined();
  });

  it('lightning near camp sets the roof alight; elsewhere it fells a tree worth chopping', () => {
    const camp = withBase(fresh());
    camp.location = 'coast';
    camp.baseRegion = 'coast';
    camp.world.weather = 'storm';
    // the coast is open ground: lightning strikes where the tall trees are
    expect(EVENTS.lightning_strike.eligible!(camp)).toBe(false);
    camp.location = 'jungle';
    camp.baseRegion = 'jungle';
    camp.structures[camp.structures.length - 1].region = 'jungle';
    show(camp, 'lightning_strike');
    expect(buildView('t', camp).pending!.choices.map((c) => c.id)).toEqual(['douse', 'stand_back']);
    const burnt = chooseEvent(camp, 'stand_back').state;
    expect(burnt.structures.find((x) => x.uid === 900)!.integrity).toBe(60);

    let s = fresh(3);
    s.location = 'jungle';
    s.world.weather = 'storm';
    s.structures.push({ uid: 901, id: 'campfire', region: 'jungle', integrity: 100, lit: false });
    show(s, 'lightning_strike');
    expect(s.pending).toBeNull(); // nothing to decide away from camp: just a notice
    expect(s.history.some((h) => h.id === 'lightning_strike')).toBe(true);
    s.vitals.energy = 100;
    const wood = count(s.inventory, 'wood');
    s = performAction(s, objectKey(s, 'struck_tree', 'chop')).state;
    expect(count(s.inventory, 'wood')).toBeGreaterThan(wood + 1);
    expect(s.structures.find((x) => x.uid === 901)!.lit).toBe(true);
    expect((s.objects ?? []).some((o) => o.kind === 'struck_tree')).toBe(false);
  });
});

describe('discovery & resources', () => {
  it('an abandoned camp stays on the map; its notebook teaches the raft design', () => {
    let s = fresh();
    s.location = 'jungle';
    s.day = 4;
    show(s, 'abandoned_campsite');
    s.pending = null;
    expect(s.flags.chain_survivors).toBe('camp');
    const v = buildView('t', s);
    expect(v.actions.some((a) => a.key === objectKey(s, 'old_camp', 'search'))).toBe(true);
    // read until the pages give way (a plain failure lets you try again)
    for (let i = 0; i < 6 && !s.flags.oldCampRead; i++) {
      s.vitals.energy = 100;
      s = performAction(s, objectKey(s, 'old_camp', 'read')).state;
    }
    expect(s.flags.oldCampRead).toBe(true);
    s.vitals.energy = 100;
    s = performAction(s, objectKey(s, 'old_camp', 'search')).state;
    expect((s.objects ?? []).some((o) => o.kind === 'old_camp')).toBe(false);
    expect(EVENTS.abandoned_campsite.once).toBe(true);
  });

  it('a flint seam can be mined a few times, with rockfall as the risk', () => {
    let s = fresh();
    s.location = 'mountain';
    show(s, 'resource_vein');
    s.pending = null;
    expect(EVENTS.resource_vein.eligible!(s)).toBe(false); // one seam at a time
    let flint = 0;
    for (let i = 0; i < 20 && (s.objects ?? []).some((o) => o.kind === 'flint_seam'); i++) {
      s.vitals.energy = 100;
      s.vitals.health = 100;
      s.conditions = [];
      const before = count(s.inventory, 'flint');
      s = performAction(s, objectKey(s, 'flint_seam', 'mine')).state;
      flint += count(s.inventory, 'flint') - before;
    }
    expect((s.objects ?? []).some((o) => o.kind === 'flint_seam')).toBe(false);
    expect(flint).toBeGreaterThanOrEqual(3);
  });
});

describe('base & health', () => {
  it('a weak point left for later gives way on the next stormy day; fixing it first saves the roof', () => {
    for (const fixFirst of [false, true]) {
      let s = withBase(fresh());
      s.day = 5;
      s.inventory.push({ id: 'wood', qty: 3 }, { id: 'fiber', qty: 3 });
      show(s, 'weak_point');
      s = chooseEvent(s, 'later').state;
      expect(s.objects!.some((o) => o.kind === 'weak_point')).toBe(true);
      if (fixFirst) {
        for (let i = 0; i < 6 && s.objects!.some((o) => o.kind === 'weak_point'); i++) {
          s.vitals.energy = 100;
          s = performAction(s, objectKey(s, 'weak_point', 'fix')).state;
        }
      }
      const before = s.structures.find((x) => x.uid === 900)!.integrity;
      const ctx = new Ctx(s);
      s.slot = 3;
      s.world.tomorrow = 'rain';
      advanceSlots(ctx, 1);
      const after = s.structures.find((x) => x.uid === 900)!.integrity;
      if (fixFirst) expect(before - after).toBeLessThan(WEAK_POINT_DAMAGE);
      else expect(before - after).toBeGreaterThanOrEqual(WEAK_POINT_DAMAGE);
      expect(s.objects!.some((o) => o.kind === 'weak_point')).toBe(false);
    }
  });

  it('sudden exhaustion has a cause, and pushing on costs -2 on physical checks', () => {
    let s = fresh();
    s.vitals.energy = 20;
    expect(EVENTS.sudden_exhaustion.eligible!(s)).toBe(false); // no heavy work yet
    const now = (s.day - 1) * 4 + s.slot;
    s.recentActions.push({ key: 'gather', at: now }, { key: 'explore', at: now }, { key: 'build:campfire', at: now });
    expect(EVENTS.sudden_exhaustion.eligible!(s)).toBe(true);
    expect(EVENTS.sudden_exhaustion.cause!(s)).toMatch(/3 việc nặng/);
    show(s, 'sudden_exhaustion');
    const base = resolveCheck(s, { attr: 'STR', dc: 10 }).totalMod;
    s = chooseEvent(s, 'push').state;
    expect(resolveCheck(s, { attr: 'STR', dc: 10 }).totalMod).toBe(base - 2);
    expect(resolveCheck(s, { attr: 'INT', dc: 10 }).totalMod).toBe(resolveCheck(fresh(), { attr: 'INT', dc: 10 }).totalMod);
  });
});
