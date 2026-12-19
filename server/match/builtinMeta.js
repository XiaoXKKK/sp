// Prep effects keyed by the buff on the equipped item.
import { getData } from '../data.js';
import { itemKey } from './gamedata.js';
import { msg, dn } from '../../shared/i18n.js';
import { chessIsDiy } from '../../shared/itemRules.js';

const int = (v, d = 0) => (Number.isFinite(v) ? Math.trunc(v) : d);

/** item record params of the concrete (normal/golden) item */
const paramsOf = (ctx, item) => {
  const rec = item ? ctx.gd.item(item.id) : null;
  return rec && rec.params && typeof rec.params === 'object' ? rec.params : {};
};

/**
 * The item gave nothing — the copies are all owned (the shared pool, research 06 §7) or no operator shares the bond — but
 * it is still destroyed ("装备时销毁"): say why instead of swallowing it (GitHub #401, the owner's OK of 2026-10-09).
 */
function toastNothing(ctx, ev, chessName = null) {
  const who = ctx.gd.item(ev.item?.id)?.name || '';
  ctx.toast(chessName ? msg('{who}：卡池中已没有{name}', { who: dn(who), name: dn(chessName) }) : msg('{who}：没有可获得的同盟约干员', { who: dn(who) }), 'warn');
}

/** random chess sharing at least one bond with `bonds`, tier ≤ maxTier */
function rollSameBond(ctx, bonds, maxTier, exclude = null) {
  const set = new Set(bonds);
  return ctx.rollChess({ maxTier, filter: (id) => { const c = ctx.gd.chess(id); return !!(c && Array.isArray(c.bonds) && c.bonds.some((b) => set.has(b))) && !(exclude && exclude.includes(id)); } });
}

/** 信标: the living teammate (not the caller) with the most members of `bonds` ("相应盟约人数最多"), ties at random; null without one. */
function mostBondMate(ctx, bonds, minCount = 0) {
  const mates = ctx.teammates();
  if (!mates.length) return null;
  let best = -1;
  let pick = [];
  for (const t of mates) {
    const score = bonds.reduce((s, b) => s + t.bondCount(b), 0);
    if (score > best) { best = score; pick = [t]; } else if (score === best) pick.push(t);
  }
  return best >= minCount ? ctx.rng.pick(pick) || null : null;
}

const ITEM_HANDLERS = {
  equip_destory_gain_random_coin: {
    onEquip(ctx, ev) {
      const p = paramsOf(ctx, ev.item);
      const lo = int(p.min, 1);
      const hi = Math.max(lo, int(p.max, lo));
      ctx.addFunds(lo + ctx.rng.int(hi - lo + 1), 'item');
    },
  },
  gain_coin_when_round_start: {
    onEquip(ctx, ev) {
      const n = int(paramsOf(ctx, ev.item).count, 1);
      const rec = ctx.gd.item(ev.item.id);
      ctx.addEffect({
        id: `doll:${ev.item.uid}`, key: 'effect:builtin_round_coin', name: rec ? rec.name : '精打细算玩偶', desc: rec ? rec.desc : '', // i18n-ignore: the item's data name
        iconKind: 'item', iconId: rec ? rec.iconId || rec.id : ev.item.id, battle: false, params: { count: n },
      });
    },
  },
  use_equip_upgrade_char: {
    onEquip(ctx, ev) {
      if (ctx.gd.isGolden(ev.target.id)) { ev.error = 'BAD_TARGET'; ev.detail = 'already elite'; return; }
      ctx.promote(ev.target.uid);
    },
  },
  equip_round_start_upgrade_char: {
    onEquip(ctx, ev) {
      if (ctx.gd.isGolden(ev.target.id)) { ev.error = 'BAD_TARGET'; ev.detail = 'already elite'; return; }
      ev.keep = true; // stays equipped until the next round start
    },
    onRoundStart(ctx) {
      const { piece, holder } = ctx.source;
      if (!piece || !holder) return;
      ctx.destroyPiece(piece.uid);
      ctx.promote(holder.uid);
    },
  },
  // 拟态物质 grants the third copy or a random operator of the same tier.
  use_equip_reward_same_tier: {
    onEquip(ctx, ev) {
      const base = ctx.gd.baseIdOf(ev.target.id);
      const owned = [...ctx.board(), ...ctx.hand(), ...ctx.temp()].filter((p) => p && p.kind === 'chess' && !p.golden && ctx.gd.baseIdOf(p.id) === base).length;
      if (owned >= 2) {
        if (!ctx.grantChess(base, { requirePool: false, mimicUid: ev.target.uid })) toastNothing(ctx, ev, ctx.gd.chess(base)?.name || null);
        return;
      }
      const tier = ctx.gd.tierOf(ev.target.id);
      const id = ctx.rollChess({ tier, ignoreCounts: true, filter: (cid) => ctx.gd.tierOf(cid) === tier });
      if (!id || !ctx.grantChess(id, { requirePool: false })) toastNothing(ctx, ev);
    },
  },
  // 人事部文档: deploy cap becomes `count` (same sentence as equip_destory_deployment_cnt_change).
  equip_use_deploy: {
    onEquip(ctx, ev) { ctx.setDeployCapAtLeast(int(paramsOf(ctx, ev.item).count, 9)); },
  },
  // 寻呼模块: offer option_count operators of the carrier's FIRST bond, tier ≤ shop level; pick select_count.
  use_equip_spe_goods_first_bond: {
    onEquip(ctx, ev) {
      const p = paramsOf(ctx, ev.item);
      const n = Math.max(1, int(p.option_count, 3));
      const picks = Math.max(1, int(p.select_count, 1));
      const first = ctx.pieceBonds(ev.target.uid)[0];
      if (!first) { toastNothing(ctx, ev); return; }
      const ids = [];
      for (let k = 0; k < n; k++) { const id = rollSameBond(ctx, [first], ctx.shopLevel(), ids); if (id) ids.push(id); }
      if (ids.length) ctx.offerChess(ids, { source: 'item', picks: Math.min(picks, ids.length) });
      else toastNothing(ctx, ev);
    },
  },
  // 信标销毁携带者，再从同阶干员中选择，下一休整期赠送原干员。自编干员不能交给队友。
  equip_tier_recr_gift: {
    onEquip(ctx, ev) {
      const target = ctx.piece(ev.target.uid);
      if (!target) return;
      if (chessIsDiy(ctx.chessRecord(target.id))) { ev.error = 'BAD_TARGET'; ev.detail = 'diy'; return; }
      const tier = ctx.gd.tierOf(target.id);
      const p = paramsOf(ctx, ev.item);
      const n = Math.max(1, int(p.refresh_cnt, 2));
      const picks = Math.max(1, int(p.choice_cnt, 1));
      const bonds = ctx.pieceBonds(target.uid);
      const original = target.id;
      ctx.destroyPiece(target.uid);
      const ids = [];
      for (let k = 0; k < n; k++) {
        let id = null;
        for (let t = tier; t >= 1 && !id; t--) id = ctx.rollChess({ tier: t, filter: (x) => !ids.includes(x) });
        if (id) ids.push(id);
      }
      if (ids.length) ctx.offerChess(ids, { source: 'item', tier, picks: Math.min(picks, ids.length) });
      const to = mostBondMate(ctx, bonds);
      if (to) ctx.addEffect({ id: `gift:${ev.item.uid}`, key: 'effect:builtin_gift', hidden: true, battle: false, params: { toPlayerId: to.playerId, chessId: original, bonds } });
    },
  },
  // 见钱眼开玩偶 (规程 key): +count funds next round.
  use_equip_next_gold: {
    onEquip(ctx, ev) { ctx.addPendingFunds(int(paramsOf(ctx, ev.item).count, 2)); },
  },
  equip_destory_first_bond_char: {
    onEquip(ctx, ev) {
      const n = Math.max(1, int(paramsOf(ctx, ev.item).count, 1));
      const first = ctx.pieceBonds(ev.target.uid)[0];
      const own = ctx.gd.chess(ev.target.id)?.charId ?? null;
      let got = 0;
      if (first) {
        const opts = { bond: first, maxTier: ctx.shopLevel(), tierExemptChess: [ctx.gd.baseIdOf(ev.target.id)] };
        for (let k = 0; k < n; k++) {
          const id = (own && ctx.rollChess({ ...opts, filter: (cid) => ctx.gd.chess(cid)?.charId !== own })) || ctx.rollChess(opts);
          if (id && ctx.grantChess(id)) got++;
        }
      }
      if (!got) toastNothing(ctx, ev);
    },
  },
  // 紧急调度券。实际获得干员后才清空商店格子。
  use_equip_take_shop: {
    onEquip(ctx, ev) {
      const n = Math.max(1, int(paramsOf(ctx, ev.item).count, 1));
      const tried = new Set();
      for (let k = 0; k < n; k++) {
        const slots = ctx.shopSlots();
        const idx = slots.map((s, i) => (s && s.kind === 'chess' && !s.sold && !tried.has(i) ? i : -1)).filter((i) => i >= 0);
        if (!idx.length) break;
        const i = ctx.rng.pick(idx);
        const got = ctx.grantChess(slots[i].id);
        if (got) ctx.setShopSlot(i, null);
        else { tried.add(i); k--; }
      }
    },
  },
  // 随身身份牌 (规程 key): +layer on the carrier's bonds, active or not.
  use_equip_bond_layer: {
    onEquip(ctx, ev) {
      const n = int(paramsOf(ctx, ev.item).layer, 3);
      for (const b of ctx.pieceBonds(ev.target.uid)) ctx.addLayers(b, n, { requireActive: false, reason: 'item' });
    },
  },
  // 卫戍推荐信: stays equipped. At prep end, +count layers of the carrier's bonds that are already active.
  prep_end_act_bond: {
    onPrepEnd(ctx) {
      const { piece, holder } = ctx.source;
      if (!piece || !holder) return;
      const n = Math.max(1, int(paramsOf(ctx, piece).count, 1));
      for (const b of ctx.pieceBonds(holder.uid)) ctx.addLayers(b, n, { requireActive: true, reason: 'item' });
    },
  },
  // 定期存折: destroy on equip and pay value plus what it grew while held (passbook_hold, +delta×n per round start).
  // [ASSUMED] growth is counted at each round start while the item sits in the hand or the temp row, and equipping
  // pays value + that total. Selling pays nothing. `n` scales the per-round step (the shipped blackboard has n = 1).
  equip_destory_gain_coin: {
    onEquip(ctx, ev) {
      const p = paramsOf(ctx, ev.item);
      const grown = ctx.counter(`passbook:${ev.item.uid}`);
      const pay = int(p.value, 0) + (Number.isFinite(grown) ? grown : 0);
      if (pay > 0) ctx.addFunds(pay, 'item');
    },
  },
  // 一次性促销券: offer option_count shop equipment of tier ≤ shop level; the player takes select_count of them.
  use_equip_spe_goods_equip: {
    onEquip(ctx, ev) {
      const p = paramsOf(ctx, ev.item);
      const n = Math.max(1, int(p.option_count, 3));
      const picks = Math.max(1, int(p.select_count, 1));
      const ids = [];
      for (let k = 0; k < n; k++) {
        const id = rollShopEquip(ctx, ctx.shopLevel(), ids);
        if (id) ids.push(id);
      }
      if (ids.length) ctx.offerItems(ids, { source: 'item', picks: Math.min(picks, ids.length) });
      else toastNothing(ctx, ev);
    },
  },
  // 投机骰子: open the 指令 replacement draft named by choice_event (bandCommands.js openSkillChangeDraft, through
  // ctx). [ASSUMED] a player whose strategy has no 指令 gets no draft; the dice is still consumed.
  equip_destory_skill_pool: {
    onEquip(ctx, ev) {
      const name = paramsOf(ctx, ev.item).choice_event;
      ctx.openSkillChangeDraft?.(typeof name === 'string' && name ? name : 'skill_change_1');
    },
  },
  // 人事部记录: refresh operators AND equipment (owner verified official footage, 2026-11-11), including frozen
  // slots. Only operator slots prefer the carrier's first bond, with an ordinary operator fallback.
  equip_use_main_bond: {
    onEquip(ctx, ev) {
      const first = ctx.pieceBonds(ev.target.uid)[0] || null;
      const maxTier = ctx.shopLevel();
      const n = ctx.shopSlots().length;
      const chessCount = ctx.gd.shopSlots(maxTier).chess;
      const used = [];
      for (let i = 0; i < n; i++) {
        if (i >= chessCount) {
          const id = ctx.rollItem({ maxTier });
          ctx.setShopSlot(i, id ? { kind: 'item', id } : null);
          continue;
        }
        let id = first ? ctx.rollChess({ maxTier, bond: first, filter: (x) => !used.includes(x) }) : null;
        if (!id) id = ctx.rollChess({ maxTier, filter: (x) => !used.includes(x) });
        if (!id) id = ctx.rollChess({ maxTier });
        if (id) used.push(id);
        ctx.setShopSlot(i, id ? { kind: 'chess', id } : null);
      }
    },
  },
};

/** Shop equipment of tier ≤ maxTier that is not already in `exclude` (促销券). */
function rollShopEquip(ctx, maxTier, exclude) {
  const table = ctx.gd.shopItemsByTier;
  if (!table || typeof table !== 'object') return null;
  const list = [];
  const cap = Math.max(1, int(maxTier, 1));
  for (let t = 1; t <= cap; t++) {
    const row = table[t];
    if (!row) continue;
    for (const id of row) if (!exclude.includes(id)) list.push(id);
  }
  return list.length ? ctx.rng.pick(list) : null;
}

/** 定期存折 grows once per round start while it is still in the hand or the temp row. */
const PASSBOOK_HOLD = {
  onRoundStart(ctx) {
    const walk = (list) => {
      if (!Array.isArray(list)) return;
      for (const p of list) {
        if (!p || p.kind !== 'item') continue;
        const rec = ctx.gd.item(p.id);
        if (!rec || !Array.isArray(rec.buffs) || !rec.buffs.some((b) => b && b.key === 'equip_destory_gain_coin')) continue;
        const delta = int(rec.params && rec.params.delta, 1);
        const n = Math.max(1, int(rec.params && rec.params.n, 1));
        const step = delta * n;
        if (step !== 0) ctx.incCounter(`passbook:${p.uid}`, step);
      }
    };
    walk(ctx.hand());
    walk(ctx.temp());
  },
};

/** Persistent EffectRef handlers used by built-ins and 机变 defaults. */
const EFFECT_HANDLERS = {
  builtin_round_coin: {
    onRoundStart(ctx) {
      const n = int(ctx.source.ref && ctx.source.ref.params && ctx.source.ref.params.count, 0);
      if (n > 0) ctx.addFunds(n, 'doll');
    },
  },
  // 信标's gift: at the next round start (下个休整期) the original operator goes to the teammate picked at equip time. It
  // hangs on the SENDER and runs even when the sender was eliminated in between (`afterElimination`: Match.startRound →
  // EffectDispatcher.dispatchEliminated) — an eliminated player gets no onRoundStart, so the gift was lost (GitHub #86).
  // A receiver eliminated meanwhile is replaced by the living teammate with the most members of the operator's bonds
  // (ties at random) [ASSUMED]; with no teammate left alive the gift is dropped. The effect is removed only after the
  // operator was granted: a grant that fails (no copy of it left in the shared pool, the receiver's 整备区 and temp
  // full) keeps it for the next round start — the official text names no refund [ASSUMED].
  builtin_gift: {
    afterElimination: true,
    onRoundStart(ctx) {
      const ref = ctx.source.ref;
      const p = ref.params || {};
      const rec = p.chessId ? ctx.gd.chess(p.chessId) : null;
      if (!rec) { ctx.removeEffect(ref.id); return; }
      const to = ctx.player(p.toPlayerId) || mostBondMate(ctx, Array.isArray(p.bonds) ? p.bonds : rec.bonds || []);
      if (!to) { ctx.removeEffect(ref.id); return; }
      if (!to.grantChess(p.chessId)) return;
      ctx.removeEffect(ref.id);
      to.giftTicker(ctx.name, p.chessId, ctx.playerId);
    },
  },
  // 整备: the next purchased item becomes advanced (golden). upgradeItem leaves it normal, and this
  // charge unspent, when the shared stock has no room for the golden's second copy.
  builtin_next_buy_golden_item: {
    onBuy(ctx, ev) {
      const ref = ctx.source.ref;
      if (ev.kind !== 'item' || !ev.piece || ctx.gd.isGolden(ev.piece.id)) return;
      if (ctx.upgradeItem(ev.piece.uid)) {
        ref.counter = Math.max(0, (ref.counter || 1) - 1);
        if (ref.counter <= 0) ctx.removeEffect(ref.id);
      }
    },
  },
  // 升华: the next purchased operator becomes elite
  builtin_next_buy_elite: {
    onBuy(ctx, ev) {
      const ref = ctx.source.ref;
      if (ev.kind !== 'chess' || !ev.piece || ctx.gd.isGolden(ev.piece.id)) return;
      if (ctx.promote(ev.piece.uid)) {
        ref.counter = Math.max(0, (ref.counter || 1) - 1);
        if (ref.counter <= 0) ctx.removeEffect(ref.id);
      }
    },
  },
};

/**
 * Register the built-ins on a registry. Item keys are resolved from the loaded data by buff key.
 * @param {import('./effectsMeta.js').MetaRegistry} reg
 * @param {Readonly<Record<string, any>>} [data]
 */
export function registerBuiltins(reg, data = null) {
  let d = data;
  if (!d) { try { d = getData({ log: { warn() {}, error() {}, info() {} } }); } catch { d = {}; } }
  const items = d && d.items && typeof d.items === 'object' ? d.items : {};
  const done = new Set();
  for (const [id, rec] of Object.entries(items)) {
    if (!rec || !Array.isArray(rec.buffs)) continue;
    const key = itemKey(id);
    if (done.has(key)) continue;
    // golden and normal share the key; prefer the normal record's buff (博士投影 differs: handled by a merged handler)
    const buffKeys = new Set();
    for (const sib of [items[`${key}_a`], items[`${key}_b`], items[key]]) {
      if (sib && Array.isArray(sib.buffs)) for (const b of sib.buffs) if (b && typeof b.key === 'string') buffKeys.add(b.key);
    }
    const handlers = [...buffKeys].map((k) => ITEM_HANDLERS[k]).filter(Boolean);
    if (!handlers.length) continue;
    done.add(key);
    reg.register(`item:${key}`, mergeHandlers(handlers, buffKeys));
  }
  for (const [k, h] of Object.entries(EFFECT_HANDLERS)) reg.register(`effect:${k}`, h);
  // Only a season that actually has the passbook buff grows held copies. Default data has no such item.
  for (const rec of Object.values(items)) {
    if (rec && Array.isArray(rec.buffs) && rec.buffs.some((b) => b && b.key === 'equip_destory_gain_coin')) {
      reg.global('passbook_hold', PASSBOOK_HOLD);
      break;
    }
  }
  return reg;
}

/**
 * Combine several buff-key handlers of one item family (e.g. 博士投影 normal = delayed, golden = immediate): each hook
 * dispatches to the handler whose buff key belongs to the concrete item (normal/golden) in the event.
 */
function mergeHandlers(handlers, buffKeys) {
  if (handlers.length === 1) return handlers[0];
  const byKey = [...buffKeys].filter((k) => ITEM_HANDLERS[k]).map((k) => [k, ITEM_HANDLERS[k]]);
  const out = {};
  const hooks = new Set();
  for (const [, h] of byKey) for (const name of Object.keys(h)) hooks.add(name);
  for (const hook of hooks) {
    out[hook] = function (ctx, ev) {
      const item = (ev && ev.item) || (ctx.source && ctx.source.piece);
      const rec = item ? ctx.gd.item(item.id) : null;
      const own = new Set(rec && Array.isArray(rec.buffs) ? rec.buffs.map((b) => b.key) : []);
      for (const [k, h] of byKey) if (own.has(k) && typeof h[hook] === 'function') h[hook](ctx, ev);
    };
  }
  return out;
}

export const BUILTIN_ITEM_BUFF_KEYS = Object.freeze(Object.keys(ITEM_HANDLERS));
export const BUILTIN_EFFECT_KEYS = Object.freeze(Object.keys(EFFECT_HANDLERS).map((k) => `effect:${k}`));
