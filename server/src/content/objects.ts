// Persistent world objects (GDD Diversity-01 §2.3): things that appear somewhere
// on the island and stay there until the player deals with them or they expire —
// a crate washed up after a storm, an old cache hidden in a tree hollow…
// Each object offers its own actions (shown on the location's action board).
import { atLeastPartial, isSuccess } from '../engine/common.js';
import { con } from '../engine/consequence.js';
import { FIRE, lightFire } from './fire.js';
import { type Ctx, countBoth, hasTag } from '../engine/ctx.js';
import type { CheckSpec, GameState, Req, Tier, WorldObject } from '../engine/types.js';

export interface ObjectActionDef {
  id: string;
  label: string;
  icon: string;
  desc: string;
  hint?: string;
  energy: number;
  slots?: number;
  reqs?: (s: GameState) => Req[];
  check?: (s: GameState) => CheckSpec;
  resolve: (ctx: Ctx, tier: Tier, obj: WorldObject) => void;
}

export interface ObjectDef {
  id: string;
  name: string;
  icon: string;
  desc: string;
  /** default lifetime; undefined = stays until handled */
  lifetimeDays?: number;
  expireText?: string;
  actions: ObjectActionDef[];
}

const CRATE_LOOT: [string, number][] = [
  ['canned', 3],
  ['rope', 3],
  ['canvas', 3],
  ['scrap', 2],
  ['lamp_oil', 1],
  ['bandage', 2],
  ['glass_bottle', 1],
  ['first_aid', 0.5],
];

function crateLoot(ctx: Ctx, n: number) {
  for (let i = 0; i < n; i++) {
    const id = ctx.rng.weighted(CRATE_LOOT) ?? 'scrap';
    con(ctx, 'gain_item', { item: id, qty: id === 'canned' ? ctx.rng.int(1, 2) : 1 });
  }
}

const defs: ObjectDef[] = [
  {
    id: 'washed_crate',
    name: 'Thùng hàng trôi dạt',
    icon: '📦',
    desc: 'Một thùng gỗ đóng đinh kín bị sóng đánh dạt vào bờ. Thủy triều có thể cuốn nó đi bất cứ lúc nào.',
    lifetimeDays: 3,
    expireText: 'Thủy triều đã cuốn thùng hàng trôi dạt ra khơi.',
    actions: [
      {
        id: 'pry',
        label: 'Cạy nắp thùng',
        icon: '🔧',
        desc: 'Dùng dao lách vào khe nắp và cạy từ từ — lấy được đồ nguyên vẹn.',
        hint: 'Lấy 2–3 món, đồ không bị vỡ',
        energy: 5,
        reqs: (s) => [{ label: 'Cần dao để cạy', met: hasTag(s, 'knife') }],
        check: () => ({ label: 'Cạy nắp thùng', attr: 'AGI', skill: 'crafting', dc: 11, crit: 'safe', outdoor: true }),
        resolve: (ctx, tier, obj) => {
          ctx.useTool('knife', 1);
          if (!atLeastPartial(tier)) {
            ctx.say('Đinh gỉ bám chặt, nắp thùng không nhúc nhích. Có thể thử lại sau.');
            return;
          }
          ctx.say(isSuccess(tier) ? 'Nắp thùng bật ra gọn gàng. Bên trong vẫn khô ráo!' : 'Bạn cạy được một góc, lôi ra vài thứ trước khi nắp kẹt lại.');
          crateLoot(ctx, tier === 'crit_success' ? 3 : tier === 'success' ? 2 : 1);
          if (tier !== 'partial') con(ctx, 'remove_object', { uid: obj.uid });
        },
      },
      {
        id: 'smash',
        label: 'Đập vỡ thùng',
        icon: '🪨',
        desc: 'Lấy đá đập vỡ thùng. Nhanh, không cần dụng cụ — nhưng đồ bên trong có thể hỏng và có thể bị dằm đâm.',
        hint: 'Lấy 1–2 món, thu thêm gỗ',
        energy: 8,
        check: () => ({ label: 'Đập vỡ thùng', attr: 'STR', dc: 9, outdoor: true }),
        resolve: (ctx, tier, obj) => {
          if (!atLeastPartial(tier)) {
            ctx.say('Thùng gỗ dày hơn bạn tưởng.');
            if (tier === 'crit_failure') {
              ctx.say('Một mảnh gỗ văng ra cứa vào tay bạn.');
              con(ctx, 'injury', { sev: 1 });
            }
            return;
          }
          ctx.say('Ván thùng vỡ toác. Một vài thứ bên trong đã bị dập nát.');
          crateLoot(ctx, tier === 'crit_success' ? 2 : 1);
          con(ctx, 'gain_item', { item: 'wood', qty: 2 });
          con(ctx, 'remove_object', { uid: obj.uid });
        },
      },
    ],
  },
  {
    id: 'old_cache',
    name: 'Gói đồ trong hốc cây',
    icon: '🎒',
    desc: 'Một gói vải dầu được nhét kỹ trong hốc cây — ai đó đã cất giấu nó từ lâu. Có thể có bẫy hoặc côn trùng làm tổ bên trong.',
    actions: [
      {
        id: 'open',
        label: 'Mở gói đồ cẩn thận',
        icon: '🎒',
        desc: 'Gỡ từng lớp vải dầu, kiểm tra xem có gì nguy hiểm bên trong.',
        hint: 'Có thể chứa la bàn, hải đồ, pháo sáng hoặc ghi chép',
        energy: 3,
        check: () => ({ label: 'Mở gói đồ', attr: 'PER', skill: 'survival', dc: 10, outdoor: true }),
        resolve: (ctx, tier, obj) => {
          const s = ctx.s;
          if (tier === 'crit_failure' || tier === 'failure') {
            ctx.say('Một tổ kiến lửa tràn ra từ lớp vải! Bạn bị đốt nhiều chỗ trước khi kịp phủi đi.');
            con(ctx, 'vital_change', { vital: 'health', amount: tier === 'crit_failure' ? -8 : -4, cause: 'Kiến lửa đốt' });
            if (tier === 'failure') {
              ctx.say('Khi đám kiến tản đi, bạn vẫn lôi được gói đồ ra.');
            } else return;
          }
          const loot = ['compass', 'chart', 'flare', 'signal_mirror'].filter((id) => !s.inventory.some((x) => x.id === id));
          const first = loot.length ? ctx.rng.pick(loot) : 'canned';
          con(ctx, 'gain_item', { item: first });
          if (isSuccess(tier)) con(ctx, 'gain_item', { item: 'lamp_oil' });
          if (tier === 'crit_success' || ctx.rng.chance(0.5)) {
            ctx.say('Kẹp giữa gói đồ là vài trang ghi chép về hải lưu quanh đảo.');
            con(ctx, 'currents_knowledge', { amount: 1 });
          }
          ctx.journal('Mở gói đồ ai đó giấu trong hốc cây từ nhiều năm trước.', 'discovery');
          con(ctx, 'remove_object', { uid: obj.uid });
        },
      },
    ],
  },
  // ---- left behind by Event Batch 02
  {
    id: 'sealed_locker',
    name: 'Tủ sắt khóa kín',
    icon: '🗄️',
    desc: 'Tủ sắt nhỏ lôi ra từ xác tàu, khóa kín, gỉ sét. Bên trong có đồ — phải cạy mới mở được.',
    actions: [
      {
        id: 'pry',
        label: 'Cạy tủ sắt',
        icon: '🔧',
        desc: 'Dùng lưỡi dao hoặc rìu nạy bản lề gỉ. Mạnh tay quá có thể gãy dụng cụ.',
        hint: 'Có thể là pháo sáng, hộp sơ cứu, dầu đèn hoặc la bàn',
        energy: 6,
        reqs: (s) => [{ label: 'Có dao hoặc rìu để cạy', met: hasTag(s, 'knife') || hasTag(s, 'axe') }],
        check: () => ({ label: 'Cạy bản lề', attr: 'STR', skill: 'crafting', dc: 13 }),
        resolve: (ctx, tier, obj) => {
          if (!atLeastPartial(tier)) {
            ctx.say('Bản lề gỉ không chịu nhúc nhích.');
            if (tier === 'crit_failure') con(ctx, 'tool_wear', { tag: hasTag(ctx.s, 'knife') ? 'knife' : 'axe', wear: 8 });
            return;
          }
          const loot = ['flare', 'first_aid', 'lamp_oil', 'compass'].filter((id) => !ctx.s.inventory.some((x) => x.id === id));
          con(ctx, 'gain_item', { item: loot.length ? ctx.rng.pick(loot) : 'canned' });
          if (isSuccess(tier)) con(ctx, 'gain_item', { item: ctx.rng.pick(['canned', 'bandage', 'rope']) });
          ctx.say('Cánh tủ bật ra với một tiếng rít. Đồ bên trong vẫn khô ráo nhờ lớp gioăng cao su.');
          ctx.journal('Cạy được tủ sắt lôi ra từ xác tàu.', 'discovery');
          con(ctx, 'remove_object', { uid: obj.uid });
        },
      },
    ],
  },
  // ---- left behind by Event Batch 01
  {
    id: 'struck_tree',
    name: 'Cây bị sét đánh',
    icon: '🌳',
    desc: 'Thân cây lớn bị sét chẻ đôi, đổ rạp, lõi gỗ vẫn còn âm ỉ than hồng. Gỗ khô sẵn, nhựa chảy ra từ vết nứt.',
    lifetimeDays: 5,
    expireText: 'Thân cây bị sét đánh đã mục rữa dưới mưa.',
    actions: [
      {
        id: 'chop',
        label: 'Xẻ thân cây đổ',
        icon: '🪓',
        desc: 'Chặt lấy gỗ và nhựa. Than hồng trong lõi có thể nhóm lại lửa trại gần đó.',
        hint: '3–6 gỗ, thêm nhựa cây',
        energy: 10,
        check: () => ({ label: 'Xẻ cây', attr: 'STR', skill: 'survival', dc: 9, outdoor: true, crit: 'safe' }),
        resolve: (ctx, tier, obj) => {
          const wood: Record<string, number> = { crit_success: 6, success: 5, partial: 3, failure: 2, crit_failure: 2 };
          con(ctx, 'gain_item', { item: 'wood', qty: wood[tier] });
          if (isSuccess(tier)) con(ctx, 'gain_item', { item: 'resin', qty: tier === 'crit_success' ? 2 : 1 });
          const fire = ctx.s.structures.find((x) => x.id === 'campfire' && x.region === obj.region && !x.lit);
          if (fire) {
            lightFire(fire, FIRE.relightFuel, ctx.now);
            ctx.change('good', '🔥 Than hồng trong lõi cây nhóm lại lửa trại');
          }
          ctx.say('Bạn xẻ thân cây cháy sém thành từng khúc. Gỗ khô, cháy rất đượm.');
          con(ctx, 'remove_object', { uid: obj.uid });
        },
      },
    ],
  },
  {
    id: 'old_camp',
    name: 'Khu trại bỏ hoang',
    icon: '🏚️',
    desc: 'Trại cũ của một người sống sót trước bạn: tấm bạt mục, vòng đá bếp, một cái hòm gỗ và cuốn sổ ẩm mốc.',
    actions: [
      {
        id: 'search',
        label: 'Lục soát khu trại',
        icon: '🔍',
        desc: 'Bới tìm đồ dùng còn sót lại dưới tấm bạt và trong hòm gỗ. Coi chừng đinh gỉ.',
        hint: 'Lon thiếc, dây, vải bạt, mảnh kim loại…',
        energy: 6,
        reqs: (s) => [{ label: 'Khu trại chưa được lục soát', met: !s.flags.oldCampSearched }],
        check: () => ({ label: 'Lục soát', attr: 'PER', skill: 'survival', dc: 11, outdoor: true }),
        resolve: (ctx, tier, obj) => {
          const n: Record<string, number> = { crit_success: 3, success: 2, partial: 1, failure: 0, crit_failure: 0 };
          const pool = ['tin_can', 'rope', 'canvas', 'scrap', 'bandage'];
          for (let i = 0; i < n[tier]; i++) con(ctx, 'gain_item', { item: ctx.rng.pick(pool) });
          if (n[tier]) ctx.say('Dưới lớp bạt mục, vài món đồ vẫn còn dùng được.');
          else {
            ctx.say('Bạn bới tung cả khu trại mà chỉ thấy đồ mục nát — và một chiếc đinh gỉ đâm vào tay.');
            con(ctx, 'vital_change', { vital: 'health', amount: tier === 'crit_failure' ? -6 : -3, cause: 'Đinh gỉ' });
            if (tier === 'crit_failure') con(ctx, 'delayed_infection', {});
          }
          ctx.flag('oldCampSearched');
          if (ctx.s.flags.oldCampRead) con(ctx, 'remove_object', { uid: obj.uid });
        },
      },
      {
        id: 'read',
        label: 'Đọc cuốn sổ ẩm mốc',
        icon: '📔',
        desc: 'Những trang giấy dính vào nhau, nét mực nhòe. Người viết đã ghi lại cách họ định rời đảo.',
        hint: 'Có thể là bản vẽ bè hoặc ghi chép về hải lưu',
        energy: 2,
        reqs: (s) => [{ label: 'Cuốn sổ chưa được đọc hết', met: !s.flags.oldCampRead }],
        check: () => ({ label: 'Giải mã ghi chép', attr: 'INT', skill: 'navigation', dc: 10, crit: 'safe' }),
        resolve: (ctx, tier, obj) => {
          const s = ctx.s;
          const hadDesign = !!s.flags.raft_design;
          if (tier === 'failure') {
            ctx.say('Các trang giấy dính chặt vào nhau. Phải tách thật chậm — lần sau sẽ đọc được thêm.');
            return;
          }
          if (tier === 'partial') {
            ctx.say('Bạn chỉ đọc được vài trang: người viết đã đợi tàu suốt nhiều tháng, ghi chép về gió mùa và những con tàu đi qua.');
            con(ctx, 'gain_xp', { skill: 'navigation', amount: 6 });
          } else {
            ctx.say('Cuốn sổ chứa bản vẽ chiếc bè họ định đóng, kèm những ghi chép tỉ mỉ về dòng chảy quanh đảo.');
            if (!hadDesign) con(ctx, 'learn_knowledge', { flag: 'raft_design', label: 'Bản vẽ bè của người đi trước' });
            if (hadDesign || tier === 'crit_success') con(ctx, 'currents_knowledge', { amount: 1 });
          }
          ctx.journal('Đọc cuốn sổ của người sống sót trước đây trong khu trại bỏ hoang.', 'discovery');
          ctx.flag('oldCampRead');
          if (s.flags.oldCampSearched) con(ctx, 'remove_object', { uid: obj.uid });
        },
      },
    ],
  },
  {
    id: 'flint_seam',
    name: 'Vỉa đá lửa',
    icon: '🔸',
    desc: 'Vỉa đá lửa lộ ra sau một lần sạt đất. Khai thác được vài lần trước khi cạn, đá vụn phía trên có thể sạt tiếp.',
    actions: [
      {
        id: 'mine',
        label: 'Khai thác vỉa đá lửa',
        icon: '⛏️',
        desc: 'Cạy những khối đá lửa ra khỏi vách. Mạnh tay quá thì đá vụn sẽ đổ xuống.',
        hint: '1–3 đá lửa, thêm đá',
        energy: 12,
        check: () => ({ label: 'Khai thác đá', attr: 'STR', skill: 'survival', dc: 12, outdoor: true }),
        resolve: (ctx, tier, obj) => {
          const flint: Record<string, number> = { crit_success: 3, success: 2, partial: 1, failure: 0, crit_failure: 0 };
          if (flint[tier]) con(ctx, 'gain_item', { item: 'flint', qty: flint[tier] });
          if (isSuccess(tier)) con(ctx, 'gain_item', { item: 'stone', qty: tier === 'crit_success' ? 2 : 1 });
          if (tier === 'partial') {
            ctx.say('Bạn cạy được một khối đá lửa, nhưng đá vụn lăn xuống trúng vai.');
            con(ctx, 'vital_change', { vital: 'health', amount: -4, cause: 'Đá vụn rơi' });
          } else if (tier === 'failure' || tier === 'crit_failure') {
            ctx.say('Vách đá sạt xuống ngay khi bạn vừa nạy. Bạn lăn sang một bên, nhưng không kịp hoàn toàn.');
            con(ctx, 'injury', { sev: tier === 'crit_failure' ? 2 : 1 });
            if (tier === 'crit_failure') con(ctx, 'shaken', { slots: 3 });
          } else ctx.say('Những khối đá lửa đen bóng tách ra gọn gàng.');
          const left = Number(obj.data?.left ?? 3) - (flint[tier] ? 1 : 0);
          obj.data = { ...obj.data, left };
          if (left <= 0) {
            ctx.say('Vỉa đá đã cạn.');
            con(ctx, 'remove_object', { uid: obj.uid });
          }
        },
      },
    ],
  },
  {
    id: 'weak_point',
    name: 'Điểm yếu ở khung lều',
    icon: '🪵',
    desc: 'Chân cột mục và góc mái buộc lỏng. Gió lớn hoặc mưa to sẽ giật bung mảng mái nếu chưa sửa.',
    actions: [
      {
        id: 'fix',
        label: 'Sửa điểm yếu',
        icon: '🔧',
        desc: 'Thay chân cột, buộc lại góc mái (tốn 1 Gỗ và 1 Sợi).',
        hint: 'Tránh hư hại thêm khi gió mưa tới',
        energy: 6,
        reqs: (s) => [{ label: 'Có 1 Gỗ và 1 Sợi', met: countBoth(s, 'wood') >= 1 && countBoth(s, 'fiber') >= 1 }],
        check: () => ({ label: 'Gia cố khung lều', attr: 'INT', skill: 'crafting', dc: 9, crit: 'safe' }),
        resolve: (ctx, tier, obj) => {
          ctx.removeItem('wood', 1, 'both');
          ctx.removeItem('fiber', 1, 'both');
          if (!atLeastPartial(tier)) {
            ctx.say('Mối buộc vẫn lỏng. Phải thử lại.');
            return;
          }
          const st = ctx.s.structures.find((x) => x.uid === Number(obj.data?.structure));
          if (st) st.integrity = Math.min(100, st.integrity + (isSuccess(tier) ? 10 : 5));
          ctx.say('Cột mới đứng vững, góc mái được buộc chặt.');
          con(ctx, 'remove_object', { uid: obj.uid });
        },
      },
    ],
  },
];

export const OBJECT_DEFS: Record<string, ObjectDef> = Object.fromEntries(defs.map((d) => [d.id, d]));
export const OBJECT_LIST = defs;

export function objectsAt(s: GameState, region = s.location): WorldObject[] {
  return (s.objects ?? []).filter((o) => o.region === region);
}
