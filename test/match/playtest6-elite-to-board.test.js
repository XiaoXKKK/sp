// User playtest #6 follow-up — a merge's elite goes to the board when it consumed a deployed copy. The user (first-hand,
// official game): "官方就是合成精锐时，如果消耗了场上的干员，精锐会出现在场上那个位置". PRTS 卫戍协议/帮助 §干员的获得与精锐化:
// "不获得第3名干员，销毁已有的2名初始干员，发送1名【精锐】状态的该干员至手牌区（若消耗已部署至作战区的干员，则发送至作战区
// 对应位置）". Remake (server/match/player/acquire.js _mergeChess, board.js mergeTile): the elite takes the tile and facing of the
// most equipped deployed copy, then highest and rightmost on ties; a 突变细胞 carrier is
// destroyed before its gain, so its tile never counts; with no deployed copy it goes to the hand (overflow temp).
// Equipment returns to the equipment row ("干员晋级后已配发装备会回收至整备区"), the copies' summons are removed and the elite on
// the board gets its own stack (its loadout), the deploy count never grows, the reward offer is unchanged — for buys,
// rewards, effect grants, SETTLE merges. audit.js checks the rule in every audited match.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ERR, PHASE } from '../../shared/constants.js';
import { DATA, makeMatch, give, giveItem, checkInvariants, chessOfTier, legalTileFor } from './harness.js';
import { tileKey, mergeTile } from '../../server/match/board.js';
import { makeCtx } from '../../server/match/effectsMeta.js';
import { attachAudit } from '../../server/match/audit.js';
import { botPrep } from '../../server/match/bot.js';

const chess = (id) => (Object.hasOwn(DATA.chess, id) ? DATA.chess[id] : null);
const VIGIL = 'chess_char_3_14_a'; // 伺夜: talent summon 狼群 (a hand card)
const WOLF = 'token_10028_vigil_wolf';

function prep({ seed = 41, stageId = 'act3autochess_m04' } = {}) {
  const seats = [{ seat: 0, playerId: 'p_0', name: 'P0', isBot: false, connected: true }];
  const h = makeMatch({ mode: 'solo', difficulty: 'NORMAL', seats, seed }).start();
  h.toPrep(1, { band: 'band_upgrade' });
  h.setStage(stageId);
  const ps = h.ps('p_0');
  clean(ps);
  ps.funds = 100;
  return { h, m: h.m, ps };
}

function clean(ps) {
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean), ...ps.temp.filter(Boolean)]) if (p.kind === 'chess') ps.returnCopies(p);
  ps.board.clear();
  ps.hand.fill(null);
  ps.temp.fill(null);
  ps.recompute();
}

/** Put chess `id` into shop slot `slot` at its normal price. */
function stock(m, ps, id, slot = 0) {
  ps.shop.slots[slot] = { kind: 'chess', id, basePrice: m.gd.chessPrice(id), frozen: false, sold: false };
}

/** Deploy a copy of `id` on its next legal tile (reading order, skipping `skip`) with facing `dir`. */
function deploy(m, ps, id, dir = 'RIGHT', skip = new Set()) {
  const at = legalTileFor(m, ps, id, skip);
  assert.ok(at, `a legal tile for ${id}`);
  const p = give(m, ps, id, 'board', at);
  p.dir = dir;
  return p;
}

const meleeTier1 = (m) => chessOfTier(1, (c) => c.position === 'MELEE' && !m.gd.placeableTokens(c.chessId).length).filter((id) => m.pool.has(id) && m.gd.mergeCount(id) === 3);
const keyOf = (ps, p) => ps.find(p.uid)?.key ?? null;
const eliteOf = (ps, id) => ps.allChess().find((p) => p.id === chess(id).goldenId) ?? null;
const tokens = (ps, id) => [...ps.hand, ...ps.temp, ...ps.board.values()].filter((p) => p && p.kind === 'token' && (!id || p.id === id));

test('buy: one deployed copy + one hand copy → the elite takes the deployed copy\'s tile and facing; deploy count and reward offer as before', () => {
  const { m, ps } = prep();
  const [id] = meleeTier1(m);
  const a = deploy(m, ps, id, 'DOWN');
  const tile = keyOf(ps, a);
  give(m, ps, id);
  stock(m, ps, id);
  assert.equal(ps.deployCount, 1);
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
  const elite = ps.board.get(tile);
  assert.ok(elite && elite.id === chess(id).goldenId, 'the elite stands where the deployed copy stood');
  assert.equal(elite.dir, 'DOWN', 'with its facing');
  assert.equal(elite.poolCopies, 3, 'it holds the three copies');
  assert.equal(ps.deployCount, 1, 'the deploy count is unchanged');
  assert.ok(!ps.hand.some(Boolean) && ps.tempEmpty, 'hand and temp are empty');
  assert.equal(ps.stats.merges, 1);
  const offer = ps.privateView().shop.rewardOffer;
  assert.ok(offer && offer.slots.length === 3 && offer.tier === Math.min(ps.shop.level + 1, 6), 'the promotion reward is offered as before');
  const view = ps.privateView().board.find((v) => v.uid === elite.uid);
  assert.deepEqual([view.row, view.col, view.dir, view.golden], [...tile.split(',').map(Number), 'DOWN', true], 'm.private shows it on the tile');
  checkInvariants(m);
  m.dispose();
});

test('mergeTile breaks equipment ties by highest legal row, then rightmost column, in either order', () => {
  for (const [keep, free] of [['12,6', '12,5'], ['10,4', '9,5'], ['12,4', '9,3'], ['11,5', '10,5']]) {
    const tiles = [{ key: keep, dir: 'UP' }, { key: free, dir: 'LEFT' }];
    for (const order of [tiles, [...tiles].reverse()]) {
      const tile = mergeTile(order);
      assert.equal(tile.key, keep);
      assert.equal(tile.dir, 'UP');
      assert.equal(mergeTile(order, (r, c) => tileKey(r, c) !== keep).key, free);
      assert.equal(mergeTile(order, () => false), null);
    }
  }
});

test('a better equipped copy wins only on a legal tile (N20 rounds 13 and 14)', () => {
  for (const [bare, equipped] of [['11,5', '10,5'], ['10,5', '9,3']]) {
    const tiles = [{ key: bare }, { key: equipped, equipment: 1 }];
    assert.equal(mergeTile(tiles).key, equipped);
    assert.equal(mergeTile(tiles, (r, c) => tileKey(r, c) !== equipped).key, bare);
  }
});

test('merge counts equipment before return, including 拟态物质 on its target only', () => {
  for (const [upperCount, lowerCount, mimic, wins] of [
    [0, 1, false, 'lower'], [1, 2, false, 'lower'], // buy
    [0, 0, true, 'lower'], [1, 0, true, 'upper'], [1, 1, true, 'lower'],
  ]) {
    const { m, ps } = prep();
    const audit = attachAudit(m);
    const [id] = meleeTier1(m);
    const upper = deploy(m, ps, id, 'LEFT');
    const row = keyOf(ps, upper).split(',')[0];
    const skip = new Set([...ps.deployMap().keys()].filter((k) => k.startsWith(row + ',')));
    const lower = deploy(m, ps, id, 'UP', skip);
    const winner = wins === 'upper' ? upper : lower;
    const key = keyOf(ps, winner);
    const wear = (p, itemId) => {
      const item = giveItem(m, ps, itemId, 'temp');
      assert.deepEqual(ps.equip(item.uid, p.uid), { ok: true });
      return item.uid;
    };
    const returned = [];
    if (upperCount) returned.push(wear(upper, 'chess_item_1_01_e_a'));
    if (lowerCount) returned.push(wear(lower, 'chess_item_1_02_e_a'));
    if (lowerCount === 2) returned.push(wear(lower, 'chess_item_2_04_e_a'));
    if (mimic) {
      const uid = wear(lower, 'chess_item_5_03_e_a');
      assert.ok(!ps.find(uid), 'the consumed item is not returned');
    } else {
      stock(m, ps, id);
      assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
    }
    const elite = eliteOf(ps, id);
    assert.equal(keyOf(ps, elite), key);
    assert.equal(elite.dir, winner.dir);
    for (const uid of returned) assert.equal(ps.find(uid)?.area, 'temp');
    assert.deepEqual(audit.violations, []);
    m.dispose();
  }
});

test('buy: two deployed copies give the same tile and facing regardless of placement order', () => {
  for (const order of ['first-placed-first', 'first-placed-last']) {
    const { m, ps } = prep({ seed: 42 });
    const [id] = meleeTier1(m);
    const t1 = legalTileFor(m, ps, id);
    const t2 = legalTileFor(m, ps, id, new Set([tileKey(...t1)]));
    const [keep, free] = t1[0] === t2[0] ? [t2, t1] : [t1, t2];
    const [early, late] = order === 'first-placed-first' ? [t1, t2] : [t2, t1];
    const a = give(m, ps, id, 'board', early);
    const b = give(m, ps, id, 'board', late);
    a.dir = 'UP';
    b.dir = 'LEFT';
    stock(m, ps, id);
    assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
    const want = mergeTile([t1, t2].map((t) => ({ key: tileKey(...t) })));
    assert.equal(want.key, tileKey(...keep));
    const elite = ps.board.get(want.key);
    assert.ok(elite && m.gd.isGolden(elite.id), `${order}: the elite on ${want.key}`);
    assert.equal(elite.dir, want.key === tileKey(...early) ? 'UP' : 'LEFT', `${order}: the facing of the copy that stood there`);
    assert.ok(!ps.board.has(tileKey(...free)), `${order}: the other copy's tile is free`);
    assert.equal(ps.deployCount, 1, `${order}: two deployed copies → one deployed elite`);
    checkInvariants(m);
    m.dispose();
  }
});

test('a deployed operator transformed into the third copy (突变细胞) → the preferred deployed COPY\'s tile, never the carrier\'s (destroyed first)', () => {
  const { m, ps } = prep({ seed: 43 });
  const [id, other] = meleeTier1(m);
  // The carrier would win the tie on this row if it were still present.
  const c1 = deploy(m, ps, id, 'LEFT');
  const c2 = deploy(m, ps, id, 'DOWN');
  const carrier = deploy(m, ps, other, 'UP');
  const [ct, t1, t2] = [carrier, c1, c2].map((p) => keyOf(ps, p));
  assert.equal(mergeTile([ct, t1, t2].map((key) => ({ key }))).key, ct, 'the carrier\'s tile would win if included');
  const elite = ps.transformChess(carrier, id);
  assert.ok(elite && elite.id === chess(id).goldenId, 'the gain completed the merge');
  const want = mergeTile([t1, t2].map((key) => ({ key })));
  assert.equal(keyOf(ps, elite), want.key, 'the elite takes the preferred deployed copy\'s tile');
  assert.equal(elite.dir, want.key === t1 ? 'LEFT' : 'DOWN', 'with that copy\'s facing');
  assert.ok(!ps.board.has(ct), 'the carrier\'s tile is empty');
  assert.equal(ps.deployCount, 1, 'carrier + two copies deployed → the elite alone');
  assert.equal(ps.stats.merges, 1);
  checkInvariants(m);
  m.dispose();
});

test('only hand copies → the elite goes to the hand (a free board slot does not pull it onto the board)', () => {
  const { m, ps } = prep({ seed: 44 });
  const [id, filler] = meleeTier1(m);
  deploy(m, ps, filler);
  give(m, ps, id);
  give(m, ps, id);
  stock(m, ps, id);
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
  const elite = eliteOf(ps, id);
  assert.equal(ps.find(elite.uid).area, 'hand', 'no copy was deployed: the hand');
  assert.equal(ps.deployCount, 1, 'the board is unchanged');
  checkInvariants(m);
  m.dispose();
});

test('equipment: the consumed copies\' items return to the equipment row, the elite on the board starts with empty slots', () => {
  const { m, ps } = prep({ seed: 45 });
  const [id] = meleeTier1(m);
  const a = deploy(m, ps, id);
  const b = give(m, ps, id);
  const i1 = giveItem(m, ps, 'chess_item_1_01_e_a', 'temp');
  const i2 = giveItem(m, ps, 'chess_item_1_02_e_a', 'temp');
  const i3 = giveItem(m, ps, 'chess_item_2_04_e_a', 'temp');
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: i1.uid, targetUid: a.uid }), { ok: true });
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: i2.uid, targetUid: a.uid }), { ok: true });
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: i3.uid, targetUid: b.uid }), { ok: true });
  const tile = keyOf(ps, a);
  stock(m, ps, id);
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
  const elite = ps.board.get(tile);
  assert.ok(elite && m.gd.isGolden(elite.id));
  assert.deepEqual(elite.items, [], '"干员晋级后已配发装备会回收至整备区，需要重新配置"');
  for (const it of [i1, i2, i3]) assert.equal(ps.find(it.uid)?.area, 'temp', `${it.id} is back in the equipment row`);
  // and can be equipped again on the deployed elite
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: i1.uid, targetUid: elite.uid }), { ok: true });
  checkInvariants(m);
  m.dispose();
});

test('equipment with a full equipment row: all four returned items remain in the overflow queue', () => {
  const { m, ps } = prep({ seed: 47 });
  const [id] = meleeTier1(m);
  const a = deploy(m, ps, id, 'UP');
  const b = deploy(m, ps, id, 'DOWN');
  const ids = ['chess_item_1_01_e_a', 'chess_item_1_02_e_a', 'chess_item_1_05_e_a', 'chess_item_2_04_e_a'];
  const its = ids.map((x) => giveItem(m, ps, x, 'temp'));
  its.forEach((it, i) => assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: it.uid, targetUid: (i < 2 ? a : b).uid }), { ok: true }));
  const fill = [2, 3].flatMap((t) => chessOfTier(t)).filter((x) => m.pool.has(x));
  let n = 0;
  while (ps.hand.some((p) => p == null)) give(m, ps, fill[n++]);
  const gear = Object.values(DATA.items).filter((i) => i.kind === 'passive' && !i.isGolden && i.tier >= 3);
  for (const item of gear.slice(0, 5)) giveItem(m, ps, item.itemId ?? item.id, 'temp');
  const want = mergeTile([a, b].map((p) => ({ key: keyOf(ps, p) }))).key;
  const warns = [];
  const warn = m.log.warn;
  m.log.warn = (s) => { warns.push(String(s)); };
  stock(m, ps, id);
  assert.equal(m.handle('p_0', { t: 'g.buy', slot: 0 }).error, 'HAND_FULL', 'a full hand refuses the purchase, also a merge-completing one (GitHub #82)');
  assert.ok(ps.acquireChess(id, { source: 'grant' }), 'a gained copy completes the merge');
  m.log.warn = warn;
  const elite = ps.board.get(want);
  assert.ok(elite && m.gd.isGolden(elite.id), 'the elite took the preferred deployed copy\'s tile');
  assert.deepEqual(elite.items, []);
  for (const item of its) assert.equal(ps.find(item.uid).piece, item);
  assert.equal(ps.temp.length, 9);
  assert.deepEqual(warns, []);
  checkInvariants(m);
  m.dispose();
});

test('summons: the copies\' placed summons and stacks are removed; the elite on the board gets its own full stack (伺夜 狼群)', () => {
  const { m, ps } = prep({ seed: 46 });
  assert.ok(m.pool.has(VIGIL), '伺夜 is in this match\'s pool');
  const a = give(m, ps, VIGIL);
  const at = legalTileFor(m, ps, VIGIL);
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: a.uid, to: { area: 'board', row: at[0], col: at[1] }, dir: 'UP' }), { ok: true });
  const stack = ps.hand.find((p) => p && p.kind === 'token' && p.ownerUid === a.uid);
  assert.ok(stack && stack.id === WOLF, 'the deployed copy\'s 狼群 card');
  const wt = [...ps.deployMap().keys()].filter((key) => !ps.board.has(key))
    .map((key) => key.split(',').map(Number)).find(([r, c]) => ps._legal(stack, r, c));
  assert.ok(wt, 'a legal empty tile in the attack range');
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: stack.uid, to: { area: 'board', row: wt[0], col: wt[1] } }), { ok: true });
  assert.ok(tokens(ps, WOLF).some((t) => ps.find(t.uid).area === 'board'), 'a wolf is placed');
  give(m, ps, VIGIL);
  stock(m, ps, VIGIL);
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
  const elite = ps.board.get(tileKey(...at));
  assert.ok(elite && elite.id === chess(VIGIL).goldenId && elite.dir === 'UP', 'the elite took the copy\'s tile');
  const left = tokens(ps, WOLF);
  assert.ok(left.every((t) => t.ownerUid === elite.uid), 'no summon of a consumed copy is left (placed or stacked)');
  assert.ok(!ps.board.has(tileKey(...wt)), 'the placed wolf left the board');
  const [{ count }] = m.gd.placeableTokens(elite.id, ps.loadoutFor(chess(elite.id)));
  assert.equal(left.length, 1, 'one fresh stack');
  assert.equal(ps.find(left[0].uid).area, 'hand');
  assert.equal(left[0].count, count, 'deploy-limit copies of the elite');
  checkInvariants(m);
  m.dispose();
});

test('deploy cap: a merge with a deployed copy at the cap is never refused and never grows the count', () => {
  const { m, ps } = prep({ seed: 48 });
  const ids = meleeTier1(m);
  const id = ids[0];
  const ranged = [1, 2].flatMap((t) => chessOfTier(t, (c) => c.position !== 'MELEE' && !m.gd.placeableTokens(c.chessId).length)).filter((x) => m.pool.has(x));
  const a = deploy(m, ps, id, 'UP');
  const b = deploy(m, ps, id, 'DOWN');
  for (let i = 0; ps.deployCount < ps.deployCap; i++) deploy(m, ps, ranged[i]);
  assert.equal(ps.deployCount, ps.deployCap, 'the board is full');
  const first = mergeTile([keyOf(ps, a), keyOf(ps, b)].map((key) => ({ key })));
  stock(m, ps, id);
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true }, 'no BOARD_FULL: the elite replaces a deployed copy');
  assert.ok(m.gd.isGolden(ps.board.get(first.key).id));
  assert.equal(ps.deployCount, ps.deployCap - 1, 'two deployed copies → one elite');
  // one deployed copy at the cap: unchanged
  const id2 = ids[1];
  const extra = deploy(m, ps, id2, 'RIGHT');
  assert.equal(ps.deployCount, ps.deployCap);
  give(m, ps, id2);
  stock(m, ps, id2);
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
  assert.ok(!ps.find(extra.uid));
  assert.equal(ps.deployCount, ps.deployCap, 'still at the cap');
  checkInvariants(m);
  m.dispose();
});

test('rewards and effect grants (g.reward, a band\'s ctx.grantChess) complete merges the same way', () => {
  const { m, ps } = prep({ seed: 49 });
  const [id, id2] = meleeTier1(m);
  // reward pick
  const a = deploy(m, ps, id, 'UP');
  const tile = keyOf(ps, a);
  give(m, ps, id);
  ps.pushRewardOffer('effect', { ids: [id] });
  assert.deepEqual(m.handle('p_0', { t: 'g.reward', idx: 0 }), { ok: true });
  assert.ok(m.gd.isGolden(ps.board.get(tile)?.id), 'g.reward: the elite on the copy\'s tile');
  // a band grant (ctx.grantChess → acquireChess)
  const b = deploy(m, ps, id2, 'LEFT');
  const tile2 = keyOf(ps, b);
  give(m, ps, id2);
  const ctx = makeCtx(m, ps, { kind: 'band', key: 'band:test' }, 'onRoundStart');
  const got = ctx.grantChess(id2);
  assert.ok(got && got.id === chess(id2).goldenId, 'the grant returned the elite');
  assert.equal(ps.board.get(tile2)?.uid, got.uid, 'band grant: the elite on the copy\'s tile');
  assert.equal(ps.board.get(tile2).dir, 'LEFT');
  checkInvariants(m);
  m.dispose();
});

test('after the prep: a SETTLE grant completing a merge puts the elite on the deployed copy\'s tile; the offer waits for the next prep', () => {
  const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 1, bots: 1, seed: 50, fake: true }).start();
  const m = h.m;
  h.toPrep(1, { band: 'band_upgrade' });
  h.setStage('act3autochess_m04');
  const ps = h.ps('p_0');
  clean(ps);
  const [id] = meleeTier1(m);
  const a = deploy(m, ps, id, 'DOWN');
  const tile = keyOf(ps, a);
  give(m, ps, id);
  // fill the hand: no room is needed for the elite
  const fillers = chessOfTier(2).filter((x) => m.pool.has(x));
  for (let i = 0; ps.hand.includes(null); i++) give(m, ps, fillers[i]);
  h.drive(() => m.phase === PHASE.SETTLE);
  const elite = ps.acquireChess(id, { source: 'test' });
  assert.ok(elite && ps.board.get(tile) === elite, 'SETTLE: the elite took the tile at once');
  assert.equal(elite.dir, 'DOWN');
  assert.deepEqual(ps.offers.map((o) => o.source), ['merge']);
  h.toPrep(2);
  assert.equal(ps.board.get(tile)?.uid, elite.uid, 'still there in the next prep');
  assert.ok(ps.privateView().shop.rewardOffer, 'the promotion reward is shown in that prep');
  assert.ok(ps.tempEmpty && ps.privateView().canReady, 'nothing waits in temp');
  checkInvariants(m);
  m.dispose();
});

test('bots: a bot prep that completes a merge keeps the invariants (the elite is deployed)', () => {
  const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 1, bots: 1, seed: 51, fake: true }).start();
  const m = h.m;
  h.toPrep(1, { band: 'band_upgrade' });
  h.setStage('act3autochess_m04');
  const bot = h.ps('ai_0');
  // botPrep only runs while the bot has not readied yet
  bot.ready = false;
  clean(bot);
  const [id] = meleeTier1(m);
  deploy(m, bot, id, 'RIGHT');
  give(m, bot, id);
  bot.shop.slots = bot.shop.slots.map(() => null);
  stock(m, bot, id);
  bot.funds = 10;
  botPrep(m, bot);
  const elite = eliteOf(bot, id);
  assert.ok(elite, 'the bot bought the third copy');
  assert.equal(bot.find(elite.uid).area, 'board', 'its elite is deployed');
  checkInvariants(m);
  m.dispose();
});

test('audit.js flags an elite that misses the deployed copy\'s tile (and passes the engine\'s merges)', () => {
  const { m, ps } = prep({ seed: 52 });
  const [id, id2] = meleeTier1(m);
  // a deliberately wrong merge (the pre-follow-up rule: always the hand) installed before the audit wraps it
  const real = ps._mergeChess;
  let broken = false;
  ps._mergeChess = function (baseId, incoming, opts) {
    const elite = real.call(this, baseId, incoming, opts);
    if (broken && elite) {
      const loc = this.find(elite.uid);
      if (loc && loc.area === 'board') { this.board.delete(loc.key); this.stow(elite, { allowTemp: true }); }
    }
    return elite;
  };
  const audit = attachAudit(m, { invariants: false });
  deploy(m, ps, id);
  give(m, ps, id);
  stock(m, ps, id);
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
  assert.deepEqual(audit.violations, [], 'the engine\'s merge passes');
  broken = true;
  deploy(m, ps, id2);
  give(m, ps, id2);
  stock(m, ps, id2);
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { ok: true });
  assert.equal(audit.violations.length, 1);
  assert.match(audit.violations[0], /expected the deployed copy's tile/);
  m.dispose();
});

test('audit.js passes transformations that complete a merge (突变细胞 ctx.transform: the carrier is destroyed before the gain, its tile no copy\'s), in PREP and SETTLE', () => {
  // carrier / the two copies: 'board' or 'hand'
  const layouts = [['board', 'hand', 'hand'], ['board', 'board', 'hand'], ['board', 'board', 'board'], ['hand', 'board', 'board'], ['hand', 'hand', 'hand']];
  for (const phase of ['PREP', 'SETTLE']) {
    for (const [i, [carrierAt, ...copiesAt]] of layouts.entries()) {
      const label = `${phase} carrier ${carrierAt}, copies ${copiesAt.join('+')}`;
      const h = makeMatch({ mode: 'coop', difficulty: 'NORMAL', humans: 1, bots: 1, seed: 60 + i, fake: true }).start();
      const m = h.m;
      h.toPrep(1, { band: 'band_upgrade' });
      h.setStage('act3autochess_m04');
      const ps = h.ps('p_0');
      clean(ps);
      const audit = attachAudit(m);
      const [id, other] = meleeTier1(m);
      const place = (cid, at, dir) => (at === 'board' ? deploy(m, ps, cid, dir) : give(m, ps, cid));
      const carrier = place(other, carrierAt, 'UP');
      const carrierTile = keyOf(ps, carrier);
      const copies = copiesAt.map((at, j) => place(id, at, j ? 'DOWN' : 'LEFT'));
      // only the copies' tiles count (PRTS: a destroy, then a gain — the carrier is no copy of the merge)
      const dirOf = new Map(copies.filter((p) => keyOf(ps, p)).map((p) => [keyOf(ps, p), p.dir]));
      const before = ps.deployCount;
      if (phase === 'SETTLE') h.drive(() => m.phase === PHASE.SETTLE);
      assert.equal(m.phase, PHASE[phase]);
      const ctx = makeCtx(m, ps, { kind: 'item', key: 'item:test' }, phase === 'SETTLE' ? 'onSettle' : 'onBuy');
      const got = ctx.transform(carrier.uid, id);
      assert.ok(got && got.id === chess(id).goldenId, `${label}: the gain completed the merge`);
      const want = mergeTile([...dirOf.keys()].map((key) => ({ key })));
      const loc = ps.find(got.uid);
      if (carrierTile) assert.ok(!ps.board.has(carrierTile), `${label}: the carrier's tile is empty`);
      if (want) {
        assert.equal(loc.key, want.key, `${label}: the elite on the preferred deployed copy's tile`);
        assert.equal(loc.piece.dir, dirOf.get(want.key), `${label}: with that copy's facing`);
        assert.equal(ps.deployCount, 1, `${label}: ${before} deployed → 1`);
      } else {
        assert.equal(loc.area, 'hand', `${label}: no deployed copy → the hand`);
        assert.equal(ps.deployCount, 0, `${label}: ${before} deployed → 0`);
      }
      assert.deepEqual(audit.violations, [], `${label}: no audit violation`);
      m.dispose();
    }
  }
});

test('an elite skips illegal tiles after terrain changes: hand first, then the expandable temp queue', () => {
  for (const full of [false, true]) {
    const label = full ? 'full hand, empty equipment row' : 'room';
    const { m, ps } = prep({ seed: 54 });
    const [id] = meleeTier1(m);
    // both owned copies deployed, both tiles then made undeployable (a content tile override, not re-checked yet)
    const a = deploy(m, ps, id, 'UP');
    const b = deploy(m, ps, id, 'DOWN');
    const tiles = [keyOf(ps, a), keyOf(ps, b)];
    if (full) {
      const fill = [2, 3].flatMap((t) => chessOfTier(t)).filter((x) => m.pool.has(x));
      for (let i = 0; ps.hand.some((p) => p == null); i++) give(m, ps, fill[i]);
      assert.ok(ps.temp.every((p) => !p));
    }
    for (const k of tiles) ps.tileOverrides[k] = 'none';
    ps.invalidateDeployMap();
    const elite = ps.acquireChess(id, { source: 'test' });
    assert.ok(elite && m.gd.isGolden(elite.id), `${label}: merged`);
    const loc = ps.find(elite.uid);
    if (!full) {
      assert.equal(loc.area, 'hand', `${label}: the illegal tiles are skipped, the elite goes to the hand`);
    } else {
      assert.equal(loc.area, 'temp', `${label}: retained without occupying an illegal tile`);
      assert.equal(ps.temp.length, 6);
      assert.equal(ps.temp[5], elite, 'operator overflow skips the five equipment slots');
      assert.equal(elite.poolCopies, 3);
    }
    m.dispose();
  }
});

test('ERR codes unchanged: a full hand still refuses a purchase that completes no merge', () => {
  const { m, ps } = prep({ seed: 53 });
  const [id, other] = meleeTier1(m);
  deploy(m, ps, id);
  const fill = chessOfTier(2).filter((x) => m.pool.has(x));
  for (let i = 0; ps.hand.some((p) => p == null); i++) give(m, ps, fill[i]);
  stock(m, ps, other);
  assert.deepEqual(m.handle('p_0', { t: 'g.buy', slot: 0 }), { error: ERR.HAND_FULL });
  checkInvariants(m);
  m.dispose();
});
