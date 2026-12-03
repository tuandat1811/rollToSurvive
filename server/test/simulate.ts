// Balance & robustness simulation: a heuristic bot plays many runs directly
// against the engine. Usage: npm run sim -- [runs] [maxDays]
import { diesTonight, fuelOf } from '../src/content/fire.js';
import { ITEMS } from '../src/content/items.js';
import { EVENT_META } from '../src/content/meta.js';
import {
  allocateAttr,
  chooseEvent,
  consume,
  escapeStep,
  newGame,
  performAction,
} from '../src/engine/game.js';
import { Rng } from '../src/engine/rng.js';
import type { GameState } from '../src/engine/types.js';
import { buildView } from '../src/engine/view.js';

const RUNS = Number(process.argv[2] ?? 300);
const MAX_DAYS = Number(process.argv[3] ?? 60);
const SMART = process.argv[4] !== 'dumb';

function eatDrink(s: GameState): GameState {
  for (let guard = 0; guard < 10; guard++) {
    if (s.vitals.thirst < 60) {
      const w = s.inventory.find((x) => x.id === 'water_safe') ?? (s.vitals.thirst < 25 ? s.inventory.find((x) => x.id === 'water_raw') : undefined);
      if (w) {
        s = consume(s, w.id, 'inv').state;
        continue;
      }
      const ws = s.baseRegion === s.location ? s.storage.find((x) => x.id === 'water_safe') : undefined;
      if (ws) {
        s = consume(s, ws.id, 'storage').state;
        continue;
      }
    }
    if (s.vitals.hunger < 55) {
      const foods = s.inventory
        .filter((x) => ITEMS[x.id].food && (!ITEMS[x.id].food!.risk || s.vitals.hunger < 20))
        .sort((a, b) => (a.exp ?? 1e9) - (b.exp ?? 1e9));
      if (foods[0]) {
        s = consume(s, foods[0].id, 'inv').state;
        continue;
      }
      const sf = s.baseRegion === s.location ? s.storage.find((x) => ITEMS[x.id].food && !ITEMS[x.id].food!.risk) : undefined;
      if (sf) {
        s = consume(s, sf.id, 'storage').state;
        continue;
      }
    }
    break;
  }
  return s;
}

function step(s: GameState, rng: Rng): GameState {
  s = eatDrink(s);
  if (s.attrPoints > 0) {
    const open = (['STR', 'AGI', 'END', 'INT', 'PER'] as const).filter((a) => s.attrs[a] < 6);
    if (open.length) s = allocateAttr(s, rng.pick(open)).state;
  }
  const view = buildView('sim', s);
  if (view.pending) {
    const ok = view.pending.choices.filter((c) => c.available);
    const best = ok
      .map((c) => [c, c.check ? c.check.odds.success + c.check.odds.crit_success : 0.5] as const)
      .sort((a, b) => b[1] - a[1])[0];
    const chosen = (best ?? [ok[0]])[0];
    cards.shown++;
    if (view.pending.choices.some((c) => c.slots > 0)) cards.askedTime++;
    cards.slotsSpent += chosen.slots;
    return chooseEvent(s, chosen.id).state;
  }
  if (view.escape) {
    const p = view.escape.check.odds.success + view.escape.check.odds.crit_success;
    if (view.escape.canReturn && p < 0.35) return escapeStep(s, 'return').state;
    return escapeStep(s, 'roll').state;
  }
  const avail = view.actions.filter((a) => a.available);
  // only launch the raft when it looks reasonable
  const filtered = avail.filter((a) => {
    if (a.id === 'escape_desperate') return s.day > 40 && rng.chance(0.05);
    if (a.id === 'escape_raft') return (s.projects[0]?.stage ?? 0) >= 2 && s.world.currents >= 2 && s.world.weather !== 'storm';
    return true;
  });
  if (SMART) {
    const find = (...prefixes: string[]) => {
      for (const p of prefixes) {
        const a = filtered.find((x) => x.key === p || x.key.startsWith(p + ':'));
        if (a) return a;
      }
      return undefined;
    };
    const atBase = s.baseRegion === s.location;
    const water = s.inventory.filter((x) => x.id.startsWith('water')).reduce((a, x) => a + x.qty, 0) +
      (atBase ? s.storage.filter((x) => x.id === 'water_safe').reduce((a, x) => a + x.qty, 0) : 0);
    const food = s.inventory.filter((x) => ITEMS[x.id].food).reduce((a, x) => a + x.qty, 0) +
      (atBase ? s.storage.filter((x) => ITEMS[x.id].food).reduce((a, x) => a + x.qty, 0) : 0);
    const goal =
      (s.vitals.energy < 20 && find('rest')) ||
      find('check_traps', 'treat') ||
      (s.structures.some((f) => f.id === 'campfire' && f.region === s.location && f.lit && (fuelOf(f) <= 2 || diesTonight(fuelOf(f), s.slot))) && find('stoke_fire')) ||
      (water < 2 && find('collect_water', 'travel:river')) ||
      find('boil_water', 'cook') ||
      (food < 2 && s.vitals.hunger < 60 && find('forage', 'fish', 'travel:coast')) ||
      (!s.baseRegion && s.location === 'river' && find('build:lean_to')) ||
      find('build:campfire', 'search_wreck', 'build:rain_collector', 'craft:stone_knife', 'set_trap');
    if (goal) return performAction(s, goal.key).state;
  }
  const pick = rng.weighted(filtered.map((a) => [a, Math.pow(a.priority + 1, 2)] as const));
  if (!pick) return performAction(s, 'rest').state;
  return performAction(s, pick.key).state;
}

const results: { status: string; day: number; ending?: string; cause?: string }[] = [];
const sourceCount: Record<string, number> = {};
const eventCount: Record<string, number> = {};
/** variety: events met in days 2–5, and distinct events per run in the first 10 days */
const earlyCount: Record<string, number> = {};
let distinct10 = 0;
/** Event Card load: cards shown, cards asking for time, slots spent on card choices, slots played */
const cards = { shown: 0, askedTime: 0, slotsSpent: 0, slotsPlayed: 0 };
const conCount: Record<string, number> = {};
let errors = 0;
const t0 = Date.now();
for (let i = 0; i < RUNS; i++) {
  const rng = new Rng(1000 + i);
  let s = newGame('Bot', { STR: 2, AGI: 2, END: 2, INT: 2, PER: 2 }, 5000 + i);
  let steps = 0;
  try {
    while (s.status === 'playing' && s.day <= MAX_DAYS && steps < 5000) {
      s = step(s, rng);
      steps++;
    }
  } catch (e) {
    errors++;
    if (errors <= 5) console.error(`run ${i} day ${s.day}:`, (e as Error).message);
  }
  results.push({ status: s.status, day: s.day, ending: s.ending?.kind, cause: s.stats.lastDamage });
  cards.slotsPlayed += (s.day - 1) * 4 + s.slot;
  for (const h of s.history) {
    const src = EVENT_META[h.id]?.source ?? '?';
    sourceCount[src] = (sourceCount[src] ?? 0) + 1;
    eventCount[h.id] = (eventCount[h.id] ?? 0) + 1;
    const day = Math.floor(h.at / 4) + 1;
    if (day >= 2 && day <= 5) earlyCount[h.id] = (earlyCount[h.id] ?? 0) + 1;
  }
  distinct10 += new Set(s.history.filter((h) => h.at < 40).map((h) => h.id)).size;
  for (const c of s.conLog ?? []) conCount[c.code] = (conCount[c.code] ?? 0) + 1;
}

const by = (f: (r: (typeof results)[0]) => string) =>
  results.reduce<Record<string, number>>((a, r) => ((a[f(r)] = (a[f(r)] ?? 0) + 1), a), {});
const dead = results.filter((r) => r.status === 'dead');
const days = dead.map((r) => r.day).sort((a, b) => a - b);
console.log(`runs=${RUNS} in ${((Date.now() - t0) / 1000).toFixed(1)}s, errors=${errors}`);
console.log('status:', by((r) => r.status));
console.log('endings:', by((r) => r.ending ?? '-'));
console.log('death causes:', by((r) => (r.status === 'dead' ? r.cause || '?' : 'alive')));
if (days.length) console.log(`death day: min ${days[0]}, median ${days[Math.floor(days.length / 2)]}, max ${days[days.length - 1]}`);
const wins = results.filter((r) => r.status === 'victory').map((r) => r.day).sort((a, b) => a - b);
if (wins.length) console.log(`victory day: min ${wins[0]}, median ${wins[Math.floor(wins.length / 2)]}, max ${wins[wins.length - 1]}`);
console.log('events by source (per run):', Object.fromEntries(Object.entries(sourceCount).map(([k, v]) => [k, +(v / RUNS).toFixed(2)])));
const daysPlayed = cards.slotsPlayed / 4;
console.log(
  `event cards: ${(cards.shown / daysPlayed).toFixed(2)}/day (asking for time: ${(cards.askedTime / daysPlayed).toFixed(2)}/day) · slots spent on card choices: ${((cards.slotsSpent / cards.slotsPlayed) * 100).toFixed(1)}%`,
);
const early = Object.entries(earlyCount).sort((a, b) => b[1] - a[1]);
const earlyTotal = early.reduce((a, [, n]) => a + n, 0);
console.log(`variety: ${(distinct10 / RUNS).toFixed(1)} distinct events in the first 10 days · days 2–5 top: ${early.slice(0, 5).map(([id, n]) => `${id} ${Math.round((n / earlyTotal) * 100)}%`).join(', ')}`);
// SIM_EVENTS=a,b,c prints how often those events fired
if (process.env.SIM_EVENTS) console.log('watched events (total):', Object.fromEntries(process.env.SIM_EVENTS.split(',').map((id) => [id, eventCount[id] ?? 0])));
console.log('distinct consequences used:', Object.keys(conCount).length, '· top:', Object.entries(conCount).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k}×${v}`).join(' '));
