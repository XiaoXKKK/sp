// 固定干员的技能按本期商店阶级和棋子编号注册，自编和补位干员按角色编号注册。
export const KIT_FILES = Object.freeze([
  [
    'chess_char_1_01-branch.js', 'chess_char_1_02-estell.js', 'chess_char_1_03-ghost.js',
    'chess_char_1_04-wildmn.js', 'chess_char_1_06-yak.js', 'chess_char_1_08-indigo.js',
    'chess_char_1_18-whitew.js', 'chess_char_1_19-skgoat.js',
  ],
  [
    'chess_char_2_03-bubble.js', 'chess_char_2_04-papyrs.js', 'chess_char_2_05-snhunt.js',
    'chess_char_2_06-gravel.js', 'chess_char_2_10-harold.js', 'chess_char_2_12-snakek.js',
    'chess_char_2_13-podego.js', 'chess_char_2_15-tinman.js', 'chess_char_2_16-utage.js',
    'chess_char_2_19-rosesa.js',
  ],
  [
    'chess_char_3_02-billro.js', 'chess_char_3_08-kjera.js', 'chess_char_3_09-slbell.js',
    'chess_char_3_10-udflow.js', 'chess_char_3_11-skadi.js', 'chess_char_3_12-blemsh.js',
    'chess_char_3_13-vulpis.js', 'chess_char_3_14-vigil.js', 'chess_char_3_16-archet.js',
    'chess_char_3_21-cathy.js', 'chess_char_3_22-pithst.js', 'chess_char_3_23-kazema.js',
    'chess_char_3_24-malist.js', 'chess_char_3_27-swire.js',
  ],
  [
    'chess_char_4_06-lumen.js', 'chess_char_4_07-yu.js', 'chess_char_4_09-gnosis.js',
    'chess_char_4_10-ghost2.js', 'chess_char_4_11-mizuki.js', 'chess_char_4_12-fartth.js',
    'chess_char_4_13-mlynar.js', 'chess_char_4_19-f12yin.js', 'chess_char_4_23-qiubai.js',
    'chess_char_4_24-pasngr.js', 'chess_char_4_25-aglina.js', 'chess_char_4_26-bldsk.js',
    'chess_char_4_27-sntlla.js',
  ],
  [
    'chess_char_5_01-agoat2.js', 'chess_char_5_06-pepe.js', 'chess_char_5_07-sbell2.js',
    'chess_char_5_08-svash2.js', 'chess_char_5_09-glady.js', 'chess_char_5_10-ulpia.js',
    'chess_char_5_12-lisa.js', 'chess_char_5_14-siege2.js', 'chess_char_5_15-rosmon.js',
    'chess_char_5_16-etlchi.js', 'chess_char_5_17-demkni.js', 'chess_char_5_18-halo2.js',
    'chess_char_5_24-flamtl.js',
  ],
  [
    'chess_char_6_01-thorn2.js', 'chess_char_6_02-blaze2.js', 'chess_char_6_03-skadi2.js',
    'chess_char_6_05-nearl2.js', 'chess_char_6_06-whitw2.js', 'chess_char_6_10-nymph.js',
    'chess_char_6_12-cetsyr.js', 'chess_char_6_13-surtr.js', 'chess_char_6_14-blkkgt.js',
    'chess_char_6_17-dusk.js', 'chess_char_6_18-lemuen.js', 'chess_char_6_19-mlyss.js',
  ],
]);

export const STANDIN_KIT_FILES = Object.freeze(['standin-acguad.js', 'standin-sharp2.js', 'standin-acspec.js', 'standin-acmedc.js', 'standin-acfend.js', 'standin-acpion.js', 'standin-acnipe.js', 'standin-accast.js', 'standin-acsupo.js']);

/**
 * The 自选 operator kit files (`ops/op-<codename>.js`, registry key = the operator's charId, an owned-6★ pick of
 * data/backups.json; a new file is appended). An operator without a file is not offered as a 自选 pick (KITTED_CHARS).
 */
export const OPERATOR_KIT_FILES = Object.freeze([
  'op-siege.js',
  'op-chen.js',
  'op-irene.js',
  'op-helage.js',
  'op-shining.js',
  'op-cgbird.js',
  'op-saga.js',
  'op-amgoat.js',
  'op-cerber.js',
  'op-heyak.js',
  'op-poca.js',
  'op-typhon.js',
  'op-narant.js',
  'op-logos.js',
  'op-mantra.js',
  'op-veen.js',
  'op-zuole.js',
  'op-chyue.js',
  'op-huang.js',
  'op-shwaz.js',
  'op-bgsnow.js',
  'op-ifrit.js',
  'op-aphris.js',
  'op-lin.js',
  'op-nian.js',
  'op-hsgma2.js',
  'op-thumpy.js',
  'op-zumama.js',
  'op-judge.js',
  'op-shu.js',
  'op-pallas.js',
  'op-lessng.js',
  'op-demetr.js',
  'op-cqbw.js',
  'op-phenxi.js',
  'op-wisdel.js',
  'op-thorns.js',
  'op-chen3.js',
  'op-leizi2.js',
  'op-vvana.js',
  'op-headb2.js',
  'op-hodrer.js',
  'op-chen2.js',
  'op-ray.js',
  'op-ascln.js',
  'op-jesca2.js',
  'op-mcnist.js',
  'op-kalts.js',
  'op-sleach.js',
  'op-closur.js',
  'op-gdglow.js',
  'op-haak.js',
  'op-phatom.js',
  'op-crosly.js',
  'op-lmlee.js',
  'op-weedy.js',
  'op-wang.js',
  'op-doroth.js',
  'op-aglna2.js',
  'op-ebnhlz.js',
  'op-mgllan.js',
  'op-ling.js',
  'op-radian.js',
  'op-slent2.js',
  'op-haruka.js',
  'op-phatm2.js',
  'op-ironmn.js',
  'op-nasti.js',
  'op-necras.js',
  'op-kalts2.js',
  'op-monstr.js',
  'op-clemnt.js',
  'op-tocka.js',
  'op-dminon.js',
  'op-oxi.js',
  'op-morphs.js',
]);

/**
 * The 预备干员 whose every skill the generic kit covers exactly (冲锋号令, 攻击力 / 防御力 / 治疗强化, 战术咏唱, 一击即退 —
 * test/content/standin.test.js): fielded with no kit file, as 补位 stand-ins and as tier-5 自选 picks.
 */
export const GENERIC_KIT_CHARS = Object.freeze(['char_600_cpione', 'char_601_cguard', 'char_602_cdfend', 'char_603_csnipe',
  'char_604_ccast', 'char_605_cmedic', 'char_606_csuppo', 'char_607_cspec']);

// 校验棋子编号与角色编号的对应关系。
export const KIT_CHAR_IDS = Object.freeze({
  chess_char_1_01_a: 'char_4207_branch', // 折桠
  chess_char_1_02_a: 'char_127_estell', // 艾丝黛尔
  chess_char_1_03_a: 'char_143_ghost', // 幽灵鲨
  chess_char_1_04_a: 'char_496_wildmn', // 野鬃
  chess_char_1_06_a: 'char_199_yak', // 角峰
  chess_char_1_08_a: 'char_469_indigo', // 深靛
  chess_char_1_18_a: 'char_140_whitew', // 拉普兰德
  chess_char_1_19_a: 'char_183_skgoat', // 地灵
  chess_char_2_03_a: 'char_381_bubble', // 泡泡
  chess_char_2_04_a: 'char_4139_papyrs', // 莎草
  chess_char_2_05_a: 'char_4211_snhunt', // 雪猎
  chess_char_2_06_a: 'char_237_gravel', // 砾
  chess_char_2_10_a: 'char_4114_harold', // 哈洛德
  chess_char_2_12_a: 'char_150_snakek', // 蛇屠箱
  chess_char_2_13_a: 'char_258_podego', // 波登可
  chess_char_2_15_a: 'char_4151_tinman', // 锡人
  chess_char_2_16_a: 'char_337_utage', // 宴
  chess_char_2_19_a: 'char_4163_rosesa', // 瑰盐
  chess_char_3_02_a: 'char_426_billro', // 卡涅利安
  chess_char_3_08_a: 'char_4013_kjera', // 耶拉
  chess_char_3_09_a: 'char_174_slbell', // 初雪
  chess_char_3_10_a: 'char_4137_udflow', // 深巡
  chess_char_3_11_a: 'char_263_skadi', // 斯卡蒂
  chess_char_3_12_a: 'char_423_blemsh', // 瑕光
  chess_char_3_13_a: 'char_4026_vulpis', // 忍冬
  chess_char_3_14_a: 'char_427_vigil', // 伺夜
  chess_char_3_16_a: 'char_332_archet', // 空弦
  chess_char_3_21_a: 'char_4162_cathy', // 凯瑟琳
  chess_char_3_22_a: 'char_616_pithst', // 盟约·辅助干员
  chess_char_3_23_a: 'char_4016_kazema', // 风丸
  chess_char_3_24_a: 'char_4054_malist', // 至简
  chess_char_3_27_a: 'char_308_swire', // 诗怀雅
  chess_char_4_06_a: 'char_4042_lumen', // 流明
  chess_char_4_07_a: 'char_2026_yu', // 余
  chess_char_4_09_a: 'char_206_gnosis', // 灵知
  chess_char_4_10_a: 'char_1023_ghost2', // 归溟幽灵鲨
  chess_char_4_11_a: 'char_437_mizuki', // 水月
  chess_char_4_12_a: 'char_430_fartth', // 远牙
  chess_char_4_13_a: 'char_4064_mlynar', // 玛恩纳
  chess_char_4_19_a: 'char_264_f12yin', // 山
  chess_char_4_23_a: 'char_4082_qiubai', // 仇白
  chess_char_4_24_a: 'char_472_pasngr', // 异客
  chess_char_4_25_a: 'char_291_aglina', // 安洁莉娜
  chess_char_4_26_a: 'char_171_bldsk', // 华法琳
  chess_char_4_27_a: 'char_341_sntlla', // 寒檀
  chess_char_5_01_a: 'char_1016_agoat2', // 纯烬艾雅法拉
  chess_char_5_06_a: 'char_4058_pepe', // 佩佩
  chess_char_5_07_a: 'char_1046_sbell2', // 圣聆初雪
  chess_char_5_08_a: 'char_1045_svash2', // 凛御银灰
  chess_char_5_09_a: 'char_474_glady', // 歌蕾蒂娅
  chess_char_5_10_a: 'char_4145_ulpia', // 乌尔比安
  chess_char_5_12_a: 'char_358_lisa', // 铃兰
  chess_char_5_14_a: 'char_1019_siege2', // 维娜·维多利亚
  chess_char_5_15_a: 'char_391_rosmon', // 迷迭香
  chess_char_5_16_a: 'char_4010_etlchi', // 隐德来希
  chess_char_5_17_a: 'char_202_demkni', // 塞雷娅
  chess_char_5_18_a: 'char_1047_halo2', // 溯光星源
  chess_char_5_24_a: 'char_420_flamtl', // 焰尾
  chess_char_6_01_a: 'char_1039_thorn2', // 引星棘刺
  chess_char_6_02_a: 'char_1040_blaze2', // 烛煌
  chess_char_6_03_a: 'char_1012_skadi2', // 浊心斯卡蒂
  chess_char_6_05_a: 'char_1014_nearl2', // 耀骑士临光
  chess_char_6_06_a: 'char_1038_whitw2', // 荒芜拉普兰德
  chess_char_6_10_a: 'char_4146_nymph', // 妮芙
  chess_char_6_12_a: 'char_4134_cetsyr', // 魔王
  chess_char_6_13_a: 'char_350_surtr', // 史尔特尔
  chess_char_6_14_a: 'char_4116_blkkgt', // 锏
  chess_char_6_17_a: 'char_2015_dusk', // 夕
  chess_char_6_18_a: 'char_4193_lemuen', // 蕾缪安
  chess_char_6_19_a: 'char_249_mlyss', // 缪尔赛思
});

export const VERSION_KIT_FILES = Object.freeze([
  'ver-aurora.js', // 极光
  'ver-cuttle.js', // 安哲拉
  'ver-ethan.js', // 伊桑
  'ver-halo.js', // 星源
  'ver-cammou.js', // 卡达
  'ver-leto.js', // 烈夏
  'ver-kaitou.js', // 折光
  'ver-bluep.js', // 蓝毒
  'ver-greyy2.js', // 承曦格雷伊
  'ver-taraxa.js', // 风絮
  'ver-robrta.js', // 罗比菈塔
  'ver-buildr.js', // 青枳
  'ver-jaksel.js', // 杰克
  'ver-frostl.js', // 霜叶
  'ver-bison.js', // 拜松
  'ver-liesel.js', // 复奏
  'ver-ctrail.js', // 云迹
  'ver-mitm.js', // 渡桥
  'ver-sidero.js', // 铸铁
  'ver-turdus.js', // 乌啾
  'ver-alga.js', // 奥尔佳
  'ver-frncat.js', // 慕斯
  'ver-swllow.js', // 灰喉
  'ver-aosta.js', // 奥斯塔
  'ver-christ.js', // Miss.Christine
  'ver-astesi.js', // 星极
  'ver-highmo.js', // 海沫
  'ver-brigid.js', // 水灯心
  'ver-kichi.js', // 吉星
  'ver-amiya3.js', // 阿米娅（医疗）
  'ver-varkis.js', // 摆渡人
  'ver-quercu.js', // 夏栎
  'ver-chnut.js', // 褐果
  'ver-meteo.js', // 陨星
  'ver-glassb.js', // 真理
  'ver-pianst.js', // 车尔尼
  'ver-hbound.js', // 旅骨
  'ver-fang2.js', // 历阵锐枪芬
  'ver-acrbot.js', // “暴躁铁皮”
  'ver-caledo.js', // 镜匠
  'ver-bdhkgt.js', // 截云
]);

/**
 * The one file of borrowed 自选 kits (`ops/ver-diy.js`): a charId → a tier-kit builder (shared/borrow.js). These are
 * shop chess today, so they are not `op-*` files and not keys of OPERATOR_KITS.
 */
export const DIY_BORROW_KIT_FILES = Object.freeze(['ver-diy.js']);

export const DIY_BORROW_CHARS = Object.freeze([
  'char_136_hsguma', // 星熊
  'char_172_svrash', // 银灰
  'char_213_mostma', // 莫斯提马
  'char_245_cello', // 塑心
  'char_1020_reed2', // 焰影苇草
  'char_1026_gvial2', // 百炼嘉维尔
  'char_4039_horn', // 号角
  'char_103_angel', // 能天使
  'char_222_bpipe', // 风笛
  'char_311_mudrok', // 泥岩
  'char_1028_texas2', // 缄默德克萨斯
  'char_1032_excu2', // 圣约送葬人
  'char_1033_swire2', // 琳琅诗怀雅
  'char_1041_angel2', // 新约能天使
  'char_4056_titi', // 缇缇
  'char_4087_ines', // 伊内丝
  'char_4194_rmixer', // 信仰搅拌机
]);

export const PENDING_KIT_CHARS = Object.freeze([]);

export const PENDING_DIY_KIT_CHARS = Object.freeze([]);

/**
 * 自选 operators who entered a version pool with no kit at all (no tier kit, so they cannot sit in
 * PENDING_DIY_KIT_CHARS, and not a 预备干员). The kitted gate drops them. Empty: 莫菲丝 (char_4152_morphs)
 * now has ops/op-morphs.js.
 */
export const PENDING_NEW_DIY_CHARS = Object.freeze([]);

async function loadKitFile(file) {
  try {
    return await import(`./ops/${file}`);
  } catch (e) {
    console.error(`[content] failed to load kits/ops/${file}: ${e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e}`);
    return {};
  }
}

const MODULES = await Promise.all(KIT_FILES.map((group) => Promise.all(group.map(loadKitFile))));
const STANDIN_MODULES = await Promise.all(STANDIN_KIT_FILES.map(loadKitFile));
const OPERATOR_MODULES = await Promise.all(OPERATOR_KIT_FILES.map(loadKitFile));
const VERSION_MODULES = await Promise.all(VERSION_KIT_FILES.map(loadKitFile));
const DIY_MODULES = await Promise.all(DIY_BORROW_KIT_FILES.map(loadKitFile));
const registryOf = (m) => (m && m.default && typeof m.default === 'object' ? m.default : {});

/** The registry of each tier group (index 0 = tier 1): baseChessId → kit builder, in KIT_FILES order. */
export const TIER_KITS = Object.freeze(MODULES.map((group) => Object.assign({}, ...group.map(registryOf))));

export const TIER_KIT_KEYS_BY_CHAR = (() => {
  const out = {};
  for (const reg of TIER_KITS) for (const key of Object.keys(reg)) {
    const charId = KIT_CHAR_IDS[key];
    if (charId) (out[charId] ??= []).push(key);
  }
  for (const keys of Object.values(out)) Object.freeze(keys);
  return Object.freeze(out);
})();

/** The 补位 stand-in kits: stand-in charId → kit builder, in STANDIN_KIT_FILES order. */
export const STANDIN_KITS = Object.freeze(Object.assign({}, ...STANDIN_MODULES.map(registryOf)));

/** The 自选 operator kits: owned-6★ charId → kit builder, in OPERATOR_KIT_FILES order. */
export const OPERATOR_KITS = Object.freeze(Object.assign({}, ...OPERATOR_MODULES.map(registryOf)));

export const VERSION_KITS = Object.freeze(Object.assign({}, ...VERSION_MODULES.map(registryOf)));

/** Borrowed 自选 kits (`ops/ver-diy.js`): charId → builder, in DIY_BORROW_CHARS order. */
export const DIY_BORROW_KITS = Object.freeze(Object.assign({}, ...DIY_MODULES.map(registryOf)));

/**
 * The merged kit registry: baseChessId → (bb, chess, def) => Kit, tier 1 … tier 6, then the stand-ins' charIds, then
 * the 自选 operators' charIds, then the version charId kits, then the borrowed 自选 charIds.
 */
export const KITS = Object.freeze(Object.assign({}, ...TIER_KITS, STANDIN_KITS, OPERATOR_KITS, VERSION_KITS, DIY_BORROW_KITS));

/**
 * Every character a 自选 pick may field with a faithful kit: the 预备干员 (GENERIC_KIT_CHARS), the stand-ins with a kit
 * file, the operators of OPERATOR_KIT_FILES whose file loaded, and the borrowed 自选 charIds whose file loaded
 * (DIY_BORROW_CHARS). The `kitted` option of shared/diy.js diyPool /
 * validateDiyPicks.
 */
export const KITTED_CHARS = Object.freeze([...new Set([
  ...GENERIC_KIT_CHARS, ...Object.keys(STANDIN_KITS), ...Object.keys(OPERATOR_KITS),
  ...DIY_BORROW_CHARS.filter((c) => Object.hasOwn(DIY_BORROW_KITS, c)),
])]);
