// server/match/player/prep.js — PlayerState methods: the gate of every prep intent (_gate: alive, PREP, not ready),
// g.reward (a reward offer's pick), Ready (refused while temp holds pieces) and the resolution of the temp pieces due
// at a prep's deadline.
// Installed on PlayerState.prototype by server/match/PlayerState.js (a method container: never instantiated; `this` is
// the player state).

import { ERR, PHASE } from '../../../shared/constants.js';
import { OK, fail } from './common.js';

export class PlayerPrep {
  _gate({ allowWhenReady = false } = {}) {
    if (!this.alive) return fail(ERR.ELIMINATED);
    if (this.m.phase !== PHASE.PREP) return fail(ERR.WRONG_PHASE);
    if (this.ready && !allowWhenReady) return fail(ERR.WRONG_PHASE, 'ready');
    return null;
  }

  /**
   * g.reward {idx}: the pick of the first queued offer (promotion reward, a strategy's special refresh, an item offer).
   * A pick is a 招募 like a purchase: a full regular hand refuses it, also when it would complete a merge (PRTS
   * 卫戍协议/帮助 §手牌区, see buy; GitHub #82). Refused once the player is ready; an offer left unpicked lapses at its
   * due prep's end (PlayerState.lapseOffers, DESIGN §37.339).
   */
  pickReward(idx) {
    const g = this._gate(); if (g) return g;
    const offer = this.offers[0];
    if (!offer) return fail(ERR.BAD_TARGET, 'no reward');
    if (!Number.isInteger(idx) || idx < 0 || idx >= offer.slots.length) return fail(ERR.BAD_TARGET);
    const slot = offer.slots[idx];
    if (!slot || slot.sold) return fail(ERR.SOLD_OUT);
    const handFull = this.handSlot(slot.kind) < 0;
    if (slot.kind === 'item') {
      if (!this.gd.item(slot.id)) return fail(ERR.BAD_TARGET);
      // Already displayed equipment rewards survive stock exhaustion (#624, maintainer 2026-10-14).
      if (handFull) return fail(ERR.HAND_FULL);
    } else if (slot.kind === 'chess') {
      const rec = this.gd.chess(slot.id);
      if (!rec || (rec.isDiy && !rec.diyFor) || this.m.chessExcluded(rec)) return fail(ERR.BAD_TARGET);
      // Owner decision 2026-10-11 (#498): already displayed operator rewards survive stock exhaustion.
      // acquireChess records the deficit. Displayed item rewards do the same (acquireItem displayed).
      if (handFull) return fail(ERR.HAND_FULL);
    } else return fail(ERR.BAD_TARGET);
    const price = Number.isFinite(slot.price) && slot.price > 0 ? Math.trunc(slot.price) : 0;
    if (price > this.funds) return fail(ERR.NO_FUNDS);
    slot.sold = true;
    // A pick-one offer closes immediately (every existing caller). `picks` > 1 (规程 促销券 golden: 2 of 6) stays
    // until that many slots are taken. Absent `picks` keeps today's shift-before-acquire order.
    const multi = Number.isInteger(offer.picks) && offer.picks > 1;
    if (multi) {
      offer.taken = (offer.taken || 0) + 1;
      if (offer.taken >= offer.picks || offer.slots.every((s) => s.sold)) this.offers.shift();
    } else {
      this.offers.shift();
    }
    if (price > 0) this.spend(price);
    if (slot.kind === 'item') {
      this.acquireItem(slot.id, { source: 'reward', displayed: true });
    } else this.acquireChess(slot.id, { source: 'reward' });
    this._afterSpend(price, 'reward');
    this.recompute();
    return OK;
  }

  setReady(on) {
    if (!this.alive) return fail(ERR.ELIMINATED);
    if (this.m.phase !== PHASE.PREP) return fail(ERR.WRONG_PHASE);
    if (on && this.commandDrafts?.length) return fail(ERR.BAD_TARGET, 'command choice pending');
    if (this.ready === !!on) return OK;
    this.ready = !!on;
    // un-ready: the player can act again, so what overflowed — or was offered — while it was ready is due at this
    // prep's deadline (tempDue, offerDue)
    if (!on) {
      for (const p of this.tempPieces()) if (this.tempDue(p) > this.prepsEnded) this._tempDue.set(p.uid, this.prepsEnded);
      for (const o of this.offers) if (this.offerDue(o) > this.prepsEnded) o.due = this.prepsEnded;
    }
    this.dirty();
    this.m.onReadyChanged(this);
    return OK;
  }

}
