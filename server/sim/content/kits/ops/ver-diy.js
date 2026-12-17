import { borrowTierKits } from '../shared/borrow.js';
import hsguma from './diy-hsguma.js';
import svrash from './diy-svrash.js';
import mostma from './diy-mostma.js';
import cello from './diy-cello.js';
import reed2 from './diy-reed2.js';
import gvial2t4 from './diy-gvial2-s1-s3.js';
import gvial2t5 from './diy-gvial2-s2.js';
import horn from './diy-horn.js';
import angel from './diy-angel.js';
import bpipe from './diy-bpipe.js';
import mudrok from './diy-mudrok.js';
import texas2 from './diy-texas2.js';
import excu2 from './diy-excu2.js';
import swire2 from './diy-swire2.js';
import angel2 from './diy-angel2.js';
import titi from './diy-titi.js';
import ines from './diy-ines.js';
import rmixer from './diy-rmixer.js';

function part(mod, key, skillId, tier) {
  const builder = mod[key];
  if (typeof builder !== 'function') throw new Error(`ver-diy: ${key} is not a kit builder`);
  return { builder, skillId, tier };
}

const borrow = (mod, key, skillId, tier) => borrowTierKits([part(mod, key, skillId, tier)]);

export default {
  char_136_hsguma: borrow(hsguma, 'char_136_hsguma', 'skchr_hsguma_2', 4), // 星熊
  char_172_svrash: borrow(svrash, 'char_172_svrash', 'skchr_svrash_3', 4), // 银灰
  char_213_mostma: borrow(mostma, 'char_213_mostma', 'skchr_mostma_3', 4), // 莫斯提马
  char_245_cello: borrow(cello, 'char_245_cello', 'skchr_cello_1', 6), // 塑心
  char_1020_reed2: borrow(reed2, 'char_1020_reed2', 'skchr_reed2_3', 6), // 焰影苇草
  char_1026_gvial2: borrowTierKits([ // 百炼嘉维尔: tier 4 authors S1 and S3, tier 5 authors S2
    part(gvial2t4, 'char_1026_gvial2', 'skchr_gvial2_3', 4),
    part(gvial2t5, 'char_1026_gvial2', 'skchr_gvial2_2', 5),
  ]),
  char_4039_horn: borrow(horn, 'char_4039_horn', 'skchr_horn_3', 5), // 号角
  // 规程 owned-6★. `.skill` is the shop skill; the other two are that file's `skills` entry. No generic fallback.
  char_103_angel: borrow(angel, 'char_103_angel', 'skchr_angel_3', 3), // 能天使: S3 .skill; S1 S2 skills
  char_222_bpipe: borrow(bpipe, 'char_222_bpipe', 'skchr_bpipe_2', 4), // 风笛: S2 .skill; S1 skcom_quickattack[3], S3 skills
  char_311_mudrok: borrow(mudrok, 'char_311_mudrok', 'skchr_mudrok_2', 4), // 泥岩: S2 .skill; S1 skcom_def_up[3], S3 skills
  char_1028_texas2: borrow(texas2, 'char_1028_texas2', 'skchr_texas2_3', 4), // 缄默德克萨斯: S3 .skill; S1 S2 skills
  char_1032_excu2: borrow(excu2, 'char_1032_excu2', 'skchr_excu2_2', 5), // 圣约送葬人: S2 .skill; S1 S3 skills
  char_1033_swire2: borrow(swire2, 'char_1033_swire2', 'skchr_swire2_2', 3), // 琳琅诗怀雅: S2 .skill; S1 S3 skills
  char_1041_angel2: borrow(angel2, 'char_1041_angel2', 'skchr_angel2_2', 6), // 新约能天使: S2 .skill; S1 S3 skills
  char_4056_titi: borrow(titi, 'char_4056_titi', 'skchr_titi_3', 5), // 缇缇: S3 .skill; S1 S2 skills
  char_4087_ines: borrow(ines, 'char_4087_ines', 'skchr_ines_2', 4), // 伊内丝: S2 .skill; S1 S3 skills
  char_4194_rmixer: borrow(rmixer, 'char_4194_rmixer', 'skchr_rmixer_3', 4), // 信仰搅拌机: S3 .skill; S1 S2 skills
};
