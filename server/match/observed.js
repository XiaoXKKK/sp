// One isolated client action. The caller supplies a disposable Match + PlayerState,
// already hydrated from its last confirmed snapshot. Never advance the match clock.
import assert from 'node:assert/strict';
import { SharedPool } from './pool.js';

export class ObservedPool extends SharedPool {
  roll(_rng, opts) {
    const eligible = this._eligible(opts).map(([id]) => id);
    if (!eligible.length) return null;
    if (!this.draw) throw Error('Missing draw observer');
    return this.draw(eligible);
  }
}

/** @returns {{missing: string[] | null, newOffers: object[]}} */
export function applyObserved({ m, ps }, action, draws = []) {
  const a = action;
  const queue = [...draws];
  let missing = null;
  const offers = new Set(ps.offers);
  // Live storage numbers the rightmost cell first. SP uses ascending column order.
  const size = ps.gd.tempSize;
  const reverseRows = () => {
    ps.hand.reverse();
    ps.temp = ps.temp.slice(0, size).reverse().concat(ps.temp.slice(size));
  };
  reverseRows();
  const errors = m.dispatcher.errors;
  assert(m.observed && m.pool instanceof ObservedPool);
  // SERVER_MOST_BOND tries each tied bond until a grant succeeds. The client
  // observes only the recipient. Let the existing filters visit every pool,
  // skipping non-matches without consuming the draw or selecting a winner.
  let tied = null;
  m.pool.draw = (eligible) => {
    if (queue.length && eligible.includes(queue[0])) {
      tied = null;
      return queue.shift();
    }
    if (tied) {
      if (queue.length) return null;
      for (const id of eligible) if (!tied.includes(id)) tied.push(id);
      missing ??= tied;
      return null;
    }
    missing ??= eligible;
    return null;
  };
  m.itemPool.observedDraw = m.pool.draw;
  // Other random effects require their own observations. Never commit a seeded guess.
  const unknownRoll = () => { missing ??= []; return 0; };
  const shuffle = values => {
    if (a.kind === 'sell' && values.length && values.every(id => typeof id === 'string' && ps.gd.bond(id))) {
      tied = [];
    } else {
      unknownRoll();
    }
    return values;
  };
  // Numeric stand-ins keep the scratch action running. A missing input
  // prevents commit until the caller replays the observed HUD value.
  const observe = choices => {
    if (choices.includes(queue[0])) return queue.shift();
    missing ??= choices;
    return choices[0];
  };
  const integer = n => {
    if (n === 1) return 0;
    if (!Number.isInteger(n) || n < 1 || n > 32) return unknownRoll();
    return Number(observe(Array.from({ length: n }, (_, i) => '@int:' + i)).slice(5));
  };
  // Only the binary next-refresh discount can be inferred from a button.
  // The caller replays the button reading and checks freeRefreshes.
  const roll = () => a.kind === 'refresh' && ps.bonds.miraShip?.active
    ? (observe(['@low', '@high']) === '@low' ? 0 : 1 - Number.EPSILON) : unknownRoll();
  m.rngMeta = new Proxy(roll, {
    get: (_, key) => key === 'clone' ? () => m.rngMeta : key === 'int' ? integer : key === 'shuffle' ? shuffle : unknownRoll,
  });
  let result;
  switch (a.kind) {
    case 'buy': result = ps.buy(a.idx); break;
    case 'offer': result = ps.pickReward(a.idx); break;
    case 'level': result = ps.levelUp(); break;
    case 'freeze': result = ps.freeze(); break;
    case 'refresh': result = ps.refresh(); break;
    case 'equip': result = ps.equip(a.item, a.target); break;
    case 'sell': result = ps.sell(a.uid); break;
    case 'bench': result = ps.move(a.uid, { area: 'hand', idx: ps.handSlot('chess') }); break;
    case 'field':
    case 'move': {
      const [row, col] = a.at.split(',').map(Number);
      result = ps.move(a.uid, { area: 'board', row, col }, a.dir);
      break;
    }
    case 'ready': result = ps.setReady(true); break;
    default: throw Error('Unsupported observed action ' + a.kind);
  }
  reverseRows();
  assert.equal(m.dispatcher.errors, errors, 'unresolved effect');
  assert(result?.ok, JSON.stringify(result));
  assert(!queue.length, 'unused or illegal observed draw');
  return { missing, newOffers: ps.offers.filter(o => !offers.has(o)) };
}

// Import pre-counter snapshots by replaying layer notifications on a disposable
// copy. Keep only the latches, since the observed balance already includes payouts.
export function observedCounters({ m, ps }) {
  for (const bondId of Object.keys(ps.layers)) m.dispatch(ps, 'onLayers', { bondId, amount: 0 });
  return ps.counters;
}
