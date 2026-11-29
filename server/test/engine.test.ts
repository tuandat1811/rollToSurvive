import { describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { Store } from '../src/db.js';
import { WEATHER_DEFS, WEATHER_MARKOV } from '../src/content/weather.js';
import { LOCATION_DEFS } from '../src/content/defs.js';
import { EVENTS } from '../src/content/events.js';
import { ITEMS } from '../src/content/items.js';
import { TRAITS, traitDefs, traitSea } from '../src/content/traits.js';
import { bands, resolveCheck, successFace, tierFor } from '../src/engine/check.js';
import { Ctx } from '../src/engine/ctx.js';
import { familyOnCooldown, novelty } from '../src/engine/director.js';
import { GameError, actionEnergy, chooseEvent, consume, escapeStep, findInstance, newGame, performAction } from '../src/engine/game.js';
import type { GameState } from '../src/engine/types.js';
import { buildView } from '../src/engine/view.js';

const ATTRS = { STR: 2, AGI: 2, END: 2, INT: 2, PER: 2 };
/** a new game past the day-1 camp tutorial (tested on its own in tutorial.test.ts) */
const fresh = (seed = 42) => {
  const s = newGame('Test', ATTRS, seed);
  delete s.flags.tutorial;
  return s;
};

describe('new game', () => {
  it('creates a playable island', () => {
    const s = fresh();
    expect(s.day).toBe(1);
    expect(s.location).toBe('coast');
    expect(s.regions.coast.found).toContain('wreck');
    expect(s.world.ships.length).toBe(1);
    const v = buildView('x', s);
    expect(v.actions.some((a) => a.key === 'search_wreck' && a.available)).toBe(true);
    // escape is allowed from day 1 (with the right materials)
    expect(v.actions.some((a) => a.key === 'escape_desperate')).toBe(true);
  });

  it('rejects invalid attribute allocations', () => {
    expect(() => newGame('x', { STR: 6, AGI: 1, END: 1, INT: 1, PER: 1 }, 1)).toThrow(GameError);
    expect(() => newGame('x', { STR: 1, AGI: 1, END: 1, INT: 1, PER: 1 }, 1)).toThrow(GameError);
  });

  it('varies the island between runs (hybrid world)', () => {
    const pools = new Set<string>();
    for (let i = 0; i < 20; i++) pools.add(fresh(i).regions.coast.explorePool.join(','));
    expect(pools.size).toBeGreaterThan(1);
  });
});

describe('D20 resolution', () => {
  it('maps margins to outcome tiers', () => {
    expect(tierFor(10, 22, 12)).toBe('crit_success');
    expect(tierFor(10, 12, 12)).toBe('success');
    expect(tierFor(10, 9, 12)).toBe('partial');
    expect(tierFor(10, 4, 12)).toBe('failure');
    expect(tierFor(5, 1, 12)).toBe('crit_failure');
  });
  it('lists readable score bands per tier (die face and total)', () => {
    // +2 modifier vs DC 10, standard crit rules
    expect(bands(2, 10, 'standard')).toEqual([
      { tier: 'crit_success', faceMin: 18, faceMax: 20, totalMin: 20, totalMax: 22 },
      { tier: 'success', faceMin: 8, faceMax: 17, totalMin: 10, totalMax: 19 },
      { tier: 'partial', faceMin: 4, faceMax: 7, totalMin: 6, totalMax: 9 },
      { tier: 'failure', faceMin: 2, faceMax: 3, totalMin: 4, totalMax: 5 },
      { tier: 'crit_failure', faceMin: 1, faceMax: 1, totalMin: 3, totalMax: 3 },
    ]);
    expect(successFace(bands(2, 10, 'standard'))).toBe(8);
    // very hard: only a natural 20 can lift a partial into a success
    expect(successFace(bands(0, 23, 'standard'))).toBe(20);
    expect(successFace(bands(0, 30, 'standard'))).toBeNull();
  });

  it('natural 20 / 1 shift one tier, safe actions never critically fail', () => {
    expect(tierFor(20, 27, 30)).toBe('success'); // partial -> success, does not skip to crit
    expect(tierFor(1, 13, 12)).toBe('partial');
    expect(tierFor(1, 1, 15, 'safe')).toBe('failure');
  });
});

describe('transactions', () => {
  it('is deterministic: replaying the same action from the same save gives the same roll', () => {
    const s = fresh(7);
    const a = performAction(s, 'search_wreck');
    const b = performAction(s, 'search_wreck');
    expect(a.result.roll?.natural).toBe(b.result.roll?.natural);
    expect(a.state.inventory).toEqual(b.state.inventory);
  });

  it('does not mutate the input state and advances the version and time', () => {
    const s = fresh();
    const before = JSON.stringify(s);
    const { state } = performAction(s, 'search_wreck');
    expect(JSON.stringify(s)).toBe(before);
    expect(state.version).toBe(s.version + 1);
    expect(state.slot).toBe(1);
    expect(state.vitals.energy).toBeLessThan(s.vitals.energy);
  });

  it('rejects unavailable actions without spending time', () => {
    const s = fresh();
    expect(() => performAction(s, 'travel:mountain')).toThrow(GameError);
    expect(() => performAction(s, 'build:hut')).toThrow(GameError);
    expect(findInstance(s, 'nonsense')).toBeUndefined();
  });

  it('eating and drinking costs no time slot', () => {
    const s = fresh();
    const { state } = consume(s, 'water_safe', 'inv');
    expect(state.slot).toBe(s.slot);
    expect(state.vitals.thirst).toBeGreaterThan(s.vitals.thirst);
  });
});

describe('survival', () => {
  it('ends the run when health reaches 0 and blocks further actions', () => {
    let s: GameState = fresh();
    for (let i = 0; i < 200 && s.status === 'playing'; i++) {
      if (s.pending) {
        const v = buildView('x', s);
        s = chooseEvent(s, v.pending!.choices.find((c) => c.available)!.id).state;
        continue;
      }
      s = performAction(s, 'rest').state;
    }
    expect(s.status).toBe('dead');
    expect(s.vitals.health).toBe(0);
    expect(s.ending?.text).toMatch(/Nguyên nhân/);
    expect(() => performAction(s, 'rest')).toThrow(GameError);
  });

  it('a ship passing while standing at a sea-view spot offers a signal choice', () => {
    const s = fresh();
    s.world.ships = [1];
    const { state } = performAction(s, 'search_wreck');
    expect(state.pending?.eventId).toBe('ship_sighted');
    const v = buildView('x', state);
    expect(v.pending!.choices.map((c) => c.id)).toContain('wave');
  });
});

describe('weather', () => {
  it('defines 10 weather types whose transitions stay within the set', () => {
    const ids = Object.keys(WEATHER_DEFS);
    expect(ids.length).toBe(10);
    for (const [from, to] of Object.entries(WEATHER_MARKOV)) {
      expect(ids).toContain(from);
      for (const [w] of to) expect(ids).toContain(w);
    }
  });

  it('applies weather buffs and nerfs to checks', () => {
    const s = fresh();
    s.world.weather = 'fog';
    const hunt = resolveCheck(s, { attr: 'AGI', skill: 'hunting', dc: 14, outdoor: true, tags: ['hunting'] });
    expect(hunt.mods.some((m) => m.value === 2)).toBe(true);
    const look = resolveCheck(s, { attr: 'PER', dc: 12, outdoor: true });
    expect(look.mods.some((m) => m.value === -2)).toBe(true);
    s.world.weather = 'clear';
    expect(resolveCheck(s, { attr: 'PER', dc: 12, outdoor: true }).mods.some((m) => m.value === 1)).toBe(true);
    // indoor PER checks are not affected by fog
    s.world.weather = 'fog';
    expect(resolveCheck(s, { attr: 'PER', dc: 12 }).mods.length).toBe(0);
  });

  it('changes the energy cost of heavy work', () => {
    const s = fresh();
    const gather = findInstance(s, 'gather')!;
    const base = actionEnergy(s, gather.def, '');
    s.world.weather = 'breezy';
    expect(actionEnergy(s, gather.def, '')).toBe(base - 2);
    s.world.weather = 'humid';
    expect(actionEnergy(s, gather.def, '')).toBe(base + 3);
  });

  it('produces every weather type over a long run, with no storm in the first 3 days', () => {
    const seen = new Set<string>();
    for (let seed = 0; seed < 30; seed++) {
      let s: GameState = fresh(seed);
      for (let i = 0; i < 80 && s.status === 'playing'; i++) {
        s.vitals.hunger = 100;
        s.vitals.thirst = 100;
        s.vitals.health = 100;
        if (s.pending) {
          const v = buildView('x', s);
          s = chooseEvent(s, v.pending!.choices.find((c) => c.available)!.id).state;
          continue;
        }
        s = performAction(s, 'rest').state;
        if (s.day <= 3) expect(s.world.weather).not.toBe('storm');
        seen.add(s.world.weather);
      }
    }
    expect(seen.size).toBe(10);
  });
});

describe('run variety', () => {
  it('rolls different islands: traits, day-2 weather, starting kit and story (day 1 is always clear)', () => {
    const traitSets = new Set<string>();
    const weathers = new Set<string>();
    const kits = new Set<string>();
    const stories = new Set<string>();
    for (let seed = 0; seed < 60; seed++) {
      const s = fresh(seed);
      expect(s.traits?.length).toBe(2);
      const defs = traitDefs(s);
      expect(defs[0].conflicts?.includes(defs[1].id)).not.toBe(true);
      traitSets.add([...s.traits!].sort().join('+'));
      expect(s.world.weather).toBe('clear');
      weathers.add(s.world.tomorrow);
      kits.add(s.inventory.map((x) => x.id).sort().join(','));
      stories.add(s.last!.narrative[0].slice(0, 40));
    }
    expect(traitSets.size).toBeGreaterThan(20);
    expect(weathers.size).toBeGreaterThan(4);
    expect(kits.size).toBeGreaterThan(5);
    expect(stories.size).toBeGreaterThan(2);
  });

  it('only references items, events and locations that exist', () => {
    for (const t of TRAITS) {
      for (const id of Object.keys(t.events ?? {})) expect(EVENTS[id], `trait ${t.id} → event ${id}`).toBeDefined();
      for (const id of t.wreck ?? []) expect(ITEMS[id], `trait ${t.id} → item ${id}`).toBeDefined();
      if (t.guaranteeLocation) expect(LOCATION_DEFS[t.guaranteeLocation]).toBeDefined();
    }
    for (let seed = 0; seed < 40; seed++) {
      const s = fresh(seed);
      for (const id of [...s.world.wreckPool, ...s.world.ruinsPool, ...s.inventory.map((x) => x.id)])
        if (id !== 'logbook' && id !== 'journal') expect(ITEMS[id], `item ${id}`).toBeDefined();
    }
    expect(Object.keys(EVENTS).length).toBeGreaterThanOrEqual(40);
  });

  it('traits change the rules: ship traffic and sea difficulty', () => {
    const s = fresh(1);
    s.traits = ['busy_lane', 'stormy'];
    const sea = traitSea(s);
    expect(sea.some((m) => m.value === -1)).toBe(true);
    s.traits = ['calm'];
    expect(traitSea(s)[0].value).toBe(1);
  });
});

describe('event director: anti-repetition and chains', () => {
  const startEvent = (s: GameState, eventId: string) => {
    s.history.push({ id: eventId, at: (s.day - 1) * 4 + s.slot });
    s.pending = { uid: 999, eventId };
  };

  it('blocks a whole family for its cooldown, not just the same event', () => {
    const s = fresh();
    const ctx = new Ctx(s);
    expect(familyOnCooldown(ctx, 'wounded_boar')).toBe(false);
    s.history.push({ id: 'bush_noise', at: ctx.now }); // a boar encounter just happened
    expect(familyOnCooldown(ctx, 'wounded_boar')).toBe(true); // same family → blocked
    expect(familyOnCooldown(ctx, 'snake_at_spring')).toBe(false); // other family → fine
    s.day += 4; // 3-day boar cooldown has passed
    expect(familyOnCooldown(new Ctx(s), 'wounded_boar')).toBe(false);
  });

  it('favours unseen events and damps recently seen families', () => {
    const s = fresh();
    const ctx = new Ctx(s);
    const fresh1 = novelty(ctx, 'kelp_washup');
    s.history.push({ id: 'kelp_washup', at: ctx.now });
    const afterSeen = novelty(ctx, 'kelp_washup');
    const sameFamily = novelty(ctx, 'bottles_in_sand'); // windfall family seen recently
    expect(afterSeen).toBeLessThan(fresh1);
    expect(sameFamily).toBeLessThan(fresh1);
  });

  it('remembers the choice and outcome of an event', () => {
    const s = fresh();
    startEvent(s, 'monkey_troop');
    const { state } = chooseEvent(s, 'ignore');
    const mem = [...state.history].reverse().find((h) => h.id === 'monkey_troop')!;
    expect(mem.choice).toBe('ignore');
    expect(state.flags.chain_monkey).toBe('neutral');
  });

  it('chain: leaving the injured boar leads to tracks at camp, then a night raid', () => {
    let s = fresh(11);
    s.location = 'jungle';
    startEvent(s, 'injured_boar');
    s = chooseEvent(s, 'ignore').state;
    expect(s.flags.chain_boar).toBe('abandoned');
    const follow = s.scheduled.find((e) => e.eventId === 'boar_tracks_camp')!;
    expect(follow).toBeDefined();
    // jump to when it is due, while standing in the jungle
    const now = (s.day - 1) * 4 + s.slot;
    follow.at = now + 1;
    s.vitals.energy = 100;
    s = performAction(s, 'rest').state;
    expect(s.pending?.eventId).toBe('boar_tracks_camp');
    s = chooseEvent(s, 'ignore').state;
    expect(s.scheduled.some((e) => e.eventId === 'boar_night_raid')).toBe(true);
  });

  it('marks event choices unavailable when their materials are missing', () => {
    const s = fresh();
    s.baseRegion = 'coast';
    s.storage.push({ id: 'fish_smoked', qty: 3 });
    s.inventory = s.inventory.filter((x) => x.id !== 'fiber');
    s.history.push({ id: 'boar_tracks_camp', at: 0 });
    s.pending = { uid: 1, eventId: 'boar_tracks_camp' };
    // "fortify" is the board's secure-storage action: it needs fiber
    const fortify = buildView('x', s).pending!.choices.find((c) => c.id === 'fortify')!;
    expect(fortify.available).toBe(false);
    expect(fortify.reasons.some((r) => r.includes('Sợi'))).toBe(true);
    // away from camp it is shown locked with the reason
    s.location = 'jungle';
    const away = buildView('x', s).pending!.choices.find((c) => c.id === 'fortify')!;
    expect(away.reasons[0]).toMatch(/căn cứ/);
  });

  it('chain: a follow-up waits for the right place instead of firing out of context', () => {
    let s = fresh(12);
    s.location = 'coast'; // no base, not in the jungle
    s.scheduled.push({ eventId: 'boar_friend_visit', at: 0, expires: 100 });
    s = performAction(s, 'rest').state;
    expect(s.pending?.eventId).not.toBe('boar_friend_visit');
    expect(s.scheduled.some((e) => e.eventId === 'boar_friend_visit')).toBe(true);
  });
});

describe('fire, cooking and boiling', () => {
  it('lets the player light a fire anywhere, and shows cooking/boiling with a clear reason until then', () => {
    let s = fresh(3);
    s.inventory.push({ id: 'wood', qty: 6 }, { id: 'fish_raw', qty: 2, exp: 99 }, { id: 'tin_can', qty: 1 }, { id: 'water_raw', qty: 1, risk: 0.1 });
    s.inventory.push({ id: 'flint', qty: 1 });
    expect(s.baseRegion).toBeNull();
    const v = buildView('x', s);
    expect(v.actions.find((a) => a.key === 'make_fire')?.available).toBe(true);
    const cook = v.actions.find((a) => a.key === 'cook')!;
    expect(cook.available).toBe(false);
    expect(cook.reasons[0]).toMatch(/lửa trại/);
    expect(v.actions.find((a) => a.key === 'boil_water')?.available).toBe(false);

    // keep trying until the fire catches (flint makes it easy)
    for (let i = 0; i < 6 && !s.structures.some((x) => x.id === 'campfire'); i++) {
      s = performAction(s, 'make_fire').state;
      s.pending = null;
    }
    expect(s.structures.some((x) => x.id === 'campfire' && x.region === 'coast' && x.lit)).toBe(true);
    const after = buildView('x', s);
    expect(after.actions.find((a) => a.key === 'cook')?.available).toBe(true);
    expect(after.actions.find((a) => a.key === 'boil_water')?.available).toBe(true);
    expect(after.actions.some((a) => a.key === 'make_fire')).toBe(false);
  });
});

describe('escape planner', () => {
  it('lists three ways off the island with difficulty and penalties', () => {
    const s = fresh();
    const plan = buildView('x', s).escapePlan;
    expect(plan.methods.map((m) => m.id)).toEqual(['raft', 'desperate', 'signal']);
    const raft = plan.methods[0];
    expect(raft.status).toBe('locked'); // no raft yet
    expect(raft.stages?.map((x) => x.check.dc)).toEqual([13, 14, 15]);
    expect(raft.penalties.some((p) => p.includes('Bè vỡ'))).toBe(true);
    const desperate = plan.methods[1];
    expect(desperate.stages?.map((x) => x.check.dc)).toEqual([25, 25, 25]);
    expect(desperate.status).toBe('locked'); // standing at the coast but no wood yet
    s.inventory.push({ id: 'wood', qty: 2 });
    expect(buildView('x', s).escapePlan.methods[1].actionKey).toBe('escape_desperate');
    expect(plan.methods[2].signals?.length).toBe(4);
  });
});

describe('escape', () => {
  it('a prepared raft can reach victory', () => {
    let wins = 0;
    for (let seed = 0; seed < 40; seed++) {
      let s = newGame('Sailor', { STR: 3, AGI: 1, END: 3, INT: 2, PER: 1 }, seed);
      delete s.flags.tutorial;
      s.projects.push({ id: 'raft', region: 'coast', stage: 3, integrity: 100 });
      s.world.currents = 3;
      s.inventory.push({ id: 'water_safe', qty: 1 }, { id: 'canned', qty: 3 });
      s = performAction(s, 'escape_raft').state;
      expect(s.escape?.method).toBe('raft');
      for (let i = 0; i < 12 && s.escape && s.status === 'playing'; i++) s = escapeStep(s, 'roll').state;
      if (s.status === 'victory') wins++;
    }
    expect(wins).toBeGreaterThan(5);
  });
});

describe('escape resolution framework', () => {
  const desperateChance = (s: ReturnType<typeof fresh>) => buildView('x', s).escapePlan.methods[1].chance!;

  it('a day-1 desperate escape only works on three natural 20s: (1/20)^3', () => {
    for (const attrs of [ATTRS, { STR: 4, AGI: 1, END: 3, INT: 1, PER: 1 }]) {
      const s = newGame('T', attrs, 3);
      delete s.flags.tutorial;
      s.world.weather = 'cloudy';
      expect(desperateChance(s)).toBeCloseTo(1 / 8000, 8);
    }
  });

  it('never 0% and never 100%: a natural 20 always passes a stage, a natural 1 always fails', () => {
    expect(tierFor(20, -50, 25, 'special')).toBe('crit_success');
    expect(tierFor(1, 99, 13, 'special')).toBe('crit_failure');
    // crits come only from the die, not from the margin
    expect(tierFor(19, 50, 13, 'special')).toBe('success');
    expect(tierFor(2, -30, 13, 'special')).toBe('failure');
    const s = fresh();
    s.attrs = { STR: 6, AGI: 6, END: 6, INT: 6, PER: 6 };
    for (const k of Object.keys(s.skills) as (keyof typeof s.skills)[]) s.skills[k].lvl = 5;
    s.projects.push({ id: 'raft', region: 'coast', stage: 3, integrity: 100 });
    s.world.currents = 3;
    s.inventory.push({ id: 'chart', qty: 1 }, { id: 'compass', qty: 1 });
    const raft = buildView('x', s).escapePlan.methods[0].chance!;
    expect(raft).toBeCloseTo(0.95 ** 3, 6);
  });

  it('preparation is capped per stage', () => {
    const s = fresh();
    s.projects.push({ id: 'raft', region: 'coast', stage: 3, integrity: 100 });
    s.world.currents = 3;
    s.flags.calmSeaDay = s.day;
    s.flags.landSighted = true;
    s.inventory.push({ id: 'chart', qty: 1 }, { id: 'compass', qty: 1 });
    const last = buildView('x', s).escapePlan.methods[0].stages![2].check;
    const ready = last.mods.filter((m) => m.value > 0).reduce((a, m) => a + m.value, 0);
    const cap = last.mods.find((m) => m.label.startsWith('Giới hạn chuẩn bị'));
    expect(cap).toBeDefined();
    expect(ready + cap!.value).toBe(8);
  });

  it('preparation raises the odds: a crude raft beats a desperate swim, a rigged raft beats both', () => {
    const s = fresh();
    s.world.weather = 'cloudy';
    const desp = desperateChance(s);
    s.projects.push({ id: 'raft', region: 'coast', stage: 1, integrity: 70 });
    const crude = buildView('x', s).escapePlan.methods[0].chance!;
    s.projects[s.projects.length - 1] = { id: 'raft', region: 'coast', stage: 3, integrity: 100 };
    s.world.currents = 2;
    s.inventory.push({ id: 'water_safe', qty: 3 }, { id: 'canned', qty: 3 });
    const rigged = buildView('x', s).escapePlan.methods[0].chance!;
    expect(crude).toBeGreaterThan(desp * 100);
    expect(rigged).toBeGreaterThan(crude);
  });
});

describe('API', () => {
  it('creates, loads and rejects stale versions (no double-submit)', async () => {
    const app = buildApp(new Store(':memory:'));
    const created = await app.inject({ method: 'POST', url: '/api/runs', payload: { name: 'API', attrs: ATTRS } });
    expect(created.statusCode).toBe(200);
    const view = created.json().view;
    const ok = await app.inject({ method: 'POST', url: `/api/runs/${view.id}/action`, payload: { key: 'gather', version: view.version } });
    expect(ok.statusCode).toBe(200);
    const dup = await app.inject({ method: 'POST', url: `/api/runs/${view.id}/action`, payload: { key: 'gather', version: view.version } });
    expect(dup.statusCode).toBe(409);
    const bad = await app.inject({ method: 'POST', url: `/api/runs/${view.id}/action`, payload: { key: 'build:hut', version: ok.json().view.version } });
    expect(bad.statusCode).toBe(422);
    const missing = await app.inject({ method: 'GET', url: '/api/runs/00000000-0000-4000-8000-000000000000' });
    expect(missing.statusCode).toBe(404);
  });
});
