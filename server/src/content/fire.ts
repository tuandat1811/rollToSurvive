// Campfire fuel: a fire burns for a number of time slots, then dies down unless
// someone feeds it. Lighting a fire buys about a day (night included); adding a log
// is a quick job (no time slot) that keeps it going — about 2 wood a day to keep a
// fire burning for good. Bad weather can still put it out at daybreak.
import type { Ctx } from '../engine/ctx.js';
import { regionName } from '../engine/ctx.js';
import type { StructureInst } from '../engine/types.js';

export const FIRE = {
  /** slots of burn from lighting a new fire (make_fire / build) — the rest of the day and the night */
  lightFuel: 6,
  /** slots of burn from relighting a dead fire with one log */
  relightFuel: 3,
  /** slots added per log */
  perWood: 3,
  /** the most a fire pit can hold */
  maxFuel: 12,
  /** a night's sleep burns this many slots of fuel */
  nightBurn: 2,
};

/** fuel left on a lit fire (old saves had no fuel: they count as freshly lit) */
export const fuelOf = (f: StructureInst) => (f.lit ? (f.fuel ?? FIRE.lightFuel) : 0);

/** light (or relight) a fire with `fuel` slots of burn; `now` is the slot it is lit in */
export function lightFire(f: StructureInst, fuel: number, now: number) {
  f.lit = true;
  f.fuel = Math.min(FIRE.maxFuel, Math.max(fuelOf(f), fuel));
  f.litAt = now;
}

/** "còn ~5 buổi" — how long a fire keeps burning without more wood */
export const fuelText = (fuel: number) => (fuel <= 0 ? 'đã tắt' : `còn cháy ~${fuel} buổi`);

/** in the evening: will this fire burn through the coming night without another log? */
export const diesTonight = (fuel: number, slot: number) => slot === 3 && fuel > 0 && fuel <= 1 + FIRE.nightBurn;

/**
 * Burn `slots` of fuel on every lit fire; fires that run dry die down. A fire lit during
 * the slot that is ending burns nothing for it: lighting it was that slot's work, so a fire
 * relit in the evening still has its fuel for the night.
 */
export function burnFires(ctx: Ctx, slots: number, overnight = false) {
  for (const f of ctx.s.structures) {
    if (f.id !== 'campfire' || !f.lit) continue;
    if (!overnight && f.litAt === ctx.now) continue;
    const before = fuelOf(f);
    f.fuel = Math.max(0, before - slots);
    if (f.fuel <= 0) {
      f.lit = false;
      ctx.change('bad', `🔥 Lửa trại ở ${regionName(f.region)} đã tàn — hết củi`);
    } else if (f.fuel <= 1 && before > 1 && f.region === ctx.s.location) {
      ctx.change('info', '🔥 Lửa trại sắp tàn — "Thêm củi" (không tốn buổi) để giữ lửa');
    }
  }
}
