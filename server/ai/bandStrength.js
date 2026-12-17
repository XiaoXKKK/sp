// 终极选策略的机器人偏好 [ASSUMED]。固定评分基准，避免增删个别策略时改变其余策略的权重。
export const BAND_STRENGTH = Object.freeze({
  band_amiya: 51.8, band_qalaisa: 47.2,
  band_sarkazb: 47.1, band_cannot: 45.1, band_amedic: 44.6, band_ioleta: 43.0, band_harold: 42.9,
  band_emperor: 41.6, band_ducklord: 40.2,
  band_jesica: 39.3,
  band_damaztic: 34.2,
  band_fang: 31.4, band_pepe: 30.6, band_lmlee: 29.2,
  band_pith: 28.5, band_mlynar: 25.1, band_clementia: 18.6,
});
const BASELINE = 38.2725;
const STRENGTH_SHRINK = 0.7, STRENGTH_POWER = 6;

/** §37.46: bot.js bandStrength — the 终极 pick multiplier of band `id`, 1 on every other difficulty. */
export function bandStrength(difficulty, id) {
  if (difficulty !== 'ABYSS') return 1;
  const s = Object.hasOwn(BAND_STRENGTH, id) ? BAND_STRENGTH[id] : BASELINE;
  return ((BASELINE + STRENGTH_SHRINK * (s - BASELINE)) / 50) ** STRENGTH_POWER;
}
