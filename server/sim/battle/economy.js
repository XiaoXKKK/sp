// server/sim/battle/economy.js — Battle methods: DP, IN_BATTLE bond layer gains (capped by layerGainRoom) and bounty
// coins.
// Installed on Battle.prototype by server/sim/Battle.js (a method container: never instantiated; `this` is the battle).

import { layerGainRoom } from '../../../shared/constants.js';

export class BattleEconomy {
  // Optional source is presentation attribution; the return value and DP arithmetic stay unchanged.
  addDp(playerId, n, source = null) {
    const ps = this.getPlayer(playerId);
    if (!ps || !Number.isFinite(n)) return 0;
    const before = ps.dp;
    ps.dp = Math.max(0, Math.min(this.flags.dpMax, ps.dp + n));
    const reason = source?.def?.subProf;
    if ((n > 0 && ['agent', 'charger', 'pioneer'].includes(reason)) || (n < 0 && reason === 'merchant')) {
      this.resourceNumber(source, 'cost', ps.dp - before, reason);
    }
    return ps.dp;
  }

  /** Settled display-only resource receipt. Live render hosts opt in; headless/golden runs need no extra events. */
  resourceNumber(unit, resource, amount, reason) {
    if (!this.opts.resourceNumbers || !unit?.alive || !unit.deployed || unit.hidden || !Number.isFinite(amount) || amount === 0) return;
    this._ev(['resource', unit.id, resource, amount, reason]);
  }

  /**
   * Record an IN_BATTLE layer gain (no-op when gains are disabled). Returns the layers added: at most the room left
   * under BOND_LAYER_CAP (999, shared/constants.js) on the live copy — the client's AddBondCount `min(L + n, 999)`; the
   * `layerGain` hook (魔王's +1 …) runs first, then the clamp; a bond already at the cap gains 0 (no hook, no event).
   * Without a live copy of the bond (a partial PlayerBattleInput) the battle's own gains count; the match's settle
   * clamps the persistent count the same way.
   */
  addLayers(playerId, bondId, n, reason = '', opts = {}) {
    if (!this.flags.layerGainsEnabled || !(n > 0) || !Number.isFinite(n) || playerId == null) return 0;
    if ((this.data.rawBond?.(bondId)?.noStack)) return 0;
    const pp = this._pp(playerId);
    if (!pp) return 0;
    const ps = this.getPlayer(playerId);
    const live = ps && ps.bonds[bondId] ? (ps.bonds[bondId].layers ?? 0) : (pp.layerGains[bondId] ?? 0);
    if (!(layerGainRoom(live, Infinity) > 0)) return 0;
    const source = opts.source ?? null;
    const ctx = { playerId, bondId, n, reason, source, tile: Array.isArray(opts.tile) ? opts.tile : this._sourceTile(source) };
    if (this._hooks.layerGain) { this.emit('layerGain', ctx); if (!(ctx.n > 0) || !Number.isFinite(ctx.n)) return 0; }
    const add = layerGainRoom(live, ctx.n);
    if (!(add > 0)) return 0;
    pp.layerGains[bondId] = (pp.layerGains[bondId] ?? 0) + add;
    if (ps && ps.bonds[bondId]) ps.bonds[bondId].layers = (ps.bonds[bondId].layers ?? 0) + add;
    this._ev(['layer', playerId, bondId, add]);
    this.emit('bondLayersChanged', { playerId, bondId, n: add });
    return add;
  }

  /** Battle-local layers, separate from the permanent live copy and its 999 cap. */
  tempLayers(playerId, bondId) {
    return this._temporaryLayers?.get(playerId)?.get(bondId) || 0;
  }

  /** Detached display snapshot, including boss gains and the frozen unite carry. */
  tempLayersSnapshot() {
    return Object.fromEntries([...(this._temporaryLayers || [])].map(([pid, layers]) => [pid, Object.fromEntries(layers)]));
  }

  /** Effective layers for gameplay; temporary layers never consume permanent cap room. */
  effectiveBondLayers(playerId, bondId) {
    if ((this.data.rawBond?.(bondId)?.noStack)) return 0;
    return Math.max(0, Number(this.getPlayer(playerId)?.bonds?.[bondId]?.layers) || 0) + this.tempLayers(playerId, bondId);
  }

  /** Actual positive gain, capped at 10000 temporary layers per bond; no permanent layerGain hook. */
  addTempLayers(playerId, bondId, n) {
    if ((this.data.rawBond?.(bondId)?.noStack)) return 0;
    if (this.finished || this.kind === 'unite' || !this.getPlayer(playerId) || typeof bondId !== 'string' || !bondId || !Number.isFinite(n) || n <= 0) return 0;
    return this._changeTempLayers(playerId, bondId, Math.min(1e4 - this.tempLayers(playerId, bondId), Math.floor(n)));
  }

  /** Explicit temporary-layer adjustment; expiring equipment does not revoke earned layers. */
  removeTempLayers(playerId, bondId, n) {
    if (this.finished || this.kind === 'unite' || !Number.isFinite(n) || n <= 0) return 0;
    return -this._changeTempLayers(playerId, bondId, -Math.min(this.tempLayers(playerId, bondId), Math.floor(n)));
  }

  _changeTempLayers(playerId, bondId, n) {
    if (!n) return 0;
    this._temporaryLayers ||= new Map();
    if (!this._temporaryLayers.has(playerId)) this._temporaryLayers.set(playerId, new Map());
    const layers = this._temporaryLayers.get(playerId);
    const total = this.tempLayers(playerId, bondId) + n;
    if (total > 0) layers.set(bondId, total);
    else layers.delete(bondId);
    if (!layers.size) this._temporaryLayers.delete(playerId);
    // Keep normal/boss receipts until next prep. Unite only carries the own battle's frozen ledger.
    const pp = this.kind !== 'unite' ? this._pp(playerId) : null;
    if (pp) {
      if (total > 0) (pp.tempLayerGains ||= {})[bondId] = total;
      else if (pp.tempLayerGains) {
        delete pp.tempLayerGains[bondId];
        if (!Object.keys(pp.tempLayerGains).length) delete pp.tempLayerGains;
      }
    }
    this.emit('bondLayersChanged', { playerId, bondId, n });
    const receipt = { playerId, bondId, n, total };
    if (n > 0) this.emit('tempLayerGain', { ...receipt });
    this.emit('tempLayerChange', receipt);
    return n;
  }

  /**
   * Tile of a gain's source unit ([r, c]): where it stands, or where it stood when it left the field during this very
   * instant (a "被击倒时" gain fires from its `death`). null otherwise (no source, long gone, not a unit).
   */
  _sourceTile(u) {
    if (!u || typeof u !== 'object' || !Number.isFinite(u.x)) return null;
    const here = u.alive && u.deployed && !u.hidden;
    if (!here && !(u.deathAt === this.time && !u.alive)) return null;
    return u.side === 'ally' ? [u.tileR, u.tileC] : [Math.round(u.y), Math.round(u.x)];
  }

  _bountyPayee(unit, killer = null) {
    if (killer && killer.side === 'ally' && killer.ownerId != null && this._pp(killer.ownerId)) return killer.ownerId;
    const owner = unit.bounty?.ownerPlayerId ?? unit.ownerId;
    if (owner != null && this._pp(owner)) return owner;
    return this._ownerForTile([Math.round(unit.y), Math.round(unit.x)]);
  }

  addCoins(playerId, n) {
    const pp = this._pp(playerId);
    if (!pp || !(n > 0) || !Number.isFinite(n)) return 0;
    pp.coins += n;
    this._ev(['bounty', playerId, n]);
    return n;
  }
}
