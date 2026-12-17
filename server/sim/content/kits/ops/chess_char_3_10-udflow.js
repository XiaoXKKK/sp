// 深巡（char_4137_udflow），3 阶。

import { num, talentBb, moduleOn, installReveal, skillBbOf } from '../shared/tier1.js';

export default {
  chess_char_3_10_a: (bb, chess, def) => {
    const t = talentBb(chess, 0);
    const s1 = skillBbOf(chess, 'skchr_udflow_1');
    return {
      skill: {
        kind: 'duration', mods: { atkPct: num(bb.atk), aspd: num(bb.attack_speed) },
        targeting: { rangeGrid: def?.skill?.rangeGrid ?? null, maxTargets: num(bb['attack@max_target'], 1) },
        attack: { onHitStatus: { key: 'sluggish', duration: num(bb['attack@sluggish'], 1) } },
      },
      skills: { skchr_udflow_1: { kind: 'duration', mods: { atkPct: num(s1.atk), defPct: num(s1.def) } } },
      talents: [{ install(battle, unit) {
        const dur = num(t.duration), iv = num(t.interval, 1);
        if (!(dur > 0) || !(num(t.damage) > 0)) return;
        battle.on('damaged', (ctx) => {
          if (ctx.source !== unit || !ctx.dmg?.isAttack || ctx.target.side !== 'enemy' || !ctx.target.alive) return;
          const sea = (ctx.target.def?.tags || []).includes('seamonster');
          const amount = sea ? num(t.damage_seamonster, num(t.damage) * 2) : num(t.damage);
          battle.addBuff(ctx.target, {
            key: `udflow:dot:${unit.id}`, duration: dur, interval: iv, refresh: 'extend', source: unit, visible: false,
            onTick: ({ battle: b, unit: e }) => b.dealDamage(unit, e, { amount, type: 'arts', canDodge: false, tags: ['dot'] }),
          });
        }, { owner: unit });
      } }],
      install(battle, unit) { if (moduleOn(chess) && chess.isGolden) installReveal(battle, unit); },
    };
  },
};
