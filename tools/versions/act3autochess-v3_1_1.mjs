// 卫戍协议·规程，客户端 2.8.01。未公开的抽取概率和触发阈值用 [ASSUMED] 标注。
const SPECIAL_HAMMERS = Object.freeze(['eff_acarm045', 'eff_acarm043', 'eff_acarm044', 'eff_acarm042', 'eff_acarm140']);

// One entry per round. null = that round adds no global_effect (the cumulative scale carries forward).
const roundEffects = (ids) => Object.freeze(ids.map((id) => (id == null ? null : 'aceffect_enemy_' + id)));

export default Object.freeze({
  id: 'act3autochess@V3_1_1',
  season: 'act3autochess',
  section: Object.freeze(['AUTOCHESS', 'act3autochess', 'V3_1_1']),
  pins: Object.freeze({
    default: '9a71210244df6a1db918b9637a43418c4727a5fd', // Kengxxiao, 2026-12-02, Client 2.8.01, data 26-11-27-15-06-12
  }),
  research: 'docs/research/versions/act3autochess-v3_1_1/',
  tables: Object.freeze({
    stock: Object.freeze({
      chess: Object.freeze({}),
      items: Object.freeze({ 简易通讯机: 5, 蜂鸣器: 6, 动能单手弩: 6, 汲取者之喙: 6, 驱逐者警棍: 6, 寻呼模块: 7 }),
    }),
    shopDraft: 'regulation',
    tacticDraft: 'regulation',
    bountyDrafts: 'regulation',
  }),
  pools: Object.freeze({
    pool_chess_glady: Object.freeze(['char_263_skadi', 'char_143_ghost', 'char_4137_udflow', 'char_218_cuttle']),
  }),
  // Pool members follow this season's official trait/bond text. Exact server-side weights are unpublished:
  // [ASSUMED] 小概率 = 10% total, split equally within the common/rare category; specials are uniform.
  equipmentPools: Object.freeze({
    pool_equip_kathe_0: { weighted: [['eff_acarm041', 90], ...SPECIAL_HAMMERS.map(e => [e, 2])], assumed: true },
    pool_equip_rockr: { weighted: [...SPECIAL_HAMMERS.map(e => [e, 18]), ['eff_acarm155', 10]], assumed: true },
    pool_equip_vict: { items: SPECIAL_HAMMERS, assumed: true },
    pool_equip_pasngr: { weighted: [['eff_acarm066', 45], ['eff_acarm050', 45], ['eff_acarm069', 10]], assumed: true },
    pool_equip_kjeragbond2: { items: ['eff_acarm062'] },
    // 承曦格雷伊's trait (garrison_119): 「获得一件灵巧涡轮手套、精准狙击镜或随身身份牌」 — one third each: the pool is the three at
    // ×10 each, and what it gives takes the equipment caps (BV1eLkrzaEE6 04:30–04:40, 黑蓑影卫攻略组 2026-12-03).
    pool_equip_greyy: { items: ['eff_acarm132', 'eff_acarm063', 'eff_acarm124'] },
  }),

  // Official recording BV1FVWN6VEAr 01:15–01:19: a normal communicator on normal Ironhide recruits it at shop II.
  // Only the carrier's own special copy is admitted; this does not relax every hidden operator or recruitment effect.
  // [ASSUMED] Advanced communicators and elite carriers use the same exception; the recording verifies normal on normal only.
  recruitTierExempt: Object.freeze(['chess_char_5_22_a']),
  config: Object.freeze({
    // null 表示该轮不追加敌方强化效果，保留累计倍率。
    enemyRoundEffects: Object.freeze({
      // Solo 规程等级20 (2.8.01): the server's per-round global_effects of 20 CN solo matches (12-07 / 12-08, 5 maps,
      // 134 rounds), the same list in every match whatever the map (GitHub #1015, 2026-12-12). ATK equals co-op 终极 in
      // every round; HP does not (R3 ×1.44 against ×1.5552, R14 ×8.89 against ×10.36), no move speed, no attack speed.
      // The ids are co-op 终极's below except R3 and R8, where solo adds nothing (co-op: 2, HP ×1.08).
      mode_single_20: roundEffects(['7', '7', null, '7', '2_3', '7', '11', null, '16', '38', '7', '2_3', '27', '27', '2']),
      // 终极来自 4 局联机实测。标准、险境和绝境尚无本期逐轮实测 [ASSUMED]。
      mode_multi_abyss: roundEffects(['7', '7', '2', '7', '2_3', '7', '11', '2', '16', '38', '7', '2_3', '27', '27', '2']),
      mode_multi_hard: roundEffects(['7', '7', null, '7', '2_2', '7', '7', null, '2_2', '2_2', '7', '2_3', '21', '21', '2']),
      mode_multi_normal: roundEffects(['4', '7', null, '7', '2', '2', '12', '14', '13', '2', '13', '13', '20', null, '2']),
      mode_multi_funny: roundEffects(['4', '2', null, null, null, '2', null, null, null, null, null, '3', null, null]),
    }),
    // [ASSUMED] 隐藏关开启阈值未公开。
    hiddenCore: Object.freeze({ single: 350, multi: 1200 }),
    // Bonds greyed per match, from official recordings (2026-11-12). Add-ons: co-op 终极 greys 5 of 16 in all 15 briefings
    // of BV13LWM6BEvY, 险境 and 绝境 5 of 16 and 标准 2 of 10 (BV11NW869ELq parts 3–5, 10), solo 规程等级20 5 of 16
    // (BV12ZWP6pE7m), solo 规程等级1 2 of 10 (BV1fnWn6QEf9), solo 极速模拟 2 of 10 (BV1MyWn6TEBq); 规程等级2–19 follow
    // their difficulty [ASSUMED]; TRAINING none. Core (co-op only; solo chooses one of two groups of half the core
    // bonds instead): 标准 0 of 8 (two matches), 险境 / 绝境 / 终极 5 of 10.
    bans: Object.freeze({
      FUNNY: { core: 0, addon: 2 }, FAST: { core: 0, addon: 2 },
      NORMAL: { core: 5, addon: 5 }, HARD: { core: 5, addon: 5 }, ABYSS: { core: 5, addon: 5 },
      TRAINING: { core: 0, addon: 0 },
    }),
    rules: Object.freeze({ equipHand: true, bondDraw: 'regulation' }),
    finalAssault: Object.freeze({ layerGainsEnabled: true }),
    economy: Object.freeze({ incomeBase: 3, incomeCap: 11, modeIncome: Object.freeze({ mode_single_funny: Object.freeze({ base: 5, cap: 11 }) }) }),
  }),
  expect: Object.freeze({ bonds: 26, bands: 61, visibleNonDiy: 142, maxMB: 7 }),
});
