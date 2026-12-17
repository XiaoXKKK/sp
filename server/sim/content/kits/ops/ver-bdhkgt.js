
import { num, statBuff, talentBb, traitBb, up } from '../shared/tier1.js';
import { COLS, kitSkills, posDur } from '../shared/version.js';

const S1 = 'skchr_bdhkgt_1';
const S2 = 'skchr_bdhkgt_2';

function wheelTile(unit) {
  const fr = unit.fwd?.[0] ?? 0;
  const fc = unit.fwd?.[1] ?? 1;
  let best = null;
  let bestAlong = 0;
  for (const k of unit.rangeKeys || []) {
    const r = Math.floor(k / COLS);
    const c = k % COLS;
    const along = (r - unit.tileR) * fr + (c - unit.tileC) * fc;
    if (along > bestAlong) { bestAlong = along; best = [r, c]; }
  }
  if (best) return best;
  return [unit.tileR + fr, unit.tileC + fc];
}

function bdhkgt(_bb, chess, def) {
  const tb = traitBb(chess);
  const t0 = talentBb(chess, 0);
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S1) return {
      kind: 'duration', duration: posDur(rec),
      mods: { atkPct: num(sbb.atk), aspd: num(sbb.attack_speed) },
    };
    if (id === S2) return {
      kind: 'duration', duration: posDur(rec),
      attack: { noAttack: true },
      onStart({ battle, unit }) {
        const life = num(sbb.projectile_delay_time, rec?.duration);
        const radius = num(sbb.projectile_range, 1.3);
        const iv = Math.max(0.05, num(sbb.interval, 1));
        const scale = num(sbb.atk_scale, 1);
        const slow = Math.abs(num(sbb.move_speed));
        const slowDur = num(sbb.slow_down_duration, 1);
        const [r, c] = wheelTile(unit);
        const x = c;
        const y = r;
        const born = battle.time;
        battle.fx('zone', { x, y, radius, dur: life, id: unit.id, skill: 'bdhkgt:wheel' });
        battle.every(iv, (b, sc) => {
          if (!up(unit) || !unit.skill?.active || unit.skill.id !== S2 || b.time > born + life + 1e-9) {
            sc.cancel();
            return;
          }
          const amount = unit.s.atk * scale;
          for (const e of b.foesInRadius(x, y, radius, true)) {
            if (!e.alive) continue;
            b.dealDamage({ source: unit, target: e, amount, type: 'phys', isSkill: true, tags: ['skill'] });
            if (slow > 0 && e.alive) b.applyStatus(e, 'slow', { value: slow, duration: slowDur, source: unit });
          }
        }, { owner: unit, immediate: true });
      },
    };
    return { kind: 'instant' };
  });
  return {
    skills, skill,
    install(battle, unit) {
      if (tb.def_penetrate_fixed != null) {
        statBuff(battle, unit, 'bdhkgt:pierce', { defIgnoreFlat: num(tb.def_penetrate_fixed) });
      }
      const atk = num(t0.atk);
      if (!(atk > 0)) return;
      battle.on('deploy', (c) => {
        if (c.unit !== unit || c.move || unit.mem.bdhkgtFirst) return;
        unit.mem.bdhkgtFirst = true;
        battle.addBuff(unit, { key: 'bdhkgt:first', mods: { atkPct: atk }, tags: ['talent'] });
      }, { owner: unit });
    },
  };
}

export default { char_4078_bdhkgt: bdhkgt };
