// Controlled randomness (GDD Diversity-01 §7).
// - Foreshadowing: big threats (camp raid, landslide, cave collapse) never come out of
//   nowhere — an omen event appears first and schedules the threat, leaving the player
//   a slot or two to prepare (secure storage, travel early, shore up the cave…).
// - Recovery: after a run of hardship the Director eases off and offers a way back.
import { con } from '../engine/consequence.js';
import { hasStructure } from '../engine/ctx.js';
import type { GameState } from '../engine/types.js';
import type { EventDef } from './events.js';
import { ITEMS } from './items.js';
import { locationAccessible } from './locationStates.js';
import { actionChoice } from './cardActions.js';

/** the way down off the cracked slope (the real risk is being cut off up there) */
function descentKey(s: GameState): string {
  const open = (id: string) => s.routes.some((r) => r.id === id && r.known && r.status === 'open');
  return open('river-mountain') ? 'travel:river' : 'travel:jungle';
}

const wet = (s: GameState) => ['rain', 'storm', 'drizzle'].includes(s.world.weather);
const mountainRouteOpen = (s: GameState) =>
  s.routes.some((r) => r.known && r.status === 'open' && (r.id === 'river-mountain' || r.id === 'jungle-mountain'));

export const CONTROL_EVENTS: EventDef[] = [
  // ======================= OMENS (foreshadowing)
  {
    id: 'boar_signs',
    title: 'Dấu vết quanh kho',
    icon: '🐾',
    category: 'base',
    risk: 1,
    trigger: 'slot_start',
    cooldownDays: 3,
    eligible: (s) =>
      !!s.baseRegion &&
      s.location === s.baseRegion &&
      s.slot >= 1 &&
      !s.flags.boarFriend &&
      !hasStructure(s, 'fence', s.baseRegion) &&
      Number(s.flags.campGuarded ?? 0) < s.day &&
      s.storage.some((x) => ITEMS[x.id]?.kind === 'food'),
    weight: (s) => (s.baseRegion && hasStructure(s, 'storage_rack', s.baseRegion) ? 1.5 : 4),
    card: 'full', // heads a chain: the raid comes tonight
    text: () =>
      'Quanh kho thức ăn, đất bị ủi tung lên thành từng vệt, dấu chân lợn rừng còn mới. Chúng đã đánh hơi thấy mùi đồ ăn — nhiều khả năng đêm nay sẽ quay lại.',
    passive: (ctx) => {
      con(ctx, 'schedule_event', { event: 'boar_raid', slots: 1, window: 6 });
    },
    choices: (s) => [
      actionChoice(s, 'secure_storage', { id: 'secure', label: 'Chằng buộc kho', icon: '🪢', whyNot: 'Chỉ làm được ở căn cứ khi kho có thức ăn' }),
      {
        id: 'watch',
        label: 'Đốt đuốc canh trại đêm nay',
        icon: '🔥',
        desc: 'Không mất thời gian bây giờ — nhưng tối nay bạn phải có mặt ở trại. Có người canh và ánh đuốc, lợn rừng sẽ không lấy được gì.',
        slots: 0,
        materials: [{ id: 'wood', qty: 1 }],
        resolve: (ctx) => {
          ctx.flag('campWatch', ctx.s.day);
          ctx.say('Bạn bó sẵn một bó đuốc, định bụng tối nay sẽ thức canh kho.');
          ctx.change('info', '🔥 Tối nay hãy ở lại trại để canh kho');
        },
      },
      {
        id: 'ignore',
        label: 'Mặc kệ',
        icon: '↩️',
        desc: 'Lợn rừng sẽ lấy đi một phần thức ăn — nhiều hơn nếu bạn vắng mặt.',
        slots: 0,
        resolve: (ctx) => ctx.say('Bạn quyết định mặc kệ, hy vọng chúng không quay lại.'),
      },
    ],
    journal: 'Thấy dấu vết lợn rừng lục lọi quanh kho thức ăn.',
  },
  {
    id: 'ground_cracks',
    title: 'Đất nứt trên sườn dốc',
    icon: '〰️',
    category: 'ecology',
    risk: 1,
    trigger: 'slot_start',
    cooldownDays: 5,
    eligible: (s) => wet(s) && ['jungle', 'river', 'mountain'].includes(s.location) && mountainRouteOpen(s),
    weight: () => 2,
    card: 'full', // heads a chain: the slope may slide within a day or two
    text: () =>
      'Mưa ngấm làm đất trên sườn dốc nứt thành từng vệt dài, đá vụn lả tả lăn xuống. Nếu mưa còn kéo dài, đường lên núi có thể bị sạt.',
    passive: (ctx) => {
      con(ctx, 'schedule_event', { event: 'landslide', slots: ctx.rng.int(2, 5), window: 8 });
      if (ctx.s.location !== 'mountain') return 'Nếu có việc phải lên núi, hãy đi sớm.';
    },
    // a decision only for someone up on the mountain, who could be cut off; below, it is a notice
    choices: (s) =>
      s.location !== 'mountain'
        ? []
        : [
            actionChoice(s, descentKey(s), {
              id: 'cross',
              label: 'Xuống núi ngay trước khi sạt',
              icon: '🥾',
              keepLabel: true,
              whyNot: 'Không có đường xuống núi đang thông',
            }),
            {
              id: 'stay',
              label: 'Ở lại trên núi',
              icon: '🏕️',
              desc: 'Nếu đường sạt, bạn sẽ phải dọn đường hoặc tìm lối khác để xuống.',
              slots: 0,
              resolve: (ctx) => ctx.say('Bạn quyết định ở lại trên núi thêm một thời gian.'),
            },
          ],
  },
  {
    id: 'rockfall_signs',
    title: 'Vách hang rạn nứt',
    icon: '🕳️',
    category: 'ecology',
    risk: 1,
    trigger: 'slot_start',
    cooldownDays: 6,
    eligible: (s) =>
      s.location === 'mountain' &&
      s.regions.mountain.found.includes('cave') &&
      locationAccessible(s, 'cave') &&
      !s.flags.caveShored &&
      s.world.lastRainDay >= s.day - 1,
    weight: () => 2.5,
    card: 'full', // heads a chain: the entrance collapses within a day or two
    text: () =>
      'Từ vòm cửa hang, đất ướt và đá vụn rơi lộp độp. Những vết nứt mới chạy dọc vách đá phía trên lối vào.',
    passive: (ctx) => {
      ctx.flag('caveOmenUntil', ctx.now + 8);
      con(ctx, 'schedule_event', { event: 'cave_collapse', slots: ctx.rng.int(4, 7), window: 8 });
    },
    choices: (s) => [
      actionChoice(s, 'shore_up_cave', { id: 'shore', label: 'Chống đỡ cửa hang', icon: '🪵', whyNot: 'Cần đứng ở Núi đá, gần cửa hang' }),
      {
        id: 'leave',
        label: 'Để mặc',
        icon: '↩️',
        desc: 'Cửa hang có thể sập trong một hai ngày tới — khi đó phải dọn đá mới vào lại được.',
        slots: 0,
        resolve: (ctx) => ctx.say('Bạn lùi ra xa cửa hang. Sập thì đành chịu.'),
      },
    ],
    journal: 'Vách đá trên cửa hang bắt đầu rạn nứt sau mưa.',
  },

  // ======================= RECOVERY OPPORTUNITIES
  {
    id: 'second_wind',
    title: 'Chưa phải lúc bỏ cuộc',
    icon: '🌄',
    category: 'psychology',
    risk: 1,
    trigger: 'day_start',
    cooldownDays: 4,
    weight: (s) => ((s.world.misfortune ?? 0) >= 4 ? 8 : 0),
    text: () =>
      'Sau những ngày tồi tệ, sáng nay bạn tỉnh dậy với một sự bình thản lạ lùng. Bạn nhìn lại những sai lầm vừa qua — và biết mình phải làm gì tiếp theo.',
    passive: (ctx) => {
      con(ctx, 'determined', { slots: 8 });
      con(ctx, 'vital_change', { vital: 'energy', amount: 12, cause: 'Lấy lại tinh thần' });
      con(ctx, 'gain_xp', { skill: 'survival', amount: 6 });
      ctx.s.world.misfortune = Math.max(0, (ctx.s.world.misfortune ?? 0) - 2);
    },
    journal: 'Vượt qua chuỗi ngày tồi tệ, lấy lại tinh thần.',
  },
];
