// Merges (精锐), reward offers, item equip/replace/merge, consume-on-equip items (research 01 §7 + A1, 04 §2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERR, PHASE } from '../../shared/constants.js';
import { DATA, makeMatch, give, giveItem, checkInvariants, chessOfTier, legalTileFor } from './harness.js';

function prep(seed = 21, o = {}) {
  const h = makeMatch({ mode: 'solo', difficulty: 'NORMAL', seed, ...o }).start();
  h.toPrep(1, { band: 'band_upgrade' });
  h.setStage('act3autochess_m04');
  const ps = h.ps('p_0');
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean)]) if (p.kind === 'chess') ps.returnCopies(p);
  ps.board.clear();
  ps.hand.fill(null);
  ps.recompute();
  ps.funds = 100;
  return { h, m: h.m, ps };
}

/** Put chess `id` into shop slot 0 at its normal price. */
function stock(m, ps, id, slot = 0) {
  ps.shop.slots[slot] = { kind: 'chess', id, basePrice: m.gd.chessPrice(id), frozen: false, sold: false };
}

test('3 copies (board + hand + bought) merge into 1 elite on the board copy\'s tile; equipment returns; reward offer of tier level+1', () => {
  const { m, ps } = prep();
  const id = chessOfTier(1, (c) => c.position === 'MELEE').find((x) => m.pool.has(x));
  const cap = m.pool.cap(id);
  const a = give(m, ps, id, 'board', [9, 3]);
  a.dir = 'UP';
  const b = give(m, ps, id);
  const it1 = giveItem(m, ps, 'chess_item_1_01_e_a', 'temp');
  const it2 = giveItem(m, ps, 'chess_item_1_02_e_a', 'temp');
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: it1.uid, targetUid: a.uid }), { ok: true });
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: it2.uid, targetUid: b.uid }), { ok: true });
  stock(m, ps, id);
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
  const golden = DATA.chess[id].goldenId;
  // PRTS 卫戍协议/帮助: "若消耗已部署至作战区的干员，则发送至作战区对应位置"
  const elite = ps.board.get('9,3');
  assert.ok(elite && elite.id === golden, 'the elite took the consumed board copy\'s tile');
  assert.notEqual(elite.uid, a.uid, 'a new piece (the copy was destroyed)');
  assert.equal(elite.dir, 'UP', 'with that copy\'s facing');
  assert.ok(!ps.hand.some((p) => p && p.kind === 'chess'), 'no chess left in the hand');
  assert.equal(ps.deployCount, 1, 'the deploy count is unchanged');
  assert.equal(elite.poolCopies, 3);
  assert.equal(m.pool.left(id), cap - 3);
  assert.equal(ps.countCopies(id), 0);
  assert.ok(ps.temp.some((p) => p && p.uid === it1.uid) && ps.temp.some((p) => p && p.uid === it2.uid), 'equipment returned to the equipment row');
  assert.equal(elite.items.length, 0);
  assert.equal(ps.stats.merges, 1);
  const offer = ps.privateView().shop.rewardOffer;
  assert.ok(offer);
  assert.equal(offer.tier, Math.min(ps.shop.level + 1, 6));
  assert.equal(offer.slots.length, 3);
  for (const s of offer.slots) { assert.equal(s.price, 0); assert.equal(DATA.chess[s.id].tier <= offer.tier, true); }
  // take one reward (free), the offer is consumed
  const funds = ps.funds;
  const pick = offer.slots[1].id;
  assert.deepEqual(m.handle('p_0', { t: 'g.reward', idx: 1 }), { ok: true });
  assert.equal(ps.funds, funds);
  assert.ok(ps.hand.some((p) => p && p.id === pick) || ps.hand.some((p) => p && p.id === DATA.chess[pick].goldenId));
  assert.equal(ps.privateView().shop.rewardOffer, null);
  assert.deepEqual(m.handle('p_0', { t: 'g.reward', idx: 0 }).error, ERR.BAD_TARGET);
  checkInvariants(m);
  m.dispose();
});

test('elites never merge; 星极 merges with 2 copies; a full hand refuses the merge-completing copy too (GitHub #82)', () => {
  const { m, ps } = prep(22);
  const id = chessOfTier(2).find((x) => m.pool.has(x) && x !== 'chess_char_2_18_a');
  const golden = DATA.chess[id].goldenId;
  give(m, ps, golden);
  give(m, ps, golden);
  stock(m, ps, golden);
  m.handle('p_0', { t: 'g.buy', slot: 0 });
  assert.equal(ps.hand.filter((p) => p && p.id === golden).length, 3, 'three elites stay three elites');
  // 星极 (chess_char_2_18_a) upgradeNum 2
  if (m.pool.has('chess_char_2_18_a')) {
    give(m, ps, 'chess_char_2_18_a');
    stock(m, ps, 'chess_char_2_18_a');
    m.handle('p_0', { t: 'g.buy', slot: 0 });
    assert.ok(ps.hand.some((p) => p && p.id === DATA.chess.chess_char_2_18_a.goldenId), '星极 elite after 2 copies');
  }
  // full hand + 2 copies in the hand: the 3rd copy is refused like any purchase (PRTS 卫戍协议/帮助 §手牌区 "当常规手牌区
  // 全满无空位时，玩家将无法执行使手牌溢出的操作" — "例如招募/购入"; GitHub #82); a sale frees a slot, then the purchase
  // completes the merge (the elite in the hand)
  for (const p of ps.hand) if (p) ps.returnCopies(p);
  ps.hand.fill(null);
  const x = chessOfTier(1).filter((c) => m.pool.has(c));
  const target = x[0];
  give(m, ps, target);
  give(m, ps, target);
  for (let i = 1; ps.hand.some((p) => p == null); i++) give(m, ps, x[i]);
  assert.ok(ps.hand.every(Boolean));
  stock(m, ps, x[20] || x[x.length - 1], 1);
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 1 }), { error: ERR.HAND_FULL });
  stock(m, ps, target, 0);
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { error: ERR.HAND_FULL }, 'the merge-completing copy too');
  assert.ok(!ps.hand.some((p) => p && p.id === DATA.chess[target].goldenId));
  const filler = ps.hand.find((p) => p && p.id !== target);
  assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: filler.uid }), { ok: true });
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
  assert.ok(ps.hand.some((p) => p && p.id === DATA.chess[target].goldenId));
  assert.equal(ps.hand.filter(Boolean).length, 8, '10 − the sold filler − 2 copies + the elite');
  assert.ok(ps.tempEmpty);
  checkInvariants(m);
  m.dispose();
});

test('merge from two board copies with a full hand (a gained copy; a purchase is refused): the elite inherits the rightmost tile in its row (no overflow, one tile freed)', () => {
  const { m, ps } = prep(23);
  const ids = chessOfTier(1, (c) => c.position === 'MELEE').filter((c) => m.pool.has(c));
  const id = ids[0];
  const a = give(m, ps, id, 'board', [9, 4]);
  const b = give(m, ps, id, 'board', [9, 3]);
  a.dir = 'LEFT';
  b.dir = 'DOWN';
  const others = chessOfTier(2).filter((c) => m.pool.has(c));
  for (let i = 0; ps.hand.some((p) => p == null); i++) give(m, ps, others[i]);
  stock(m, ps, id);
  assert.equal(ps.deployCount, 2);
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { error: ERR.HAND_FULL }, 'a full hand refuses the purchase (GitHub #82)');
  assert.ok(ps.acquireChess(id, { source: 'grant' }), 'a gain (an effect\'s grant) completes the merge');
  const elite = ps.board.get('9,4');
  assert.ok(elite && elite.id === DATA.chess[id].goldenId, 'the elite stands on (9,4)');
  assert.equal(elite.dir, 'LEFT', 'with the facing of the copy that stood there');
  assert.ok(!ps.board.has('9,3'), 'the other copy\'s tile is free');
  assert.equal(ps.deployCount, 1, 'two deployed copies became one deployed elite');
  assert.ok(ps.tempEmpty, 'nothing overflowed');
  assert.equal(ps.hand.filter(Boolean).length, 10, 'the full hand is untouched');
  assert.deepEqual(m.handle('p_0', { t: 'g.ready', ready: true }), { ok: true });
  checkInvariants(m);
  m.dispose();
});

test('a promotion offer left unpicked lapses at the end of its prep: nothing is picked for the player, the next prep shows none (official tip, §37.339)', () => {
  const { h, m, ps } = prep(25);
  ps.pushRewardOffer('merge');
  const offer = ps.offers[0];
  assert.equal(ps.offerDue(offer), ps.prepsEnded, 'queued before Ready: due at this prep');
  const owned = ps.allChess().length;
  // a queued offer never blocks Ready (「晋级的特殊奖励无法被刷新、冻结，也不会保留至下一回合」)
  assert.deepEqual(m.handle('p_0', { t: 'g.ready', ready: true }), { ok: true });
  h.run(() => m.phase !== PHASE.PREP);
  assert.equal(ps.offers.length, 0, 'lapsed at the prep end');
  assert.equal(ps.privateView().shop.rewardOffer, null);
  assert.equal(ps.allChess().length, owned, 'no operator was picked for the player');
  h.drive(() => m.phase === PHASE.PREP && m.round === 2);
  assert.equal(ps.offers.length, 0, 'not shown again in the next prep');
  assert.equal(m.handle('p_0', { t: 'g.reward', idx: 0 }).error, ERR.BAD_TARGET);
  checkInvariants(m);
  m.dispose();
});

test('displayed operator rewards survive stock exhaustion, respect a full hand and lapse at the prep end', () => {
  const { h, m, ps } = prep(24);
  ps.pushRewardOffer('merge');
  const offer = ps.offers[0];
  const id0 = offer.slots[0].id;
  const taken = m.pool.take(id0, 100);
  assert.deepEqual(m.handle('p_0', { t: 'g.reward', idx: 0 }), { ok: true });
  assert.equal(m.pool.entries.get(id0).left, -1);
  m.pool.give(id0, taken);
  ps.pushRewardOffer('merge', { ids: [id0] });
  const others = chessOfTier(3).filter((c) => m.pool.has(c) && !offer.slots.some((s) => s.id === c));
  for (let i = 0; ps.hand.some((p) => p == null); i++) give(m, ps, others[i]);
  assert.deepEqual(m.handle('p_0', { t: 'g.reward', idx: 0 }), { error: ERR.HAND_FULL });
  ps.hand[0] && ps.returnCopies(ps.hand[0]);
  ps.hand[0] = null;
  ps.recompute();
  assert.deepEqual(m.handle('p_0', { t: 'g.ready', ready: true }), { ok: true });
  h.sched.runNext();
  h.sched.runNext();
  // queued before Ready, it lapses with this prep (the official tip, §37.339)
  assert.equal(ps.offers.length, 0, 'offer gone at prep end');
  checkInvariants(m);
  m.dispose();
});

test('equipment: max 2 (a third replaces the oldest), identical normal items merge into golden — also when equipped', () => {
  const { m, ps } = prep(25);
  const id = chessOfTier(3).find((c) => m.pool.has(c));
  const a = give(m, ps, id);
  const i1 = giveItem(m, ps, 'chess_item_1_01_e_a', 'temp');
  const i2 = giveItem(m, ps, 'chess_item_1_02_e_a', 'temp');
  const i3 = giveItem(m, ps, 'chess_item_3_03_e_a', 'temp');
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: i1.uid, targetUid: a.uid }), { ok: true });
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: i2.uid, targetUid: a.uid }), { ok: true });
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: i3.uid, targetUid: a.uid }), { ok: true });
  assert.deepEqual(a.items.map((x) => x.id), ['chess_item_1_02_e_a', 'chess_item_3_03_e_a'], 'oldest replaced (destroyed)');
  assert.ok(!ps.find(i1.uid), 'the replaced item is gone');
  // equip a second 坚守盾牌 onto the same carrier → merges into the golden version in the equipment row
  const i4 = giveItem(m, ps, 'chess_item_1_02_e_a', 'temp');
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: i4.uid, targetUid: a.uid }), { ok: true });
  assert.ok(ps.temp.some((p) => p && p.id === 'chess_item_1_02_e_b'), 'golden item in the equipment row');
  assert.ok(!a.items.some((x) => x.id === 'chess_item_1_02_e_a'));
  assert.equal(ps.stats.itemMerges, 1);
  const i5 = giveItem(m, ps, 'chess_item_2_03_e_a', 'temp');
  ps.shop.slots[0] = { kind: 'item', id: i5.id, basePrice: 2, frozen: false, sold: false };
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
  assert.ok(ps.temp.some((p) => p && p.id === 'chess_item_2_03_e_b'));
  assert.ok(!ps.find(i5.uid));
  // golden items never merge again; non-mergeable items (upgradeNum 100) never merge
  const g2 = giveItem(m, ps, 'chess_item_2_03_e_b', 'temp');
  ps.checkItemMerges();
  assert.equal([...ps.hand, ...ps.temp].filter((p) => p && p.id === 'chess_item_2_03_e_b').length, 2);
  void g2;
  // bad targets
  const it = ps.temp.find((p) => p && p.kind === 'item');
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: it.uid, targetUid: it.uid }).error, ERR.BAD_TARGET);
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: a.uid, targetUid: a.uid }).error, ERR.BAD_TARGET);
  checkInvariants(m);
  m.dispose();
});

test('变形同构体 grants the bond of the other equipped item (bond counting)', () => {
  const { m, ps } = prep(26);
  const id = chessOfTier(1, (c) => !c.bonds.includes('victoriaShip') && c.position === 'MELEE').find((c) => m.pool.has(c));
  const a = give(m, ps, id, 'board', [9, 3]);
  const iso = giveItem(m, ps, 'chess_item_6_03_e_a', 'temp');
  const hammer = giveItem(m, ps, 'chess_item_1_01_e_a', 'temp');
  const before = ps.bonds.victoriaShip ? ps.bonds.victoriaShip.count : 0;
  m.handle('p_0', { t: 'g.equip', itemUid: iso.uid, targetUid: a.uid });
  m.handle('p_0', { t: 'g.equip', itemUid: hammer.uid, targetUid: a.uid });
  assert.equal(ps.bonds.victoriaShip.count, before + 1, 'wearer counts as a 维多利亚 member');
  m.dispose();
});

test('consume-on-equip: coin, bond layers, deployment cap and promotion', () => {
  const { m, ps } = prep(27);
  const id = chessOfTier(2).find((c) => m.pool.has(c));
  const a = give(m, ps, id);
  ps.funds = 0;
  const coin = giveItem(m, ps, 'chess_item_1_03_e_a', 'temp');
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: coin.uid, targetUid: a.uid }), { ok: true });
  assert.equal(ps.funds, 1);
  assert.equal(a.items.length, 0, 'consumed, no slot used');
  assert.ok(!ps.find(coin.uid));
  const tag = giveItem(m, ps, 'chess_item_1_04_e_b', 'temp');
  m.handle('p_0', { t: 'g.equip', itemUid: tag.uid, targetUid: a.uid });
  for (const b of DATA.chess[id].bonds) assert.equal(ps.layers[b], 6, `${b} +6 layers (无需激活)`);
  const hr = giveItem(m, ps, 'chess_item_6_02_e_a', 'temp');
  m.handle('p_0', { t: 'g.equip', itemUid: hr.uid, targetUid: a.uid });
  assert.equal(ps.deployCap, 9);
  const holo = giveItem(m, ps, 'chess_item_5_04_e_b', 'temp');
  m.handle('p_0', { t: 'g.equip', itemUid: holo.uid, targetUid: a.uid });
  assert.equal(a.id, DATA.chess[id].goldenId, 'golden 博士投影 promotes immediately');
  assert.equal(a.poolCopies, 3);
  const holo2 = giveItem(m, ps, 'chess_item_5_04_e_b', 'temp');
  assert.equal(m.handle('p_0', { t: 'g.equip', itemUid: holo2.uid, targetUid: a.uid }).error, ERR.BAD_TARGET, 'already elite');
  // normal 博士投影: stays equipped, promotes at the next round start
  const b = give(m, ps, chessOfTier(3).find((c) => m.pool.has(c)));
  const holo3 = giveItem(m, ps, 'chess_item_5_04_e_a', 'temp');
  m.handle('p_0', { t: 'g.equip', itemUid: holo3.uid, targetUid: b.uid });
  assert.equal(b.items.length, 1);
  checkInvariants(m);
  m.handle('p_0', { t: 'g.ready', ready: true });
  const h = { sched: m.sched };
  h.sched.runUntil(() => m.phase === PHASE.PREP && m.round === 2, { maxSteps: 1e6 });
  // the bot-free solo round needs a combat → it ran; now at R2
  assert.ok(m.gd.isGolden(b.id), 'promoted at the round start');
  assert.equal(b.items.length, 0);
  checkInvariants(m);
  m.dispose();
});

test('item merge with a full equipment row: the golden item waits in the overflow queue', () => {
  const { m, ps } = prep(29);
  const id = chessOfTier(3).find((c) => m.pool.has(c));
  const carrier = give(m, ps, id, 'board', [10, 3]);
  const twin = giveItem(m, ps, 'chess_item_1_02_e_a', 'temp');
  const keep = giveItem(m, ps, 'chess_item_1_01_e_a', 'temp');
  ps._detach(ps.find(twin.uid));
  ps._detach(ps.find(keep.uid));
  carrier.items.push(keep, twin);
  const fill = chessOfTier(1).filter((c) => m.pool.has(c));
  for (let i = 0; ps.hand.some((p) => p == null); i++) give(m, ps, fill[i]);
  const gear = Object.values(DATA.items).filter((i) => i.kind === 'passive' && !i.isGolden && i.tier >= 3);
  for (const item of gear.slice(0, 5)) giveItem(m, ps, item.itemId ?? item.id, 'temp');
  ps.recompute();
  const got = ps.acquireItem('chess_item_1_02_e_a', { source: 'grant' });
  assert.ok(got && got.id === 'chess_item_1_02_e_b', 'the merge produced the golden item');
  assert.deepEqual(carrier.items.map((x) => x.id), ['chess_item_1_01_e_a']);
  assert.equal(ps.temp[5], got, 'the golden item waits behind the visible window');
  assert.ok(!ps.find(twin.uid), 'the twin was consumed');
  assert.equal(ps.stats.itemMerges, 1);
  checkInvariants(m);
  m.dispose();
});

test('a full bench can exchange a summoner for a non-summoner and release the summon slot', () => {
  const { m, ps } = prep(24);
  const owner = give(m, ps, 'chess_char_3_14_a');
  const [row, col] = legalTileFor(m, ps, owner.id);
  const to = { area: 'board', row, col };
  const deploy = (uid) => m.handle('p_0', { t: 'g.move', uid, to, dir: 'UP' });
  assert.deepEqual(deploy(owner.uid), { ok: true });
  const token = ps.hand.find((p) => p?.ownerUid === owner.uid);
  assert.equal(token.id, 'token_10028_vigil_wolf');
  const ids = chessOfTier(1).filter((id) => m.pool.has(id) && !m.gd.placeableTokens(id).length);
  for (let i = 0; ps.hand.includes(null); i++) give(m, ps, ids[i]);
  const substitute = ps.hand.find((p) => p.kind === 'chess' && ps._legal(p, row, col));
  const slot = ps.hand.indexOf(substitute);
  assert.deepEqual(deploy(substitute.uid), { ok: true });
  assert.equal(ps.hand[slot], owner);
  assert.equal(ps.board.get(`${row},${col}`), substitute);
  assert.equal(ps.find(token.uid), null);
  assert.equal(ps.hand.filter((p) => !p).length, 1);
  checkInvariants(m);
  m.dispose();
});

test('equipment: the replace dialog picks WHICH equipped item a third one destroys (g.equip replaceUid); equipped items are otherwise locked (g.destroy refused)', () => {
  const { m, ps } = prep(26);
  const a = give(m, ps, chessOfTier(3).find((c) => m.pool.has(c)));
  const i1 = giveItem(m, ps, 'chess_item_1_01_e_a', 'temp');
  const i2 = giveItem(m, ps, 'chess_item_1_02_e_a', 'temp');
  const i3 = giveItem(m, ps, 'chess_item_3_03_e_a', 'temp');
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: i1.uid, targetUid: a.uid }), { ok: true });
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: i2.uid, targetUid: a.uid }), { ok: true });
  // equipped items cannot be destroyed directly
  assert.deepEqual(m.handle('p_0', { t: 'g.destroy', uid: i1.uid }), { error: ERR.BAD_TARGET, detail: 'equipped items are locked' });
  assert.deepEqual(a.items.map((x) => x.uid), [i1.uid, i2.uid]);
  // a replaceUid that is not on the target changes nothing
  assert.equal(m.handle('p_0', { t: 'g.equip', itemUid: i3.uid, targetUid: a.uid, replaceUid: i3.uid }).error, ERR.BAD_TARGET);
  assert.ok(ps.temp.includes(i3), 'the new item stays in the equipment row');
  assert.deepEqual(a.items.map((x) => x.uid), [i1.uid, i2.uid]);
  // the player keeps the older item and replaces the newer one
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: i3.uid, targetUid: a.uid, replaceUid: i2.uid }), { ok: true });
  assert.deepEqual(a.items.map((x) => x.uid), [i1.uid, i3.uid]);
  assert.ok(!ps.find(i2.uid), 'the picked item was destroyed');
  // unequipped items can still be destroyed
  const i4 = giveItem(m, ps, 'chess_item_2_03_e_a', 'temp');
  assert.deepEqual(m.handle('p_0', { t: 'g.destroy', uid: i4.uid }), { ok: true });
  checkInvariants(m);
  m.dispose();
});

test('equipment: a consume-on-equip item on a full carrier replaces the picked item first and leaves the slot free; a refused 博士投影 keeps both (GitHub #263)', () => {
  // PRTS 卫戍协议/帮助 "达到上限强行佩戴会改为替换装备：指定一件已佩戴装备替换为将要佩戴的装备，并销毁被指定的装备"
  const { m, ps } = prep(27);
  const pool = chessOfTier(2).filter((c) => m.pool.has(c) && DATA.chess[c].bonds.length);
  let n = 0;
  /** A normal operator in the hand wearing two different plain items (older, newer). */
  const fullCarrier = (id = pool[n]) => {
    const a = give(m, ps, id);
    const [older, newer] = [['chess_item_1_01_e_a', 'chess_item_1_02_e_a'], ['chess_item_3_03_e_a', 'chess_item_1_05_e_a'], ['chess_item_3_06_e_a', 'chess_item_2_04_e_a'], ['chess_item_3_05_e_a', 'chess_item_3_02_e_a'], ['chess_item_2_01_e_a', 'chess_item_3_07_e_a']][n++]
      .map((itemId) => giveItem(m, ps, itemId));
    for (const it of [older, newer]) assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: it.uid, targetUid: a.uid }), { ok: true });
    assert.deepEqual(a.items.map((x) => x.uid), [older.uid, newer.uid]);
    return { a, older, newer };
  };
  const equip = (it, a, rep) => m.handle('p_0', { t: 'g.equip', itemUid: it.uid, targetUid: a.uid, ...(rep ? { replaceUid: rep.uid } : {}) });

  // the normal 博士投影 takes the slot of the item the player picked (the NEWER one), not the oldest
  let { a, older, newer } = fullCarrier();
  const holo = giveItem(m, ps, 'chess_item_5_04_e_a', 'temp');
  assert.deepEqual(equip(holo, a, newer), { ok: true });
  assert.deepEqual(a.items.map((x) => x.uid), [older.uid, holo.uid], 'the pick destroyed, the older kept, 博士投影 equipped');
  assert.equal(ps.find(newer.uid), null);
  // 盟约之币: the pick is destroyed, the coin pays and is consumed — one item and a free slot are left
  ({ a, older, newer } = fullCarrier());
  const coin = giveItem(m, ps, 'chess_item_1_03_e_a', 'temp');
  const funds = ps.funds;
  assert.deepEqual(equip(coin, a, newer), { ok: true });
  assert.equal(ps.funds, funds + 1);
  assert.deepEqual(a.items.map((x) => x.uid), [older.uid], 'a free slot is left');
  assert.equal(ps.find(newer.uid), null);
  assert.equal(ps.find(coin.uid), null, 'the coin is consumed');
  // 随身身份牌 (picking the OLDER item): the layers go to the carrier's bonds, the newer item stays
  ({ a, older, newer } = fullCarrier());
  const card = giveItem(m, ps, 'chess_item_1_04_e_a', 'temp');
  const bond = DATA.chess[a.id].bonds[0];
  const layers = ps.layers[bond] || 0;
  assert.deepEqual(equip(card, a, older), { ok: true });
  assert.equal(ps.layers[bond], layers + 3);
  assert.deepEqual(a.items.map((x) => x.uid), [newer.uid]);
  assert.equal(ps.find(older.uid), null);
  // the golden 博士投影 promotes at once; the item not picked stays on the elite
  ({ a, older, newer } = fullCarrier());
  const gold = giveItem(m, ps, 'chess_item_5_04_e_b', 'temp');
  assert.deepEqual(equip(gold, a, older), { ok: true });
  assert.ok(DATA.chess[a.id].isGolden, 'promoted');
  assert.deepEqual(a.items.map((x) => x.uid), [newer.uid]);
  // refused (博士投影 — either quality — on an elite): nothing is destroyed, the order is kept, the item stays in the equipment row
  ({ a, older, newer } = fullCarrier(DATA.chess[pool[n]].goldenId));
  for (const id of ['chess_item_5_04_e_a', 'chess_item_5_04_e_b']) {
    const it = giveItem(m, ps, id, 'temp');
    for (const rep of [older, newer, null]) {
      assert.deepEqual(equip(it, a, rep), { error: ERR.BAD_TARGET, detail: 'already elite' }, id);
      assert.deepEqual(a.items.map((x) => x.uid), [older.uid, newer.uid], `${id}: both kept`);
    }
    assert.equal(ps.find(it.uid).area, 'temp');
    assert.deepEqual(m.handle('p_0', { t: 'g.destroy', uid: it.uid }), { ok: true });
  }
  checkInvariants(m);
  m.dispose();
});
