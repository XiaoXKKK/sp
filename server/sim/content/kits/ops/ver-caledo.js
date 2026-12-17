
import { num, talentBb, traitBb, up } from '../shared/tier1.js';
import { kitSkills, posDur } from '../shared/version.js';

const S1 = 'skchr_caledo_1';
const S2 = 'skchr_caledo_2';
const MIRROR = 'caledo:mirror';
const CRAFT = 'caledo:craft';

function mirrorCut(unit, resist, ep) {
  return (ev) => {
    if (ev.type !== 'phys' && ev.type !== 'arts') return;
    const before = ev.amount;
    ev.amount = before * (1 - resist);
    const src = ev.source;
    if (!(ep > 0) || !(before > 0) || !src || src === unit || !src.alive) return;
    ev.defer(() => {
      if (!src.alive) return;
      ev.battle.dealElementDamage({
        source: unit, target: src, element: 'anger', amount: before * ep, tags: ['skill'],
      });
    });
  };
}

function angerOnMain(battle, unit, target, kind, ratio) {
  if (kind !== 'main' || !target?.alive || !(ratio > 0)) return;
  battle.dealElementDamage({
    source: unit, target, element: 'anger', amount: unit.s.atk * ratio, tags: ['skill'],
  });
}

function burstElement(unit) {
  let best = null;
  let left = -1;
  for (const b of unit.buffs) {
    if (!b.flags?.burstLock || !(b.timeLeft > left)) continue;
    left = b.timeLeft;
    best = b;
  }
  if (!best || !String(best.key).endsWith('Burst')) return null;
  return best.key.slice(0, -'Burst'.length);
}

function caledo(_bb, chess, def) {
  const tb = traitBb(chess);
  const t0 = talentBb(chess, 0);
  const epScale = num(tb.ep_damage_scale, 1);
  const ratio1 = num(t0.hp_ratio_1);
  const ratio2 = num(t0.hp_ratio_2);
  const { skills, skill } = kitSkills(chess, def, (id, rec, sbb) => {
    if (id === S2) {
      const resist = Math.max(0, Math.min(1, num(sbb.damage_resistance)));
      const ep = num(sbb.ep_damage_ratio);
      const atkEp = num(sbb['attack@ep_damage_ratio']);
      return {
        kind: 'duration', duration: posDur(rec),
        mods: { atkPct: num(sbb.atk), hpPct: num(sbb.max_hp) },
        attack: {
          hitAllBlocked: true,
          onEachHit({ battle, unit, target, kind }) { angerOnMain(battle, unit, target, kind, atkEp); },
        },
        onStart({ battle, unit }) {
          battle.addBuff(unit, { key: MIRROR, tags: ['skill'], injury: mirrorCut(unit, resist, ep) });
        },
        onEnd({ battle, unit }) { battle.removeBuff(unit, MIRROR); },
      };
    }
    if (id === S1) {
      const ep = num(sbb.ep_damage_ratio);
      return {
        kind: 'instant',
        attack: {
          atkScale: num(sbb.atk_scale, 1),
          hitAllBlocked: true,
          onEachHit({ battle, unit, target, kind }) { angerOnMain(battle, unit, target, kind, ep); },
        },
      };
    }
    return { kind: 'instant' };
  });
  return {
    skills, skill,
    install(battle, unit) {
      if (epScale > 1) {
        battle.on('elementHit', (ctx) => {
          if (ctx.source === unit && ctx.dmg?.type === 'element' && ctx.target?.side === 'enemy' && unit.blocking.length) {
            ctx.dmg.mul *= epScale;
          }
        }, { owner: unit });
      }
      if (!(ratio1 > 0) && !(ratio2 > 0)) return;
      const setCraft = (el) => {
        if (!up(unit) || !el) {
          if (unit.findBuff(CRAFT)) battle.removeBuff(unit, CRAFT);
          return;
        }
        const ratio = el === 'anger' ? ratio2 : ratio1;
        if (!(ratio > 0)) {
          if (unit.findBuff(CRAFT)) battle.removeBuff(unit, CRAFT);
          return;
        }
        const cur = unit.findBuff(CRAFT);
        if (cur?.mods?.hpRegenRatio === ratio) return;
        battle.addBuff(unit, { key: CRAFT, mods: { hpRegenRatio: ratio }, refresh: 'replace', tags: ['talent'] });
      };
      // The burst hook runs before the lock buff exists, so the element comes from the event.
      battle.on('elementBurst', (ev) => {
        if (ev.target === unit) setCraft(ev.element);
      }, { owner: unit });
      battle.on('tick', () => setCraft(burstElement(unit)), { owner: unit });
    },
  };
}

export default { char_4169_caledo: caledo };
