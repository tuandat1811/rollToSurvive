// Campfire fuel: a fire burns about a day, a log (no time slot) keeps it going.
import { describe, expect, it } from 'vitest';
import { FIRE, diesTonight, fuelOf } from '../src/content/fire.js';
import { Ctx, count, fireLit } from '../src/engine/ctx.js';
import { newGame, performAction } from '../src/engine/game.js';
import { advanceSlots } from '../src/engine/time.js';
import type { GameState } from '../src/engine/types.js';
import { buildView } from '../src/engine/view.js';

const ATTRS = { STR: 2, AGI: 2, END: 2, INT: 2, PER: 2 };
const withFire = (fuel?: number) => {
  const s = newGame('Test', ATTRS, 21);
  delete s.flags.tutorial;
  s.world.weather = 'clear';
  s.world.tomorrow = 'clear';
  s.structures.push({ uid: 700, id: 'campfire', region: 'coast', integrity: 100, lit: true, fuel });
  return s;
};
const fire = (s: GameState) => s.structures.find((x) => x.uid === 700)!;
/** advance one slot in fair weather (no rain to put the fire out) */
const tick = (s: GameState) => {
  s.world.tomorrow = 'clear';
  advanceSlots(new Ctx(s), 1);
};

describe('campfire fuel', () => {
  it('a new fire burns about a day — the rest of the day and the night — then dies down', () => {
    const s = withFire(FIRE.lightFuel);
    s.slot = 0;
    let slots = 0;
    while (fire(s).lit && slots < 20) {
      tick(s);
      slots++;
    }
    // 4 day slots, then the night (2 slots of fuel): gone by the next morning
    expect(slots).toBe(4);
    expect(fireLit(s, 'coast')).toBe(false);
  });

  it('adding a log is a quick job: no time slot, 1 wood, +3 slots of burn, up to the cap', () => {
    let s = withFire(2);
    s.inventory.push({ id: 'wood', qty: 10 });
    const v = buildView('t', s).actions.find((a) => a.id === 'stoke_fire')!;
    expect(v.slots).toBe(0);
    expect(v.available).toBe(true);
    const slot = s.slot;
    s = performAction(s, 'stoke_fire').state;
    expect(s.slot).toBe(slot);
    expect(fuelOf(fire(s))).toBe(2 + FIRE.perWood);
    expect(count(s.inventory, 'wood')).toBe(9);
    while (fuelOf(fire(s)) + FIRE.perWood <= FIRE.maxFuel) s = performAction(s, 'stoke_fire').state;
    expect(buildView('t', s).actions.find((a) => a.id === 'stoke_fire')!.available).toBe(false);
  });

  it('about 2 logs a day keep a fire burning for good', () => {
    let s = withFire(FIRE.lightFuel);
    s.inventory.push({ id: 'wood', qty: 20 });
    let logs = 0;
    for (let i = 0; i < 5 * 4; i++) {
      s.pending = null; // random cards are not what this test is about
      // feed it when it runs low, and before bed if it would not last the night
      if (fuelOf(fire(s)) <= 2 || diesTonight(fuelOf(fire(s)), s.slot)) {
        s = performAction(s, 'stoke_fire').state;
        logs++;
      }
      tick(s);
      expect(fire(s).lit).toBe(true);
    }
    expect(logs / 5).toBeLessThanOrEqual(2);
  });

  it('a fire still burning at bedtime warms the night, even if it burns out by morning', () => {
    // 2 slots left in the evening: 1 burns during the evening, the last one goes into the night
    const s = withFire(2);
    s.slot = 3;
    s.vitals.energy = 20;
    const before = s.vitals.energy;
    tick(s);
    const warm = s.vitals.energy - before;
    const cold = withFire(undefined);
    cold.structures = [];
    cold.slot = 3;
    cold.vitals.energy = 20;
    tick(cold);
    expect(warm).toBeGreaterThan(cold.vitals.energy - 20);
    expect(fire(s).lit).toBe(false);
  });

  it('relighting a dead fire with one log gives a shorter burn; old saves count as freshly lit', () => {
    let s = withFire(0);
    fire(s).lit = false;
    s.inventory.push({ id: 'wood', qty: 2 }, { id: 'flint', qty: 1 });
    for (let i = 0; i < 6 && !fire(s).lit; i++) {
      s.vitals.energy = 100;
      s = performAction(s, 'relight_fire').state;
      s.inventory.push({ id: 'wood', qty: 1 });
    }
    expect(fuelOf(fire(s))).toBeLessThanOrEqual(FIRE.relightFuel);
    expect(fuelOf(withFire(undefined).structures.find((x) => x.uid === 700)!)).toBe(FIRE.lightFuel);
  });

  it('the map and base panel know how long the fire keeps burning', () => {
    const s = withFire(5);
    const st = buildView('t', s).map.regions.find((r) => r.id === 'coast')!.structures.find((x) => x.id === 'campfire')!;
    expect(st.fuel).toBe(5);
  });
});

describe('the evening reminder', () => {
  it('in the evening the board warns when the fire will not last the night', () => {
    const s = withFire(3);
    s.slot = 3;
    s.inventory.push({ id: 'wood', qty: 2 });
    const a = buildView('t', s).actions.find((x) => x.id === 'stoke_fire')!;
    expect(a.hint).toMatch(/tàn trong đêm/);
    expect(a.priority).toBeGreaterThan(50);
  });
});

describe('relighting a dead fire', () => {
  const deadFire = (slot: number) => {
    const s = withFire(0);
    fire(s).lit = false;
    s.slot = slot;
    s.baseRegion = 'coast';
    s.inventory.push({ id: 'wood', qty: 6 }, { id: 'flint', qty: 1 }, { id: 'water_raw', qty: 2 }, { id: 'tin_can', qty: 1 });
    return s;
  };
  const relight = (s: GameState) => {
    for (let i = 0; i < 8 && !fire(s).lit; i++) {
      s.vitals.energy = 100;
      s.pending = null;
      s = performAction(s, 'relight_fire').state;
    }
    return s;
  };

  it('the slot spent lighting it burns no fuel', () => {
    let s = deadFire(0);
    s = relight(s);
    expect(fuelOf(fire(s))).toBe(FIRE.relightFuel);
  });

  it('relit in the evening, it still burns in the morning — and the water can be boiled', () => {
    let s = deadFire(3);
    s.vitals.energy = 100;
    // with flint (+5) relighting always gets at least a partial success
    s = performAction(s, 'relight_fire').state;
    s.pending = null;
    expect(s.slot).toBe(0);
    expect(fire(s).lit).toBe(true);
    const boil = buildView('t', s).actions.find((a) => a.id === 'boil_water')!;
    expect(boil.available).toBe(true);
  });

  it('with raw water and the fire out, the relight card says what it is for', () => {
    const s = deadFire(1);
    const a = buildView('t', s).actions.find((x) => x.id === 'relight_fire')!;
    expect(a.hint).toMatch(/đun nước/);
    expect(a.priority).toBeGreaterThan(70);
  });
});
