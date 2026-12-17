
import { upgradeGive } from '../sim/content/garrisons/meta.js';
import { garrisonUpgradeKey } from '../../shared/garrisonUpgrades.js';

const SHOW_TAG = /\{showtag_value_\d+\}/;

/** Does an official text carry a {showtag_value_N} placeholder? */
export const hasShowTag = (text) => typeof text === 'string' && SHOW_TAG.test(text);

const int = (v) => (Number.isFinite(Number(v)) ? Math.trunc(Number(v)) : 0);

/**
 * An item piece's values: 定期存折 pays its `value` plus what it grew while held (builtinMeta.js equip_destory_gain_coin /
 * passbook_hold: the counter `passbook:<uid>`).
 * @param {any} ps PlayerState
 * @param {{ id: string, uid: number }} item
 * @returns {number[]|undefined}
 */
export function itemShowTags(ps, item) {
  const rec = ps.gd.item(item.id);
  if (!rec || !hasShowTag(rec.descRaw || rec.desc)) return undefined;
  if (Array.isArray(rec.buffs) && rec.buffs.some((b) => b && b.key === 'equip_destory_gain_coin')) {
    return [int(rec.params?.value) + int(ps.counters[`passbook:${item.uid}`])];
  }
  return undefined;
}

/**
 * One 特质's value, read the way its handler (server/sim/content/garrisons/meta.js) counts: the round's operators gained
 * (add_method round_gain_char), refreshes, funds spent, or what an upgrading 特质's next trigger grants. null: no value
 * known for that effect (the text keeps the record's starting value on the client).
 */
function garrisonValue(ps, piece, g) {
  const r = ps.round || {};
  switch (g.effectKey) {
    case 'SERVER_ADD_BOND_METHOD': return g.bbStr?.add_method === 'round_gain_char' ? int(r.gainedChess) : null;
    case 'SERVER_ADD_REFRESH_CNT_MULTIPLIER_BOND_LAYER': return int(r.refreshes);
    case 'SERVER_ADD_BOND_ROUND_COIN_COST': return int(r.spent);
    case 'SERVER_ADD_BOND_UPGRADE_LAYER':
    case 'SERVER_GAIN_FREE_REFRESH_UPGRADE_COUNT': {
      const key = garrisonUpgradeKey(g, ps.gd.baseIdOf(piece.id));
      return upgradeGive({ fired: ps.counters[key] || 0 }, g.bb || {});
    }
    default: return null;
  }
}

/**
 * An operator piece's 特质 values, keyed by garrison id.
 * @param {any} ps PlayerState
 * @param {{ id: string, meta?: any }} piece
 * @returns {Record<string, number[]>|undefined}
 */
export function garrisonShowTags(ps, piece) {
  const rec = ps.gd.chess(piece.id);
  if (!rec || !Array.isArray(rec.garrisonIds)) return undefined;
  let out;
  for (const gid of rec.garrisonIds) {
    const g = ps.gd.garrison(gid);
    if (!g || !hasShowTag(g.descRaw || g.desc)) continue;
    const v = garrisonValue(ps, piece, g);
    if (v == null) continue;
    (out ||= {})[gid] = [v];
  }
  return out;
}
