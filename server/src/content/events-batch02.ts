// Event Batch 02: variety where the pools were thin. Before this batch a beach player
// could only ever meet the bird's nest after gathering, and searching the wreck,
// travelling, resting, the mountain and the cape had almost nothing. Each event here
// does something different: a lasting bonus, a known risk to weigh, an object left on
// the map, a piece of escape knowledge — not just "+2 items" or "-5 health".
import { atLeastPartial, isSuccess } from '../engine/common.js';
import { con } from '../engine/consequence.js';
import { count, countBoth } from '../engine/ctx.js';
import type { GameState } from '../engine/types.js';
import type { EventChoice, EventDef } from './events.js';

const at = (...regions: string[]) => (s: GameState) => regions.includes(s.location);
const weather = (s: GameState, ...w: string[]) => w.includes(s.world.weather);
const leave = (label: string, text: string): EventChoice => ({ id: 'leave', label, icon: '↩️', slots: 0, resolve: (ctx) => ctx.say(text) });

export const BATCH02_EVENTS: EventDef[] = [
  // ======================= BEACH
  {
    id: 'jellyfish_bloom',
    title: 'Sứa dạt bờ',
    icon: '🪼',
    category: 'ecology',
    risk: 2,
    trigger: 'after_action',
    onAction: ['gather', 'forage', 'fish'],
    cooldownDays: 6,
    eligible: at('coast'),
    weight: () => 2,
    text: () =>
      'Sóng đêm qua đánh dạt cả một bãi sứa trong suốt lên bờ. Giữa đám sứa là rong biển và sò ốc cũng bị cuốn theo — nhưng xúc tu của chúng vẫn còn châm được.',
    choices: () => [
      {
        id: 'pick',
        label: 'Nhặt sò ốc lẫn trong đám sứa',
        icon: '🦪',
        desc: 'Kiếm thêm được đồ ăn, nhưng chạm phải xúc tu là bỏng rát cả buổi.',
        slots: 0,
        energy: 3,
        check: { label: 'Nhặt cẩn thận', attr: 'AGI', skill: 'survival', dc: 11, outdoor: true },
        resolve: (ctx, tier) => {
          if (atLeastPartial(tier)) {
            con(ctx, 'gain_item', { item: 'shellfish', qty: isSuccess(tier) ? 3 : 2 });
            con(ctx, 'gain_item', { item: 'kelp', qty: 1 });
            ctx.say('Bạn dùng que gạt từng con sứa sang bên, nhặt được kha khá sò ốc.');
          }
          if (!isSuccess(tier)) {
            ctx.say('Một sợi xúc tu quấn qua cổ tay. Chỗ bị châm đỏ tấy, nóng rát.');
            con(ctx, 'vital_change', { vital: 'health', amount: tier === 'crit_failure' ? -8 : -3, cause: 'Sứa châm' });
            if (tier !== 'partial') con(ctx, 'shaken', { slots: 2 });
          }
        },
      },
      leave('Tránh xa bãi sứa', 'Bạn đi vòng qua bãi sứa. Không đáng để bị châm.'),
    ],
  },
  {
    id: 'conch_shell',
    title: 'Vỏ ốc xà cừ',
    icon: '🐚',
    category: 'discovery',
    risk: 1,
    trigger: 'after_action',
    onAction: ['gather', 'forage', 'explore'],
    once: true,
    eligible: (s) => s.location === 'coast' && s.day >= 2,
    weight: () => 1.5,
    text: () =>
      'Nửa vùi trong cát là một vỏ ốc xà cừ to bằng hai bàn tay, mặt trong óng ánh. Thổi vào đầu nhọn của nó có thể phát ra tiếng vang rất xa.',
    choices: () => [
      {
        id: 'keep',
        label: 'Đục đầu ốc làm tù và',
        icon: '📯',
        desc: 'Vẫy gọi tàu, máy bay sẽ dễ được chú ý hơn (+3 khi vẫy gọi).',
        slots: 0,
        energy: 2,
        resolve: (ctx) => {
          ctx.flag('conchHorn');
          ctx.say('Bạn mài thủng đầu ốc bằng đá. Tiếng tù và trầm, vang tận ra ngoài khơi.');
          ctx.change('good', '📯 Có tù và ốc: vẫy gọi tàu/máy bay +3');
          ctx.journal('Làm được một chiếc tù và từ vỏ ốc xà cừ.', 'discovery');
        },
      },
      leave('Để lại trên bãi', 'Bạn đặt vỏ ốc xuống cát. Đẹp thật, nhưng chẳng để làm gì.'),
    ],
  },
  {
    id: 'low_tide_flats',
    title: 'Triều rút sâu',
    icon: '🌊',
    category: 'resources',
    risk: 1,
    trigger: 'slot_start',
    cooldownDays: 4,
    eligible: (s) => s.location === 'coast' && s.slot <= 2 && !weather(s, 'storm', 'rain', 'windy'),
    weight: () => 1.5,
    text: () =>
      'Thủy triều rút xa bất thường, để lộ cả một dải bãi cạn đầy vũng nước và hốc đá. Chỉ khoảng một buổi nữa là nước sẽ lên lại.',
    choices: () => [
      {
        id: 'comb',
        label: 'Ra bãi cạn nhặt hải sản',
        icon: '🦀',
        desc: 'Một buổi chắc chắn có ăn: sò ốc, cua và rong biển.',
        slots: 1,
        energy: 6,
        resolve: (ctx) => {
          con(ctx, 'gain_item', { item: 'shellfish', qty: ctx.rng.int(3, 5) });
          con(ctx, 'gain_item', { item: 'crab', qty: 1 });
          if (ctx.rng.chance(0.5)) con(ctx, 'gain_item', { item: 'kelp', qty: 2 });
          ctx.say('Bạn lội khắp bãi cạn cho tới khi nước bắt đầu lên.');
        },
      },
      leave('Để lần khác', 'Bạn còn việc khác phải làm. Thủy triều sẽ lại rút.'),
    ],
  },

  // ======================= THE WRECK
  {
    id: 'wreck_groan',
    title: 'Xác tàu rên rỉ',
    icon: '🚢',
    category: 'base',
    risk: 2,
    trigger: 'after_action',
    onAction: ['search_wreck'],
    cooldownDays: 4,
    eligible: at('coast'),
    weight: () => 2,
    cause: () => 'Sóng đang đánh mạnh vào thân tàu trong lúc bạn ở bên trong',
    text: () =>
      'Một tiếng kim loại rên rỉ chạy dọc thân tàu. Sàn dưới chân nghiêng thêm một chút, nước bắt đầu rỉ vào khoang. Trên giá ngay cạnh bạn vẫn còn mấy cuộn dây và tấm bạt.',
    choices: () => [
      {
        id: 'grab',
        label: 'Vơ lấy đồ rồi chạy',
        icon: '🏃',
        desc: 'Có thêm vật tư — nếu kịp ra trước khi khoang lật.',
        slots: 0,
        check: { label: 'Thoát ra kịp', attr: 'AGI', skill: 'survival', dc: 12 },
        resolve: (ctx, tier) => {
          if (atLeastPartial(tier)) {
            con(ctx, 'gain_item', { item: ctx.rng.pick(['rope', 'canvas']), qty: 1 });
            if (isSuccess(tier)) con(ctx, 'gain_item', { item: ctx.rng.pick(['scrap', 'rope', 'canvas']), qty: 1 });
            ctx.say('Bạn ôm đồ lao ra đúng lúc khoang tàu nghiêng hẳn sang một bên.');
          } else {
            ctx.say('Sàn tàu lật nghiêng, bạn trượt đập người vào vách thép.');
            if (tier === 'crit_failure') con(ctx, 'injury', { sev: 1 });
            else con(ctx, 'vital_change', { vital: 'health', amount: -5, cause: 'Va vào vách tàu' });
          }
        },
      },
      leave('Ra ngoài ngay', 'Bạn bỏ lại mọi thứ và thoát ra. Không món đồ nào đáng giá bằng một cái chân lành.'),
    ],
  },
  {
    id: 'sealed_locker',
    title: 'Tủ sắt khóa kín',
    icon: '🗄️',
    category: 'discovery',
    risk: 1,
    trigger: 'after_action',
    onAction: ['search_wreck'],
    once: true,
    eligible: (s) => s.location === 'coast' && s.day >= 2,
    weight: () => 1.5,
    text: () =>
      'Dưới một tấm ván sập, bạn lôi ra được một tủ sắt nhỏ, khóa kín, gỉ sét bám đầy. Lắc thử thấy bên trong có đồ. Tay không thì chịu — phải có dụng cụ để cạy.',
    passive: (ctx) => {
      con(ctx, 'spawn_object', { kind: 'sealed_locker', region: 'coast' });
      return 'Tủ sắt nằm lại ở Bãi biển — mang theo dao hoặc rìu để cạy (1 buổi).';
    },
  },

  // ======================= ON THE MOVE
  {
    id: 'fresh_tracks',
    title: 'Dấu chân thú còn mới',
    icon: '🐾',
    category: 'wildlife',
    risk: 1,
    trigger: 'after_action',
    onAction: ['travel', 'explore'],
    cooldownDays: 3,
    eligible: at('jungle', 'river'),
    weight: () => 2,
    text: () =>
      'Trên nền đất ẩm là một hàng dấu chân thú còn mới, dẫn về phía một lối mòn khuất sau bụi rậm. Nếu nhớ được đường này, lần săn tới sẽ dễ hơn nhiều.',
    choices: () => [
      {
        id: 'mark',
        label: 'Bẻ cành đánh dấu lối mòn',
        icon: '🌿',
        desc: 'Săn bắt dễ hơn trong khoảng 2 ngày.',
        slots: 0,
        energy: 2,
        resolve: (ctx) => {
          con(ctx, 'hunt_bonus', { slots: 8 });
          ctx.say('Bạn bẻ cong vài nhánh cây dọc lối mòn để lần sau tìm lại.');
        },
      },
      leave('Đi tiếp', 'Bạn ghi nhận rồi đi tiếp.'),
    ],
  },
  {
    id: 'fog_lost',
    title: 'Lạc trong sương mù',
    icon: '🌫️',
    category: 'weather',
    risk: 2,
    trigger: 'slot_start',
    cooldownDays: 3,
    eligible: (s) => weather(s, 'fog') && ['jungle', 'mountain', 'river'].includes(s.location),
    weight: () => 3,
    cause: () => 'Sương mù dày đặc, không nhìn rõ quá vài bước chân',
    text: () =>
      'Sương mù trùm kín mọi thứ. Những thân cây quen thuộc bỗng giống hệt nhau, và bạn nhận ra mình đã đi vòng quanh một tảng đá đến lần thứ hai.',
    choices: () => [
      {
        id: 'wait',
        label: 'Ngồi chờ sương tan',
        icon: '⏳',
        desc: 'An toàn, nhưng mất một buổi.',
        slots: 1,
        resolve: (ctx) => ctx.say('Bạn ngồi tựa gốc cây cho tới khi sương mỏng dần và đường đi hiện ra.'),
      },
      {
        id: 'push',
        label: 'Lần theo tiếng nước chảy',
        icon: '👂',
        desc: 'Không mất thời gian nếu đúng hướng — đi lạc thì kiệt sức.',
        slots: 0,
        check: { label: 'Định hướng trong sương', attr: 'PER', skill: 'navigation', dc: 12 },
        resolve: (ctx, tier) => {
          if (isSuccess(tier)) {
            ctx.say('Tiếng suối dẫn bạn ra đúng lối. Lần sau trời mù, bạn sẽ biết cách nghe nước mà tìm đường.');
            con(ctx, 'gain_xp', { skill: 'navigation', amount: 8 });
          } else if (tier === 'partial') {
            ctx.say('Bạn ra được lối cũ, nhưng mệt rã rời sau khi đi vòng mãi.');
            con(ctx, 'vital_change', { vital: 'energy', amount: -8, cause: 'Đi lạc' });
          } else {
            ctx.say('Bạn càng đi càng lạc. Khi sương tan, bạn kiệt sức và hoang mang.');
            con(ctx, 'vital_change', { vital: 'energy', amount: -15, cause: 'Đi lạc' });
            con(ctx, 'shaken', { slots: 3 });
          }
        },
      },
    ],
  },

  // ======================= AT CAMP
  {
    id: 'homesick',
    title: 'Nhớ nhà',
    icon: '🏠',
    category: 'psychology',
    risk: 1,
    trigger: 'after_action',
    onAction: ['rest'],
    cooldownDays: 7,
    eligible: (s) => s.day >= 4 && s.location === s.baseRegion,
    weight: () => 2,
    text: () =>
      'Nằm nghỉ dưới mái lều, bạn chợt nghĩ tới bữa cơm ở nhà, tới những người chắc đang ngóng tin. Cổ họng nghẹn lại.',
    choices: () => [
      {
        id: 'carve',
        label: 'Khắc tên người thân lên cột lều',
        icon: '🪵',
        desc: 'Biến nỗi nhớ thành lý do để sống sót (Quyết tâm một thời gian).',
        slots: 0,
        energy: 2,
        resolve: (ctx) => {
          con(ctx, 'determined', { slots: 6 });
          ctx.say('Từng nét khắc hiện lên trên thân gỗ. Bạn sẽ về — nhất định sẽ về.');
          ctx.journal('Khắc tên những người thân yêu lên cột lều.', 'event');
        },
      },
      leave('Gạt đi, làm việc tiếp', 'Bạn hít một hơi thật sâu. Giờ chưa phải lúc.'),
    ],
  },

  // ======================= MOUNTAIN & CAPE
  {
    id: 'eagle_drop',
    title: 'Đại bàng đánh rơi mồi',
    icon: '🦅',
    category: 'resources',
    risk: 1,
    trigger: 'slot_start',
    cooldownDays: 4,
    eligible: at('mountain', 'cape'),
    weight: () => 1.5,
    text: () =>
      'Một con đại bàng biển sà xuống, quắp con cá lớn bay ngang qua — rồi bị hai con quạ bổ nhào quấy phá. Con cá tuột khỏi móng vuốt, rơi bịch xuống ngay gần chỗ bạn.',
    passive: (ctx) => {
      con(ctx, 'gain_item', { item: 'fish_raw', qty: ctx.rng.int(1, 2) });
    },
  },
  {
    id: 'summit_gust',
    title: 'Gió giật trên vách núi',
    icon: '🌬️',
    category: 'weather',
    risk: 2,
    trigger: 'slot_start',
    cooldownDays: 3,
    eligible: (s) => s.location === 'mountain' && weather(s, 'windy', 'breezy', 'storm'),
    weight: () => 3,
    cause: () => 'Gió mạnh đang quật qua sườn núi trống trải',
    text: () => 'Một luồng gió giật quét qua sườn núi, mạnh đến mức bạn phải khuỵu gối. Phía trước là đoạn đường men vách đá hẹp.',
    choices: () => [
      {
        id: 'hold',
        label: 'Nép vào hốc đá chờ gió qua',
        icon: '🪨',
        desc: 'An toàn, nhưng mất một buổi.',
        slots: 1,
        resolve: (ctx) => ctx.say('Bạn nép mình trong hốc đá cho tới khi gió dịu.'),
      },
      {
        id: 'crouch',
        label: 'Cúi thấp người đi tiếp',
        icon: '🧗',
        desc: 'Không mất thời gian — trượt chân thì bị thương, rơi đồ.',
        slots: 0,
        check: { label: 'Giữ thăng bằng', attr: 'END', skill: 'survival', dc: 12, outdoor: true, tags: ['climb'] },
        resolve: (ctx, tier) => {
          if (atLeastPartial(tier)) ctx.say(tier === 'partial' ? 'Bạn qua được, tay chân run rẩy.' : 'Bạn bám vách đá, từng bước vượt qua đoạn gió giật.');
          else {
            ctx.say('Một cơn gió hất bạn ngã sấp xuống đá, vài món đồ văng xuống vực.');
            if (tier === 'crit_failure') con(ctx, 'injury', { sev: 1 });
            else con(ctx, 'vital_change', { vital: 'health', amount: -5, cause: 'Ngã trên vách đá' });
            con(ctx, 'lose_carried', { frac: tier === 'crit_failure' ? 0.2 : 0.1 });
          }
        },
      },
    ],
  },
  {
    id: 'gull_flock',
    title: 'Hải âu báo đàn cá',
    icon: '🕊️',
    category: 'wildlife',
    risk: 1,
    trigger: 'slot_start',
    cooldownDays: 4,
    eligible: (s) => (s.location === 'cape' || s.location === 'coast') && s.slot <= 2 && Number(s.flags.fishBonusDay ?? 0) !== s.day,
    weight: () => 1.2,
    text: () =>
      'Cả trăm con hải âu lượn vòng rồi lao xuống mặt nước cách bờ không xa. Dưới đó hẳn là một đàn cá lớn đang vào gần bờ.',
    passive: (ctx) => {
      con(ctx, 'fish_run', {});
      return 'Hôm nay đánh cá ở biển dễ hơn.';
    },
  },
  {
    id: 'seals_basking',
    title: 'Hải cẩu phơi nắng',
    icon: '🦭',
    category: 'wildlife',
    risk: 1,
    trigger: 'slot_start',
    once: true,
    eligible: (s) => s.location === 'cape' && !weather(s, 'storm', 'rain'),
    weight: () => 2,
    text: () =>
      'Trên bãi đá dưới chân mũi đất, một đàn hải cẩu nằm phơi nắng. Thỉnh thoảng một con trườn xuống nước và bơi theo một hướng rất nhất định — như đang men theo dòng chảy.',
    choices: () => [
      {
        id: 'watch',
        label: 'Ngồi quan sát chúng bơi',
        icon: '👀',
        desc: 'Có thể hiểu thêm về dòng hải lưu quanh đảo.',
        slots: 0,
        check: { label: 'Quan sát dòng chảy', attr: 'PER', skill: 'navigation', dc: 11, outdoor: true },
        resolve: (ctx, tier) => {
          if (isSuccess(tier)) {
            ctx.say('Đàn hải cẩu luôn bơi ra theo một luồng nước chảy xiết về phía bắc. Bạn ghi nhớ hướng đó.');
            con(ctx, 'currents_knowledge', { amount: 1 });
          } else ctx.say('Chúng bơi lung tung, bạn chẳng rút ra được điều gì.');
        },
      },
      leave('Để chúng yên', 'Bạn đứng nhìn một lúc rồi đi tiếp.'),
    ],
  },

  // ======================= RIVER & JUNGLE
  {
    id: 'otter_thief',
    title: 'Rái cá trộm cá',
    icon: '🦦',
    category: 'wildlife',
    risk: 1,
    trigger: 'after_action',
    onAction: ['fish', 'spear_fishing'],
    cooldownDays: 7,
    // only worth a chase when there's a catch to spare
    eligible: (s) => s.location === 'river' && count(s.inventory, 'fish_raw') >= 2,
    weight: () => 1,
    text: () => 'Bạn vừa quay lưng, một con rái cá đã ngậm con cá của bạn và lạch bạch chạy về phía bờ suối.',
    choices: () => [
      {
        id: 'chase',
        label: 'Đuổi theo',
        icon: '🏃',
        slots: 0,
        energy: 4,
        check: { label: 'Đuổi rái cá', attr: 'AGI', dc: 11, opposed: { label: 'Con rái cá', icon: '🦦', bonus: 1 } },
        resolve: (ctx, tier) => {
          if (isSuccess(tier)) ctx.say('Bạn chặn được nó ở mép nước. Nó nhả con cá ra rồi lặn mất.');
          else {
            ctx.say('Nó lặn xuống nước trong chớp mắt, mang theo bữa tối của bạn.');
            con(ctx, 'lose_item', { item: 'fish_raw', qty: 1 });
          }
        },
      },
      {
        id: 'let_go',
        label: 'Để nó lấy',
        icon: '↩️',
        slots: 0,
        resolve: (ctx) => {
          ctx.say('Bạn bật cười nhìn nó chạy. Coi như góp cho nó một con.');
          con(ctx, 'lose_item', { item: 'fish_raw', qty: 1 });
        },
      },
    ],
  },
  {
    id: 'river_pebbles',
    title: 'Đá lửa giữa bãi cuội',
    icon: '🪨',
    category: 'resources',
    risk: 1,
    trigger: 'after_action',
    onAction: ['collect_water', 'fish'],
    cooldownDays: 5,
    eligible: at('river'),
    weight: () => 1,
    text: () => 'Nước rút để lộ một bãi đá cuội tròn trịa. Giữa đám đá xám có vài viên đá lửa đen bóng — nhẹ, gọn, nhóm lửa dễ hơn hẳn.',
    // only the light, useful flint: an event must not fill the bag with plain stone
    passive: (ctx) => {
      con(ctx, 'gain_item', { item: 'flint', qty: ctx.rng.chance(0.4) ? 2 : 1 });
    },
  },
  {
    id: 'strange_fruit',
    title: 'Trái lạ đỏ rực',
    icon: '🍒',
    category: 'ecology',
    risk: 1,
    trigger: 'after_action',
    onAction: ['forage', 'explore'],
    once: true,
    eligible: (s) => s.location === 'jungle' && !s.flags.redFruitKnown,
    weight: () => 1.5,
    text: () =>
      'Trên một bụi cây thấp trĩu những chùm trái đỏ rực, mọng nước. Chim chóc ăn chúng — nhưng chim ăn được không có nghĩa người ăn được.',
    choices: () => [
      {
        id: 'taste',
        label: 'Nếm thử một ít',
        icon: '👅',
        desc: 'Nếu ăn được, từ giờ bạn biết thêm một nguồn thức ăn trong rừng.',
        slots: 0,
        check: { label: 'Nhận biết trái ăn được', attr: 'INT', skill: 'survival', dc: 12 },
        resolve: (ctx, tier) => {
          if (isSuccess(tier)) {
            ctx.flag('redFruitKnown');
            con(ctx, 'gain_item', { item: 'fruit', qty: 3 });
            ctx.say('Vị chua ngọt, không có dấu hiệu gì lạ. Bạn hái thêm mấy chùm — và nhớ kỹ hình dạng bụi cây này.');
            ctx.change('good', '📘 Biết thêm một loại trái ăn được trong rừng');
            con(ctx, 'abundance_change', { region: 'jungle', kind: 'forage', delta: 10 });
          } else {
            ctx.say('Một lúc sau bụng bạn quặn lên. Loại trái này không dành cho người.');
            con(ctx, 'illness', { sev: 1 });
          }
        },
      },
      leave('Không mạo hiểm', 'Bạn bỏ qua bụi cây lạ.'),
    ],
  },
  {
    id: 'ant_bridge',
    title: 'Đàn kiến lửa',
    icon: '🐜',
    category: 'wildlife',
    risk: 2,
    trigger: 'after_action',
    onAction: ['gather', 'forage', 'hunt'],
    cooldownDays: 5,
    eligible: at('jungle'),
    weight: () => 1.5,
    cause: () => 'Bạn vừa giẫm trúng tổ kiến lửa ẩn dưới lớp lá mục',
    text: () => 'Lớp lá dưới chân bỗng sôi lên — cả một đàn kiến lửa tràn lên chân bạn. Mỗi vết cắn rát như kim châm.',
    passive: (ctx) => {
      const smoke = countBoth(ctx.s, 'torch') > 0;
      con(ctx, 'vital_change', { vital: 'health', amount: smoke ? -1 : -3, cause: 'Kiến lửa cắn' });
      return smoke ? 'Bạn quơ đuốc xua đàn kiến, chỉ bị cắn vài vết.' : 'Bạn giũ được đàn kiến, hai chân sưng đỏ. Một bó đuốc sẽ giúp xua chúng nhanh hơn.';
    },
  },
];
