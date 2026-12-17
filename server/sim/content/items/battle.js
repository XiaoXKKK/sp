// Equipment effects are keyed by the normal item effectId or the buff key shared by both forms.

import {
  num, itemRecord, itemKeyOf, itemEffectKey, gameData, buffsOf, isOp, onField, unitBonds,
  isMember, bondActive, activeBondIds, isGroundOp, frontTile, alliesAround, passiveBuff, fxOn, battleStore, itemsOf, directMods,
} from '../support/index.js';
import { bodyInRange } from '../../body.js';
import { mitigate, hasHp, periodicDamage, isHpLoss, damageAttackType } from '../../attack.js';
import { hypot } from '../../detmath.js';

// =====================================================================================================================
// data helpers

/** Buff params `{ ...bb, ...bbStr }` of the record's buff whose bbStr.key is `bbKey` (null when absent). */
function bp(rec, bbKey) {
  for (const b of buffsOf(rec)) if (b.bbKey === bbKey) return b.p;
  return null;
}
const isProc = (dmg) => !!(dmg && dmg.tags && dmg.tags.indexOf('item') >= 0);
const procTags = (k) => ['item', `item:${k}`];
const chance = (battle, p) => p > 0 && (p >= 1 || battle.rng() < p);
/** An ally built from an enemy record — PRTS's 敌人类我方单位 (炎佑 enemy_9012_acloon). */
const ENEMY_RECORD = /^enemy_/;
/** 'fatal' priorities (see header). */
export const PRIO_REVIVE = -100;
/** A running 坚固 window (不死 held): before a 傀儡师's switch to its 替身 at −100 — see header. */
export const PRIO_UNDYING_HELD = PRIO_REVIVE + 1;
export const PRIO_RESPAWN = 13;

/** Stat keys of a stat buff → mods (直接乘算, see header). */
const STAT_BUFFS = new Set([
  'attr_common_global_buff', 'act1autochess_equip_acarm056_global_buff', 'act1autochess_equip_acarm050_global_buff',
  'magic_penetrate_global_buff', 'act1autochess_equip_acarm054_global_buff',
]);
function statMods(p) {
  const m = {};
  let any = false;
  const set = (k, v) => { m[k] = v; any = true; };
  // ATK / DEF / max HP "+X%" are 直接乘算 (support directMods: additive with every other percentage)
  for (const [k, v] of Object.entries(directMods({ atk: num(p.atk), def: num(p.def), hp: num(p.max_hp) ? Math.max(-0.99, num(p.max_hp)) : 0 }))) set(k, v);
  if (num(p.attack_speed)) set('aspd', num(p.attack_speed));
  if (num(p.magic_resistance)) set('resFlat', num(p.magic_resistance));
  if (num(p.respawn_time)) set('redeployMul', Math.max(0, 1 + num(p.respawn_time)));
  if (num(p.sp_recovery_per_sec)) set('spRecoveryFlat', num(p.sp_recovery_per_sec));
  if (num(p.magic_resist_penetrate)) set('resIgnorePct', num(p.magic_resist_penetrate));
  if (num(p.taunt_level)) set('taunt', num(p.taunt_level));
  return any ? m : null;
}

const STEAM_BUFF = 'act1autochess_equip_acarm079_global_buff';
function hammerTypeOf(p) {
  if (!p) return null;
  if (p.damage_scale != null) return 'burn';
  if (p.undeadable_duration != null) return 'undying';
  if (p.disarmed_duration != null) return 'tremble';
  // 电流维式重锤 (规程) also carries no attack_speed; palsy_prob is checked first so a future blackboard that has both
  // is still 麻痹, not 加速.
  if (p.palsy_prob != null) return 'palsy';
  if (p.attack_speed != null) return 'aspd';
  return null;
}
/** 终极维式重锤 supplies the list of special hammers. */
function steamRecord() {
  const items = gameData().items;
  if (!items || typeof items !== 'object') return null;
  for (const id of Object.keys(items)) {
    if (id.endsWith('_b')) continue;
    const rec = items[id];
    if (!rec || rec.itemType !== 'EQUIP') continue;
    if (buffsOf(rec).some((b) => b.bbKey === STEAM_BUFF)) return rec;
  }
  return null;
}
/** hammer item key → { type, bbKey }, for the data object it was read from */
let HAMMERS = new Map();
let HAMMERS_DATA = null;
function hammerInfo(key) {
  if (HAMMERS_DATA !== gameData()) { HAMMERS = new Map(); HAMMERS_DATA = gameData(); }
  if (!HAMMERS.size) {
    const steam = steamRecord();
    const sp = steam ? bp(steam, STEAM_BUFF) : null;
    const keys = sp ? Object.keys(sp).filter((k) => /^hammer_\d+$/.test(k)).map((k) => itemKeyOf(sp[k])) : [];
    for (const k of keys) {
      const rec = itemRecord(`${k}_a`);
      const b = rec ? buffsOf(rec).find((x) => x.p.big_hammer != null) : null;
      const type = b ? hammerTypeOf(b.p) : null;
      if (type) HAMMERS.set(k, { type, bbKey: b.bbKey });
    }
    if (!HAMMERS.size) HAMMERS.set('__none__', null);
  }
  return HAMMERS.get(key) ?? null;
}

// =====================================================================================================================
// membership / carrying

/** "若携带者为【X】盟约干员": own bonds (incl. 变形同构体 grants), or 调和 while the core bond X is active. */
export function memberOf(battle, u, bondId) {
  if (!isOp(u) || !bondId) return false;
  if (unitBonds(u).includes(bondId)) return true;
  return isMember(battle, u, bondId) && bondActive(battle, u.ownerId, bondId);
}

function runtime(battle) {
  return battleStore(battle, 'items:rt', () => {
    const rt = { grants: new Map(), hammers: new Map(), field: new Map(), lends: new Map() };
    const drop = (c) => { if (c.unit && c.unit.kind === 'op') rt.field.clear(); };
    battle.on('deploy', drop);
    battle.on('death', drop);
    return rt;
  });
}
function grantsOf(rt, u) {
  let m = rt.grants.get(u);
  if (!m) { m = new Map(); rt.grants.set(u, m); }
  return m;
}
/** Does `u` carry an item of this key (own equipment or a lent grant)? */
export function carries(battle, u, key) {
  if (!key || !u) return false;
  for (const id of itemsOf(u)) if (itemKeyOf(id) === key) return true;
  const g = runtime(battle).grants.get(u);
  if (g) for (const x of g.values()) if (x.lent && x.key === key) return true;
  return false;
}

// =====================================================================================================================
// Scope: everything an item behaviour registers, removable at once

class Scope {
  constructor(battle, unit, tag) {
    this.b = battle;
    this.u = unit;
    this.tag = tag;
    this.hooks = [];
    this.scheds = [];
    this.buffs = [];
    this.fns = [];
    this.disposed = false;
  }
  key(part) { return `${this.tag}:${part}`; }
  on(name, fn, priority = 0) {
    const h = this.b.on(name, fn, { owner: this.u, priority });
    if (h) this.hooks.push(h);
    return h;
  }
  every(sec, fn, opts = {}) { const s = this.b.every(sec, fn, { owner: this.u, ...opts }); this.scheds.push(s); return s; }
  after(sec, fn) { const s = this.b.after(sec, fn, { owner: this.u }); this.scheds.push(s); return s; }
  /** Match-long stat buff on the carrier (persist, survives death/redeploy). */
  stat(part, mods, extra = {}) {
    const k = this.key(part);
    const r = passiveBuff(this.b, this.u, k, mods, extra);
    if (r) this.track(this.u, k);
    return r;
  }
  /** Any buff on any unit, removed at dispose. */
  buff(target, b) {
    const r = this.b.addBuff(target, b);
    if (r) this.track(target, b.key);
    return r;
  }
  track(target, key) { if (!this.buffs.some(([t, k]) => t === target && k === key)) this.buffs.push([target, key]); }
  onDispose(fn) { this.fns.push(fn); }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    for (const h of this.hooks) this.b.off(h);
    for (const s of this.scheds) s.cancel();
    for (const [t, k] of this.buffs) this.b.removeBuff(t, k);
    for (const f of this.fns) { try { f(); } catch { /* keep disposing */ } }
    this.hooks = []; this.scheds = []; this.buffs = []; this.fns = [];
  }
}


function fieldHammers(battle, rt, pid) {
  let c = rt.field.get(pid);
  if (!c) { c = { t: -Infinity, set: new Set() }; rt.field.set(pid, c); }
  if (battle.time - c.t >= 0.5 - 1e-9) {
    c.t = battle.time;
    c.set.clear();
    for (const a of battle.allyUnits) {
      if (a.kind !== 'op' || a.ownerId !== pid || !onField(a)) continue;
      for (const id of itemsOf(a)) { const h = hammerInfo(itemKeyOf(id)); if (h) c.set.add(h.type); }
    }
  }
  return c.set;
}

function hammerState(battle, rt, u) {
  let hs = rt.hammers.get(u);
  if (!hs) {
    // lockAt: the deployment (deploymentOf) whose 坚固 lock is spent — kept here, not in the grant's Scope, so a lend
    // that ends and comes back never resets it, and a redeploy while no hammer is held still re-arms it
    hs = {
      own: { burn: 0, undying: 0, aspd: 0, tremble: 0, palsy: 0 }, params: {}, steam: 0, steamP: null,
      refs: 0, scope: null, aspdCur: 0, atkCur: 0, lockAt: null,
    };
    rt.hammers.set(u, hs);
  }
  return hs;
}

// 坚固维式重锤's 不死 lock — once per DEPLOYMENT (the user's first-hand memory of the official mode, 2026-10-03: "每次部署
// 一次"; the text only says 首次). The lock belongs to the deployment, not to the grant that gave it: a borrower (萨尔贡 ×
// 娜仁图亚's 60 s lend) follows the same rule as an owner.

export function deploymentOf(u) { return `${u.deploySeq}`; }

/**
 * @param {object} battle @param {{ unit: object, reason: string, revivedBy?: string }} c the `death` ctx @param {string} by
 */
export function reviveNow(battle, c, by) {
  const u = c && c.unit;
  if (!u || c.reason !== 'killed' || c.revivedBy || !isOp(u) || u.alive || u.removed) return false;
  if (!battle.redeploy(u, { free: true })) return false;
  c.revivedBy = by;
  return true;
}

/**
 * Does `u` hold 坚固维式重锤's 不死 right now — a window started in this deployment that has not run out? The window lives
 * on the unit (`mem.undyingUntil`, `mem.undyingAt`) and a battle-level hook holds it (hammerAcquire), so it outlives the
 * grant that started it — a lend running out mid-window leaves the 不死 for its 8 s [ASSUMED: the 异常效果 outlasts its
 * source] — and ends with the deployment. 信仰搅拌机 S2 steps aside while it holds (kits/ops/diy-rmixer.js).
 * A content 不死 window counts too: a buff with the flag `undying` (淬羽赫默 S3 无畏者协议, kits/ops/op-slent2.js — its own
 * battle-level hook holds it), so the savers that do not spend themselves while a 不死 holds ("_dontConsumeWhenUndeadable":
 * 左乐, 莱恩哈特, 信仰搅拌机) step aside for it as well.
 */
export function holdsUndying(battle, u) {
  if (!u) return false;
  if (u.mem.undyingAt != null && battle.time < u.mem.undyingUntil && u.mem.undyingAt === deploymentOf(u)) return true;
  return !!(u.s && u.s.flags.undying);
}
/** Effective multiplier of a hammer type on `u` and its params (null when the type does not apply). */
function hammerMul(battle, rt, u, hs, type) {
  const own = hs.own[type] || 0;
  // 终极维式重锤 (规程): each special hammer type on the field is granted once. A type the carrier already carries
  // is not doubled, and there is no 维多利亚 gate (the sentence does not name one). [ASSUMED]
  if (hs.steam > 0) {
    if (own > 0) return own;
    return fieldHammers(battle, rt, u.ownerId).has(type) ? 1 : 0;
  }
  return own;
}
const hammerParams = (hs, type) => hs.params[type] ?? hs.steamP ?? null;

function hammerRefresh(battle, rt, u, hs) {
  if (!hs.scope) return;
  const p = hammerParams(hs, 'aspd');
  const v = p ? num(p.attack_speed) * hammerMul(battle, rt, u, hs, 'aspd') : 0;
  let atk = 0;
  if (hs.steam > 0 && onField(u)) {
    const per = num(hs.steamP && hs.steamP.atk_per_hammer);
    if (per) atk = per * fieldHammers(battle, rt, u.ownerId).size * hs.steam;
  }
  if (v === hs.aspdCur && atk === hs.atkCur) return;
  hs.aspdCur = v;
  hs.atkCur = atk;
  const mods = {};
  if (v) mods.aspd = v;
  if (atk) Object.assign(mods, directMods({ atk }));
  if (v || atk) hs.scope.stat('aspd', mods);
  else battle.removeBuff(u, hs.scope.key('aspd'));
}

function hammerAcquire(battle, rt, u) {
  const hs = hammerState(battle, rt, u);
  hs.refs++;
  if (hs.scope) return hs;
  // every running 坚固 window of the battle (holdsUndying): one hook that no grant owns, ahead of every lock hook and of a
  // 傀儡师's switch to its 替身 (PRIO_UNDYING_HELD: a 本体 holding 不死 does not switch)
  if (!rt.undyingHook) {
    rt.undyingHook = battle.on('fatal', (c) => { if (!c.prevented && holdsUndying(battle, c.unit)) c.prevented = true; }, { priority: PRIO_UNDYING_HELD });
  }
  const S = new Scope(battle, u, `item:hammer#${u.id}`);
  hs.scope = S;
  hs.aspdCur = 0;
  S.every(0.5, () => hammerRefresh(battle, rt, u, hs), { immediate: true });
  // 灼燃: arts damage also deals burn (元素损伤) = damage_scale × damage × m — not on a killing blow (the hook runs
  // before the kill, at 0 HP: no burst on the corpse)
  S.on('damaged', (c) => {
    if (c.source !== u || c.type !== 'arts' || !(c.amount > 0) || isProc(c.dmg) || !c.target || c.target.side !== 'enemy' || !hasHp(c.target)) return;
    const p = hammerParams(hs, 'burn');
    if (!p) return;
    const m = hammerMul(battle, rt, u, hs, 'burn');
    if (m > 0) battle.dealDamage(u, c.target, { type: 'element', element: 'burn', amount: c.amount * num(p.damage_scale) * m, tags: procTags('hammer_burn') });
  });
  // 战栗: 地面干员 carrier (melee position, any tile — support isGroundOp), on attack prob × m ⇒ 战栗 disarmed_duration s
  S.on('attack', (c) => {
    if (c.attacker !== u || !isGroundOp(u)) return;
    const p = hammerParams(hs, 'tremble');
    if (!p) return;
    const m = hammerMul(battle, rt, u, hs, 'tremble');
    if (!(m > 0)) return;
    const pr = Math.min(1, num(p.prob) * m);
    for (const t of c.targets) {
      if (t && t.side === 'enemy' && t.alive && chance(battle, pr)) battle.applyStatus(t, 'tremble', { duration: num(p.disarmed_duration, 2), source: u });
    }
  });
  // 坚固: the first lethal hit of each deployment (deploymentOf) ⇒ HP never below 1 for undeadable_duration × m s — the
  // window, held by the battle-level hook above. A new deployment re-arms the lock and leaves a window still running
  // behind (the retreat ends the unit's states). Any lethal HP loss sets it off, an ally's (the 阿戈尔 battle-start
  // devour, "造成5000点物理伤害") or the carrier's own (源石溶剂) included.
  S.on('fatal', (c) => {
    if (c.unit !== u || c.prevented) return;
    const at = deploymentOf(u);
    if (hs.lockAt === at) return;
    const p = hammerParams(hs, 'undying');
    if (!p) return;
    const m = hammerMul(battle, rt, u, hs, 'undying');
    if (!(m > 0)) return;
    hs.lockAt = at;
    const dur = num(p.undeadable_duration, 8) * m;
    u.mem.undyingUntil = battle.time + dur;             // the carrier holds 不死 (holdsUndying)
    u.mem.undyingAt = at;
    c.prevented = true;
    fxOn(battle, 'undying', u, 'item:hammer', 'chess_item_3_09_e', { duration: dur });
  }, PRIO_REVIVE);
  // 电流: on damage, palsy_prob × m ⇒ 1 麻痹. Hits against a 麻痹 target ignore def_penetrate / magic_resist_penetrate
  // (not multiplied by m). [ASSUMED] the chance scales like 战栗; the penetration does not. Default steam blackboards
  // have no palsy_prob, so both hooks return before they change a hit.
  S.on('damaged', (c) => {
    if (c.source !== u || c.type === 'element' || isHpLoss(c.dmg) || isProc(c.dmg) || !(c.amount > 0)) return;
    if (!c.target || c.target.side !== 'enemy' || !c.target.alive) return;
    const pp = hammerParams(hs, 'palsy');
    if (!pp || pp.palsy_prob == null) return;
    const pm = hammerMul(battle, rt, u, hs, 'palsy');
    if (!(pm > 0)) return;
    if (chance(battle, Math.min(1, num(pp.palsy_prob) * pm))) battle.applyStatus(c.target, 'palsy', { value: 1, source: u });
  });
  S.on('hit', (c) => {
    if (c.source !== u || !c.target || !c.dmg || c.dmg.type === 'element' || isProc(c.dmg)) return;
    const pp = hammerParams(hs, 'palsy');
    if (!pp || pp.palsy_prob == null) return;
    if (!(hammerMul(battle, rt, u, hs, 'palsy') > 0)) return;
    if (!c.target.findBuff('palsy')) return;
    const defP = num(pp.def_penetrate);
    const resP = num(pp.magic_resist_penetrate);
    if (defP) c.dmg.defIgnorePct = Math.min(1, (c.dmg.defIgnorePct || 0) + defP);
    if (resP) c.dmg.resIgnorePct = Math.min(1, (c.dmg.resIgnorePct || 0) + resP);
  });
  return hs;
}
function hammerRelease(battle, rt, u, hs) {
  hs.refs = Math.max(0, hs.refs - 1);
  if (hs.refs > 0 || !hs.scope) { hammerRefresh(battle, rt, u, hs); return; }
  hs.scope.dispose();
  hs.scope = null;
  hs.aspdCur = 0;
}

// =====================================================================================================================
// item behaviours: key → (battle, u, rec, S, ctx) — register through S (disposed with the grant)

/** Mitigation-only estimate for weakness damage; actual flat reductions use ordered injury effects. */
function mitigated(amount, type, target, source, dmg) {
  const ss = source && source.s ? source.s : null;
  return mitigate(amount, type, target.s, {
    defIgnorePct: (dmg.defIgnorePct || 0) + (ss ? ss.defIgnorePct : 0),
    defIgnoreFlat: (dmg.defIgnoreFlat || 0) + (ss ? ss.defIgnoreFlat : 0),
    resIgnorePct: (dmg.resIgnorePct || 0) + (ss ? ss.resIgnorePct : 0),
    resIgnoreFlat: (dmg.resIgnoreFlat || 0) + (ss ? ss.resIgnoreFlat : 0),
  });
}

/** Per enemy target of an attack by `u` (heals excluded). */
function onAttackEnemies(S, u, fn) {
  S.on('attack', (c) => {
    if (c.attacker !== u) return;
    const ts = c.targets;
    for (let i = 0; i < ts.length; i++) { const t = ts[i]; if (t && t.side === 'enemy' && t.alive) fn(t, c); }
  });
}

/**
 * Actual carrier damage to enemies, including DoT/skill/splash. Gauges and HP loss are not damage.
 * [ASSUMED] Preserve legacy notification order until native item timing is established (research 12 S59).
 */
function onDamageEnemies(S, u, fn) {
  S.on('damaged', (c) => {
    if (c.source !== u || c.type === 'element' || isHpLoss(c.dmg) || !(c.amount > 0)
      || !c.target || c.target.side !== 'enemy' || !hasHp(c.target)) return;
    fn(c.target, c);
  });
}

/** The carrier's attack range (tile keys). Allies use their body; enemies use the collider test. */
function inAttackRange(u, target) {
  return !!(u && target && bodyInRange(target, u.rangeKeySet || u.rangeKeys));
}
/** 晕眩 / 冻结 / 恐惧. `flags.stun` is also set by freeze, sleep and levitate, so a real stun is the stun buff. */
function hardControl(t) {
  if (!t) return false;
  const f = t.s && t.s.flags;
  if (f && (f.freeze || f.fear)) return true;
  const bs = t.buffs;
  if (!bs) return false;
  for (let i = 0; i < bs.length; i++) if ((bs[i].status ?? bs[i].key) === 'stun') return true;
  return false;
}
const RIOT = new Set(['stun', 'freeze', 'fear']);

/** Generic buff-key behaviours (shared by several items). */
const BY_BUFF = {
  // 源石溶剂: the text's "每秒流失 damage 点生命值" is officially 每秒受到 damage 点真实伤害 (PRTS 盟约记录 修正 "并非流失", 备注
  // "造成无来源真实持续环境伤害"; the `periodic_damage` template — also 狂暴宿主 "自身每秒受到N无来源真实伤害"): a damage instance,
  // not a 流失 — shields, damage-taken modifiers and the target-side `hit` effects apply, and it is a "受到伤害" for 受击回复
  // SP, the 重装 TAKE_DAMAGE trigger and 信仰搅拌机 S3's counters (player report D1). 无来源: hooks see no source; the carrier
  // keeps the credit (a carrier the drain finishes off is its own kill, as before). May kill.
  // The same 备注: "携带后，全场范围内的所有敌人类我方单位也会获得此装备的“每秒受到60真实伤害”效果（该效果的付与为我方阵营索敌，
  // 可对空，无视目标可选性）" — every enemy-record unit on our side of the whole field (炎佑 enemy_9012_acloon, a partner's
  // too; flying, 孤立) takes the same tick, credited to nobody, while a carrier is on the field [ASSUMED: it ends with its
  // carriers]; one effect per unit however many carriers (PRTS 作战机制 "同名buff的默认叠加策略buff只能表现出一个").
  periodic_damage(battle, u, p, S) {
    const d = num(p.damage);
    if (!(d > 0)) return;
    S.stat('drain', null, { interval: 1, onTick: ({ unit }) => {
      if (!unit.deployed) return;
      battle.dealDamage(unit, unit, periodicDamage(d));
      for (const a of battle.allies()) {
        if (a === unit || !ENEMY_RECORD.test(a.defId ?? '') || battle.time - (a.mem.solventAt ?? -Infinity) < 1 - 1e-6) continue;
        a.mem.solventAt = battle.time;
        battle.dealDamage(null, a, periodicDamage(d));
      }
    } });
  },
  // 奥术法阵: 攻击使目标失去特殊能力 silence s. PRTS 盟约记录 备注 (as 源石溶剂's): "携带后，全场范围内的所有敌人类我方单位也会获得
  // 此装备的“造成伤害时使目标失去特殊能力5秒”效果（该效果的付与为我方阵营索敌，可对空，无视目标可选性）" — the damage of every
  // enemy-record unit on our side (炎佑, a partner's too) silences its target while a carrier is on the field [ASSUMED: it
  // ends with its carriers]; one effect per damage instance however many carriers.
  silence_attachment(battle, u, p, S) {
    const d = num(p.silence);
    if (!(d > 0)) return;
    onAttackEnemies(S, u, (t) => battle.applyStatus(t, 'silence', { duration: d, source: u }));
    S.on('damaged', (c) => {
      const a = c.source, t = c.target;
      if (!a || a === u || a.side !== 'ally' || !ENEMY_RECORD.test(a.defId ?? '') || !t || t.side !== 'enemy' || !t.alive || !onField(u)) return;
      if (c.type === 'element') return; // an element 损伤 (the gauge) is no damage instance
      if (c.dmg) { if (c.dmg.arcaneSilence) return; c.dmg.arcaneSilence = true; }
      battle.applyStatus(t, 'silence', { duration: d, source: a });
    });
  },
  halfidle_block_fixed_damage(battle, u, p, S) {
    const v = num(p.value);
    if (!(v > 0)) return;
    S.buff(u, { key: S.key('fixedReduction'), persist: true, allowDead: true, injury(c) { c.amount = Math.max(0, c.amount - v); } });
  },
  // 叙拉古正装: allies on the two tiles beside the carrier ("左右两格", perpendicular to its direction: the facing-RIGHT
  // offsets (±1, 0) rotated by its dir) get ASPD +attack_speed
  act2autochess_equip_acarm121_ability(battle, u, p, S) {
    const v = num(p.attack_speed);
    if (!v) return;
    const key = S.key('side');
    const mods = { aspd: v };
    const SIDES = [[1, 0], [-1, 0]];
    S.every(0.5, () => {
      if (!onField(u)) return;
      for (const a of alliesAround(battle, u, SIDES)) if (a.kind === 'op') S.buff(a, { key, duration: 0.6, mods, refresh: 'replace' });
    }, { immediate: true });
  },
  // 虹彩活血饮料: 无法被治疗, and 生命回复速度 value HP/s (the regen attribute, which 禁疗 does not stop).
  act3autochess_equip_acarm126_global_buff(battle, u, p, S) {
    const v = num(p.value);
    if (!(v > 0)) return;
    S.stat('rainbow', { hpRegen: v }, { flags: { noHeal: true } });
  },
  // 雪祀之衣: 阻挡数 block_cnt, 嘲讽 taunt_level. The max-HP bonus is the separate attr buff.
  act3autochess_equip_acarm127_global_buff(battle, u, p, S) {
    const mods = {};
    if (num(p.block_cnt)) mods.blockCnt = num(p.block_cnt);
    if (num(p.taunt_level)) mods.taunt = num(p.taunt_level);
    if (mods.blockCnt != null || mods.taunt != null) S.stat('snow', mods);
  },
  // 聚合急救箱: the first time each ally operator in attack range drops below check_hp_ratio, heal hp_ratio of THAT
  // ally's max HP. [ASSUMED] once per ally per battle (not reset on redeploy); the carrier counts when their own tile
  // is in range. docShip is a shop tag, not a gate.
  act3autochess_equip_acarm136_ability(battle, u, p, S) {
    const thr = num(p.check_hp_ratio, 0.5);
    const healR = num(p.hp_ratio);
    if (!(healR > 0)) return;
    const seen = new Set();
    S.every(0.25, () => {
      if (!onField(u)) return;
      for (const a of battle.allyUnits) {
        if (a.kind !== 'op' || a.ownerId !== u.ownerId || !onField(a) || seen.has(a.id)) continue;
        if (!inAttackRange(u, a) || !(a.hpRatio < thr)) continue;
        seen.add(a.id);
        battle.heal(u, a, a.s.maxHp * healR);
      }
    }, { immediate: true });
  },
  // 灵巧涡轮手套: after deploy, +attack_speed ASPD per second, cap atk_speed_layer_max. Real HP damage removes the
  // effect for the rest of the current deployment (no rebuild until redeploy; 流失 is not 受到伤害).
  // A lent copy does not tick: the official child buff is created only when autochess_share_equip_flag is not set.
  act3autochess_equip_acarm132_global_buff(battle, u, p, S) {
    if (S.lent) return;
    const step = num(p.attack_speed);
    const cap = Math.max(1, Math.floor(num(p.atk_speed_layer_max, 20)));
    if (!step) return;
    const st = { n: 0, seq: u.deploySeq, broken: false };
    const key = S.key('glove');
    const apply = () => {
      if (st.n > 0) S.buff(u, { key, mods: { aspd: step * st.n }, persist: true, allowDead: true, refresh: 'replace' });
      else battle.removeBuff(u, key);
    };
    S.every(1, () => {
      if (!onField(u)) return;
      if (u.deploySeq !== st.seq) { st.seq = u.deploySeq; st.n = 0; st.broken = false; }
      if (!st.broken && st.n < cap) { st.n++; apply(); }
    });
    S.on('damaged', (c) => {
      if (c.target !== u || !(c.amount > 0) || isHpLoss(c.dmg) || st.broken) return;
      st.n = 0;
      st.broken = true;
      apply();
    });
    S.on('deploy', (c) => {
      if (c.unit !== u) return;
      st.seq = u.deploySeq;
      st.n = 0;
      st.broken = false;
      apply();
    });
  },
  // 乌萨斯呼吸器: block_cnt_cell and atk_cell × stacks, cap layer_max. [ASSUMED] the deployment already in progress is
  // stack 1; the same deploySeq does not add another, and each later deployment adds one.
  // A lent copy is the autochess_share_equip_flag branch: one cell of block (ADDITION) and one cell of ATK
  // (MULTIPLIER), and it does not read or write the layer key. The owner's ON_OWNER_POST_BORN increment stays
  // on the owner's grant. [ASSUMED] the lent copy does not also run POST_BORN — that event is outside the share
  // branch, and applying it on top of the one cell would stack a second cell. The layer key is the wearer's
  // character blackboard, so a lent copy would not have raised the owner's count either way.
  act3autochess_equip_acarm138_global_buff(battle, u, p, S) {
    const block = num(p.block_cnt_cell);
    const atk = num(p.atk_cell);
    if (S.lent) {
      S.stat('breath', { blockCnt: block, ...directMods({ atk }) });
      return;
    }
    const cap = Math.max(1, Math.floor(num(p.layer_max, 1)));
    const st = { n: 0, seq: null };
    const apply = () => S.stat('breath', { blockCnt: block * st.n, ...directMods({ atk: atk * st.n }) });
    const add = (seq) => {
      if (st.seq === seq) return;
      st.seq = seq;
      if (st.n < cap) st.n++;
      apply();
    };
    if (onField(u)) add(u.deploySeq);
    S.on('deploy', (c) => { if (c.unit === u) add(u.deploySeq); });
  },
  // 多功能补剂: each non-proc damage adds temp_stack_count_add layers to each of the carrier's own active bonds, capped
  // per carrier/bond at temp_stack_count_max. The shared temporary ledger owns gameplay, display and conversion.
  act3autochess_equip_acarm131_global_buff(battle, u, p, S) {
    const add = Math.floor(num(p.temp_stack_count_add));
    const cap = Math.floor(num(p.temp_stack_count_max));
    if (!(add > 0) || !(cap > 0)) return;
    // Borrowing may expire and be granted again; neither earned layers nor the per-battle cap resets.
    const rt = runtime(battle);
    rt.supplementCounts ||= new WeakMap();
    if (!rt.supplementCounts.has(u)) rt.supplementCounts.set(u, new Map());
    const sources = rt.supplementCounts.get(u);
    if (!sources.has(S.tag)) sources.set(S.tag, new Map());
    const got = sources.get(S.tag);
    const player = () => battle.getPlayer(u.ownerId);
    onDamageEnemies(S, u, (_t, c) => {
      if (isProc(c.dmg)) return;
      const ps = player();
      if (!ps || !ps.bonds) return;
      for (const id of unitBonds(u)) {
        if (!bondActive(battle, u.ownerId, id)) continue;
        const b = ps.bonds[id];
        if (!b) continue;
        const have = got.get(id) || 0;
        const n = Math.min(add, cap - have);
        if (n <= 0) continue;
        const actual = battle.addTempLayers(u.ownerId, id, n);
        got.set(id, have + actual);
      }
    });
    // Disposing the scope only unsubscribes future damage triggers. Earned layers belong to the round pool.
  },
  // 伊比利亚骨刺刀: each non-proc damage also deals 1 + double_damage arts hits of atk_scale × ATK. Not bond-gated.
  // The template's AdvancedApplyDamage nodes are MAGICAL, _attackType ADDITION, _applyWay ALL: the riders that skip
  // ADDITION (奥术, 卡西米尔, 忍冬's 追凶, the knife itself) do not answer these hits (GitHub #1063 sweep).
  act3autochess_equip_acarm133_global_buff(battle, u, p, S) {
    const sc = num(p.atk_scale);
    const hits = 1 + Math.max(0, Math.floor(num(p.double_damage)));
    if (!(sc > 0) || !(hits > 0)) return;
    onDamageEnemies(S, u, (t, c) => {
      // not on an addition either (a module's arts rider such as 棘刺's LOR-X): the two would feed each other
      if (isProc(c.dmg) || damageAttackType(c.dmg) === 'ADDITION') return;
      for (let i = 0; i < hits && t.alive; i++) {
        battle.dealDamage(u, t, { amount: u.s.atk * sc, type: 'arts', attackType: 'ADDITION', applyWay: 'ALL', tags: procTags('bone') });
      }
    });
  },
  // 莱塔尼亚小鼓: a unit knocked out in attack range restores `sp`. [ASSUMED] 单位 is either side; the carrier's own
  // knock-out does not restore their own SP.
  act3autochess_equip_acarm134_ability(battle, u, p, S) {
    const sp = num(p.sp);
    if (!(sp > 0)) return;
    S.on('death', (c) => {
      const v = c.unit;
      if (!v || v === u || !onField(u) || !u.skill || !inAttackRange(u, v)) return;
      u.skill.gainSp(sp, 'item');
    });
  },
  // 可靠怀表: skill cost × sp_cost_scale (floor, at least sp_cost_min). [ASSUMED] copies stack by multiplying the
  // cost, and attack_speed −0.25 is that fraction of base ASPD during the skill, not −0.25 ASPD.
  act3autochess_equip_acarm137_global_buff(battle, u, p, S) {
    if (!u.skill || !(u.skill.baseSpCost > 0)) return;
    const scale = num(p.sp_cost_scale, 1);
    const minCost = Math.floor(num(p.sp_cost_min, 0));
    const frac = num(p.attack_speed);
    if (scale > 0 && scale !== 1) {
      u.skill.spCostMul *= scale;
      S.onDispose(() => { if (u.skill) u.skill.spCostMul /= scale; });
    }
    const raw = Math.floor(u.skill.baseSpCost * u.skill.spCostMul);
    if (minCost > 0 && raw < minCost) S.stat('spmin', { spCostFlat: minCost - raw });
    if (!frac) return;
    const key = S.key('slow');
    S.every(0.5, () => {
      if (u.skill && u.skill.active) S.buff(u, { key, duration: 0.6, mods: { aspd: num(u.base.aspd, 100) * frac }, refresh: 'replace' });
      else battle.removeBuff(u, key);
    }, { immediate: true });
  },
  // Named so the key is handled. The 麻痹 itself is the hammer runtime (big_hammer); applying it here would stack twice.
  act3autochess_equip_acarm140_global_buff() {},
  // 佣兵名牌: ATK and max HP per active bond of the player, cap max_layer. The same action
  // AutoChessAssignActiveGarrisonBondCntToBlackboard is on act1autochess_band2_buff (众志合一,
  // 「场上存在3、4或5种以上激活盟约」), whose count is activeBondIds — every active bond of the player,
  // not a garrison-only subset. The 0.5s poll is unchanged.
  act3autochess_equip_acarm141_global_buff(battle, u, p, S) {
    const atk = num(p.atk), hp = num(p.hp);
    const cap = Math.max(0, Math.floor(num(p.max_layer, 8)));
    if (!atk && !hp) return;
    S.every(0.5, () => {
      const n = Math.min(cap, activeBondIds(battle, u.ownerId).length);
      if (n > 0) S.stat('bonds', directMods({ atk: atk * n, hp: hp * n }));
      else battle.removeBuff(u, S.key('bonds'));
    }, { immediate: true });
  },
  // 瓶装烈性反应: damage × damage_scale against a target in an element burst (burstLock). Not +0.3 on top of 1.
  act3autochess_equip_acarm158_global_buff(battle, u, p, S) {
    const sc = num(p.damage_scale, 1);
    if (sc === 1) return;
    S.on('hit', (c) => {
      if (c.source !== u || !c.target || !c.dmg || c.dmg.type === 'element' || isProc(c.dmg)) return;
      if (c.target.s && c.target.s.flags.burstLock) c.dmg.mul *= sc;
    });
  },
  // 驱逐者警棍: damage × damage_scale against 晕眩 / 冻结 / 恐惧. flags.stun alone is not a stun.
  act3autochess_equip_acarm144_global_buff(battle, u, p, S) {
    const sc = num(p.damage_scale, 1);
    if (sc === 1) return;
    S.on('hit', (c) => {
      if (c.source !== u || !c.target || !c.dmg || c.dmg.type === 'element' || isProc(c.dmg)) return;
      if (hardControl(c.target)) c.dmg.mul *= sc;
    });
  },
  // 驱逐者瓦斯: stun / freeze / fear on an enemy in attack range lasts × (1 + one_minus_status_resistance).
  // 抵抗 still applies after this hook. Two carriers both extend the same application. [ASSUMED]
  act3autochess_equip_acarm143_ability(battle, u, p, S) {
    const extra = num(p.one_minus_status_resistance);
    if (!extra) return;
    S.on('beforeStatus', (c) => {
      if (!RIOT.has(c.status) || !c.target || c.target.side !== 'enemy' || !onField(u) || !inAttackRange(u, c.target)) return;
      const d = Number(c.duration);
      if (!(d > 0) || d === Infinity) return;
      c.duration = d * (1 + extra);
    });
  },
  // 不退者力场: 阻挡数 + block_cnt. Per enemy currently blocked, max HP and DEF + the cell ratios.
  act3autochess_equip_acarm147_global_buff(battle, u, p, S) {
    const block = num(p.block_cnt);
    const hp = num(p.hp_cell), def = num(p.def_cell);
    if (block) S.stat('block', { blockCnt: block });
    S.every(0.5, () => {
      const n = onField(u) && Array.isArray(u.blocking) ? u.blocking.length : 0;
      if (n > 0 && (hp || def)) S.stat('cell', directMods({ hp: hp * n, def: def * n }));
      else battle.removeBuff(u, S.key('cell'));
    }, { immediate: true });
  },
  // 动能加速器. Without have_splash_damage, each attack or heal adds attack_speed ASPD (cap layer_max). The fused
  // 轰击弩 sets have_splash_damage on this same buff: stacks grow on attacks only, and at the cap each attack has
  // `prob` to splash atk_scale × ATK physical damage on enemies within range_radius of a random enemy in range.
  act3autochess_equip_acarm149_global_buff(battle, u, p, S) {
    const step = num(p.attack_speed);
    const cap = Math.max(1, Math.floor(num(p.layer_max, 60)));
    const splash = p.have_splash_damage != null && num(p.have_splash_damage) !== 0;
    if (!step && !splash) return;
    let n = 0;
    let ready = -Infinity;
    const key = S.key('kine');
    const grow = () => {
      if (!step || n >= cap) return;
      n++;
      S.buff(u, { key, mods: { aspd: step * n }, persist: true, allowDead: true, refresh: 'replace' });
    };
    const burst = () => {
      if (!splash || n < cap || battle.time < ready || !chance(battle, num(p.prob))) return;
      ready = battle.time + num(p.splash_cd, 0.5);
      const cands = battle.enemiesInKeys(u.rangeKeys, u, u.profile);
      const t = battle.rng.pick(cands);
      if (!t) return;
      const amt = u.s.atk * num(p.atk_scale, 1);
      const r = num(p.range_radius, 1.5);
      for (const e of battle.enemiesInRadius(t.x, t.y, r)) {
        if (!e.alive) continue;
        battle.dealDamage({ source: u, target: e, amount: amt, type: 'phys', attackType: 'SPLASH', tags: procTags('kine') });
      }
    };
    S.on('attack', (c) => {
      if (c.attacker !== u) return;
      if (n >= cap) burst();
      else grow();
    });
    if (!splash) {
      S.on('heal', (c) => {
        if (c.source !== u || (c.opts && c.opts.regen) || !(c.amount > 0)) return;
        grow();
      });
    }
  },
  // 动能单手弩 / 动能轰击弩: prob to raise that attack's ATK to atk_scale ("该次攻击力提升至130%"), before DEF.
  // Template act3autochess_equip_acarm150_global_buff is ON_CALCULATE_DAMAGE → Dice → AtkScaleUp
  // (_atkScaleKey atk_scale, _overwriteAtkScale false: multiply the attack's existing scale). The live
  // blackboard is 1.3, so _cancelIfAtkScaleZero does not come up; a 0 scale still zeroes the hit.
  // Element gauges and item procs are skipped.
  act3autochess_equip_acarm150_global_buff(battle, u, p, S) {
    const pr = num(p.prob), sc = num(p.atk_scale, 1);
    if (!(pr > 0) || sc === 1) return;
    S.on('hit', (c) => {
      if (c.source !== u || !c.dmg || c.dmg.type === 'element' || isProc(c.dmg)) return;
      if (chance(battle, pr)) c.dmg.amount *= sc;
    });
  },
  // 汲取者之喙: heal self heal_scale × the damage dealt. can_double (the fused 镰) doubles that while the skill is on.
  act3autochess_equip_acarm152_global_buff(battle, u, p, S) {
    const sc = num(p.heal_scale);
    if (!(sc > 0)) return;
    const doubled = () => p.can_double != null && num(p.can_double) !== 0 && u.skill && u.skill.active;
    onDamageEnemies(S, u, (_t, c) => {
      if (isProc(c.dmg)) return;
      const amt = c.amount * sc * (doubled() ? 2 : 1);
      // Lifesteal. 遥 S2 splashes on her other heals and skips this one (§37.427).
      if (amt > 0) battle.heal({ source: u, target: u, amount: amt, self: true, lifesteal: true });
    });
  },
  // 汲取者之心: atk / attack_speed live on this buff. Lose hp_ratio_base of max HP per second (流失, never below 1).
  // can_double (the fused 镰) doubles all of that during the skill and sets 无法被治疗.
  act3autochess_equip_acarm153_global_buff(battle, u, p, S) {
    const atk = num(p.atk), aspd = num(p.attack_speed), ratio = num(p.hp_ratio_base);
    const doubled = () => p.can_double != null && num(p.can_double) !== 0 && u.skill && u.skill.active;
    const key = S.key('noheal');
    S.every(0.5, () => {
      const m = doubled() ? 2 : 1;
      const mods = { ...directMods({ atk: atk * m }) };
      if (aspd) mods.aspd = aspd * m;
      if (atk || aspd) S.stat('core', mods);
      if (m === 2) S.buff(u, { key, duration: 0.6, flags: { noHeal: true }, refresh: 'replace' });
      else battle.removeBuff(u, key);
    }, { immediate: true });
    if (ratio > 0) {
      S.every(1, () => {
        if (!onField(u)) return;
        const want = u.s.maxHp * ratio * (doubled() ? 2 : 1);
        const room = u.hp - 1;
        if (room > 0) battle.dealHPLose(u, Math.min(want, room));
      });
    }
  },
  act3autochess_equip_acarm156_global_buff(battle, u, p, S) {
    const sc = num(p.atk_scale);
    const regen = num(p.hp_recovery_per_sec_by_max_hp_ratio);
    if (regen) S.stat('regen', { hpRegenRatio: regen });
    if (!(sc > 0)) return;
    onDamageEnemies(S, u, (t, c) => {
      if (isProc(c.dmg) || damageAttackType(c.dmg) === 'ADDITION') return;
      battle.dealDamage(u, t, { amount: u.s.atk * sc, type: 'true', attackType: 'ADDITION', tags: procTags('pegasus') });
    });
  },
  // 不退者之盾 / 浓缩嗅盐 share this key. hp_ratio 0 cancels the CC list whenever the carrier is alive. A second
  // cancel-only hook on 浓缩嗅盐 (its BY_EFFECT installs the same one) does not change the outcome.
  act1autochess_equip_acarm059_global_buff(battle, u, p, S) {
    const thr = num(p.hp_ratio, 1);
    S.on('beforeStatus', (c) => { if (c.target === u && CC.has(c.status) && u.hpRatio > thr) c.cancel = true; });
  },
  // 驱逐者防暴装备: while the skill is on, a stun / freeze / fear just applied to an enemy in range has `prob` to be
  // passed to another enemy within 1.5 tiles. [ASSUMED] 1.5 — this buff has no radius; the passed status lasts
  // ab_buff_duration, not the original duration. The guard stops the copy from copying itself.
  act3autochess_equip_acarm145_ability(battle, u, p, S) {
    const pr = num(p.prob);
    const dur = num(p.ab_buff_duration, 3);
    if (!(pr > 0) || !(dur > 0)) return;
    const store = battleStore(battle, 'items:riot', () => ({ busy: false }));
    S.on('statusApplied', (c) => {
      if (store.busy || !c.entered || !RIOT.has(c.status) || !c.target || c.target.side !== 'enemy') return;
      if (!onField(u) || !u.skill || !u.skill.active || !inAttackRange(u, c.target)) return;
      if (!chance(battle, pr)) return;
      const near = battle.enemiesInRadius(c.target.x, c.target.y, 1.5).filter((e) => e !== c.target && e.alive);
      const t = battle.rng.pick(near);
      if (!t) return;
      store.busy = true;
      try { battle.applyStatus(t, c.status, { duration: dur, source: u }); }
      finally { store.busy = false; }
    });
  },
  // 不退者卫护系统: skill start attracts enemies within range_radius for attract_duration.
  act3autochess_equip_acarm148_global_buff(battle, u, p, S) {
    const dur = num(p.attract_duration);
    const r = num(p.range_radius);
    if (!(dur > 0) || !(r > 0)) return;
    S.on('skillStart', (c) => {
      if (c.unit !== u || !onField(u)) return;
      for (const e of battle.enemiesInRadius(u.x, u.y, r)) {
        if (e.alive) battle.applyStatus(e, 'attract', { duration: dur, source: u, point: { x: u.x, y: u.y } });
      }
    });
  },
  // Marker buffs. The numbers live on the sibling buff (145 splash duration, 148 attract, 149 splash, 152/153 can_double).
  act3autochess_equip_acarm145_global_buff() {},
  act3autochess_equip_acarm148_ability() {},
  act3autochess_equip_acarm151_ability() {},
  act3autochess_equip_acarm154_global_buff() {},
};

// Dispatch on effectId. Internal visual effect labels are stable event identifiers.
const BY_EFFECT = {
  // 精准狙击镜: damage ×damage_scale against targets ≥ radius tiles away
  eff_acarm063(battle, u, rec, S) {
    const p = bp(rec, 'act1autochess_equip_acarm063_global_buff');
    if (!p) return;
    const r = num(p.radius, 3), sc = num(p.damage_scale, 1);
    S.on('hit', (c) => {
      if (c.source !== u || !c.target || c.target.side !== 'enemy' || c.dmg.type === 'element') return;
      if (hypot(c.target.x - u.x, c.target.y - u.y) >= r - 1e-6) c.dmg.mul *= sc;
    });
  },
  // 炎国短刀: each skill activation +atk (≤ atk_buff_cnt stacks) — one 直接乘算 bonus of atk × stacks
  eff_acarm040(battle, u, rec, S) {
    const p = bp(rec, 'act1vautochess_equip_acarm024_global_buff');
    if (!p) return;
    let n = 0;
    const cap = Math.max(1, Math.floor(num(p.atk_buff_cnt, 10)));
    S.on('skillStart', (c) => {
      if (c.unit !== u || n >= cap || !chance(battle, num(p.prob, 1))) return;
      n++;
      S.stat('stacks', directMods({ atk: num(p.atk) * n }));
    });
  },
  // 迅捷作战粮: on deploy SP += sp_each_person × (1 + other operators sharing a bond)
  eff_acarm051(battle, u, rec, S) {
    const p = bp(rec, 'act1autochess_equip_acarm051_global_buff');
    const each = p ? num(p.sp_each_person) : 0;
    if (!(each > 0)) return;
    S.on('deploy', (c) => {
      if (c.unit !== u || !u.skill) return;
      const mine = unitBonds(u);
      let n = 0;
      if (mine.length) {
        for (const a of battle.allyUnits) {
          if (a === u || a.kind !== 'op' || a.ownerId !== u.ownerId || a.removed) continue;
          if (!(c.initial ? !a.removed : onField(a))) continue;
          if (unitBonds(a).some((b) => mine.includes(b))) n++;
        }
      }
      u.skill.gainSp(each * (1 + n), 'item');
    });
  },
  // 歌利亚头盔: HP +init_max_hp; deploy with no operator on the tile in front ⇒ HP +ex_max_hp (until it leaves)
  eff_acarm049(battle, u, rec, S) {
    const p = bp(rec, 'act1autochess_equip_acarm049_global_buff');
    if (!p) return;
    if (num(p.init_max_hp)) S.stat('hp', directMods({ hp: num(p.init_max_hp) }));
    const ex = num(p.ex_max_hp);
    if (!ex) return;
    const key = S.key('front');
    const check = (initial) => {
      const [fr, fc] = frontTile(u);
      let occupied = false;
      for (const a of battle.allyUnits) {
        if (a === u || a.kind !== 'op' || a.removed) continue;
        const here = initial ? a.homeR === fr && a.homeC === fc : onField(a) && a.tileR === fr && a.tileC === fc;
        if (here) { occupied = true; break; }
      }
      if (!occupied) S.buff(u, { key, mods: directMods({ hp: ex }), refresh: 'replace' });
      else battle.removeBuff(u, key);
    };
    S.on('deploy', (c) => { if (c.unit === u) check(!!c.initial); });
    if (onField(u)) check(false);
  },
  // 突袭手雷: within `duration` s after each deploy, attacks stun the target `stun` s
  eff_acarm064(battle, u, rec, S) {
    const p = bp(rec, 'act1autochess_equip_acarm064_global_buff');
    if (!p) return;
    const win = num(p.duration), st = num(p.stun);
    if (!(win > 0 && st > 0)) return;
    onAttackEnemies(S, u, (t) => { if (battle.time - u.deployedAt <= win + 1e-9) battle.applyStatus(t, 'stun', { duration: st, source: u }); });
  },
  // 伪装服: first damage taken in the battle ⇒ 隐匿 `duration` s (a 流失 is not 受到伤害: attack.js isHpLoss)
  eff_acarm055(battle, u, rec, S) {
    const p = bp(rec, 'act2autochess_equip_acarm055_global_buff');
    const d = p ? num(p.duration) : 0;
    if (!(d > 0)) return;
    let used = false;
    S.on('damaged', (c) => {
      if (used || c.target !== u || !(c.amount > 0) || !u.alive || isHpLoss(c.dmg)) return;
      used = true;
      battle.applyStatus(u, 'stealth', { duration: d, source: u });
      fxOn(battle, 'camouflage', u, 'item:chess_item_4_04_e', rec.id, { duration: d });
    });
  },
  // 卡西米尔竞技旗: damage ×damage_scale for `interval` s after each deploy, then −damage_scale_minus every ex_interval s
  eff_acarm119(battle, u, rec, S) {
    const p = bp(rec, 'act2autochess_equip_acarm120_global_buff');
    if (!p) return;
    const sc = num(p.damage_scale, 1), win = num(p.interval, 15), step = Math.max(0.1, num(p.ex_interval, 0.5)), minus = num(p.damage_scale_minus);
    S.on('hit', (c) => {
      if (c.source !== u || c.dmg.type === 'element') return;
      const t = battle.time - u.deployedAt;
      let m = sc;
      if (t > win + 1e-9) m = minus < 0 ? Math.max(1, sc + minus * Math.ceil((t - win) / step - 1e-9)) : 1;
      if (m !== 1) c.dmg.mul *= m;
    });
  },
  // 护盾无人机: heals ⇒ prob: target gets 1 shield layer (≤ max_stack_cnt)
  eff_acarm061(battle, u, rec, S) {
    const p = bp(rec, 'act1autochess_equip_acarm061_global_buff');
    if (!p) return;
    const pr = num(p.prob), cap = Math.max(1, Math.floor(num(p.max_stack_cnt, 1)));
    S.on('heal', (c) => {
      if (c.source !== u || !c.target || (c.opts && (c.opts.regen || c.opts.self)) || !(c.amount > 0)) return;
      const cur = c.target.findBuff(SHIELD_KEY);
      if (cur && cur.shieldHits >= cap) return;
      if (!chance(battle, pr)) return;
      if (addShieldLayer(battle, c.target, SHIELD_KEY, cap)) fxOn(battle, 'shield', c.target, 'item:chess_item_4_11_e', rec.id);
    });
  },
  // M3茧甲: knocked down in battle ⇒ 立刻复活 (max_respawn_cnt per battle) — PRTS's form: the knock-out stands (its
  // 被击倒时 effects run) and the carrier redeploys at once, free, where it lies (reviveNow; in place until 0.2.0)
  eff_acarm068(battle, u, rec, S) {
    const p = bp(rec, 'act1autochess_equip_acarm068_global_buff');
    const max = p ? Math.floor(num(p.max_respawn_cnt, 1)) : 0;
    if (!(max > 0)) return;
    let used = 0;
    S.on('death', (c) => {
      if (c.unit !== u || used >= max || !reviveNow(battle, c, 'item')) return;
      used++;
      fxOn(battle, 'revive', u, 'item:chess_item_4_12_e', rec.id, { left: max - used });
    }, PRIO_RESPAWN); // a knock-out: after every 不死 (the hammer's lock), whatever the equip order (header)
  },
  // 谢拉格不融冰: on damage prob ⇒ 寒冷 `cold` s
  eff_acarm062(battle, u, rec, S) {
    const p = bp(rec, 'act1vautochess_equip_acarm003_global_buff');
    if (!p) return;
    const pr = num(p.prob), d = num(p.cold);
    if (pr > 0 && d > 0) onDamageEnemies(S, u, (t) => { if (chance(battle, pr)) battle.applyStatus(t, 'cold', { duration: d, source: u }); });
  },
  // 双模机械臂: physical/arts damage becomes 弱点伤害 (whichever type the target resists less)
  eff_acarm067(battle, u, rec, S) {
    S.on('hit', (c) => { if (c.source === u) weaknessRetype(c.dmg, u, c.target); }, 5);
  },
};

/** 浓缩嗅盐 "免疫晕眩、冻结等特殊状态" — research 04 §4 list (stun/freeze/sleep/levitate/palsy). 寒冷 is a debuff, not a
 * control state: it still applies, but the freeze of a second 寒冷 is itself a `freeze` status and is cancelled. */
const CC = new Set(['stun', 'freeze', 'sleep', 'levitate', 'palsy']);
const SHIELD_KEY = 'item:shield_drone';

/**
 * 弱点伤害 (双模机械臂, band 陈 以己之长): a physical or arts DamageInfo from `source` becomes whichever of the two types
 * `target` resists less (the mitigation formula of attack.js mitigate, incl. the source's ignore stats). Mutates `dmg.type`.
 */
export function weaknessRetype(dmg, source, target) {
  if (!dmg || !target || !target.s || (dmg.type !== 'phys' && dmg.type !== 'arts')) return;
  const ph = mitigated(dmg.amount, 'phys', target, source, dmg);
  const ar = mitigated(dmg.amount, 'arts', target, source, dmg);
  const best = ar > ph + 1e-9 ? 'arts' : ph > ar + 1e-9 ? 'phys' : dmg.type;
  if (best !== dmg.type) dmg.type = best;
}

/**
 * "获得1层护盾（最多`cap`层）": one shield layer (negates one damage instance) under buff `key`. Returns true when a
 * layer was added (false at the cap).
 */
export function addShieldLayer(battle, target, key, cap = 1) {
  if (!target || !target.alive) return false;
  const cur = target.findBuff(key);
  const have = cur ? cur.shieldHits || 0 : 0;
  if (have >= cap) return false;
  battle.addBuff(target, { key, shieldHits: have + 1, visible: true, refresh: 'replace' });
  return true;
}

function behaviourKey(itemId) {
  const eff = itemEffectKey(itemId);
  return eff != null && Object.hasOwn(BY_EFFECT, eff) ? eff : null;
}
/** The BY_EFFECT behaviour of item `itemId` (behaviourKey), or null. */
function effectBehaviour(itemId) {
  const eff = behaviourKey(itemId);
  return eff == null ? null : BY_EFFECT[eff];
}

/** The effectIds with a hand-written battle behaviour (BY_EFFECT; tests). */
export const BATTLE_EFFECT_IDS = Object.freeze(Object.keys(BY_EFFECT));
/** The BY_EFFECT key item `itemId` dispatches to, or null (tests: test/versions-keying.test.js). */
export const battleEffectOf = (itemId) => behaviourKey(itemId);
export const hammerKeys = () => { hammerInfo(''); return [...HAMMERS.keys()].filter((k) => k !== '__none__'); };

/** Does this record have a battle part? (stat buffs, known buff behaviours, hammer specials, item behaviours) */
export function hasBattleEffect(rec) {
  if (!rec || rec.itemType !== 'EQUIP') return false;
  if (effectBehaviour(rec.id) || hammerInfo(itemKeyOf(rec.id))) return true;
  return buffsOf(rec).some((b) => b.bbKey === STEAM_BUFF || STAT_BUFFS.has(b.bbKey) || BY_BUFF[b.bbKey]);
}

// =====================================================================================================================
// grants

/**
 * Install the battle effects of item `itemId` on `u`. `lent` grants use their own buff keys (`@lend`).
 * Returns the grant `{ id, key, lent, dispose() }` or null when the item has no battle part.
 */
export function installItem(battle, u, itemId, { lent = false } = {}) {
  const rec = itemRecord(itemId);
  if (!isOp(u) || !hasBattleEffect(rec)) return null;
  const rt = runtime(battle);
  const gm = grantsOf(rt, u);
  const gid = lent ? `lend:${itemId}` : `own:${itemId}:${gm.size}`;
  // #902: a further own copy of the same item (two advanced 源石溶剂 on one operator) gets its own buff keys, so every copy
  // counts — before, the second copy's stat and drain buffs replaced the first's. [ASSUMED] equal copies stack: neither the
  // item texts nor the blackboards say otherwise, and the hammer specials and M3茧甲 already counted per copy. The first copy
  // keeps the plain tag; a lent copy keeps `@lend` (lending the same id again only refreshes it).
  const copies = lent ? 0 : [...gm.values()].filter((g) => !g.lent && g.id === itemId).length;
  const tag = lent ? '@lend' : copies ? `#${(rt.copySeq = (rt.copySeq || 0) + 1)}` : '';
  const S = new Scope(battle, u, `item:${itemId}${tag}`);
  S.lent = lent;
  const key = itemKeyOf(itemId);
  const grant = { gid, id: itemId, key, lent, scope: S, timer: null, dispose: null };
  grant.dispose = () => {
    if (S.disposed) return;
    S.dispose();
    if (grant.timer) grant.timer.cancel();
    if (gm.get(gid) === grant) gm.delete(gid);
  };
  gm.set(gid, grant);
  try {
    for (const b of buffsOf(rec)) {
      if (STAT_BUFFS.has(b.bbKey)) {
        const mods = statMods(b.p);
        if (mods) S.stat(`stat:${b.bbKey}`, mods);
      } else if (BY_BUFF[b.bbKey]) BY_BUFF[b.bbKey](battle, u, b.p, S);
    }
    const h = hammerInfo(key);
    if (h) {
      const hs = hammerAcquire(battle, rt, u);
      hs.own[h.type]++;
      if (!hs.params[h.type]) hs.params[h.type] = bp(rec, h.bbKey);
      hammerRefresh(battle, rt, u, hs);
      S.onDispose(() => { hs.own[h.type] = Math.max(0, hs.own[h.type] - 1); hammerRelease(battle, rt, u, hs); });
    }
    const steamBuff = bp(rec, STEAM_BUFF);
    if (steamBuff) {
      const hs = hammerAcquire(battle, rt, u);
      hs.steam++;
      if (!hs.steamP) hs.steamP = steamBuff;
      hammerRefresh(battle, rt, u, hs);
      S.onDispose(() => {
        hs.steam = Math.max(0, hs.steam - 1);
        hammerRelease(battle, rt, u, hs);
      });
    }
    const fx = effectBehaviour(itemId);
    if (fx) fx(battle, u, rec, S, grant);
  } catch (e) {
    battle._handlerError?.(`item:${itemId}`, u, e);
  }
  return grant;
}

/** Battle install: every operator's equipped items. Nearly free when nobody carries equipment. */
export function install(battle) {
  let any = false;
  for (const u of battle.allyUnits) if (u.kind === 'op' && itemsOf(u).length) { any = true; break; }
  if (!any) return;
  for (const u of battle.allyUnits) {
    if (u.kind !== 'op') continue;
    for (const id of itemsOf(u)) installItem(battle, u, id);
  }
}

/**
 * 萨尔贡 × 娜仁图亚 (P1): temporarily grant `toUnit` the battle effects of every item `fromUnit` carries with
 * tier ≤ maxTier (meta-only / consume items skipped) for `duration` s. Lending the same item id to the same unit again
 * refreshes its timer (no stacking, whoever lends it). Returns the number of item effects lent (new + refreshed).
 */
export function lendItemEffects(battle, fromUnit, toUnit, { maxTier = 5, duration = 60 } = {}) {
  if (!battle || !isOp(fromUnit) || !isOp(toUnit) || fromUnit === toUnit) return 0;
  if (!toUnit.alive || toUnit.removed) return 0;
  const dur = num(duration, 60);
  if (!(dur > 0)) return 0;
  const rt = runtime(battle);
  const gm = grantsOf(rt, toUnit);
  let n = 0;
  for (const id of itemsOf(fromUnit)) {
    const rec = itemRecord(id);
    if (!rec || num(rec.tier, 99) > maxTier || !hasBattleEffect(rec)) continue;
    let g = gm.get(`lend:${id}`);
    if (!g) g = installItem(battle, toUnit, id, { lent: true });
    if (!g) continue;
    if (g.timer) g.timer.cancel();
    g.until = battle.time + dur;
    g.timer = battle.after(dur, () => g.dispose());
    n++;
  }
  if (n) fxOn(battle, 'buff', toUnit, 'item:lend', 'lend', { from: fromUnit.id, n, duration: dur });
  return n;
}

/** Active grants of a unit (tests / UI): [{ id, key, lent, until? }]. */
export function itemGrants(battle, u) {
  const g = runtime(battle).grants.get(u);
  return g ? [...g.values()].map((x) => ({ id: x.id, key: x.key, lent: x.lent, until: x.until })) : [];
}
