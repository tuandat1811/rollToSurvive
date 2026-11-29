// Event Card rules — how a card earns its place in front of the player.
//
// Two tiers of card:
//  - full:  risky (risk ≥ 2), escape opportunities, or explicitly marked. A real decision
//           point: several choices, D20 checks, outcomes per tier, lasting consequences.
//  - light: everything else. A notice, or one or two quick choices — at most one roll and
//           at most one choice that costs a time slot.
// Every card with choices keeps at least one 0-slot choice, so an event never takes the
// player's day away from them; and at most CARD_RULES.maxChoices choices.
// Only so many random cards a day may ask for time (the Director enforces the budget;
// committed world events and scheduled chain steps are never suppressed).

export type CardTier = 'full' | 'light';

export const CARD_RULES = {
  maxChoices: 4,
  light: { maxRolls: 1, maxSlotChoices: 1 },
  /** random cards per day whose choices cost time slots */
  timeCardsPerDay: 1,
};

/** the minimum an event needs to be classified */
export interface CardShape {
  risk: number;
  category: string;
  card?: CardTier;
}

/** the parts of a choice the rules look at */
export interface ChoiceShape {
  id: string;
  slots: number;
  check?: { attr: string; dc: number } | null;
}

export function cardTier(e: CardShape): CardTier {
  return e.card ?? (e.risk >= 2 || e.category === 'escape' ? 'full' : 'light');
}

/** the rules a card breaks (empty = fine). Messages are in Vietnamese for the designer tool. */
export function cardProblems(e: CardShape, choices: ChoiceShape[]): string[] {
  if (!choices.length) return [];
  const out: string[] = [];
  const tier = cardTier(e);
  if (!choices.some((c) => c.slots === 0)) out.push('cần ít nhất một lựa chọn không tốn buổi (0 buổi)');
  if (choices.length > CARD_RULES.maxChoices) out.push(`tối đa ${CARD_RULES.maxChoices} lựa chọn (đang có ${choices.length})`);
  if (tier === 'light') {
    const rolls = choices.filter((c) => c.check).length;
    const slotted = choices.filter((c) => c.slots > 0).length;
    if (rolls > CARD_RULES.light.maxRolls) out.push(`thẻ nhẹ chỉ được ${CARD_RULES.light.maxRolls} lựa chọn tung xúc xắc (đang có ${rolls}) — hoặc đánh dấu là thẻ đầy đủ`);
    if (slotted > CARD_RULES.light.maxSlotChoices) out.push(`thẻ nhẹ chỉ được ${CARD_RULES.light.maxSlotChoices} lựa chọn tốn buổi (đang có ${slotted}) — hoặc đánh dấu là thẻ đầy đủ`);
  }
  // two dice choices with the same check and the same time cost trade nothing different
  const seen = new Map<string, string>();
  for (const c of choices) {
    if (!c.check) continue;
    const sig = `${c.slots}|${c.check.attr}|${c.check.dc}`;
    const other = seen.get(sig);
    if (other) out.push(`"${other}" và "${c.id}" giống hệt nhau về thời gian và độ khó — mỗi lựa chọn nên đánh đổi một thứ khác`);
    else seen.set(sig, c.id);
  }
  return out;
}
