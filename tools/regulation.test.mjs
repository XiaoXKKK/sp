import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getData, getVersionData } from '../server/data.js';
import { computeBonds } from '../server/match/bondsMeta.js';
import { GameData } from '../server/match/gamedata.js';
import { drawDisabledBonds } from '../server/match/pool.js';
import { bodyInRange } from '../server/sim/body.js';
import { DataSource } from '../server/sim/simdata.js';
import { buildBattleSpec, createBattleFromSpec } from '../server/sim/spec.js';
import { officialKitKey } from '../server/sim/content/index.js';
import { KIT_CHAR_IDS, KITS, TIER_KITS } from '../server/sim/content/kits/index.js';
import { createRng } from '../server/sim/rng.js';
import { createVersionSets } from '../server/versions.js';
import { DEFAULT_VERSION, officialModeId } from '../shared/versions.js';

const data = getData();
const game = id => new GameData(data, id);

test('默认数据、大厅和模拟器使用同一版本', () => {
  assert.equal(DEFAULT_VERSION, data.config.version.id);
  assert.equal(data, getVersionData(DEFAULT_VERSION));
  assert.throws(() => getVersionData('unknown'), RangeError);
  const lobby = createVersionSets({ vanilla: { cs: 'test' }, defaultData: data });
  assert.deepEqual(lobby.ids, [DEFAULT_VERSION]);
  assert.equal(lobby.modesOf(DEFAULT_VERSION, 'solo').length, 21);
  assert.equal(lobby.modesOf(DEFAULT_VERSION, 'coop').length, 4);
  assert.equal(officialModeId(data.config, 'solo', 'FUNNY'), 'mode_single_1');
  assert.equal(officialModeId(data.config, 'solo', 'FAST'), 'mode_single_funny');
});

test('区分极速模拟和等级模式的回合数与收入', () => {
  const fast = game('mode_single_funny'), standard = game('mode_single_1');
  assert.equal(fast.lastRound, 9);
  assert.equal(standard.lastRound, 14);
  for (let round = 1; round <= 14; round++) {
    if (round <= 9) assert.equal(fast.income(round), Math.min(11, 5 + round));
    assert.equal(standard.income(round), Math.min(11, 3 + round));
  }
});

test('所有固定棋子的技能实现均属于该干员，普通和精锐共用同一实现', () => {
  for (const [i, kits] of TIER_KITS.entries()) {
    for (const key of Object.keys(kits)) {
      assert.equal(data.chess[key].tier, i + 1, key);
      assert.equal(KIT_CHAR_IDS[key], data.chess[key].charId, key);
    }
  }
  for (const rec of Object.values(data.chess)) {
    if (rec.isDiy) continue;
    const key = officialKitKey(rec, data);
    assert.equal(typeof KITS[key], 'function', rec.chessId);
    assert.equal(KIT_CHAR_IDS[key] ?? key, rec.charId, rec.chessId);
    assert.equal(key, officialKitKey(data.chess[rec.baseId], data), rec.chessId);
  }
});

test('星极两张合成，装备和整备区分别计数', () => {
  const gd = game('mode_single_20');
  assert.equal(gd.benchSize, 10);
  assert.equal(gd.tempSize, 5);
  for (const id of gd.visibleChess) {
    assert.equal(gd.mergeCount(id), gd.chess(id).name === '星极' ? 2 : 3, id);
  }
  for (const item of Object.values(data.items)) assert.equal(item.itemType, 'EQUIP', item.id);
});

test('单人分组不重叠，同盟按难度禁用，核心盟约优先', () => {
  for (const [id, mode] of Object.entries(data.config.modes)) {
    if (mode.type === 'LOCAL') continue;
    const gd = game(id);
    const { drawn, choice } = drawDisabledBonds(gd, createRng(37));
    const cores = drawn.filter(k => gd.bond(k).isCore);
    const easy = ['FUNNY', 'FAST'].includes(gd.difficulty);
    assert.equal(drawn.length - cores.length, easy ? 2 : 5, id);
    if (gd.isSolo) {
      assert.equal(cores.length, 0);
      assert.deepEqual(choice.groups.map(g => g.length), easy ? [4, 4] : [5, 5], id);
      assert.equal(new Set(choice.groups.flat()).size, choice.groups.flat().length);
    } else assert.equal(cores.length, easy ? 0 : 5, id);
  }
  const gd = game('mode_single_20');
  const unit = name => Object.values(data.chess).find(c => c.name === name);
  assert.equal(gd.bondsExclude(unit('角峰'), new Set(['steadShip'])), false);
  assert.equal(gd.bondsExclude(unit('角峰'), new Set(['kjeragShip'])), true);
});

test('蕾缪安两种形态均计入精准和迅捷，只有两者都禁用时才离开卡池', () => {
  const gd = game('mode_single_20');
  assert.ok(!Object.values(data.bonds).some(b => b.name === '拉特兰'));
  for (const form of ['a', 'b']) {
    const id = 'chess_char_6_18_' + form;
    const rec = gd.chess(id);
    assert.equal(rec.name, '蕾缪安');
    assert.deepEqual(rec.bonds, ['preciShip', 'swiftShip']);
    const board = new Map([['0,0', { kind: 'chess', id }]]);
    const bonds = computeBonds(gd, { board, hand: [], layers: {} });
    assert.equal(bonds.preciShip.count, 1);
    assert.equal(bonds.swiftShip.count, 1);
    assert.equal(bonds.emptyShip.count, 0);
    for (const key of rec.bonds) assert.equal(gd.bondsExclude(rec, new Set([key])), false);
    assert.equal(gd.bondsExclude(rec, new Set(rec.bonds)), true);
    const trait = data.garrisons['garrison_234_' + form];
    assert.deepEqual(rec.garrisonIds, [trait.garrisonId]);
    assert.equal(trait.bbStr.bond_id, 'preciShip,swiftShip');
    assert.equal(trait.bb.divide_num, 5);
    assert.equal(trait.bb.atk, form === 'a' ? 0.01 : 0.02);
  }
});

test('无盟约加成时，空弦的攻击范围可触发蕾缪安的通缉，初雪的范围不可触发', () => {
  const ds = new DataSource(data, null);
  for (const [name, expected] of [['空弦', true], ['初雪', false]]) {
    const ally = Object.values(data.chess).find(c => c.name === name && !c.isGolden);
    const units = ['chess_char_6_18_a', ally.chessId].map((chessId, i) => ({
      uid: i + 1, kind: 'chess', chessId, row: 10, col: i ? 6 : 0, dir: 'RIGHT', items: [],
    }));
    const spec = buildBattleSpec({
      version: DEFAULT_VERSION, kind: 'normal', modeId: 'mode_single_20', stageId: 'act3autochess_m02',
      seed: 1, round: 1, content: 'full', timeLimit: 10, rect: { r0: 9, r1: 12, c0: 0, c1: 10 },
      players: [{ playerId: 'p1', seat: 0, side: 'L', colOffset: 0, units, bonds: {} }],
      routes: [{ motion: 'WALK', start: [10, 8], end: [10, 0], steps: [{ t: 'wait', s: 30 }] }],
      spawns: [{ time: 0, enemyKey: 'enemy_1006_shield', routeIndex: 0, count: 1, mods: { hpMul: 100 } }],
    });
    const battle = createBattleFromSpec(spec, ds, { quiet: true });
    while (!battle.finished && battle.time < 5.8) battle.step();
    const enemy = battle.enemies[0];
    const [lemuen, other] = battle.allyUnits;
    assert.equal(bodyInRange(enemy, lemuen.rangeKeySet), false);
    assert.equal(bodyInRange(enemy, other.rangeKeySet), true);
    assert.ok(!enemy.findBuff('lemuen:wanted'));
    while (!battle.finished && battle.time < 6.5) battle.step();
    assert.deepEqual(battle.errors, []);
    assert.ok(enemy.alive && battle.time >= 6.5);
    assert.equal(!!enemy.findBuff('lemuen:wanted'), expected, name);
  }
});

test('首领生命值按完整模式编号读取，同盟按存活人数共享', () => {
  for (const [id, mode] of Object.entries(data.config.modes)) {
    if (mode.type === 'LOCAL') continue;
    const gd = game(id);
    for (const [key, boss] of Object.entries(data.bosses)) {
      const base = boss.bloodByMode[id];
      if (!(base > 0)) continue;
      assert.equal(gd.bossPoolHp(key, 1), base);
      assert.equal(gd.bossPoolHp(key, 3), base * (gd.isSolo ? 1 : 3));
    }
  }
});
