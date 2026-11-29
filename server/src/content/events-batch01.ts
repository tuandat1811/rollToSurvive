// Event Catalog Batch 01 (GDD Diversity — Part II): the seven designs the game was
// still missing. Each one changes what the player should do next rather than just
// taking Health away: floods close routes, a drought dries the beach seep, lightning
// fells a tree you can use, an old camp and a flint seam stay on the map as places
// to come back to, a weak point warns you before the storm, exhaustion asks you to
// choose between resting and pushing on.
import { atLeastPartial, isSuccess } from '../engine/common.js';
import { con } from '../engine/consequence.js';
import { type Ctx, countBoth, hasCondition, structuresAt } from '../engine/ctx.js';
import type { GameState, StructureInst } from '../engine/types.js';
import type { EventDef } from './events.js';

/** heavy work that wears the body down (sudden exhaustion) */
export const HEAVY_ACTIONS = ['gather', 'forage', 'hunt', 'fish', 'explore', 'build', 'repair', 'search_wreck', 'climb_lookout', 'expedition', 'object'];
/** extra damage when a weak point the player left for later gives way */
export const WEAK_POINT_DAMAGE = 15;

const raining = (s: GameState) => s.world.weather === 'rain' || s.world.weather === 'storm';
const dryDays = (s: GameState) => s.day - s.world.lastRainDay;
const heavyToday = (s: GameState) => {
  const dayStart = (s.day - 1) * 4;
  return s.recentActions.filter((r) => r.at >= dayStart && HEAVY_ACTIONS.includes(r.key.split(':')[0])).length;
};
/** the shelter (or another structure) at the player's base */
const baseShelter = (s: GameState): StructureInst | undefined =>
  s.baseRegion ? structuresAt(s, s.baseRegion).find((x) => x.id === 'hut' || x.id === 'lean_to') : undefined;
const hasObject = (s: GameState, kind: string) => (s.objects ?? []).some((o) => o.kind === kind);

function fireDamage(ctx: Ctx, amount: number) {
  const st = baseShelter(ctx.s);
  if (!st) return;
  con(ctx, 'structure_damage', { id: st.id, amount });
  ctx.change('bad', `🔥 ${st.id === 'hut' ? 'Chòi' : 'Lều tạm'} bị cháy: -${amount} độ bền (còn ${Math.max(0, st.integrity)}%)`);
}

export const BATCH01_EVENTS: EventDef[] = [
  // ======================= WEATHER & DISASTERS
  {
    id: 'flash_flood',
    title: 'Lũ quét',
    icon: '🌊',
    category: 'weather',
    risk: 3,
    trigger: 'slot_start',
    notable: true,
    cooldownDays: 6,
    eligible: (s) => raining(s) && Number(s.flags.rainStreak ?? 0) >= 2 && (s.location === 'river' || s.location === 'jungle'),
    weight: () => 3,
    cause: (s) => `Mưa lớn ${s.flags.rainStreak} ngày liền, nước từ núi đổ dồn về các khe suối`,
    text: (s) =>
      s.location === 'river'
        ? 'Tiếng ầm ầm từ thượng nguồn. Chỉ trong vài phút, dòng suối hiền lành biến thành một con lũ đục ngầu, cuốn theo cây gãy và đá tảng — và nó đang dâng lên chỗ bạn đứng.'
        : 'Từ phía dòng suối vọng lại tiếng nước gầm. Nhìn qua tán lá, bạn thấy cả thung lũng đang ngập trong dòng lũ đục ngầu.',
    passive: (ctx) => {
      const s = ctx.s;
      con(ctx, 'route_blocked', { route: 'random', among: 'coast-river,jungle-river' });
      con(ctx, 'river_muddy', {});
      con(ctx, 'abundance_change', { region: 'river', kind: 'fish', delta: -15 });
      const lost = s.traps.filter((t) => t.region === 'river').length;
      if (lost) {
        s.traps = s.traps.filter((t) => t.region !== 'river');
        ctx.change('loss', `🪤 Lũ cuốn mất ${lost} bẫy ở Dòng suối`);
      }
      if (s.baseRegion === 'river') con(ctx, 'fire_out', { region: 'river' });
      return s.location === 'river' ? undefined : 'Đường tới Dòng suối có thể bị nước cuốn trôi — hãy kiểm tra bản đồ trước khi đi.';
    },
    choices: (s) =>
      s.location !== 'river'
        ? []
        : [
            {
              id: 'high_ground',
              label: 'Chạy lên chỗ cao',
              icon: '⛰️',
              desc: 'Bỏ lại mọi thứ, leo lên sườn đất cao nhất gần đó.',
              slots: 0,
              check: { label: 'Thoát khỏi dòng lũ', attr: 'AGI', skill: 'survival', dc: 11, outdoor: true, crit: 'safe' },
              resolve: (ctx, tier) => {
                if (atLeastPartial(tier)) {
                  ctx.say('Bạn bám rễ cây trèo lên kịp lúc. Dòng lũ gầm gừ ngay dưới chân.');
                  if (tier === 'partial') con(ctx, 'vital_change', { vital: 'health', amount: -4, cause: 'Trầy xước khi leo' });
                } else {
                  ctx.say('Nước đuổi kịp, quật bạn vào đá trước khi bạn kịp bò lên bờ.');
                  con(ctx, 'injury', { sev: 1 });
                  con(ctx, 'lose_carried', { frac: 0.2 });
                }
              },
            },
            {
              id: 'save_gear',
              label: 'Ở lại vớt đồ trôi',
              icon: '🪵',
              desc: 'Lũ cuốn theo gỗ và đủ thứ từ thượng nguồn. Liều bám lại để vớt — nhưng nước lên rất nhanh.',
              slots: 0,
              check: { label: 'Vớt đồ giữa dòng lũ', attr: 'STR', skill: 'survival', dc: 14, outdoor: true },
              resolve: (ctx, tier) => {
                if (isSuccess(tier)) {
                  ctx.say('Bạn kéo được mấy khúc gỗ và một mớ dây rợ mắc vào cành cây trôi, rồi rút lên cao vừa kịp.');
                  con(ctx, 'gain_item', { item: 'wood', qty: tier === 'crit_success' ? 4 : 3 });
                  con(ctx, 'gain_item', { item: ctx.rng.pick(['rope', 'scrap', 'canvas']), qty: 1 });
                } else if (tier === 'partial') {
                  ctx.say('Bạn vớt được một khúc gỗ, nhưng bị dòng nước quật ngã.');
                  con(ctx, 'gain_item', { item: 'wood', qty: 1 });
                  con(ctx, 'injury', { sev: 1 });
                } else {
                  ctx.say('Dòng lũ cuốn bạn đi một đoạn dài trước khi bạn bám được vào bờ — người bầm dập, đồ đạc rơi rớt.');
                  con(ctx, 'injury', { sev: tier === 'crit_failure' ? 2 : 1 });
                  con(ctx, 'lose_carried', { frac: tier === 'crit_failure' ? 0.4 : 0.25 });
                }
              },
            },
          ],
    journal: 'Lũ quét đổ về Dòng suối sau nhiều ngày mưa lớn.',
  },
  {
    id: 'long_drought',
    title: 'Hạn hán kéo dài',
    icon: '🏜️',
    category: 'weather',
    risk: 2,
    trigger: 'day_start',
    notable: true,
    cooldownDays: 8,
    eligible: (s) => !s.flags.drought && s.day >= 6 && dryDays(s) >= 5 && !raining(s) && s.world.weather !== 'drizzle',
    weight: () => 4,
    cause: (s) => `${dryDays(s)} ngày liền không có một giọt mưa`,
    text: () =>
      'Đất nứt nẻ, lá cây quăn lại vì nắng. Mạch nước rỉ dưới cát và những dây leo trữ nước đều đã cạn bớt, trái cây trong rừng héo dần. Chừng nào trời chưa mưa, nước sạch sẽ còn khan hiếm.',
    passive: (ctx) => {
      ctx.flag('drought', ctx.s.day);
      con(ctx, 'abundance_change', { region: 'jungle', kind: 'forage', delta: -15 });
      ctx.change('bad', '🏜️ Hạn hán: mạch nước rỉ và dây leo chỉ cho 1 phần nước mỗi ngày');
      return 'Hạn hán kéo dài tới khi có mưa. Nước dừa, bộ hứng nước và nước suối đun sôi là chỗ dựa lúc này.';
    },
    journal: 'Hạn hán kéo dài, nguồn nước trên đảo cạn dần.',
  },
  {
    id: 'lightning_strike',
    title: 'Sét đánh',
    icon: '⚡',
    category: 'weather',
    risk: 2,
    trigger: 'slot_start',
    notable: true,
    cooldownDays: 4,
    eligible: (s) => s.world.weather === 'storm' && ['jungle', 'river', 'mountain', 'cape'].includes(s.location),
    weight: () => 2.5,
    cause: () => 'Giông sét đang quần thảo trong khi bạn ở ngoài trời, giữa những cây cao',
    text: (s) =>
      s.baseRegion === s.location && baseShelter(s)
        ? 'Một tia chớp xé toạc bầu trời, tiếng sét nổ ngay trên đầu. Cây cổ thụ cạnh trại bị chẻ đôi, bốc cháy — tàn lửa đang rơi xuống mái lều!'
        : 'Một tia chớp xé toạc bầu trời, tiếng sét nổ ngay trên đầu. Cách bạn vài chục bước, một thân cây lớn bị chẻ đôi, đổ rạp xuống đất, khói bốc nghi ngút.',
    passive: (ctx) => {
      const s = ctx.s;
      con(ctx, 'spawn_object', { kind: 'struck_tree', region: s.location });
      con(ctx, 'shaken', { slots: 2 });
    },
    choices: (s) =>
      s.baseRegion === s.location && baseShelter(s)
        ? [
            {
              id: 'douse',
              label: 'Lao vào dập lửa',
              icon: '🔥',
              desc: 'Dùng lá ướt và đất dập tàn lửa trước khi mái lều bén.',
              slots: 0,
              check: { label: 'Dập lửa', attr: 'AGI', skill: 'survival', dc: 12, outdoor: true },
              resolve: (ctx, tier) => {
                if (isSuccess(tier)) {
                  ctx.say('Bạn dập tắt từng đốm lửa. Mái lều chỉ sém một góc.');
                  fireDamage(ctx, 5);
                } else if (tier === 'partial') {
                  ctx.say('Lửa được dập, nhưng một mảng mái đã cháy rụi.');
                  fireDamage(ctx, 12);
                } else {
                  ctx.say('Lửa bén quá nhanh. Bạn bị bỏng khi cố cứu mái lều.');
                  fireDamage(ctx, 22);
                  con(ctx, 'vital_change', { vital: 'health', amount: tier === 'crit_failure' ? -12 : -6, cause: 'Bỏng' });
                }
              },
            },
            {
              id: 'stand_back',
              label: 'Lùi lại, chờ mưa dập',
              icon: '🌧️',
              desc: 'An toàn cho bạn, nhưng mái lều sẽ cháy một phần.',
              slots: 0,
              resolve: (ctx) => {
                ctx.say('Bạn đứng nhìn lửa liếm mái lều cho tới khi cơn mưa dập tắt nó.');
                fireDamage(ctx, 20);
              },
            },
          ]
        : [],
    journal: 'Sét đánh đổ một thân cây lớn giữa cơn giông.',
  },

  // ======================= DISCOVERY & RESOURCES
  {
    id: 'abandoned_campsite',
    title: 'Khu trại bỏ hoang',
    icon: '🏚️',
    category: 'discovery',
    risk: 1,
    trigger: 'after_action',
    // exploring, foraging or hunting deep inland can all stumble on it
    onAction: ['explore', 'forage', 'hunt'],
    once: true,
    notable: true,
    eligible: (s) => (s.location === 'jungle' || s.location === 'mountain') && s.day >= 3,
    // a once-per-run story discovery: most players who explore inland should find it
    weight: () => 8,
    text: () =>
      'Sau một bụi tre rậm, bạn bắt gặp dấu vết của một khu trại cũ: tấm bạt mục rũ trên khung tre, vòng đá bếp phủ rêu, vài cái lon gỉ sét. Ai đó đã từng sống sót ở đây — rất lâu trước bạn.',
    passive: (ctx) => {
      con(ctx, 'spawn_object', { kind: 'old_camp', region: ctx.s.location });
      con(ctx, 'chain_state', { chain: 'survivors', state: 'camp' });
      return 'Khu trại vẫn nằm đó — bạn có thể lục soát và đọc những gì còn sót lại (mỗi việc 1 buổi).';
    },
    journal: 'Tìm thấy một khu trại bỏ hoang của người sống sót trước đây.',
  },
  {
    id: 'resource_vein',
    title: 'Vỉa đá lửa lộ thiên',
    icon: '🔸',
    category: 'resources',
    risk: 1,
    trigger: 'after_action',
    onAction: ['explore', 'gather', 'climb_lookout'],
    cooldownDays: 8,
    eligible: (s) => (s.location === 'mountain' || s.location === 'river') && !hasObject(s, 'flint_seam'),
    weight: () => 1.5,
    text: (s) =>
      `Một mảng ${s.location === 'mountain' ? 'vách núi' : 'bờ đất'} vừa sạt để lộ ra cả một vỉa đá lửa đen bóng, xen giữa những tảng đá lởm chởm. Đủ dùng cho rất lâu — nếu bạn khai thác được mà không làm sạt thêm.`,
    passive: (ctx) => {
      con(ctx, 'spawn_object', { kind: 'flint_seam', region: ctx.s.location });
      return 'Vỉa đá ở lại trên bản đồ: mỗi lần khai thác tốn 1 buổi, đá vụn có thể sạt xuống.';
    },
    journal: 'Phát hiện một vỉa đá lửa lộ thiên.',
  },

  // ======================= BASE & HEALTH
  {
    id: 'weak_point',
    title: 'Điểm yếu trong khung lều',
    icon: '🪵',
    category: 'base',
    risk: 1,
    trigger: 'after_action',
    onAction: ['build', 'repair', 'finish_repair', 'reinforce_shelter', 'rest'],
    cooldownDays: 6,
    eligible: (s) => {
      const st = baseShelter(s);
      // a fresh camp has no rotten poles yet: only after a few days of wear
      return !!st && s.day >= 4 && s.location === s.baseRegion && st.integrity >= 30 && !hasObject(s, 'weak_point');
    },
    weight: () => 3,
    text: () =>
      'Khi tựa vào cột lều, bạn thấy nó lún xuống: chân cột đã mục, dây buộc ở góc mái lỏng lẻo. Giờ thì chưa sao — nhưng một trận gió lớn hay mưa to sẽ giật bung cả mảng mái.',
    choices: (s) => [
      {
        id: 'fix',
        label: 'Sửa ngay',
        icon: '🔧',
        desc: 'Thay chân cột, buộc lại góc mái.',
        slots: 1,
        energy: 6,
        materials: [
          { id: 'wood', qty: 1 },
          { id: 'fiber', qty: 1 },
        ],
        reqs: [{ label: 'Có 1 Gỗ và 1 Sợi', met: countBoth(s, 'wood') >= 1 && countBoth(s, 'fiber') >= 1 }],
        check: { label: 'Gia cố khung lều', attr: 'INT', skill: 'crafting', dc: 9, crit: 'safe' },
        resolve: (ctx, tier) => {
          const st = baseShelter(ctx.s);
          if (atLeastPartial(tier)) {
            ctx.say('Cột mới đứng vững, góc mái được buộc chặt. Trận gió tới sẽ không làm gì được.');
            if (st) st.integrity = Math.min(100, st.integrity + (isSuccess(tier) ? 10 : 5));
          } else {
            ctx.say('Bạn loay hoay mãi mà mối buộc vẫn lỏng. Điểm yếu vẫn còn đó.');
            if (st) con(ctx, 'spawn_object', { kind: 'weak_point', region: st.region, structure: st.uid });
          }
        },
      },
      {
        id: 'later',
        label: 'Để sau',
        icon: '📍',
        desc: 'Ghi nhớ chỗ hỏng. Có thể sửa bất cứ lúc nào ở trại — miễn là trước khi gió mưa tới.',
        slots: 0,
        resolve: (ctx) => {
          const st = baseShelter(ctx.s);
          ctx.say('Bạn đánh dấu chỗ hỏng, định bụng sẽ quay lại sửa.');
          if (st) con(ctx, 'spawn_object', { kind: 'weak_point', region: st.region, structure: st.uid });
        },
      },
    ],
    journal: 'Phát hiện điểm yếu trong khung lều trước khi nó kịp sập.',
  },
  {
    id: 'sudden_exhaustion',
    title: 'Kiệt sức đột ngột',
    icon: '🥵',
    category: 'health',
    risk: 2,
    trigger: 'after_action',
    onAction: HEAVY_ACTIONS,
    cooldownDays: 2,
    eligible: (s) => s.vitals.energy < 30 && heavyToday(s) >= 3 && !hasCondition(s, 'fatigued'),
    weight: () => 3,
    cause: (s) => `Năng lượng chỉ còn ${Math.round(s.vitals.energy)} sau ${heavyToday(s)} việc nặng liên tiếp hôm nay`,
    text: () =>
      'Đầu gối bạn bỗng run lên, mồ hôi lạnh túa ra, mắt hoa đi. Cơ thể đang đòi nghỉ — ngay bây giờ.',
    choices: () => [
      {
        id: 'rest',
        label: 'Ngồi nghỉ một lúc',
        icon: '😮‍💨',
        desc: 'Tìm bóng râm, uống ngụm nước, để cơ thể hồi lại.',
        slots: 1,
        resolve: (ctx) => {
          ctx.say('Bạn nằm dài dưới bóng cây cho tới khi tim đập chậm lại.');
          con(ctx, 'vital_change', { vital: 'energy', amount: 15, cause: 'Nghỉ lấy sức' });
        },
      },
      {
        id: 'push',
        label: 'Cắn răng làm tiếp',
        icon: '💢',
        desc: 'Không tốn thời gian, nhưng cơ thể sẽ trả giá: kiệt sức một thời gian, mọi việc dùng sức kém đi.',
        slots: 0,
        resolve: (ctx) => {
          ctx.say('Bạn nghiến răng đứng dậy. Tay chân nặng như đeo chì.');
          ctx.addCondition('fatigued', 1, 6);
        },
      },
    ],
  },
];
