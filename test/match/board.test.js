// Board placement legality (stage legend), deploy cap, move semantics, placeable summons (DESIGN §3, research 03 C2).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDeployMap, canPlace, legalTiles, tileKey, positionClass, basePositionClass } from '../../server/match/board.js';
import { aiDigest } from '../../server/match/aiDigest.js';
import { ERR } from '../../shared/constants.js';
import { DATA, makeMatch, give, giveItem, checkInvariants, chessOfTier } from './harness.js';

const MELEE = (c) => c.position === 'MELEE';
const RANGED = (c) => c.position === 'RANGED';

function prepMatch(stageId = 'act3autochess_m05', o = {}) {
  const h = makeMatch({ mode: 'solo', difficulty: 'NORMAL', seed: o.seed ?? 11, ...o }).start();
  h.toPrep(1, { band: 'band_upgrade' });
  h.setStage(stageId);
  const ps = h.ps('p_0');
  // clean board/hand for deterministic scenarios
  for (const p of [...ps.board.values(), ...ps.hand.filter(Boolean)]) if (p.kind === 'chess') ps.returnCopies(p);
  ps.board.clear();
  ps.hand.fill(null);
  ps.recompute();
  return { h, m: h.m, ps };
}

test('deploy map from the stage legend equals stages[id].deployTiles.normal for every stage', () => {
  for (const [id, st] of Object.entries(DATA.stages)) {
    const map = buildDeployMap(st);
    const melee = [...map].filter(([, v]) => v === 'melee').map(([k]) => k).sort();
    const ranged = [...map].filter(([, v]) => v === 'ranged').map(([k]) => k).sort();
    assert.deepEqual(melee, st.deployTiles.normal.melee.map(([r, c]) => tileKey(r, c)).sort(), `${id} melee`);
    assert.deepEqual(ranged, st.deployTiles.normal.rangedOnly.map(([r, c]) => tileKey(r, c)).sort(), `${id} ranged`);
  }
});

test('glyph rules: melee only on LOW buildable ALL/MELEE; ranged also on HIGH/RANGED; lane/forbidden never', () => {
  const st = DATA.stages.act3autochess_m05;
  const map = buildDeployMap(st);
  // (10,4) is 'h' high ground: ranged only; (9,3) road: both; (9,6) '#': none; col 9 lane (10,9) 'f': none
  assert.equal(map.get('10,4'), 'ranged');
  assert.ok(canPlace(map, 'ranged', 10, 4) && !canPlace(map, 'melee', 10, 4));
  assert.ok(canPlace(map, 'melee', 9, 3) && canPlace(map, 'ranged', 9, 3) && canPlace(map, 'all', 9, 3));
  assert.ok(!canPlace(map, 'ranged', 9, 6));
  assert.ok(!canPlace(map, 'ranged', 10, 9));
  assert.ok(!canPlace(map, 'ranged', 8, 4), 'temp row is not the board');
  assert.ok(!canPlace(map, 'ranged', 9, 11), 'partner half is not the own board');
  assert.deepEqual(legalTiles(map, 'melee').length, st.deployTiles.normal.melee.length);
  // missing stage data: an open board (degraded mode)
  assert.ok(canPlace(buildDeployMap(null), 'melee', 10, 5));
});

test('positionClass: a MELEE chess whose trait reads 「可以放置于远程位」 is widened, normal or elite, whatever the module (owner 2026-10-05)', () => {
  assert.equal(positionClass({ position: 'MELEE' }), 'melee');
  assert.equal(positionClass({ position: 'MELEE', placement: 'all' }), 'melee', 'the old placement field is ignored');
  assert.equal(positionClass({ position: 'MELEE', trait: { desc: '技能可以使敌人产生位移\n可以放置于远程位' } }), 'all', 'the trait line');
  assert.equal(positionClass({ position: 'MELEE', placeOnRanged: true, trait: { desc: 'Can be deployed on Ranged Tiles' } }), 'all', 'the build flag, translated text');
  assert.equal(positionClass({ position: 'MELEE', trait: { desc: 'Can be deployed on Ranged Tiles' } }), 'melee', 'a translation alone is not the line');
  assert.equal(positionClass({ position: 'MELEE', trait: { desc: '可以额外部署在远程位' } }), 'melee', 'another wording is not the line');
  assert.equal(positionClass({ position: 'RANGED', placeOnRanged: true }), 'ranged', 'the flag does not widen a ranged record');
  assert.equal(positionClass({ position: 'RANGED', trait: { desc: '可以放置于远程位' } }), 'ranged', 'a ranged record keeps its class');
  assert.equal(basePositionClass({ position: 'MELEE', trait: { desc: '可以放置于远程位' } }), 'melee', 'the battle class stays melee');
  assert.equal(positionClass({ position: 'RANGED' }), 'ranged');
  assert.equal(positionClass({ position: 'ALL' }), 'all');
  assert.equal(positionClass(null), 'all');
  const map = buildDeployMap(DATA.stages.act3autochess_m05);
  for (const id of ['chess_char_4_05_a', 'chess_char_4_05_b', 'chess_char_5_09_a', 'chess_char_5_09_b']) {
    assert.equal(positionClass(DATA.chess[id]), 'all', id);
    assert.ok(canPlace(map, positionClass(DATA.chess[id]), 10, 4), `${id} on the 高台`);
    assert.ok(canPlace(map, positionClass(DATA.chess[id]), 9, 3), `${id} still on the ground`);
    assert.equal(basePositionClass(DATA.chess[id]), 'melee', `${id} blocks like a melee unit`);
    assert.equal(DATA.chess[id].placement, undefined);
  }
  assert.ok(!canPlace(map, positionClass(DATA.chess.chess_char_1_02_a), 10, 4), '艾丝黛尔 not');
});

test('g.move: legality per chess position, BAD_TILE outside, deploy cap 8, swaps allowed at cap', () => {
  const { m, ps } = prepMatch();
  const meleeId = chessOfTier(1, MELEE).find((id) => m.pool.has(id));
  const rangedId = chessOfTier(1, RANGED).find((id) => m.pool.has(id));
  const a = give(m, ps, meleeId);
  const b = give(m, ps, rangedId);
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: a.uid, to: { area: 'board', row: 10, col: 4 } }), { error: ERR.BAD_TILE }, 'melee on high ground');
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: b.uid, to: { area: 'board', row: 10, col: 4 } }), { ok: true }, 'ranged on high ground');
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: a.uid, to: { area: 'board', row: 9, col: 6 } }), { error: ERR.BAD_TILE }, 'forbidden tile');
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: a.uid, to: { area: 'board', row: 15, col: 4 } }), { error: ERR.BAD_TILE }, 'outside the board');
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: a.uid, to: { area: 'board', row: 9, col: 3 } }), { ok: true });
  // ranged may use a melee tile; board→board swap keeps legality (melee cannot be swapped onto high ground)
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: b.uid, to: { area: 'board', row: 9, col: 3 } }), { error: ERR.BAD_TILE }, 'the melee occupant cannot go to 10,4');
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: b.uid, to: { area: 'board', row: 9, col: 4 } }), { ok: true });
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: a.uid, to: { area: 'board', row: 9, col: 4 } }), { ok: true }, 'melee/ranged swap on melee tiles');
  assert.equal(ps.board.get('9,4').uid, a.uid);
  assert.equal(ps.board.get('9,3').uid, b.uid);
  // fill to the cap (8)
  const tiles = legalTiles(ps.deployMap(), 'melee').filter(([r, c]) => !ps.board.has(tileKey(r, c)));
  const extra = [];
  for (const id of [2, 3].flatMap((tier) => chessOfTier(tier, MELEE)).filter((x) => m.pool.has(x) && !m.gd.placeableTokens(x).length).slice(0, 7)) extra.push(give(m, ps, id));
  for (let i = 0; i < 6; i++) assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: extra[i].uid, to: { area: 'board', row: tiles[i][0], col: tiles[i][1] } }), { ok: true });
  assert.equal(ps.deployCount, 8);
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: extra[6].uid, to: { area: 'board', row: tiles[6][0], col: tiles[6][1] } }), { error: ERR.BOARD_FULL });
  // swapping a hand chess with a board chess is fine at the cap
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: extra[6].uid, to: { area: 'board', row: tiles[0][0], col: tiles[0][1] } }), { ok: true });
  assert.equal(ps.deployCount, 8);
  assert.ok(ps.hand.some((p) => p && p.uid === extra[0].uid), 'the swapped-out chess went to the hand');
  // the 人事部文档 style cap raise
  ps.deployCapMin = 9;
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: extra[0].uid, to: { area: 'board', row: tiles[6][0], col: tiles[6][1] } }), { ok: true });
  assert.equal(ps.deployCount, 9);
  checkInvariants(m);
  m.dispose();
});

test('placeable summons: owner on board sends a stack to the hand; tokens deploy without a slot; withdrawing removes them', () => {
  const { m, ps } = prepMatch('act3autochess_m03');
  const ownerId = 'chess_char_3_14_a'; // 伺夜 → 狼群 (DEFAULT, placeable)
  assert.equal(DATA.tokens.token_10028_vigil_wolf.displayType, 'DEFAULT');
  const owner = give(m, ps, ownerId);
  const tile = [9, 3];
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: owner.uid, to: { area: 'board', row: tile[0], col: tile[1] } }), { ok: true });
  const stack = ps.hand.find((p) => p && p.kind === 'token');
  assert.ok(stack, 'token stack sent to the hand');
  assert.equal(stack.ownerUid, owner.uid);
  assert.equal(stack.count, DATA.tokens.token_10028_vigil_wolf.deployLimit);
  const deployedBefore = ps.deployCount;
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: stack.uid, to: { area: 'board', row: 9, col: 4 } }), { ok: true });
  assert.equal(ps.deployCount, deployedBefore, 'summons do not use deploy slots');
  const tok = ps.board.get('9,4');
  assert.equal(tok.kind, 'token');
  // the private view carries it with count/ownerUid
  const view = ps.privateView();
  const tv = view.board.find((p) => p.kind === 'token');
  assert.equal(tv.ownerUid, owner.uid);
  // back to the hand (re-stacks), then withdraw the owner → tokens gone
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: tok.uid, to: { area: 'hand', idx: 0 } }), { ok: true });
  assert.equal(ps.hand.filter((p) => p && p.kind === 'token').length, 1);
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: ps.hand.find((p) => p && p.kind === 'token').uid, to: { area: 'board', row: 9, col: 4 } }), { ok: true });
  const free = ps.hand.findIndex((x) => x == null);
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: owner.uid, to: { area: 'hand', idx: free } }), { ok: true });
  assert.ok(![...ps.board.values(), ...ps.hand].some((p) => p && p.kind === 'token'), 'owner withdrawn → its summons removed');
  // summons of an owner that is not on the board cannot deploy; tokens are not sellable
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: owner.uid, to: { area: 'board', row: 9, col: 3 } }), { ok: true });
  const st2 = ps.hand.find((p) => p && p.kind === 'token');
  assert.equal(m.handle('p_0', { t: 'g.sell', uid: st2.uid }).error, ERR.BAD_TARGET);
  // selling the owner removes its summons too
  assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: owner.uid }), { ok: true });
  assert.ok(![...ps.board.values(), ...ps.hand].some((p) => p && p.kind === 'token'));
  checkInvariants(m);
  m.dispose();
});

test('battle input: board units in deploy order with items; tokens carry ownerUid', () => {
  const { m, ps } = prepMatch('act3autochess_m03');
  const a = give(m, ps, 'chess_char_3_14_a');
  m.handle('p_0', { t: 'g.move', uid: a.uid, to: { area: 'board', row: 10, col: 5 } });
  const b = give(m, ps, chessOfTier(1, MELEE).find((x) => m.pool.has(x)), 'board', [12, 5]);
  const it = giveItem(m, ps, 'chess_item_1_01_e_a', 'temp');
  assert.deepEqual(m.handle('p_0', { t: 'g.equip', itemUid: it.uid, targetUid: b.uid }), { ok: true });
  const tok = ps.hand.find((p) => p && p.kind === 'token');
  // (9,6): inside 伺夜's range ("只能部署在召唤者攻击范围内", player report #9 after 0.1.0)
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: tok.uid, to: { area: 'board', row: 9, col: 6 } }), { ok: true });
  const input = ps.battleInput();
  assert.deepEqual(input.units.map((u) => [u.row, u.col]), [[12, 5], [10, 5], [9, 6]], 'top→bottom then left→right');
  assert.deepEqual(input.units[0].items, ['chess_item_1_01_e_a']);
  assert.equal(input.units[2].kind, 'token');
  assert.equal(input.units[2].ownerUid, a.uid);
  assert.equal(input.playerId, 'p_0');
  assert.ok(input.bonds && typeof input.bonds === 'object');
  m.dispose();
});

function fullHandWithWolf() {
  const { m, ps } = prepMatch('act3autochess_m03');
  // 伺夜 → one 狼群 (deployLimit 1): once deployed no stack is left in the hand to join
  const owner = give(m, ps, 'chess_char_3_14_a');
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: owner.uid, to: { area: 'board', row: 10, col: 5 } }), { ok: true });
  const wolf = ps.hand.find((p) => p && p.kind === 'token');
  assert.ok(wolf && wolf.count === 1, 'one 狼群');
  // (9,6): inside 伺夜's range ("只能部署在召唤者攻击范围内", player report #9 after 0.1.0)
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: wolf.uid, to: { area: 'board', row: 9, col: 6 } }), { ok: true });
  const fillers = chessOfTier(1).filter((x) => m.pool.has(x));
  for (let i = 0; ps.hand.includes(null); i++) give(m, ps, fillers[i]);
  assert.ok(ps.hand.every(Boolean) && ps.tempEmpty);
  return { m, ps, owner, wolf };
}

test('withdrawing a deployed summon into a full hand: HAND_FULL like any other card (no overflow into temp)', () => {
  const { m, ps, wolf } = fullHandWithWolf();
  assert.equal(m.handle('p_0', { t: 'g.move', uid: wolf.uid, to: { area: 'hand', idx: 0 } }).error, ERR.HAND_FULL, 'a new card for a full hand');
  assert.equal(ps.board.get('9,6'), wolf, 'the 狼群 stays on the board');
  assert.ok(ps.tempEmpty, 'no overflow');
  // a free slot: the 狼群 comes back
  ps.returnCopies(ps.hand[3]);
  ps.hand[3] = null;
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: wolf.uid, to: { area: 'hand', idx: 0 } }), { ok: true });
  assert.equal(ps.hand[3], wolf);
  checkInvariants(m);
  m.dispose();
});

test('turning with a full hand keeps legal summons and queues displaced ones behind earlier grants', (t) => {
  const { m, ps, owner, wolf } = fullHandWithWolf();
  t.after(() => m.dispose());
  const to = { area: 'board', row: 10, col: 5 };
  const turn = { t: 'g.move', uid: owner.uid, to, dir: 'LEFT' };
  const earlier = ps.acquireChess(ps.hand[0].id, { source: 'command' });
  assert.deepEqual(ps.tempPieces(), [earlier]);
  assert.deepEqual(m.handle('p_0', { ...turn, dir: 'DOWN' }), { ok: true });
  assert.equal(ps.board.get('9,6'), wolf);
  const { actions } = aiDigest(m, ps, 'prep', m.publicView(), ps.privateView());
  assert.deepEqual(m.handle('p_0', turn), { ok: true });
  assert.ok(actions.some(({ intent }) => intent.t === turn.t && intent.uid === owner.uid &&
    intent.to.row === to.row && intent.to.col === to.col && intent.dir === turn.dir));
  assert.equal(owner.dir, 'LEFT');
  assert.ok(!ps.board.has('9,6'));
  assert.deepEqual(ps.tempPieces(), [earlier, wolf]);
  assert.equal(ps.privateView().stashCount, 2);
  assert.ok(ps.privateView().canReady);
  for (const [idx, expected] of [earlier, wolf].entries()) {
    assert.deepEqual(m.handle('p_0', { t: 'g.sell', uid: ps.hand[idx].uid }), { ok: true });
    assert.equal(ps.hand[idx], expected);
  }
  assert.ok(ps.tempEmpty);
  checkInvariants(m);
});

test('a summon still queued at the prep deadline returns once next round', (t) => {
  const { m, ps, owner, wolf } = fullHandWithWolf();
  t.after(() => m.dispose());
  const to = { area: 'board', row: 10, col: 5 };
  assert.deepEqual(m.handle('p_0', { t: 'g.move', uid: owner.uid, to, dir: 'LEFT' }), { ok: true });
  assert.deepEqual(ps.tempPieces(), [wolf]);
  ps.endPrep();
  assert.ok(ps.tempEmpty);
  ps.startRound(2);
  assert.equal(ps._tokenCountOf(owner.uid, wolf.id), 1);
  assert.equal(ps.tempPieces()[0].ownerUid, owner.uid);
});
