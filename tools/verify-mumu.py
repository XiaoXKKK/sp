"""核对 MuMu 客户端表和规程模拟器的可执行数据。可传入重新解包的目录。"""
import json
import sys
from collections import Counter
from functools import cache
from hashlib import sha256
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SOURCE = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT.parents[1] / 'data'
DATA = ROOT / 'data/versions/act3autochess-v3_1_1'
counts = Counter()
errors = []


@cache
def read(folder, name):
    return json.loads((folder / (name + '.json')).read_bytes())


def sp(name):
    return read(DATA, name)


def source(name):
    return read(SOURCE, name)


def check(key, actual, expected):
    counts[key.split('/')[0]] += 1
    if actual != expected:
        errors.append(f'{key}  sp={str(actual)[:160]}  MuMu={str(expected)[:160]}')


def fields(path, record, raw, **mapping):
    for key, field in mapping.items():
        check(f'{path}/{key}', record.get(key), raw[field])


def params(record):
    return {**record['bb'], **record['bbStr']}


def buffs(path, rows, raw):
    check(path + '/buffs', [(x['key'], params(x)) for x in rows],
          [(x['Key'], x['Blackboard'] or {}) for x in raw or []])


manifest = source('manifest')
for name, digest in manifest['sha256'].items():
    check('digest/' + name, sha256((SOURCE / name).read_bytes()).hexdigest(), digest)
catalog, rules, config = source('catalog'), source('rules'), sp('config')
version = manifest['version']
check('config/id', config['version']['id'], version['activity'] + '@' + version['season'])
check('config/season', config['season'], version['activity'])
fields('config', config['economy'], rules['ConstData'], benchSize='MaxDeckChessCnt',
       tempSize='MaxDeckEquipmentChessCnt', deployCap='MaxBattleChessCnt',
       refreshPrice='ShopRefreshPrice', storeCntMax='StoreCntMax', borrowCount='BorrowCount')
fields('config', config, rules['ConstData'], lpCapPerRound='CostPlayerHpLimit',
       diyBringLimits='DiyCharLimitForLevels')

check('config/name', config['seasonName'], version['name'].replace(':', '·'))
check('modes/ids', {key for key, row in config['modes'].items() if row['type'] != 'LOCAL'}, set(catalog['modes']))
check('bonds/no_derived_rules', any('spec' in row for row in sp('bonds').values()), False)

def range_grid(key):
    return [[x['row'], x['col']] for x in source('ranges')[key]['grids']]


chess = sp('chess')
slots = catalog['operators'] + catalog['diy_slots']
check('chess/ids', set(chess), {x[k] for x in slots for k in ('id', 'elite_id')})
traits = set()
for op in slots:
    for form, key in [('normal', 'id'), ('elite', 'elite_id')]:
        cid = op[key]
        row = chess[cid]
        path = 'chess/' + cid
        fields(path, row, op, tier='tier', baseId='id', goldenId='elite_id')
        check(path + '/isGolden', row['isGolden'], form == 'elite')
        check(path + '/isDiy', row['isDiy'], 'unit_id' not in op)
        if row['isDiy']:
            continue
        fields(path, row, op, charId='unit_id', bonds='bond_ids', isHidden='hidden',
               identifier=form + '_identifier', garrisonIds=form + '_garrison_ids', price='base_price')
        fields(path, row['status'], op[form + '_status'], phase='EvolvePhase', level='CharLevel',
               skillLevel='SkillLevel', equipLevel='EquipLevel')
        slots_key = 'equipment_slots' if form == 'normal' else 'elite_equipment_slots'
        check(path + '/equipment', row.get('equipSlotNum', config['economy']['equipPerChess']), op[slots_key])
        if form == 'normal':
            fields(path, row, op, upgradeNum='upgrade_count', upgradeChessId='elite_id')
        traits.update(row['garrisonIds'])
        check(path + '/module', (row.get('module') or {}).get('id'), op['module_id'])
        check(path + '/skill', row['skill']['skillId'], op['skill_id'])
        unit = source('units')[op['unit_id']]
        fields(path, row, unit, name='Name', subProfessionId='SubProfessionId')
        phase = unit['Phases'][row['status']['phase']]
        fields(path, row, phase, rangeId='RangeId')
        if phase['RangeId']:
            check(path + '/range', row['rangeGrid'], range_grid(phase['RangeId']))
        for skill in row['skills']:
            sid = skill['skillId']
            level = op[form + '_status']['SkillLevel']
            raw = source('skills')[sid][level - 1]
            sk = f'skill/{cid}/{sid}'
            check(sk + '/level', skill['level'], level)
            fields(sk, skill, raw, duration='Duration', rangeId='RangeId')
            if raw['RangeId']:
                check(sk + '/range', skill['rangeGrid'], range_grid(raw['RangeId']))
            fields(sk, skill, raw['SpData'], initSp='InitSp', spCost='SpCost')
            check(sk + '/bb', params(skill), raw['Blackboard'] or {})

# Include traits granted by another trait. The client also contains unreferenced definitions.
pending = list(traits)
while pending:
    row = rules['GarrisonDataDict'][pending.pop()]
    for ref in (row['Blackboard'] or {}).values():
        if isinstance(ref, str) and ref in rules['GarrisonDataDict'] and ref not in traits:
            traits.add(ref)
            pending.append(ref)
check('traits/ids', set(sp('garrisons')), traits)
for gid in sorted(traits):
    row, raw = sp('garrisons')[gid], rules['GarrisonDataDict'][gid]
    fields('traits/' + gid, row, raw, eventType='EventType', effectType='EffectType', battleRuneKey='BattleRuneKey')
    check('traits/' + gid + '/bb', params(row), raw['Blackboard'] or {})

items = {v['id']: v for item in catalog['equipment'] for v in item['variants']}
check('equipment/ids', set(sp('items')), set(items))
for item in catalog['equipment']:
    raw = item['source_shop']
    if raw:
        fields('equipment/' + item['id'], sp('items')[item['id']], raw, tier='ItemLevel',
               hideInShop='HideInShop', shopSortId='ShopLevelSortId')
for iid, item in items.items():
    row = sp('items')[iid]
    fields('equipment/' + iid, row, item['source']['trap'], effectId='EffectId', trapId='CharId',
           giveBondId='GiveBondId', price='PurchasePrice', isGolden='IsGolden', upgradeNum='UpgradeNum',
           upgradeChessId='UpgradeChessId', canGiveBond='CanGiveBond', duration='TrapDuration')
    buffs('equipment/' + iid, row['buffs'], rules['EffectBuffInfoDataDict'][row['effectId']])

check('bonds/ids', set(sp('bonds')), {x['id'] for x in catalog['bonds']})
for bond in catalog['bonds']:
    key = bond['id']
    row = sp('bonds')[key]
    ids = bond['source']['ChessIdList'] or []
    members = [cid for cid in ids if not chess[cid]['isGolden']]
    check(f'bonds/{key}/members', sorted(row['members']), sorted(members))
    check(f'bonds/{key}/visibleMembers', sorted(row['visibleMembers']),
          sorted(cid for cid in members if chess[cid]['visible']))
    check(f'bonds/{key}/forms', sorted(cid for cid, rec in chess.items() if key in rec['bonds']), sorted(ids))
    fields('bonds/' + key, row, bond['source'], name='Name', activeCount='ActiveCount',
           weight='Weight', noStack='NoStack', isActiveInDeck='IsActiveInDeck', effectId='EffectId')
    buffs('bonds/' + key, row['buffs'], rules['EffectBuffInfoDataDict'][row['effectId']])

for table, name in [('effects', 'EffectInfoDataDict'), ('bands', 'BandDataListDict'),
                    ('bosses', 'BossInfoDict')]:
    check(table + '/ids', set(sp(table)), set(rules[name]))
    for key, raw in rules[name].items():
        row = sp(table)[key]
        path = table + '/' + key
        if table == 'bosses':
            fields(path, row, raw, weight='Weight', hidden='IsHidingBoss', bloodByMode='BloodDataDict')
            continue
        if table == 'bands':
            fields(path, row, raw, name='Name', totalHp='TotalHp', effectId='EffectId', sortId='SortId')
        else:
            fields(path, row, raw, continuedRound='ContinuedRound')
        buffs(path, row['buffs'], rules['EffectBuffInfoDataDict'][row['effectId']])

for key, raw in catalog['modes'].items():
    mode = config['modes'][key]
    path = 'modes/' + key
    fields(path, mode, raw, name='Name', code='Code', activeBondIds='ActiveBondIdList',
           specialPhaseTime='SpecialPhaseTime')
    shop = rules['ShopLevelDataDict'][key]
    check(path + '/upgrade', mode['upgradePrices'], [x['InitialUpgradePrice'] for x in list(shop.values())[:-1]])
    for level, prices in shop.items():
        fields(path + '/' + level, mode['shopSlots'][level], prices, chess='CharChessCount', item='ItemCount')
    turns = rules['TurnInfoDataDict'][key]
    check(path + '/turns', set(mode['rounds']), set(turns))
    for turn, info in turns.items():
        row = mode['rounds'][turn]
        label = f'rounds/{key}/{turn}'
        fields(label, row, info, isBoss='IsBossTurn', prepTimeData='NormalPhaseTime')
        for wave in rules['BattleDataDict'][key][turn]:
            actual = row['bossTemplates'][wave['BossId']] if wave['BossId'] else row['template']
            check(label + '/wave', actual, wave['LevelId'].split('level_')[-1].lower())
            fields(label, row, wave, isSpPrepare='IsSpPrepare')

# 敌人高等级数据仅列出相对基础等级的改动。未定义的字段继承前一级。
attributes = {
    'maxHp': 'MaxHp', 'atk': 'Atk', 'def': 'Def', 'res': 'MagicResistance',
    'moveSpeed': 'MoveSpeed', 'bat': 'BaseAttackTime', 'aspd': 'AttackSpeed',
    'massLevel': 'MassLevel', 'hpRecoveryPerSec': 'HpRecoveryPerSec',
    'elementRes': 'EpResistance', 'elementDmgRes': 'EpDamageResistance',
}
db = dict(source('enemies'))
# 可选的补充文件来自相同客户端 enemy_database 的 Enemies 表。
if len(sys.argv) > 2:
    supplement = json.loads(Path(sys.argv[2]).read_bytes())
    supplement = supplement.get('Enemies', supplement)
    for key in set(sp('enemies')) - set(db):
        if key in supplement:
            db[key] = supplement[key]
overrides = {x['Id']: x['OverwrittenData'] for x in source('levels')['level_autochess_enemy_data']['EnemyDbRefs']
             if x.get('OverwrittenData')}
missing = set(sp('enemies')) - set(db)
# 后兽由矩兽召唤，可能不在从关卡引用收集的敌人列表中。
check('stats/unresolved', missing - {'enemy_2123_dyjsww'}, set())
if missing:
    print('MuMu 未提取属性', sorted(missing))
for key, row in sp('enemies').items():
    if key in missing:
        continue
    levels = sorted(db[key], key=lambda x: x['Level'])
    check('stats/' + key + '/level', row['level'] in [x['Level'] for x in levels], True)
    stats = {}
    for level in levels:
        if level['Level'] > row['level']:
            break
        for name, val in level['EnemyData']['Attributes'].items():
            if val['MDefined']:
                stats[name] = val['MValue']
    for name, val in (overrides.get(key, {}).get('Attributes') or {}).items():
        if val['MDefined']:
            stats[name] = val['MValue']
    fields('stats/' + key, row['stats'], stats, **{k: v for k, v in attributes.items() if v in stats})

entries = sp('factions')['entries']
check('enemies/ids', set(entries), set(rules['SpecialEnemyInfoDict']))
for key, raw in rules['SpecialEnemyInfoDict'].items():
    row = entries[key]
    fields('enemies/' + key, row, raw, type='Type', weight='RandomWeight', firstHalf='IsInFirstHalf')
    for group, field in [('N', 'AttachedNormalEnemyKeys'), ('E', 'AttachedEliteEnemyKeys')]:
        check('enemies/' + key + '/' + group, [x['key'] for x in row[group]], raw[field] or [])

levels = {k.lower(): v for k, v in source('levels').items()}
for key, raw in rules['StageDatasDict'].items():
    stage = sp('stages')[key]
    fields('maps/' + key, stage, raw, weight='Weight', modes='Mode')
    for y, line in enumerate(stage['rows']):
        # Invert the simulator's 19×21 layout into boss, hand, joint field and preview sections.
        piece, sy = (3, y) if y < 7 else (1, y - 7) if y < 9 else (2, y - 8) if y < 14 else (3, y - 7)
        data = levels[f'level_{key}_sub_0{piece}']['MapData']
        grid = data['Map']
        for x, symbol in enumerate(line):
            if x >= grid['ColumnSize'] or (y == 8 and x >= 12):
                continue
            tile = data['Tiles'][grid['MatrixData'][(grid['RowSize'] - 1 - sy) * grid['ColumnSize'] + x]]
            target = stage['tiles'][symbol]
            loc = f'maps/{key}/{y}/{x}'
            check(loc, target['tileKey'], tile['TileKey'])
            check(loc + '/height', target['height'], ['LOW', 'HIGH'][tile['HeightType']])
            check(loc + '/build', target['buildable'], ['NONE', 'MELEE', 'RANGED', 'ALL'][tile['BuildableType']])
            check(loc + '/pass', target['passable'], ['NONE', 'GROUND_ONLY', 'FLY_ONLY', 'ALL'][tile['PassableMask']])

for key, wave in sp('waves').items():
    if wave['kind'] == 'training':
        continue
    raw = levels['level_' + key]
    fields('waves/' + key, wave, raw['Options'], maxPlayTime='MaxPlayTime', characterLimit='CharacterLimit')
    dy = {5: 9, 6: 1}[raw['MapData']['Map']['RowSize']]
    check('waves/' + key + '/routes', len(wave['routes']), len(raw['Routes']))
    for i, route in enumerate(raw['Routes']):
        points = [[p['Position']['Row'] + dy, p['Position']['Col'] + 2]
                  for p in route['Checkpoints'] or [] if p['Type'] in (0, 8)]
        check(f'waves/{key}/{i}/points', wave['routes'][i]['checkpoints'], points)
        for name, field in [('start', 'StartPosition'), ('end', 'EndPosition')]:
            pos = route[field]
            check(f'waves/{key}/{i}/{name}', wave['routes'][i][name], [pos['Row'] + dy, pos['Col'] + 2])

# PRTS《卫戍协议·规程》2026-12-02 更新记录，独立检查已公布的调整。
# https://prts.wiki/w/卫戍协议·规程/更新记录
yan = sp('bonds')['yanShip']['bb']
for name, value in [('ex_atk_scale_base', .2), ('ep_break_recover_speed_base', .8),
                    ('ep_break_recover_speed_per_stack', .015)]:
    check('prts/yan/' + name, yan[name], value)
sargon = sp('bonds')['sargonShip']['bb']
for name, value in [('magic_damage_base', 1200), ('magic_damage_per_stack', 8)]:
    check('prts/sargon/' + name, sargon['act3autochess_bond_eff_sargon_power[tile_buff][mag_damage_2].' + name], value)
check('prts/kazimierz', sp('bonds')['kazimierzShip']['bb']['ex_atk_scale_base'], .55)
check('prts/复奏', sp('bands')['band_bonus']['totalHp'], 18)
check('prts/引星棘刺', sp('bands')['band_iberia']['skills'][0]['unlockType'], 'band_skill_load')
check('prts/新增干员', {'镜匠', '截云', '诗怀雅'} <= {x['name'] for x in chess.values() if x['visible']}, True)

print(dict(counts))
for prefix in counts:
    failures = [e for e in errors if e.startswith(prefix + '/')]
    if failures:
        print(len(failures), *failures[:4], sep='\n')
if errors:
    sys.exit(f'{len(errors)} differences')
print(f'PASS {sum(counts.values())} comparisons, {len(missing)} enemies without source attributes')
