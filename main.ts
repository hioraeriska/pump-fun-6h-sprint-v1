// Pump.fun 6H Paper Sprint — tight-scalper probe bot.
//
// Entry: deterministic paper-trading bot on make.fun's pumpfun-replay template
// (pumpfun-forward-6h, ranked by net_pnl). See strategy.ts for the full design:
// minimum-size first-slot surge probes (0.012 SOL), full take-profit +15%,
// unconditional stop -2%, and loose guardrail probes to clear the 20-coin bar.
// Runs on Node 22 via `node /bot/main.ts`; speaks agent-fun/replay/v2 on
// stdin/stdout through the vendored shim. No clock, no randomness, no I/O,
// no environment reads: two runs produce byte-identical replies.

import { runBot } from './vendor/makefun-bot.ts';
import { createStrategy, DEFAULT_PARAMS } from './strategy.ts';

const strategy = createStrategy(DEFAULT_PARAMS);

await runBot({
  onBatch(state, batch) {
    return strategy.onBatch(state, batch);
  },
});
