
import { hasHp } from '../../../attack.js';
import { num, tbb, isElite, elementDmg } from '../shared/tier6.js';


/** 迭代元素's elements in the order they are applied: 神经损伤 "（优先）", then 灼燃损伤, then 凋亡损伤. */
export const PITHST_ELEMENTS = Object.freeze(['neural', 'burn', 'apoptosis']);

function pithst(bb, chess, def) {
  const t0 = tbb(def, 0);
  const ratio = num(t0.ep_damage_ratio);
  const ratioBoss = num(t0.ep_damage_ratio_boss, ratio);
  return {
    skill: {
      kind: 'duration',
      mods: { aspd: num(bb.attack_speed) },
      targeting: { maxTargets: Math.max(1, Math.floor(num(bb['attack@max_target'], 1))) },
    },
    trait: { priority: 'notBurst' },
    install(battle, unit) {
      if (!(ratio > 0)) return;
      battle.on('damaged', (ctx) => {
        const t = ctx.target, d = ctx.dmg;
        // hasHp: a killing blow attaches nothing (the hook runs before battle.kill, see hasHp)
        if (ctx.source !== unit || !t || t.side !== 'enemy' || !hasHp(t) || !(ctx.amount > 0)) return;
        if (ctx.type === 'element' || ctx.type === 'elemental' || (d && d.tags && d.tags.includes('burst'))) return;
        const amount = unit.s.atk * (isElite(t) ? ratioBoss : ratio);
        for (const el of PITHST_ELEMENTS) elementDmg(battle, unit, t, el, amount, ['talent', 'pithst']);
      }, { owner: unit });
    },
  };
}

export default {
  chess_char_3_22_a: pithst,
};
