// Strategy effects used in prep and wave generation. Command effects use the same keys.
import { GEO, gateOf } from '../../../../shared/constants.js';
import { bbCap } from '../../../../shared/plugins/officialBounds.js';
import { createRng } from '../../rng.js';
import { buffsOf, num, bandRecord, gameData } from '../support/index.js';
import { metaBonds } from '../support/meta.js';

const int = (v, d = 0) => Math.trunc(num(v, d));
// [ASSUMED] DESIGN §32.5: bb.count grant and slot loops share the official `count` cap. Read at call time.
const timesOf = (v, d = 1) => Math.min(bbCap('count'), Math.max(1, int(v, d)));
const list = (s) => String(s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
const hasBond = (ctx, id, bond) => { const c = ctx.gd.chess(id); return !!(c && Array.isArray(c.bonds) && c.bonds.includes(bond)); };

/** Per-round counter: reset lazily when the round changes. */
function roundCounter(ctx, key) {
  if (ctx.counter(`${key}:r`) !== ctx.round) { ctx.setCounter(`${key}:r`, ctx.round); ctx.setCounter(key, 0); }
  return ctx.counter(key);
}
const bumpRound = (ctx, key, n = 1) => { roundCounter(ctx, key); return ctx.incCounter(key, n); };

/**
 * Grant a chess or an item by id. Official `bbStr.type` selects the table when the row names one:
 * `char` is an operator (hand, then the same overflow queue as every other operator grant),
 * `equip` / `trap` are items. Every typed row in the built seasons agrees with the id lookup below
 * (item table first, then chess), so a missing type keeps that lookup.
 */
function grant(ctx, id, opts = {}) {
  const type = opts.type;
  if (type === 'char') return ctx.gd.chess(id) ? ctx.grantChess(id, opts) : null;
  if (type === 'equip' || type === 'trap') return ctx.gd.item(id) ? ctx.grantItem(id, opts) : null;
  if (ctx.gd.item(id)) return ctx.grantItem(id, opts);
  if (ctx.gd.chess(id)) return ctx.grantChess(id, opts);
  return null;
}

/** Indices of unsold chess slots of the shop. */
const chessSlots = (ctx) => ctx.shopSlots().map((s, i) => (s && s.kind === 'chess' && !s.sold ? i : -1)).filter((i) => i >= 0);

/** Random chess of `bond`, tier ≤ shop level. */
function rollBond(ctx, bond) {
  return ctx.rollChess({ bond, maxTier: Math.max(1, ctx.shopLevel()) });
}

// ---------------------------------------------------------------------------------------------------------------
// buff key → (params[], bandId) → hooks

const K = {};

K.prep_finish_char_bond_add_layer = (ps) => ({
  onPrepEnd(ctx) {
    const n = int(ps[0].layer, 0);
    if (n <= 0) return;
    const byTier = new Map();
    for (const p of ctx.board()) {
      if (!p || p.kind !== 'chess') continue;
      const t = p.tier ?? ctx.gd.tierOf(p.id);
      if (!byTier.has(t)) byTier.set(t, []);
      byTier.get(t).push(p);
    }
    for (const t of [...byTier.keys()].sort((a, b) => a - b)) {
      const p = ctx.rng.pick(byTier.get(t));
      for (const b of metaBonds(ctx, p)) ctx.addLayers(b, n, { requireActive: true, reason: 'band' });
    }
  },
});

K.preparation_start_gain_chess_from_round = (ps) => ({
  onPrepStart(ctx) {
    for (const p of ps) {
      const id = p.chess ?? p.chess_id;
      if (ctx.round !== int(p.round, -1) || !id) continue;
      for (let k = 0; k < timesOf(p.count, 1); k++) grant(ctx, id, { requirePool: false, source: 'band', type: p.type });
    }
  },
});

K.give_coin_in_round = (ps) => ({
  onIncome(ctx, ev) {
    for (const p of ps) if (ctx.round === int(p.round, -1)) ev.income = Math.max(0, int(p.coin, 0));
  },
});

K.prep_start_gain_chess_from_pool_in_round = (ps) => ({
  onPrepStart(ctx) {
    for (const p of ps) {
      if (ctx.round !== int(p.round, -1)) continue;
      for (let k = 0; k < timesOf(p.count, 1); k++) {
        const r = ctx.rollPool(p.pool);
        if (r) grant(ctx, r.id, { source: 'band' });
      }
    }
  },
});

K.shop_up_bond_refresh_once = (ps) => ({
  onLevelUp(ctx, ev) {
    const p = ps[0];
    if (!list(p.lvlist).map(Number).includes(ev.level)) return;
    ctx.incCounter('band:pepe:special', 1);
    // The official text grants the charge at the upgrade ("至2、4和6级后，获得1次特殊刷新"), and the official
    // shop ctrl lights its refresh button from the pending charge (`_specToggle` ← C# `ShopData.specialRefresh`,
    // i.e. our `specialRefreshArmed` / `isSpecRefresh`), so the button shows the special state on the upgrade
    // itself; only the roll waits for the next manual refresh. Without this arm the button stayed normal until
    // the refresh had already spent the charge.
    if (typeof ctx.armSpecialRefresh === 'function') ctx.armSpecialRefresh();
  },
  onRefresh(ctx) {
    if (ctx.counter('band:pepe:special') <= 0) return;
    ctx.incCounter('band:pepe:special', -1);
    // The slot rewrite below is this roll's special refresh. rollShop already advanced refreshSeq, so
    // mark it after the normal reroll and the client picks whole_card_refresh_special (do not re-roll
    // or charge again here).
    if (typeof ctx.markSpecialRefresh === 'function') ctx.markSpecialRefresh();
    const bond = ps[0].bond;
    const slots = ctx.shopSlots();
    for (const i of chessSlots(ctx)) {
      if (hasBond(ctx, slots[i].id, bond)) continue;
      const id = rollBond(ctx, bond);
      if (!id) break;
      ctx.setShopSlot(i, { kind: 'chess', id });
    }
  },
});

K.gain_bond_char_per_round = (ps) => ({
  onRoundStart(ctx) {
    const p = ps[0];
    const r0 = int(p.round, 1), every = Math.max(1, int(p.preround, 1));
    if (ctx.round < r0 || (ctx.round - r0) % every !== 0) return;
    for (let k = 0; k < timesOf(p.count, 1); k++) {
      const id = rollBond(ctx, p.bond);
      if (id) ctx.grantChess(id, { source: 'band' });
    }
  },
});

K.round_buy_bond_char_price = (ps) => ({
  onPrice(ctx, ev) {
    const p = ps[0];
    if (ev.kind !== 'chess' || !hasBond(ctx, ev.id, p.bond)) return;
    if (ctx.counter('band:sciurus:r') === ctx.round) return;
    ctx.setPrice(Math.min(num(ev.price, 0), int(p.price, 1)));
  },
  onBuy(ctx, ev) {
    if (ev.kind === 'chess' && hasBond(ctx, ev.slot.id, ps[0].bond)) ctx.setCounter('band:sciurus:r', ctx.round);
  },
});

K.coin_carry_over = (ps) => ({
  onIncome(ctx, ev) {
    const p = ps[0];
    const cap = int(p.capital, 0), left = ctx.funds();
    if (cap <= 0 || left < cap) return;
    const bonus = Math.min(int(p.max, Infinity), Math.floor(left / cap) * int(p.interest, 0));
    if (bonus > 0) ev.income = int(ev.income, 0) + bonus;
  },
});

K.buy_bond_char_gain_coin = (ps) => ({
  onBuy(ctx, ev) {
    const p = ps[0];
    if (ev.kind !== 'chess' || !hasBond(ctx, ev.slot.id, p.bond)) return;
    const n = int(p.count, 1), max = int(p.max_count, Infinity);
    const used = roundCounter(ctx, 'band:mlynar');
    const add = Math.min(n, max - used);
    if (add <= 0) return;
    ctx.addPendingFunds(add);
    bumpRound(ctx, 'band:mlynar', add);
  },
});

K.refresh_shop_count_gain_coin_bond_char_chess = (ps) => ({
  onRefresh(ctx) {
    const p = ps[0];
    const every = int(p.refresh_count, 0);
    if (every <= 0) return;
    const refreshes = ctx.roundStats().refreshes;
    if (refreshes % every !== 0) return;
    if (roundCounter(ctx, 'band:chiave') >= int(p.max_count, Infinity)) return;
    const id = rollBond(ctx, p.bond);
    if (id && ctx.grantChess(id, { source: 'band' })) bumpRound(ctx, 'band:chiave');
  },
});


export const DUCK_BAND = 'band_ducklord';
/** "击倒这些敌人者获得1资金奖励" (the blackboard's `count` is 1 too). */
export const DUCK_COINS = 1;
/** Battle kinds the swap applies to (PRTS: the Final Assault and the Hidden Core too). */
const DUCK_KINDS = new Set(['normal', 'boss', 'hidden']);
/** Boss-field column between the left ('L') and the right ('R') player's half (the goals are at cols 2–3 / 17). */
const BOSS_MID_COL = (GEO.BOSS_RECT.c0 + GEO.BOSS_RECT.c1) / 2;

function duckParams(bandId = DUCK_BAND, commandEffectId = null) {
  const record = commandEffectId ? gameData().effects?.[commandEffectId] : bandRecord(bandId);
  for (const b of buffsOf(record)) if (b.key === 'round_start_all_player_change_enemy_2') return b.p;
  return null;
}

/** The identity of a wave unit: its action (`actionIndex`), else the spec's place among the list's own specs. */
const unitAction = (s, pos) => (Number.isInteger(s.actionIndex) ? s.actionIndex : `#${pos}`);
/** A spawn the swap never counts as the wave's own: bounty units (per player) and earlier swaps. */
const notOwn = (s) => !s || s.tag === 'bounty' || s.tag === 'duck';

/**
 * The round's swaps (exported for tests): `{ action, k, enemyKey }` — the k-th unit of a wave action becomes enemyKey.
 * Drawn from `base`, the round's own wave (no bounty units: they differ per player), so every player who uses the same
 * `rng` stream on the same wave gets the same count and the same units (GitHub #839); only units whose route
 * (`routes[routeIndex]`) starts at the lower gate (gateOf; `leader`: a boss / hidden field's rows). The 鸭爵 enemy is one
 * per call, drawn with `typeRng` (the player's own stream; default `rng`). `side` ('L' | 'R', a pair boss field) limits
 * the draw to the units whose route ends on that half.
 */
export function duckPicks(gd, rng, base, p, { routes = null, side = null, leader = false, typeRng = rng } = {}) {
  const ducks = list(p.enemylist).filter((k) => gd.enemy(k));
  if (!ducks.length || !Array.isArray(base)) return [];
  const lo = Math.max(0, int(p.min, 0)), hi = Math.max(lo, int(p.max, lo));
  const want = lo + rng.int(hi - lo + 1);
  if (want <= 0) return [];
  const half = side === 'L' || side === 'R';
  const onHalf = (s) => {
    if (!half) return true;
    const r = Array.isArray(routes) ? routes[s.routeIndex] : null;
    const c = r && Array.isArray(r.end) ? Number(r.end[1]) : NaN;
    return side === 'R' ? c > BOSS_MID_COL : c < BOSS_MID_COL;
  };
  // one entry per enemy of the wave (split multi-count specs), in spawn-time order
  const flat = [];
  const seen = new Map();
  let pos = -1;
  for (let i = 0; i < base.length; i++) {
    const s = base[i];
    if (notOwn(s)) continue;
    pos++;
    const action = unitAction(s, pos);
    const cnt = Math.max(1, int(s.count, 1));
    const k0 = seen.get(action) ?? 0;
    seen.set(action, k0 + cnt);
    // the leader and its parts are not in the share either [ASSUMED: the client never sends the leader's action to the
    // server (ShouldActionUpToServer, waves.js templateSpawns), so a draw for every player sees the escorts only; it
    // also keeps a pair field's two halves alike — the leader's route ends on one of them]
    if (!onHalf(s) || s.tag === 'boss' || s.tag === 'part') continue;
    for (let k = 0; k < cnt; k++) flat.push({ i, action, k: k0 + k, t: num(s.time, 0) + k * num(s.interval, 0) });
  }
  flat.sort((a, b) => a.t - b.t || a.i - b.i || a.k - b.k);
  const w0 = num(p.minweight, 0), w1 = num(p.maxweight, 1);
  const n = flat.length;
  const ok = flat.filter((f, j) => {
    const s = base[f.i];
    const e = gd.enemy(s.enemyKey);
    const frac = n > 1 ? j / (n - 1) : 0;
    const route = Array.isArray(routes) ? routes[s.routeIndex] : null;
    return !s.tag && s.countInTotal !== false && e && e.rank !== 'BOSS' && !e.notCountInTotal && e.stats?.motion !== 'FLY'
      && frac >= w0 - 1e-9 && frac <= w1 + 1e-9 && gateOf(route?.start, leader) === 'lower';
  });
  const picked = rng.shuffle(ok).slice(0, want);
  if (!picked.length) return [];
  const enemyKey = typeRng.pick(ducks);
  return picked.map((f) => ({ action: f.action, k: f.k, enemyKey }));
}

/**
 * Apply the round's swaps to a player's spawn list in place (exported for tests): the k-th own unit of each picked
 * action — counted over the list's own specs of that action in list order, so a run re-timed around bounty units
 * (waves.js withBounties) still finds it — becomes the swap at that player's own time and route. Returns the swaps.
 */
export function applyDuckPicks(spawns, picks, ownerPlayerId) {
  if (!Array.isArray(spawns) || !picks.length) return [];
  const byAction = new Map();
  for (const pk of picks) { if (!byAction.has(pk.action)) byAction.set(pk.action, new Map()); byAction.get(pk.action).set(pk.k, pk.enemyKey); }
  const seen = new Map();
  const out = [];
  const next = [];
  let pos = -1;
  for (const s of spawns) {
    if (notOwn(s)) { if (s) next.push(s); continue; }
    pos++;
    const action = unitAction(s, pos);
    const cnt = Math.max(1, int(s.count, 1));
    const k0 = seen.get(action) ?? 0;
    seen.set(action, k0 + cnt);
    const ks = byAction.get(action);
    if (!ks || ![...ks.keys()].some((k) => k >= k0 && k < k0 + cnt)) { next.push(s); continue; }
    const one = (j) => ({ ...s, mods: s.mods ? { ...s.mods } : undefined, count: 1, interval: 0, time: num(s.time, 0) + j * num(s.interval, 0) });
    for (let j = 0; j < cnt; j++) {
      const key = ks.get(k0 + j);
      if (key == null) { next.push(one(j)); continue; } // the unreplaced copies of a multi-count spec, at their own times
      const d = { ...one(j), enemyKey: key, tag: 'duck', bounty: { coins: DUCK_COINS, ownerPlayerId } };
      if (d.mods) delete d.mods.slot;
      out.push(d);
    }
  }
  spawns.length = 0;
  spawns.push(...next, ...out);
  return out;
}

/**
 * Rewrite `spawns` in place (exported for tests): draw the swaps from `base` (default: `spawns` without its bounty
 * units) with `rng` (default ctx.rng) and apply them. Returns the replaced spawn specs.
 */
export function duckReplace(ctx, spawns, p, ownerPlayerId, { routes = null, side = null, leader = false, base = null, rng = ctx.rng, typeRng = rng } = {}) {
  if (!Array.isArray(spawns)) return [];
  const picks = duckPicks(ctx.gd, rng, Array.isArray(base) ? base : spawns.filter((s) => !notOwn(s)), p, { routes, side, leader, typeRng });
  return applyDuckPicks(spawns, picks, ownerPlayerId);
}

const duckGlobal = {
  onBattleStart(ctx, ev) {
    if (!ev || !DUCK_KINDS.has(ev.kind) || !Array.isArray(ev.spawns)) return;
    const holder = [ctx, ...ctx.teammates()].find(t => duckParams(t.bandId(), t.commandEffectId));
    if (!holder) return;
    const p = duckParams(holder.bandId(), holder.commandEffectId);
    if (!p || ctx.round < int(p.round, 1)) return;
    // one draw per round for every player (GitHub #839): its own stream from the match seed — no player's meta stream,
    // the same in the stats preview and the bot rehearsals — on the wave before the player's bounties (ev.waveSpawns);
    // the kind from the player's own stream
    const seeded = typeof ctx.seedFor === 'function';
    const rng = seeded ? createRng(ctx.seedFor(`duck:${ctx.round}`)) : ctx.rng;
    const typeRng = seeded ? createRng(ctx.seedFor(`duck:${ctx.round}:${ctx.playerId}`)) : rng;
    duckReplace(ctx, ev.spawns, p, ctx.playerId, { routes: ev.routes, side: ev.side, leader: ev.kind !== 'normal', base: ev.waveSpawns, rng, typeRng });
  },
};

// ---------------------------------------------------------------------------------------------------------------

/** Merge hook objects (same hook → called in order). */
function merge(parts) {
  const out = {};
  for (const h of parts) {
    for (const [name, fn] of Object.entries(h)) {
      if (typeof fn !== 'function') continue;
      const prev = out[name];
      out[name] = prev ? function merged(ctx, ev) { prev(ctx, ev); fn(ctx, ev); } : fn;
    }
  }
  return out;
}

/** Hooks of one band (null when it has no prep effect). */
export function bandMetaHandler(bandId, record = bandRecord(bandId)) {
  const groups = new Map();
  for (const b of buffsOf(record)) {
    if (!b.key || !K[b.key]) continue;
    if (!groups.has(b.key)) groups.set(b.key, []);
    groups.get(b.key).push(b.p);
  }
  if (!groups.size) return null;
  return merge([...groups].map(([k, ps]) => K[k](ps, bandId)));
}

export function registerMeta(registry) {
  for (const id of Object.keys(gameData().bands || {})) {
    const h = bandMetaHandler(id);
    if (h) registry.band(id, h);
  }
  registry.global('bands_ducklord', duckGlobal);
  registry.global('bands_devices', {
    onRoundStart(ctx) {
      for (const holder of [ctx, ...ctx.teammates()]) {
        for (const b of buffsOf(bandRecord(holder.bandId()))) {
          if (b.key !== 'auto_chess_change_map') continue;
          for (const [alias, on] of Object.entries(b.p)) if (alias.startsWith('trap_') && alias.includes('#')) ctx.setDeviceActive(alias, !!on);
        }
      }
    },
  });
}
