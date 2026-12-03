// Event Batch 02: more variety where the pools were thin.
import { describe, expect, it } from 'vitest';
import { EVENTS, signalChoices } from '../src/content/events.js';
import { Ctx, count } from '../src/engine/ctx.js';
import { directorWeight, fire } from '../src/engine/director.js';
import { chooseEvent, newGame, performAction } from '../src/engine/game.js';
import type { GameState } from '../src/engine/types.js';
import { buildView } from '../src/engine/view.js';

const ATTRS = { STR: 2, AGI: 2, END: 2, INT: 2, PER: 2 };
const fresh = (seed = 42) => {
  const s = newGame('Test', ATTRS, seed);
  delete s.flags.tutorial;
  s.day = 4;
  s.slot = 1;
  return s;
};
const show = (s: GameState, id: string) => {
  const ctx = new Ctx(s);
  fire(ctx, EVENTS[id]);
  ctx.sync();
  return s;
};
/** after-action events a player can meet here after doing `act`, with their share of the Director's weight */
const pool = (s: GameState, act: string) => {
  const ctx = new Ctx(s);
  const list = Object.values(EVENTS)
    .filter((d) => d.trigger === 'after_action' && !d.omen && d.onAction?.includes(act) && (!d.eligible || d.eligible(s)))
    .map((d) => [d.id, directorWeight(ctx, d)] as const)
    .filter(([, w]) => w > 0);
  const total = list.reduce((a, [, w]) => a + w, 0);
  return Object.fromEntries(list.map(([id, w]) => [id, w / total]));
};

describe('variety', () => {
  it('the beach no longer has a single after-gathering event: the bird nest is a rare one there', () => {
    const s = fresh();
    s.day = 2;
    const p = pool(s, 'gather');
    expect(Object.keys(p).length).toBeGreaterThanOrEqual(3);
    expect(p.bird_nest).toBeLessThan(0.35);
  });

  it('searching the wreck, travelling and resting can now lead to something', () => {
    const s = fresh();
    expect(Object.keys(pool(s, 'search_wreck')).length).toBeGreaterThanOrEqual(2);
    s.location = 'jungle';
    expect(Object.keys(pool(s, 'travel')).length).toBeGreaterThanOrEqual(1);
    s.location = 'coast';
    s.baseRegion = 'coast';
    expect(Object.keys(pool(s, 'rest')).length).toBeGreaterThanOrEqual(1);
  });
});

describe('beach', () => {
  it('a conch shell becomes a horn that carries a wave for help (+3)', () => {
    let s = fresh();
    const wave = () => signalChoices(s, { bonus: 0, onPartial: () => {}, win: ['', '', ''] }).find((c) => c.id === 'wave')!.check!.mods!;
    expect(wave().some((m) => m.label.includes('Tù và'))).toBe(false);
    show(s, 'conch_shell');
    s = chooseEvent(s, 'keep').state;
    expect(wave()).toContainEqual({ label: '📯 Tù và ốc', value: 3 });
  });

  it('a low tide is a sure slot of seafood, or a pass', () => {
    let s = fresh();
    s.location = 'coast';
    show(s, 'low_tide_flats');
    const before = count(s.inventory, 'shellfish');
    s = chooseEvent(s, 'comb').state;
    expect(count(s.inventory, 'shellfish')).toBeGreaterThanOrEqual(before + 3);
    expect(s.slot).toBe(2);
  });
});

describe('the wreck', () => {
  it('a sealed locker waits on the beach until pried open with a knife or an axe', () => {
    let s = fresh();
    s.location = 'coast';
    show(s, 'sealed_locker');
    const o = s.objects!.find((x) => x.kind === 'sealed_locker')!;
    const key = `object:${o.uid}:sealed_locker:pry`;
    s.inventory = s.inventory.filter((x) => x.id !== 'knife' && x.id !== 'stone_knife' && x.id !== 'stone_axe');
    expect(buildView('t', s).actions.find((a) => a.key === key)!.available).toBe(false);
    s.inventory.push({ id: 'knife', qty: 1, dur: 40 });
    for (let i = 0; i < 8 && s.objects!.some((x) => x.kind === 'sealed_locker'); i++) {
      s.vitals.energy = 100;
      s.pending = null;
      s = performAction(s, key).state;
    }
    expect(s.objects!.some((x) => x.kind === 'sealed_locker')).toBe(false);
  });
});

describe('on the move and in the wild', () => {
  it('fresh tracks make the next hunts easier', () => {
    let s = fresh();
    s.location = 'jungle';
    show(s, 'fresh_tracks');
    s = chooseEvent(s, 'mark').state;
    const now = (s.day - 1) * 4 + s.slot;
    expect(Number(s.flags.huntBonusUntil)).toBeGreaterThan(now);
  });

  it('an otter takes a fish unless you catch it', () => {
    let s = fresh();
    s.location = 'river';
    s.inventory.push({ id: 'fish_raw', qty: 2 });
    expect(EVENTS.otter_thief.eligible!(s)).toBe(true);
    show(s, 'otter_thief');
    s = chooseEvent(s, 'let_go').state;
    expect(count(s.inventory, 'fish_raw')).toBe(1);
  });

  it('the red fruit, once known, is never offered again', () => {
    const s = fresh();
    s.location = 'jungle';
    expect(EVENTS.strange_fruit.eligible!(s)).toBe(true);
    s.flags.redFruitKnown = true;
    expect(EVENTS.strange_fruit.eligible!(s)).toBe(false);
  });

  it('risky new events say why they happen', () => {
    for (const id of ['wreck_groan', 'fog_lost', 'summit_gust', 'ant_bridge']) expect(EVENTS[id].cause, id).toBeDefined();
  });
});
