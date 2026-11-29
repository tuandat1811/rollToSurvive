// Event Card rules: light vs full cards, a free choice on every card, card choices that
// are shortcuts to board actions, a daily budget for cards that ask for time, and the
// storm warning as the reference card.
import { describe, expect, it } from 'vitest';
import { CARD_RULES, cardProblems, cardTier } from '../src/content/cardRules.js';
import { EVENTS, STORM_SOAK } from '../src/content/events.js';
import { PACK } from '../src/content/data/pack.js';
import { existingCodes, validatePack } from '../src/content/data/validate.js';
import type { ContentPack } from '../src/content/data/schema.js';
import { Ctx, count } from '../src/engine/ctx.js';
import { asksForTime, fire, overTimeBudget } from '../src/engine/director.js';
import { chooseEvent, newGame, performAction } from '../src/engine/game.js';
import { advanceSlots } from '../src/engine/time.js';
import type { GameState, RegionId } from '../src/engine/types.js';
import { buildView } from '../src/engine/view.js';

const ATTRS = { STR: 2, AGI: 2, END: 2, INT: 2, PER: 2 };
const fresh = (seed = 42) => {
  const s = newGame('Test', ATTRS, seed);
  delete s.flags.tutorial;
  return s;
};
const camp = (s: GameState) => {
  s.baseRegion = 'coast';
  s.structures.push({ uid: 900, id: 'lean_to', region: 'coast', integrity: 70 });
  s.storage.push({ id: 'fish_smoked', qty: 10 }, { id: 'fruit', qty: 10 });
  s.inventory.push({ id: 'wood', qty: 6 }, { id: 'fiber', qty: 6 }, { id: 'palm', qty: 6 });
  return s;
};

describe('card rules', () => {
  it('every code event obeys the card rules wherever it shows up', () => {
    const problems: string[] = [];
    for (const region of ['coast', 'jungle', 'river', 'mountain', 'cape'] as RegionId[]) {
      const s = camp(fresh());
      s.location = region;
      s.inventory.push({ id: 'fruit', qty: 3 }, { id: 'rope', qty: 2 });
      for (const d of Object.values(EVENTS)) {
        let choices;
        try {
          choices = d.choices?.(s, {}) ?? [];
        } catch {
          continue; // needs chain data (e.g. expedition steps)
        }
        for (const p of cardProblems(d, choices)) problems.push(`${d.id} @${region}: ${p}`);
      }
    }
    expect([...new Set(problems)]).toEqual([]);
  });

  it('risky and escape cards are full cards, the rest are light unless marked', () => {
    expect(cardTier(EVENTS.storm_warning)).toBe('full');
    expect(cardTier(EVENTS.ship_sighted)).toBe('full');
    expect(cardTier(EVENTS.strange_rock)).toBe('light');
    expect(cardTier(EVENTS.dolphin_washed)).toBe('full'); // marked: a moral choice
  });

  it('the rules catch a light card that rolls twice, has no free choice or duplicates a choice', () => {
    const roll = { attr: 'STR', dc: 12 };
    expect(cardProblems({ risk: 1, category: 'wildlife' }, [{ id: 'a', slots: 0, check: roll }, { id: 'b', slots: 0, check: { attr: 'PER', dc: 10 } }])).toHaveLength(1);
    expect(cardProblems({ risk: 2, category: 'wildlife' }, [{ id: 'a', slots: 1 }, { id: 'b', slots: 1 }])[0]).toMatch(/0 buổi/);
    expect(cardProblems({ risk: 2, category: 'wildlife' }, [{ id: 'a', slots: 1, check: roll }, { id: 'b', slots: 1, check: roll }, { id: 'c', slots: 0 }])[0]).toMatch(/giống hệt/);
    expect(cardProblems({ risk: 2, category: 'x' }, Array.from({ length: 5 }, (_, i) => ({ id: `c${i}`, slots: 0 })))[0]).toMatch(/tối đa 4/);
  });

  it('the Excel validator applies the same rules to pack events', () => {
    const bad: ContentPack = JSON.parse(JSON.stringify(PACK));
    const ev = bad.events.find((e) => Number(e.risk) === 1 && bad.choices.filter((c) => c.event === e.id).length >= 2)!;
    for (const c of bad.choices.filter((x) => x.event === ev.id)) c.slots = 1;
    const { errors } = validatePack(bad, existingCodes(bad));
    expect(errors.join('\n')).toMatch(new RegExp(`Events/${ev.id}: cần ít nhất một lựa chọn không tốn buổi`));
    expect(validatePack(PACK, existingCodes(PACK)).errors).toEqual([]);
  });
});

describe('card choices are shortcuts to board actions', () => {
  it('the storm card offers the same reinforce action as the board, with the same numbers', () => {
    const s = camp(fresh());
    s.slot = 2;
    s.world.tomorrow = 'storm';
    const ctx = new Ctx(s);
    fire(ctx, EVENTS.storm_warning);
    ctx.sync();
    const v = buildView('t', s);
    const card = v.pending!.choices.find((c) => c.id === 'reinforce_shelter')!;
    // the board is hidden while a card is open: read the action off the same state without it
    const board = buildView('t', { ...s, pending: null }).actions.find((a) => a.key === 'reinforce_shelter')!;
    expect(card.slots).toBe(board.slots);
    expect(card.energy).toBe(board.energy);
    expect(card.check!.dc).toBe(board.check!.dc);
    expect(card.check!.totalMod).toBe(board.check!.totalMod);
    expect(v.pending!.choices.some((c) => c.slots === 0)).toBe(true);
    const after = chooseEvent(s, 'reinforce_shelter');
    expect(after.state.slot).toBe(3); // took the slot, like the board action
    expect(count(after.state.inventory, 'wood')).toBe(4);
  });

  it('away from camp the shortcuts are shown locked with the reason', () => {
    const s = camp(fresh());
    s.location = 'jungle';
    const choices = EVENTS.storm_warning.choices!(s);
    const reinforce = choices.find((c) => c.id === 'reinforce_shelter')!;
    expect(reinforce.reqs?.[0]).toEqual({ label: 'Chỉ làm được ở căn cứ có lều hoặc chòi', met: false });
    expect(EVENTS.storm_warning.text(s)).toMatch(/xa căn cứ/);
  });
});

describe('daily budget for cards that ask for time', () => {
  it('after one random time card today, other time cards wait; free cards still come; tomorrow resets', () => {
    const s = fresh();
    s.location = 'river';
    const timeCard = EVENTS.wounded_boar; // track (1 slot) or ignore
    const freeCard = EVENTS.monkey_thief; // all choices are quick
    expect(asksForTime(s, timeCard)).toBe(true);
    expect(asksForTime(s, freeCard)).toBe(false);
    expect(overTimeBudget(s, timeCard)).toBe(false);
    const ctx = new Ctx(s);
    fire(ctx, timeCard);
    expect(s.world.timeCardsToday).toBe(CARD_RULES.timeCardsPerDay);
    expect(overTimeBudget(s, timeCard)).toBe(true);
    expect(overTimeBudget(s, freeCard)).toBe(false);
    s.pending = null;
    s.slot = 3;
    advanceSlots(ctx, 1);
    expect(s.world.timeCardsToday).toBe(0);
  });

  it('committed world events are never held back by the budget', () => {
    const s = camp(fresh());
    s.world.timeCardsToday = 5;
    s.slot = 1;
    s.world.tomorrow = 'storm';
    const ctx = new Ctx(s);
    advanceSlots(ctx, 1); // slot 2: the warning is forced
    expect(s.pending?.eventId).toBe('storm_warning');
  });
});

describe('the storm soaks an uncovered store', () => {
  const food = (s: GameState) => s.storage.filter((x) => x.id === 'fish_smoked' || x.id === 'fruit').reduce((a, x) => a + x.qty, 0);
  const storm = (cover: 'none' | 'half' | 'full') => {
    const s = camp(fresh(7));
    s.world.weather = 'storm';
    if (cover !== 'none') s.flags.storageCoveredUntil = s.day;
    if (cover === 'half') s.flags.storageCoverHalf = true;
    EVENTS.storm_hits.passive!(new Ctx(s));
    return 20 - food(s);
  };

  it('covering the store saves the food; a rushed cover saves part of it', () => {
    expect(storm('full')).toBe(0);
    expect(storm('none')).toBe(Math.round(20 * STORM_SOAK));
    expect(storm('half')).toBeGreaterThan(0);
    expect(storm('half')).toBeLessThan(storm('none'));
  });
});

describe('threat omens are decision cards', () => {
  const show = (s: GameState, id: string) => {
    const ctx = new Ctx(s);
    fire(ctx, EVENTS[id]);
    ctx.sync();
    return s;
  };
  const stored = (s: GameState) => s.storage.filter((x) => x.id === 'fish_smoked' || x.id === 'fruit').reduce((a, x) => a + x.qty, 0);

  it('boar signs: secure the store now, or keep a torch-lit watch tonight — if you are there', () => {
    for (const [stay, lossExpected] of [[true, false], [false, true]] as const) {
      let s = camp(fresh(8));
      s.slot = 2;
      show(s, 'boar_signs');
      expect(cardTier(EVENTS.boar_signs)).toBe('full');
      expect(buildView('t', s).pending!.choices.map((c) => c.id)).toEqual(['secure', 'watch', 'ignore']);
      s = chooseEvent(s, 'watch').state;
      expect(s.slot).toBe(2); // keeping watch costs no time now
      if (!stay) s.location = 'jungle';
      const before = stored(s);
      const ctx = new Ctx(s);
      advanceSlots(ctx, 2); // through the evening into the night
      expect(s.history.some((h) => h.id === 'boar_raid')).toBe(true);
      expect(stored(s) < before).toBe(lossExpected);
    }
  });

  it('cave cracks: the card shores up the cave exactly like the board action', () => {
    let s = fresh(3);
    s.location = 'mountain';
    if (!s.regions.mountain.found.includes('cave')) s.regions.mountain.found.push('cave');
    s.world.lastRainDay = s.day;
    s.inventory.push({ id: 'wood', qty: 6 });
    show(s, 'rockfall_signs');
    const shore = buildView('t', s).pending!.choices.find((c) => c.id === 'shore')!;
    expect(shore.available).toBe(true);
    s = chooseEvent(s, 'shore').state;
    expect(s.flags.caveShored).toBeTruthy();
  });

  it('ground cracks: up on the mountain, the card offers the way down before it slides; below it is a notice', () => {
    const below = fresh(4);
    below.location = 'river';
    expect(EVENTS.ground_cracks.choices!(below)).toEqual([]);
    const s = fresh(4);
    s.location = 'mountain';
    s.world.weather = 'rain';
    for (const r of s.routes) if (r.id === 'river-mountain') { r.known = true; r.status = 'open'; }
    show(s, 'ground_cracks');
    const cross = EVENTS.ground_cracks.choices!(s).find((c) => c.id === 'cross')!;
    expect(cross.action).toBe('travel:river');
    s.vitals.energy = 100;
    expect(chooseEvent(s, 'cross').state.location).toBe('river');
  });
});

describe('no second door: card fixes are the board actions', () => {
  it('a loose roof is fixed with the reinforce action', () => {
    const s = camp(fresh());
    s.slot = 3;
    s.world.tomorrow = 'rain';
    const fix = EVENTS.loose_roof.choices!(s).find((c) => c.id === 'fix')!;
    expect(fix.action).toBe('reinforce_shelter');
  });

  it('resting from a twisted ankle or exhaustion is the rest action', () => {
    const s = fresh();
    s.vitals.energy = 20;
    for (const id of ['twisted_ankle', 'sudden_exhaustion']) {
      const rest = EVENTS[id].choices!(s).find((c) => c.id === 'rest')!;
      expect(rest.action).toBe('rest');
    }
  });

  it('a weak point is on the map as soon as it is found; the card fixes that same object', () => {
    let s = camp(fresh());
    s.day = 5;
    const ctx = new Ctx(s);
    fire(ctx, EVENTS.weak_point);
    ctx.sync();
    expect(s.objects!.some((o) => o.kind === 'weak_point')).toBe(true);
    const fix = EVENTS.weak_point.choices!(s).find((c) => c.id === 'fix')!;
    expect(fix.action).toMatch(/^object:\d+:weak_point:fix$/);
    // first try from the card; if the knot slips, the same fix stays on the board
    s = chooseEvent(s, 'fix').state;
    for (let i = 0; i < 6 && s.objects!.some((o) => o.kind === 'weak_point'); i++) {
      s.vitals.energy = 100;
      s.pending = null;
      const o = s.objects!.find((x) => x.kind === 'weak_point')!;
      s = performAction(s, `object:${o.uid}:weak_point:fix`).state;
    }
    expect(s.objects!.some((o) => o.kind === 'weak_point')).toBe(false);
  });
});
