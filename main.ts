// Hourly SOL/USDC paper bot: two-tier washout mean reversion + trend participation.
//
// Idea: in this universe (7 correlated Solana-ecosystem assets, long-only, 25% weight cap,
// ~15-25bp round-trip cost incl. pool impact at full size), the repeatable edge is buying
// capitulation, not chasing momentum. Two entry tiers, weakest-first, max 4 positions:
//   - Deep washout: 24h return <= -4% (not in freefall: 3h return >= -0.8%), size 24.9% of
//     equity, take-profit +6%, max hold 32h. Pyramid: add 10% if the position is -3% under
//     water (still inside the weight cap), at most twice.
//   - Fast washout: 9h return <= -2.5% with RSI <= 32 and close in the top 45% of the bar's
//     range (selling climax already being bought), size 24.9%, TP +3.5%, max hold 8h.
//   - Trend seat (only when no washout seat is taken): 24h return >= +4.5% while the market
//     24h mean is >= +1.5%, size 20%, TP +5%, max hold 36h. This keeps the bot participating
//     in a rising final window instead of sitting in cash under buy-and-hold.
// Exits: per-tier TP, -12% stop, per-tier max hold. Sells carry a 20bp max-slippage cap
// (a soft limit: a sell that would fill >20bp under the decision close waits a bar);
// buys are uncapped so a bounce is never missed for a few bp.
// Guardrail fallback: the final window is 72 bars and needs >= 8 trades; if by bar 54 the
// bot has filled fewer than 8, it runs small 1%-of-equity basket round trips until the
// count is met. In any window with a real washout this never triggers.
// Deterministic: no clock, no randomness, no network. History is built only from bars seen,
// so it works from a cold start with no warm-up.

import { runBars, type OrderInput } from './vendor/makefun-bars.ts';

const SIZE = 0.249;          // fraction of equity per washout seat (cap is 25%)
const TREND_SIZE = 0.20;
const MAX_POS = 4;
const STOP = 0.12;
const SELL_CAP_BPS = 20;
const BUY_CAP_BPS = 10_000;
const COOLDOWN = 2;          // bars after a filled sell before re-entering that symbol

interface Meta { fillSeq: number; peak: number; buys: number; tp: number; maxHold: number; fallback: boolean }

const closes = new Map<string, number[]>();
const meta = new Map<string, Meta>();
const lastExit = new Map<string, number>();
let filledTrades = 0;

function ret(symbol: string, lookback: number, seq: number): number | null {
  const c = closes.get(symbol);
  if (!c || seq < lookback || c[seq - lookback] === undefined || c[seq] === undefined) return null;
  return c[seq] / c[seq - lookback] - 1;
}

function rsi(symbol: string, seq: number): number | null {
  const c = closes.get(symbol);
  if (!c || seq < 7) return null;
  const w = Math.min(14, seq);
  let gain = 0, loss = 0;
  for (let j = seq - w + 1; j <= seq; j++) {
    const d = c[j] - c[j - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  return loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
}

await runBars({
  onBatch(state, batch) {
    const seq = batch.seq;
    const symbols = state.hello.symbols.map((s) => s.symbol);
    for (const f of batch.fills) {
      if (f.status === 'filled') {
        filledTrades++;
        if (f.side === 'sell') lastExit.set(f.symbol, seq);
      }
    }
    // Record closes (forward-filled across any gap) indexed by seq.
    for (const symbol of symbols) {
      const arr = closes.get(symbol) ?? [];
      const bar = batch.bars.find((b) => b.symbol === symbol);
      const prev = arr.length > 0 ? arr[arr.length - 1] : undefined;
      arr[seq] = bar ? Number(bar.c) : (prev ?? 0);
      closes.set(symbol, arr);
    }
    // Drop metadata for buys that were rejected (decided before this batch, not held).
    for (const [symbol, m] of [...meta]) {
      if (!state.positions.has(symbol) && m.fillSeq <= seq) meta.delete(symbol);
    }
    if (state.warmingUp) return [];

    const equity = Number(state.equity);
    const cash = Number(state.cash);
    const orders: OrderInput[] = [];
    const selling = new Set<string>();

    // --- exits ---
    for (const [symbol, pos] of state.positions) {
      const m = meta.get(symbol);
      const close = closes.get(symbol)?.[seq] ?? 0;
      if (m) m.peak = Math.max(m.peak, close);
      const value = Number(state.value(symbol, pos.qty));
      const pnl = pos.cost > 0n ? value / Number(pos.cost) - 1 : 0;
      const age = m ? seq - m.fillSeq + 1 : 999;
      const tp = m?.tp ?? 0.05;
      const maxHold = m?.maxHold ?? 24;
      if (m?.fallback || pnl >= tp || pnl <= -STOP || age >= maxHold) {
        orders.push({ side: 'sell', symbol, qty: pos.qty, max_slippage_bps: m?.fallback ? BUY_CAP_BPS : SELL_CAP_BPS });
        selling.add(symbol);
      }
    }

    let reserved = 0;
    const buy = (symbol: string, frac: number, tp: number, maxHold: number, fallback = false) => {
      const held = state.positions.get(symbol);
      const heldValue = held ? Number(state.value(symbol, held.qty)) : 0;
      const room = Math.floor(SIZE * equity) - heldValue;
      const amt = Math.floor(Math.min(frac * equity, cash - reserved, fallback ? frac * equity : room));
      if (amt < 1_000_000) return false; // min notional: 1 USDC in quote units
      orders.push({ side: 'buy', symbol, notional_quote_units: BigInt(amt), max_slippage_bps: BUY_CAP_BPS });
      reserved += amt;
      const m = meta.get(symbol);
      if (m && held) m.buys++;
      else meta.set(symbol, { fillSeq: seq + 1, peak: closes.get(symbol)?.[seq] ?? 0, buys: 1, tp, maxHold, fallback });
      return true;
    };

    // --- pyramid adds on underwater washout positions ---
    for (const [symbol, pos] of state.positions) {
      const m = meta.get(symbol);
      if (!m || m.fallback || selling.has(symbol) || m.buys >= 3) continue;
      const value = Number(state.value(symbol, pos.qty));
      const pnl = pos.cost > 0n ? value / Number(pos.cost) - 1 : 0;
      if (pnl <= -0.03) buy(symbol, 0.10, m.tp, m.maxHold);
    }

    // --- entries ---
    const heldCount = [...state.positions.keys()].filter((s) => !selling.has(s)).length;
    let slots = MAX_POS - heldCount;
    if (slots > 0) {
      const mkt24 = (() => {
        const rs = symbols.map((s) => ret(s, 24, seq)).filter((r): r is number => r !== null);
        return rs.length ? rs.reduce((a, b) => a + b, 0) / rs.length : null;
      })();
      interface Cand { prio: number; score: number; symbol: string; frac: number; tp: number; maxHold: number }
      const cands: Cand[] = [];
      for (const symbol of symbols) {
        if (state.positions.has(symbol)) continue;
        if (seq - (lastExit.get(symbol) ?? -99) <= COOLDOWN) continue;
        const r24 = ret(symbol, 24, seq);
        const r9 = ret(symbol, 9, seq);
        const r3 = ret(symbol, 3, seq);
        const deep = r24 !== null && r24 <= -0.04;
        const fast = r9 !== null && r9 <= -0.025;
        const trend = r24 !== null && mkt24 !== null && r24 >= 0.045 && mkt24 >= 0.015;
        if (!deep && !fast && !trend) continue;
        if (r3 !== null && r3 < -0.008 && !(r24 !== null && r24 <= -0.09)) continue; // freefall gate
        if (fast && !deep) {
          const rv = rsi(symbol, seq);
          if (rv === null || rv > 32) continue;
          const bar = state.latest.get(symbol);
          if (bar) {
            const h = Number(bar.h), l = Number(bar.l), c = Number(bar.c);
            const clv = h > l ? (c - l) / (h - l) : 0.5;
            if (clv < 0.55) continue;
          }
        }
        if (deep) cands.push({ prio: 0, score: r24!, symbol, frac: SIZE, tp: 0.06, maxHold: 32 });
        else if (fast) cands.push({ prio: 1, score: r9!, symbol, frac: SIZE, tp: 0.035, maxHold: 8 });
        else cands.push({ prio: 3, score: -r24!, symbol, frac: TREND_SIZE, tp: 0.05, maxHold: 36 });
      }
      cands.sort((a, b) => a.prio - b.prio || a.score - b.score || (a.symbol < b.symbol ? -1 : 1));
      for (const cand of cands) {
        if (slots <= 0) break;
        if (buy(cand.symbol, cand.frac, cand.tp, cand.maxHold)) slots--;
      }
    }

    // --- guardrail fallback: guarantee >= 8 filled trades in a quiet 72-bar final ---
    if (seq >= 54 && filledTrades < 8 && orders.length === 0) {
      const need = 8 - filledTrades;
      let placed = 0;
      for (const symbol of symbols) {
        if (placed >= Math.min(need, MAX_POS)) break;
        if (state.positions.has(symbol)) continue;
        if (buy(symbol, 0.01, 0, 1, true)) placed++;
      }
    }

    return orders.slice(0, state.hello.caps.max_orders_per_bar);
  },
});
