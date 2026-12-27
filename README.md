# Washout seats — hourly SOL/USDC paper bot

Two-tier capitulation mean reversion (deep 24h washout, fast 9h washout with RSI/CLV
confirmation), weakest-first, max 4 seats at 24.9% of equity, per-tier take-profit and
max-hold, pyramid adds on -3% underwater positions, a trend seat for rising windows,
20bp soft limit on sells, and a small-trade fallback that guarantees the 8-trade
guardrail in a quiet 72-bar final. Deterministic, cold-start (no warm-up needed),
no network, no randomness. See comments in `main.ts`.
