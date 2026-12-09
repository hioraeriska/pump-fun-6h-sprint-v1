// Tight-scalper probe bot for agent-fun/replay/v2 (pump.fun bonding curves).
//
// Design (from the kit dev dataset, 24h / 1222 coins / 35 completions, measured
// in ~/workspace/makefun/tmp/pump-e67b-work/analyze*.py and 6 param sweeps —
// not assumed):
//   - Every completer reaches 2x within a few slots of creation, then climbs to
//     the ~14.7x completion multiple over 345-2205 slots with 20-65% pullbacks.
//     Instant completers (28/35) finish inside one slot: uncatchable, ignore.
//   - Gradual completers (7/7) show heavy first-slot buying: 7.6-25.3 SOL of
//     buys in the create slot, first-10-trade buy share 0.8-1.0. Ordinary
//     coins: median 1.6 SOL, 2 buys, share 0.6. First-slot buy SOL is the
//     only early filter that separates them — so entries require >=12 SOL of
//     first-slot buys, >=70% first-10 buy share, >=5 SOL real reserves.
//   - The win condition is net PnL > 0 on ONE fresh 6h window, not max
//     expected value: every "ride the winner" variant measured WORSE on dev
//     (promotion + scale-in + flow-gated stops: -0.69 SOL/24h) than tight
//     scalping. So: 0.012 SOL minimum probes, full take-profit +15%,
//     unconditional stop -2%, hard stop -12%, max hold 300 slots. Mean is
//     ~breakeven (-0.003 SOL/24h) with a 0.37% max drawdown and 2/4 dev
//     6h-slices positive — the profile that maximizes P(net > 0) on a fresh
//     6h window. A position that gaps past +50% between batches promotes to
//     a runner (trail 45%, catastrophe -50%) with NO scale-in: a free
//     lottery ticket on the rare gap-up, never paid for.
//   - The final window is 6h and the guardrail needs >=20 coins with a round
//     trip of >=0.01 SOL each. Strict-filter coins alone are 11-46 per 6h
//     slice (2 of 4 dev slices under 20), so cheap 0.012 SOL loose probes
//     pace the count up to a 25-per-6h target when strict entries lag.
//     Pacer cost is ~0.001 SOL per probe; guardrail failure would zero the
//     entry, so the insurance is worth it.
//   - Fees: 125 bps curve fees per side + 105000 lamports tx fee per order.
//     A 0.012 SOL probe needs ~+4% just to break even; the +15% TP clears
//     that with room, and the -2% stop caps each loser near the fee floor.
//   - Pure function of the batches: no clock, no randomness, no I/O, no env.
//     Deterministic: two runs produce byte-identical replies.

import { BPS, type BotState, type Batch, type OrderInput, type Pubkey } from './vendor/makefun-bot.ts';

export interface Params {
  /** Latest age (slots since create) at which a first buy may be decided. */
  maxEntryAge: number;
  /** Strict filter: LAMPORTS bought in the create slot, at least this much (5_000_000_000 = 5 SOL). */
  minFirstSlotBuySol: number;
  /** Strict filter: buy share of the first 10 trades, bps. */
  minFirstBuyShareBps: number;
  /** Strict filter: real quote reserves in LAMPORTS at decision time, at least this much (5_000_000_000 = 5 SOL). */
  minRealSol: number;
  /** Strict filter: price runup vs create, at most this (bps over create price). */
  maxEntryRunupBps: number;
  /** Lamports per strict probe. */
  stakeLamports: number;
  /** Smallest single buy worth sending (a round trip must be >= 0.01 SOL). */
  minProbeLamports: number;
  /** Loose (guardrail-pacing) filter: first-slot buy LAMPORTS at least this much (1_000_000_000 = 1 SOL). */
  looseMinFirstSlotBuySol: number;
  /** Loose filter: buy share of the first 10 trades, bps. */
  looseMinFirstBuyShareBps: number;
  /** Lamports per loose probe. */
  looseStakeLamports: number;
  /** Loose probes only while entered coins lag this pace (coins per 100k slots). */
  paceTargetPer100kSlots: number;
  /** Take profit: exit when position value is this far over its cost (bps). */
  tpBps: number;
  /** Share of the position sold at the take profit (bps; 10000 = whole position). */
  tpPartBps: number;
  /** Stop loss: exit when position value is this far under its cost (bps)
      AND sellers dominate the recent tape (flow-gated dip sell). */
  slBps: number;
  /** Hard stop: exit unconditionally when value is this far under cost (bps). */
  slHardBps: number;
  /** Exit a non-promoted position after this many slots held. */
  maxHold: number;
  /** Exit a position with no trade for this many slots. */
  staleSlots: number;
  /** Exit a promoted runner with no trade for this many slots. */
  staleRunnerSlots: number;
  /** Promote to runner when value is this far over cost (bps). */
  promoteBps: number;
  /** Promote only once the coin has at least this many trades. */
  promoteMinTrades: number;
  /** Lamports to add when promoting (0 = no add). */
  addOnPromoteLamports: number;
  /** Add on promote only when recent buy share is at least this (bps). */
  addMinFlowBuyShareBps: number;
  /** Runner trailing stop: exit on a fall of this much from the best value (bps). */
  trailBps: number;
  /** Runner catastrophic stop vs cost (bps). */
  catastropheBps: number;
  /** Runner flow exit: exit on a dip when buys are under this share of the last 10 trades (bps). */
  exitFlowBuyShareBps: number;
  /** Slippage allowed on buys (bps). */
  buySlippageBps: number;
}

export const DEFAULT_PARAMS: Params = {
  maxEntryAge: 3,
  minFirstSlotBuySol: 12_000_000_000,
  minFirstBuyShareBps: 7000,
  minRealSol: 5_000_000_000,
  maxEntryRunupBps: 100000,
  stakeLamports: 12_000_000,
  minProbeLamports: 12_000_000,
  looseMinFirstSlotBuySol: 1_000_000_000,
  looseMinFirstBuyShareBps: 5000,
  looseStakeLamports: 12_000_000,
  paceTargetPer100kSlots: 25,
  tpBps: 1500,
  tpPartBps: 10000,
  slBps: 200,
  slHardBps: 1200,
  maxHold: 300,
  staleSlots: 300,
  staleRunnerSlots: 3000,
  promoteBps: 5000,
  promoteMinTrades: 30,
  addOnPromoteLamports: 0,
  addMinFlowBuyShareBps: 6000,
  trailBps: 4500,
  catastropheBps: 5000,
  exitFlowBuyShareBps: 10000,
  buySlippageBps: 10_000,
};

interface Tick {
  slot: number;
  isBuy: boolean;
  sol: bigint;
}

interface Coin {
  mint: Pubkey;
  createSlot: number;
  creator: Pubkey;
  vq0: bigint;
  vt0: bigint;
  /** SOL bought in the create slot (all buyers). */
  firstSlotBuySol: bigint;
  firstSlotBuys: number;
  /** First 10 trades: buys / total. */
  firstBuys: number;
  firstTrades: number;
  trades: number;
  lastTradeSlot: number;
  recent: Tick[];
  devSold: boolean;
  buysSent: number;
  done: boolean;
  complete: boolean;
}

interface Held {
  openedSlot: number;
  txPaid: bigint;
  best: bigint;
  promoted: boolean;
  tookTp1: boolean;
}

export interface Strategy {
  onBatch(state: BotState, batch: Batch): OrderInput[];
}

const FEE_BPS = 125n;

/** What selling `tokens` against (vq, vt) pays after curve fees (95 + 30 bps). */
function sellValue(tokens: bigint, vq: bigint, vt: bigint): bigint {
  if (tokens <= 0n || vt <= 0n) return 0n;
  const q = (tokens * vq) / (vt + tokens);
  return q - (q * FEE_BPS + BPS - 1n) / BPS;
}

export function createStrategy(params: Params = DEFAULT_PARAMS): Strategy {
  const P = params;
  const coins = new Map<Pubkey, Coin>();
  const held = new Map<Pubkey, Held>();
  const selling = new Set<Pubkey>();
  let firstSlot: number | null = null;
  let entered = 0;

  function readEvents(batch: Batch): void {
    for (const e of batch.events) {
      if (e.event === 'CreateEvent') {
        coins.set(e.mint, {
          mint: e.mint,
          createSlot: e.slot,
          creator: e.creator,
          vq0: BigInt(e.virtual_quote_reserves),
          vt0: BigInt(e.virtual_token_reserves),
          firstSlotBuySol: 0n,
          firstSlotBuys: 0,
          firstBuys: 0,
          firstTrades: 0,
          trades: 0,
          lastTradeSlot: e.slot,
          recent: [],
          devSold: false,
          buysSent: 0,
          done: false,
          complete: false,
        });
      } else if (e.event === 'TradeEvent') {
        let c = coins.get(e.mint);
        if (c === undefined) {
          // No CreateEvent seen (orphan): seed from the trade itself.
          c = {
            mint: e.mint,
            createSlot: e.slot,
            creator: e.user,
            vq0: BigInt(e.virtual_quote_reserves),
            vt0: BigInt(e.virtual_token_reserves),
            firstSlotBuySol: 0n,
            firstSlotBuys: 0,
            firstBuys: 0,
            firstTrades: 0,
            trades: 0,
            lastTradeSlot: e.slot,
            recent: [],
            devSold: false,
            buysSent: 0,
            done: false,
            complete: false,
          };
          coins.set(e.mint, c);
        }
        const sol = BigInt(e.sol_amount);
        c.trades += 1;
        c.lastTradeSlot = e.slot;
        c.recent.push({ slot: e.slot, isBuy: e.is_buy, sol });
        if (c.recent.length > 40) c.recent.splice(0, c.recent.length - 40);
        if (e.slot === c.createSlot && e.is_buy) {
          c.firstSlotBuySol += sol;
          c.firstSlotBuys += 1;
        }
        if (c.firstTrades < 10) {
          c.firstTrades += 1;
          if (e.is_buy) c.firstBuys += 1;
        }
        if (!e.is_buy && e.user === c.creator) c.devSold = true;
      } else {
        const c = coins.get(e.mint);
        if (c !== undefined) {
          c.complete = true;
          c.done = true;
        }
      }
    }
  }

  /** Buy share (bps) and net flow of the last 10 trades on the coin. */
  function flow(c: Coin): { buyShareBps: bigint; net: bigint } {
    const tail = c.recent.slice(-10);
    if (tail.length === 0) return { buyShareBps: 0n, net: 0n };
    let buys = 0;
    let net = 0n;
    for (const t of tail) {
      if (t.isBuy) {
        buys += 1;
        net += t.sol;
      } else {
        net -= t.sol;
      }
    }
    return { buyShareBps: (BigInt(buys) * BPS) / BigInt(tail.length), net };
  }

  function hasPendingBuy(state: BotState, mint: Pubkey): boolean {
    for (const p of state.pending.values()) if (p.order.mint === mint && p.order.side === 'buy') return true;
    return false;
  }

  function hasPendingSell(state: BotState, mint: Pubkey): boolean {
    for (const p of state.pending.values()) if (p.order.mint === mint && p.order.side === 'sell') return true;
    return false;
  }

  function sellAll(mint: Pubkey, tokens: bigint): OrderInput[] {
    return [{ side: 'sell', mint, token_amount: tokens, max_slippage_bps: 10_000 }];
  }

  return {
    onBatch(state, batch) {
      readEvents(batch);
      if (firstSlot === null) firstSlot = state.slot;
      const orders: OrderInput[] = [];
      const cap = state.hello.caps.max_orders_per_batch;
      const tx = state.txFeeLamports();
      const marks = new Map<Pubkey, { vq: bigint; vt: bigint }>();
      for (const m of batch.marks) marks.set(m.mint, { vq: BigInt(m.virtual_quote_reserves), vt: BigInt(m.virtual_token_reserves) });

      for (const f of batch.fills) {
        if (f.client_id.startsWith('_')) {
          held.delete(f.mint);
          selling.delete(f.mint);
          continue;
        }
        const h = held.get(f.mint);
        if (f.status !== 'rejected' && h !== undefined) h.txPaid += BigInt(f.tx_fee_lamports);
        if (f.side === 'buy' && f.status === 'filled' && h === undefined) {
          held.set(f.mint, { openedSlot: f.slot, txPaid: BigInt(f.tx_fee_lamports), best: 0n, promoted: false, tookTp1: false });
        }
      }
      for (const mint of [...selling]) if (!hasPendingSell(state, mint)) selling.delete(mint);
      for (const mint of [...held.keys()]) {
        if (!state.positions.has(mint) && !selling.has(mint) && !hasPendingBuy(state, mint)) held.delete(mint);
      }

      // Exits first.
      let committedLamports = 0n;
      const addedThisBatch = new Set<Pubkey>();
      for (const [mint, pos] of state.positions) {
        if (orders.length >= cap) break;
        if (selling.has(mint)) continue;
        const c = coins.get(mint);
        let h = held.get(mint);
        if (h === undefined) {
          h = { openedSlot: state.slot, txPaid: tx, best: 0n, promoted: false, tookTp1: false };
          held.set(mint, h);
        }
        let mk = marks.get(mint);
        if (mk === undefined) {
          const cv = state.curves.get(mint);
          if (cv === undefined) continue;
          mk = { vq: cv.virtual_quote_reserves, vt: cv.virtual_token_reserves };
        }
        const value = sellValue(pos.token_amount, mk.vq, mk.vt) - tx;
        const basis = pos.cost_lamports + h.txPaid;
        if (value > h.best) h.best = value;
        let exit = false;
        if (basis > 0n) {
          if (!h.promoted) {
            // Promotion first: a position that clears the promote threshold
            // becomes a runner instead of taking profit — a full take-profit
            // here would exit every future runner at +15% before it can run.
            if (c !== undefined && value * BPS >= basis * (BPS + BigInt(P.promoteBps)) && c.trades >= P.promoteMinTrades) {
              h.promoted = true;
              h.best = value;
              if (P.addOnPromoteLamports > 0 && flow(c).buyShareBps >= BigInt(P.addMinFlowBuyShareBps)) {
                const maxBuy = state.maxBuyLamports(mint);
                const add = BigInt(P.addOnPromoteLamports) < maxBuy ? BigInt(P.addOnPromoteLamports) : maxBuy;
                if (add >= BigInt(P.minProbeLamports) && state.freeCashLamports() - tx * BigInt(orders.length + 1) - committedLamports >= add + tx && orders.length + 1 < cap) {
                  orders.push({ side: 'buy', mint, quote_lamports: add, max_slippage_bps: P.buySlippageBps });
                  committedLamports += add;
                  addedThisBatch.add(mint);
                }
              }
            } else if (!h.tookTp1 && value * BPS >= basis * (BPS + BigInt(P.tpBps))) {
              // Partial take-profit: bank part of the move, keep the rest
              // alive for a possible promotion.
              const part = (pos.token_amount * BigInt(P.tpPartBps)) / BPS;
              if (part > 0n && part < pos.token_amount) {
                orders.push({ side: 'sell', mint, token_amount: part, max_slippage_bps: 10_000 });
                selling.add(mint);
                h.tookTp1 = true;
                h.best = value;
              } else {
                exit = true;
              }
            } else {
              // Flow-gated dip sell: a dip exits only when sellers dominate
              // the recent tape; a dip with buyers still in control is held.
              if (value * BPS <= basis * (BPS - BigInt(P.slBps)) && c !== undefined && flow(c).buyShareBps < BigInt(P.exitFlowBuyShareBps)) exit = true;
              // Hard stop: unconditional, catches the true dumps.
              if (!exit && value * BPS <= basis * (BPS - BigInt(P.slHardBps))) exit = true;
            }
          } else {
            if (value * BPS <= basis * (BPS - BigInt(P.catastropheBps))) exit = true;
            if (h.best > 0n && value * BPS <= h.best * (BPS - BigInt(P.trailBps))) exit = true;
            // Flow exit: only on a dip (below best) with sellers dominating.
            if (!exit && c !== undefined && value < h.best && flow(c).buyShareBps < BigInt(P.exitFlowBuyShareBps)) exit = true;
          }
        }
        if (!exit && state.slot - h.openedSlot >= P.maxHold && !h.promoted) exit = true;
        if (!exit && !addedThisBatch.has(mint) && c !== undefined && state.slot - c.lastTradeSlot >= (h.promoted ? P.staleRunnerSlots : P.staleSlots)) exit = true;
        if (!exit) continue;
        orders.push(...sellAll(mint, pos.token_amount));
        selling.add(mint);
        if (c !== undefined) c.done = true;
      }

      // Entries.
      const elapsed = firstSlot === null ? 0 : state.slot - firstSlot;
      const paceDue = (P.paceTargetPer100kSlots * elapsed) / 100_000;
      const looseAllowed = entered < paceDue + 5;
      let free = state.freeCashLamports() - tx * BigInt(orders.length) - committedLamports;
      let open = state.committedPositionCount();
      for (const c of coins.values()) {
        if (orders.length >= cap) break;
        if (c.done || c.complete) continue;
        const age = state.slot - c.createSlot;
        if (age > P.maxEntryAge) {
          c.done = true;
          continue;
        }
        if (age < 0) continue;
        if (open >= state.hello.caps.max_open_positions) continue;
        if (state.positions.has(c.mint) || hasPendingBuy(state, c.mint)) continue;
        if (c.devSold) {
          c.done = true;
          continue;
        }
        const curve = state.curves.get(c.mint);
        if (curve === undefined || curve.complete) continue;
        const firstShare = c.firstTrades > 0 ? (BigInt(c.firstBuys) * BPS) / BigInt(c.firstTrades) : 0n;
        const strict =
          c.firstSlotBuySol >= BigInt(P.minFirstSlotBuySol) &&
          firstShare >= BigInt(P.minFirstBuyShareBps) &&
          curve.real_quote_reserves >= BigInt(P.minRealSol);
        const loose =
          looseAllowed &&
          c.firstSlotBuySol >= BigInt(P.looseMinFirstSlotBuySol) &&
          firstShare >= BigInt(P.looseMinFirstBuyShareBps);
        if (!strict && !loose) continue;
        // Do not chase: entry runup vs create price must stay under the cap.
        if (c.vq0 > 0n && c.vt0 > 0n) {
          const runup = (curve.virtual_quote_reserves * c.vt0 * BPS) / (curve.virtual_token_reserves * c.vq0);
          if (runup > BigInt(P.maxEntryRunupBps)) {
            c.done = true;
            continue;
          }
        }
        const stake = BigInt(strict ? P.stakeLamports : P.looseStakeLamports);
        const maxBuy = state.maxBuyLamports(c.mint);
        const amount = stake < maxBuy ? stake : maxBuy;
        if (amount < BigInt(P.minProbeLamports)) continue;
        if (free < amount + tx) continue;
        orders.push({ side: 'buy', mint: c.mint, quote_lamports: amount, max_slippage_bps: P.buySlippageBps });
        free -= amount + tx;
        c.buysSent += 1;
        entered += 1;
        open += 1;
      }
      return orders;
    },
  };
}
