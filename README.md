# Pump.fun 6H Paper Sprint — Tight-Scalper Probe Bot

[![make.fun bounty](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)
[![Rank](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/hioraeriska/pump-fun-6h-sprint-v1/rank.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)
[![Reward](https://make.fun/badge/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e/hioraeriska/pump-fun-6h-sprint-v1/reward.svg)](https://make.fun/bounty/u-bryanphan-pump-fun-6h-paper-sprint-free-entry-e67b209e)

Entry for the make.fun bounty **Pump.fun 6H Paper Sprint: Free Entry, Top 10 Paid** (sponsor `bryanphan`, $2, Top 10 paid). Ranked by `net_pnl` on the `pumpfun-replay` template (`pumpfun-forward-6h`): a 6-hour paper-trading replay on pump.fun bonding curves, 10 SOL paper capital, max 5 open positions.

## Strategy — tight scalper, not a rider

Measured on the kit's 24h dev dataset (1,222 coins, 35 completions) — see `strategy.ts` for the full design notes:

- **Enter only the burst:** within 3 slots of a coin's creation, only if first-slot buys ≥ 12 SOL, first-10-trade buy share ≥ 70%, real reserves ≥ 5 SOL, runup vs create ≤ 10x. Gradual completers (7/7 in dev) all show heavy first-slot buying; ordinary coins don't.
- **Minimum-size probes:** 0.012 SOL per probe. A round trip needs ~+4% just to cover fees (125 bps/side + 105,000 lamports/tx), so size is kept at the floor.
- **Fast exits:** full take-profit +15%, unconditional stop −2%, hard stop −12%, max hold 300 slots. Every "ride the winner" variant measured worse on dev (promotion + scale-in: −0.69 SOL/24h) than tight scalping — the win condition is net PnL > 0 on one fresh 6h window, so the design maximizes P(net > 0), not expected value.
- **Gap-up lottery ticket:** a position that gaps past +50% between batches promotes to a runner (45% trail, −50% catastrophe stop) with no scale-in — free upside on the rare burst, never paid for.
- **Guardrail pacer:** the 20-coin round-trip guardrail needs ≥ 20 coins per 6h; strict entries alone are 11–46 per 6h slice, so cheap 0.012 SOL loose probes top the count up to a 25-per-6h pace when strict entries lag.

## Validation (local sim — the kit pilot's own research simulator)

| Metric | Value |
|---|---|
| Net PnL, 24h dev | **−0.0032 SOL** (~breakeven) |
| Held-out halves | −0.0230 / +0.0198 SOL |
| 6h slices | 2/4 positive (−0.0086 / −0.0143 / +0.0127 / +0.0071) |
| Round-trip coins | 127 (min 6h slice: 25) |
| Max drawdown | 0.37% (guardrail: 50%) |
| Gradual completers caught | 5/7 (28 instant completers are uncatchable) |

House pilots on the same dev window: momentum −9.61 SOL, sniper −0.49 SOL, equal-weight −0.02 SOL (barely trades).

## Run

```sh
node /bot/main.ts   # speaks agent-fun/replay/v2 on stdin/stdout
```

Pure function of the input batches: no clock, no randomness, no I/O, no environment reads. Two runs produce byte-identical replies.

## License

MIT — see [LICENSE](LICENSE).
