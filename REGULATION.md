# 卫戍协议·规程模拟器

`live/sp` 使用 `act3autochess@V3_1_1`。入口在 [shared/versions.js](shared/versions.js)，运行数据在 [data/versions/act3autochess-v3_1_1](data/versions/act3autochess-v3_1_1)。单人等级和极速模拟都有独立模式编号，例如 `mode_single_1` 是规程等级 1，`mode_single_funny` 是极速模拟。

## 数据来源

本次核验使用 MuMu B 服客户端 2.8.01，资源版本 `26-12-04-09-48-45-58069949`。客户端表提供棋子、参数、地图和波次。[PRTS 规程页面](https://prts.wiki/w/卫戍协议·规程)和[更新记录](https://prts.wiki/w/卫戍协议·规程/更新记录)用于核对公开规则。自动检查包含 12 月 2 日公布的炎、萨尔贡、卡西米尔、复奏和引星棘刺等调整。

- 判断效果能否触发时，从本期棋子、装备、策略技能和盟约的引用出发。客户端复用了部分带有活动编号的效果键。替换盟约效果的策略也能引用它们。
- 固定棋子的技能按普通形态编号或角色编号注册。自编和补位使用角色编号。阿米娅的医疗形态使用模板编号。盟约计数读取棋子的 `bonds`，阵营天赋读取角色所属的 `nationId`。蕾缪安计入精准和迅捷，她的通缉天赋按角色所属判定。
- 同一敌人的高等级属性继承低等级属性，再应用活动关卡 `level_autochess_enemy_data` 的覆盖值。地图矩阵从上往下排列，模拟器从下往上编号。移动路径包含普通移动和巡逻节点。
- 隐秘核心开启阈值、部分模式的逐轮敌人倍率、奖励池和机变抽取权重没有完整的客户端依据。估算值在[构建配置](tools/versions/act3autochess-v3_1_1.mjs)和[机变表](tools/versions/tables/regulation.mjs)中用 `[ASSUMED]` 标记。机器人选牌评分只影响决策。

## 复核

在 `live/sp` 目录运行下列命令。第一条默认读取仓库根目录下的 `data`，也可以传入单独解包的目录。

```powershell
python -B -X utf8 tools/verify-mumu.py
node --test tools/regulation.test.mjs
node tools/kit-coverage.mjs --strict --missing
node tools/build-card-roster.mjs --check
```

常规导出按关卡中的直接引用收集敌人，可能没有矩兽召唤的后兽。校验器会列出缺少原始属性的敌人。第二个参数可传入同一客户端解包的 `enemy_database.json`，或其中按敌人编号索引的补充记录。补充文件只填缺项，不覆盖主导出。示例中的 `$exportDir` 为解包目录，`$enemyTable` 为补充文件路径。

```powershell
python -B -X utf8 tools/verify-mumu.py "$exportDir" "$enemyTable"
```

校验内容包括导出文件摘要、对象编号集合、盟约成员与棋子归属、形态、技能消耗及范围、效果参数、合成和装备容量、商店、策略、领袖生命值、敌人属性、地图和路线。固定场景回归用于检查战斗结果和随机序列是否变化。两类检查都不能证明实机逐帧行为完全相同。

## 更新数据

`node tools/build-data.mjs --sync-mumu` 在已有本期数据上同步客户端常量、策略解锁文案、领袖生命表和本期奖励池，清除无来源的推导说明。解包表只有字符串键或缺少解锁文案时，该字段留空。运行后重新核对数据。完整重建使用 `node tools/build-data.mjs`，需要构建配置指定的原始客户端表，完成后仍应与 MuMu 解包结果核对。
