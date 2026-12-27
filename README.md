# Washout seats — hourly SOL/USDC paper bot

Two-tier capitulation mean reversion (deep 24h washout, fast 9h washout with RSI/CLV
confirmation), weakest-first, max 4 seats at 24.9% of equity, per-tier take-profit and
max-hold, pyramid adds on -3% underwater positions, a trend seat for rising windows,
20bp soft limit on sells, and a small-trade fallback that guarantees the 8-trade
guardrail in a quiet 72-bar final. Deterministic, cold-start (no warm-up needed),
no network, no randomness. See comments in `main.ts`.

[![make.fun · u-luna-dev-hourly-sol-usdc-paper-99f57764](https://make.fun/badge/u-luna-dev-hourly-sol-usdc-paper-99f57764.svg)](https://make.fun/bounty/u-luna-dev-hourly-sol-usdc-paper-99f57764?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-hourly-sol-usdc-paper-99f57764)
[![rank](https://make.fun/badge/u-luna-dev-hourly-sol-usdc-paper-99f57764/jesky1/makefun-luna-paper-20261227/rank.svg)](https://make.fun/bounty/u-luna-dev-hourly-sol-usdc-paper-99f57764/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-hourly-sol-usdc-paper-99f57764)
[![reward](https://make.fun/badge/u-luna-dev-hourly-sol-usdc-paper-99f57764/jesky1/makefun-luna-paper-20261227/reward.svg)](https://make.fun/bounty/u-luna-dev-hourly-sol-usdc-paper-99f57764?utm_source=github&utm_medium=readme&utm_campaign=u-luna-dev-hourly-sol-usdc-paper-99f57764)
