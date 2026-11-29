// A card choice that is a shortcut to an action on the board: same check, energy,
// materials, time cost and outcome as the board action — never a second, different
// door to the same job (Action Uniqueness). When the action can't be done right now
// (wrong place, missing materials…) the choice is shown locked with the reason.
import { actionEnergy, findInstance, unmetReasons } from '../engine/game.js';
import type { GameState } from '../engine/types.js';
import { actionSlots } from './actions.js';
import type { EventChoice } from './events.js';

/** "Thiếu Gỗ (1/2)" — the card shows materials itself, with what you have */
const MISSING_MATERIAL = /^Thiếu .+ \(\d+\/\d+\)$/;

export function actionChoice(
  s: GameState,
  key: string,
  fallback: { label: string; icon: string; slots?: number; whyNot: string; id?: string; desc?: string; keepLabel?: boolean },
): EventChoice {
  const id = fallback.id ?? key;
  const inst = findInstance(s, key);
  if (!inst) {
    // not offered here at all (e.g. away from camp): show what it would be, locked
    return {
      id,
      label: fallback.label,
      icon: fallback.icon,
      slots: fallback.slots ?? 1,
      action: key,
      reqs: [{ label: fallback.whyNot, met: false }],
      resolve: () => undefined,
    };
  }
  const { def, param } = inst;
  const materials = def.materials?.(s, param);
  // energy and materials are checked by the card itself; keep the other reasons
  const reasons = unmetReasons(s, inst).filter((r) => !r.startsWith('Không đủ năng lượng') && !MISSING_MATERIAL.test(r));
  return {
    id,
    label: fallback.keepLabel ? fallback.label : def.name(s, param),
    icon: fallback.keepLabel ? fallback.icon : def.icon(s, param),
    desc: fallback.desc ?? def.desc(s, param),
    slots: actionSlots(def, s, param),
    energy: actionEnergy(s, def, param),
    materials: materials?.length ? materials : undefined,
    check: def.check?.(s, param) ?? undefined,
    action: key,
    reqs: reasons.map((label) => ({ label, met: false })),
    resolve: (ctx, tier) => def.resolve(ctx, tier, param),
  };
}
