// One-off import: TradingView Strategy Tester results for "Theonexus - ORB Sweep & Retest"
// (Pine v3, Dec 2026 rebuild; ~/Desktop/Theonexus_ORB_Sweep_Retest.pine) on GC1!, HG1!, NQ1!,
// 1-minute, UTC-5 sessions, Dec 6 – Dec 16 2026, $50K, 1 contract, $500 risk / 1:3.
// Net P&L is TradingView's own figure per trade (full-size GC / HG / NQ, 1 contract), so the
// dashboard shows the exact same numbers as the Strategy Tester.
//
// Usage: node --env-file=.env.local backtest/import_tv_orb_sweep.mjs [--dry]
import pg from "pg";
import { randomUUID } from "node:crypto";

const RISK = 500;
const STRATEGY = "orb_sweep_retest";
const LABEL = "ORB Sweep & Retest — Gold · Copper · NASDAQ ($50K)";
const NOTE = // shown on the page; updated 2026-12-16
  "TradingView Strategy Tester export, Theonexus ORB Sweep & Retest v3 (1m, UTC-5 sessions). " +
  "1 full-size contract each: GC (stored as MGC), HG, NQ (stored as MNQ). $500 risk, 1:3 R:R, 4h time stop.";

// [entry ET "MM-DD HH:MM", exit ET, direction, session, entry, exit, net$, closedByTimeStop]
const DATA = {
  MGC: [
    ["12-06 19:57", "12-06 20:10", "SHORT", "TOKYO", 3822.6, 3807.6, 1500],
    ["12-07 19:34", "12-07 20:15", "SHORT", "TOKYO", 3798.2, 3803.2, -500],
    ["12-08 03:02", "12-08 03:07", "LONG", "LONDON", 3808.5, 3803.5, -500],
    ["12-08 19:11", "12-08 19:48", "LONG", "TOKYO", 3781.0, 3796.0, 1500],
    ["12-09 03:37", "12-09 05:03", "LONG", "LONDON", 3794.0, 3809.0, 1500],
    ["12-09 09:11", "12-09 09:32", "LONG", "NEW_YORK", 3803.8, 3818.8, 1500],
    ["12-09 20:15", "12-09 20:31", "SHORT", "SHANGHAI", 3811.1, 3816.1, -500],
    ["12-10 03:08", "12-10 03:18", "SHORT", "LONDON", 3782.8, 3787.8, -500],
    ["12-10 19:44", "12-10 19:51", "SHORT", "TOKYO", 3683.9, 3688.9, -500],
    ["12-11 03:01", "12-11 04:04", "LONG", "LONDON", 3728.3, 3743.3, 1500],
    ["12-13 19:26", "12-13 19:39", "LONG", "TOKYO", 3763.3, 3758.3, -500],
    ["12-14 03:01", "12-14 05:19", "SHORT", "LONDON", 3719.4, 3704.4, 1500],
    ["12-14 09:18", "12-14 09:38", "SHORT", "NEW_YORK", 3721.6, 3706.6, 1500],
    ["12-15 20:12", "12-15 20:46", "SHORT", "SHANGHAI", 3717.7, 3702.7, 1500],
    ["12-16 03:01", "12-16 04:21", "SHORT", "LONDON", 3694.0, 3679.0, 1500],
  ],
  HG: [
    ["12-06 19:58", "12-06 21:32", "SHORT", "TOKYO", 5.667, 5.607, 1500],
    ["12-07 20:06", "12-07 21:06", "LONG", "SHANGHAI", 5.591, 5.651, 1500],
    ["12-08 20:16", "12-08 20:34", "SHORT", "SHANGHAI", 5.55, 5.57, -500],
    ["12-09 03:43", "12-09 05:10", "LONG", "LONDON", 5.633, 5.613, -500],
    ["12-09 09:10", "12-09 13:10", "LONG", "NEW_YORK", 5.645, 5.653, 200, true],
    ["12-09 19:59", "12-09 20:14", "SHORT", "TOKYO", 5.664, 5.604, 1500],
    ["12-10 03:02", "12-10 03:10", "LONG", "LONDON", 5.6175, 5.5975, -500],
    ["12-10 09:05", "12-10 11:35", "SHORT", "NEW_YORK", 5.609, 5.549, 1500],
    ["12-10 20:17", "12-11 00:17", "SHORT", "SHANGHAI", 5.5045, 5.487, 437.5, true],
    ["12-11 03:36", "12-11 04:04", "LONG", "LONDON", 5.515, 5.495, -500],
    ["12-14 03:17", "12-14 07:17", "SHORT", "LONDON", 5.407, 5.378, 725, true],
    ["12-14 20:03", "12-14 21:48", "SHORT", "SHANGHAI", 5.286, 5.306, -500],
    ["12-15 20:11", "12-15 21:35", "SHORT", "SHANGHAI", 5.2945, 5.3145, -500],
  ],
  MNQ: [
    ["12-10 09:33", "12-10 09:35", "LONG", "NEW_YORK", 26778.75, 26753.75, -500],
    ["12-14 09:33", "12-14 09:35", "LONG", "NEW_YORK", 26479.0, 26554.0, 1500],
  ],
};

// Chart times are New York (UTC-5 in December).
const et = (s) => new Date(`2026-${s.replace(" ", "T")}:00-05:00`);
const outcome = (net, timeStop) => (timeStop ? "CLOSED_AT_DAY_END" : net > 0 ? "HIT_TARGET" : "STOPPED_OUT");

const dry = process.argv.includes("--dry");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const existing = await client.query(`SELECT id FROM "PortfolioRun" WHERE label = $1`, [LABEL]);
  if (existing.rowCount) {
    console.log("Already imported, portfolio id:", existing.rows[0].id);
    process.exit(0);
  }
  await client.query("BEGIN");
  const pid = randomUUID().replace(/-/g, "");
  await client.query(
    `INSERT INTO "PortfolioRun" (id, label, "startingBalance", "maxLossFromPeak", "sizingMode", "sourceNote", status, "completedAt")
     VALUES ($1,$2,50000,2000,'fixed',$3,'completed',now())`,
    [pid, LABEL, NOTE],
  );
  for (const [sym, trades] of Object.entries(DATA)) {
    const rid = randomUUID().replace(/-/g, "");
    await client.query(
      `INSERT INTO "BacktestRun" (id, strategy, "instrumentSymbol", timeframe, mode, "dataStart", "dataEnd", parameters, "sourceNote", "startingBalance", status, "completedAt", "portfolioRunId")
       VALUES ($1,$2,$3,'1m','HISTORICAL',$4,$5,$6::jsonb,$7,50000,'completed',now(),$8)`,
      [rid, STRATEGY, sym, et("12-06 00:00"), et("12-16 11:00"),
       JSON.stringify({ source: "tradingview", riskUsd: RISK, rrRatio: 3, contracts: 1, sessionTz: "UTC-5", timeStopHours: 4 }),
       NOTE, pid],
    );
    for (const [o, c, dir, sess, entry, exit, net, ts] of trades) {
      await client.query(
        `INSERT INTO "BacktestTrade" (id, "runId", "instrumentSymbol", direction, session, strategy, "entryPrice", "exitPrice", "openedAt", "closedAt", outcome, "worstPoint", "bestPoint", net, "perDollarRisked", contracts, "includedInRuleset")
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,1,true)`,
        [randomUUID().replace(/-/g, ""), rid, sym, dir, sess, STRATEGY, entry, exit, et(o), et(c),
         outcome(net, ts), Math.min(0, net), Math.max(0, net), net, +(net / RISK).toFixed(2)],
      );
    }
    console.log(sym, trades.length, "trades, net", trades.reduce((a, t) => a + t[6], 0));
  }
  if (dry) { await client.query("ROLLBACK"); console.log("dry run, rolled back"); }
  else { await client.query("COMMIT"); console.log("portfolio id:", pid); }
} catch (e) {
  await client.query("ROLLBACK");
  throw e;
} finally {
  await client.end();
}
