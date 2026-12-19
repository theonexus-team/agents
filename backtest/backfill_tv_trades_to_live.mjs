// One-off: record the TradingView Strategy Tester trades (Dec 6-18 2026, live settings)
// as real trades on the PRIMARY paper account (accountId null), so the main dashboard's
// balance, peak, record and trade log reflect the trades the indicator took — each one
// can be looked up on the TradingView chart at the same time and price.
// Same data as backtest/import_tv_orb_sweep.mjs. Rows get ids starting "tvbt_" so they
// can be found or removed later:  DELETE FROM "Trade" WHERE id LIKE 'tvbt_%';
//
// Usage: node --env-file=.env.local backtest/backfill_tv_trades_to_live.mjs [--dry]
process.env.TZ = "UTC"; // timestamp-without-time-zone columns are read as UTC by Prisma
import pg from "pg";
import { randomUUID } from "node:crypto";

const RISK = 500;
const STRATEGY = "1m ORB Sweep + Retest"; // what the live webhook stores
const DATA = {
  MGC: [
    ["12-06 18:24", "12-06 18:53", "LONG", "TOKYO", 3827.7, 3842.7, 1500],
    ["12-07 18:06", "12-07 18:37", "LONG", "TOKYO", 3808.5, 3803.5, -500],
    ["12-08 03:02", "12-08 03:07", "LONG", "LONDON", 3808.5, 3803.5, -500],
    ["12-08 20:09", "12-08 20:16", "SHORT", "SHANGHAI", 3775.3, 3780.3, -500],
    ["12-09 03:37", "12-09 05:03", "LONG", "LONDON", 3794.0, 3809.0, 1500],
    ["12-09 09:11", "12-09 09:32", "LONG", "NEW_YORK", 3803.8, 3818.8, 1500],
    ["12-09 19:53", "12-09 20:13", "SHORT", "SHANGHAI", 3839.2, 3824.2, 1500],
    ["12-10 03:08", "12-10 03:18", "SHORT", "LONDON", 3782.8, 3787.8, -500],
    ["12-10 18:10", "12-10 18:15", "LONG", "TOKYO", 3710.1, 3705.1, -500],
    ["12-11 03:01", "12-11 04:04", "LONG", "LONDON", 3728.3, 3743.3, 1500],
    ["12-13 18:31", "12-13 20:00", "LONG", "TOKYO", 3758.8, 3753.8, -500],
    ["12-14 03:01", "12-14 05:19", "SHORT", "LONDON", 3719.4, 3704.4, 1500],
    ["12-14 09:18", "12-14 09:38", "SHORT", "NEW_YORK", 3721.6, 3706.6, 1500],
    ["12-15 18:14", "12-15 18:35", "SHORT", "TOKYO", 3719.2, 3724.2, -500],
    ["12-16 03:01", "12-16 04:21", "SHORT", "LONDON", 3694.0, 3679.0, 1500],
    ["12-16 18:17", "12-16 18:45", "LONG", "TOKYO", 3685.7, 3680.7, -500],
    ["12-17 03:52", "12-17 04:00", "LONG", "LONDON", 3701.4, 3696.4, -500],
    ["12-17 19:55", "12-17 20:45", "LONG", "SHANGHAI", 3716.8, 3731.8, 1500],
    ["12-18 03:35", "12-18 04:05", "SHORT", "LONDON", 3685.3, 3670.3, 1500],
  ],
  HG: [
    ["12-06 19:55", "12-06 20:13", "SHORT", "SHANGHAI", 5.6795, 5.6195, 1500],
    ["12-07 20:06", "12-07 21:06", "LONG", "SHANGHAI", 5.591, 5.651, 1500],
    ["12-08 18:53", "12-08 20:02", "SHORT", "TOKYO", 5.5595, 5.5795, -500],
    ["12-09 03:43", "12-09 05:10", "LONG", "LONDON", 5.633, 5.613, -500],
    ["12-09 09:10", "12-09 13:10", "LONG", "NEW_YORK", 5.645, 5.653, 200, true],
    ["12-09 18:09", "12-09 18:40", "SHORT", "TOKYO", 5.668, 5.688, -500],
    ["12-10 03:02", "12-10 03:10", "LONG", "LONDON", 5.6175, 5.5975, -500],
    ["12-10 09:05", "12-10 11:35", "SHORT", "NEW_YORK", 5.609, 5.549, 1500],
    ["12-11 03:36", "12-11 04:04", "LONG", "LONDON", 5.515, 5.495, -500],
    ["12-13 20:04", "12-13 20:11", "LONG", "SHANGHAI", 5.5085, 5.4885, -500],
    ["12-14 03:17", "12-14 07:17", "SHORT", "LONDON", 5.407, 5.378, 725, true],
    ["12-14 20:03", "12-14 21:48", "SHORT", "SHANGHAI", 5.286, 5.306, -500],
    ["12-15 19:51", "12-15 20:01", "LONG", "SHANGHAI", 5.3045, 5.2845, -500],
    ["12-16 18:37", "12-16 20:34", "LONG", "TOKYO", 5.3465, 5.4065, 1500],
    ["12-17 04:00", "12-17 08:00", "LONG", "LONDON", 5.4645, 5.476, 287.5, true],
    ["12-18 03:37", "12-18 07:37", "SHORT", "LONDON", 5.454, 5.4495, 112.5, true],
  ],
  MNQ: [
    ["12-10 09:33", "12-10 09:35", "LONG", "NEW_YORK", 26778.75, 26753.75, -500],
    ["12-18 10:16", "12-18 10:18", "LONG", "NEW_YORK", 27663.0, 27638.0, -500],
  ],
};

const et = (s) => new Date(`2026-${s.replace(" ", "T")}:00-05:00`);
const outcome = (net, timeStop) => (timeStop ? "CLOSED_AT_DAY_END" : net > 0 ? "HIT_TARGET" : "STOPPED_OUT");

const dry = process.argv.includes("--dry");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  const existing = await client.query(`SELECT count(*)::int n FROM "Trade" WHERE id LIKE 'tvbt_%'`);
  if (existing.rows[0].n) { console.log("Already backfilled:", existing.rows[0].n, "trades"); process.exit(0); }
  await client.query("BEGIN");
  const rows = Object.entries(DATA).flatMap(([sym, ts]) => ts.map((t) => [sym, ...t]));
  rows.sort((a, b) => et(a[2]) - et(b[2]));
  for (const [sym, o, c, dir, sess, entry, exit, net, ts] of rows) {
    await client.query(
      `INSERT INTO "Trade" (id, "accountId", "instrumentSymbol", direction, session, strategy, "entryPrice", "exitPrice", "openedAt", "closedAt", outcome, "worstPoint", "bestPoint", net, "perDollarRisked", contracts, "includedInRuleset", "liveExecution", "createdAt")
       VALUES ($1,NULL,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,1,true,false,$9)`,
      ["tvbt_" + randomUUID().replace(/-/g, "").slice(0, 20), sym, dir, sess, STRATEGY, entry, exit, et(o), et(c),
       outcome(net, ts), Math.min(0, net), Math.max(0, net), net, +(net / RISK).toFixed(4)],
    );
  }
  // Peak equity along the real chronological curve (the trailing-drawdown high watermark).
  const engine = (await client.query(`SELECT "startingBalance"::float sb, "peakEquity"::float pk FROM "EngineState" WHERE id='singleton'`)).rows[0];
  let eq = engine.sb, peak = engine.pk, maxDd = 0;
  for (const r of rows) { eq += r[7]; peak = Math.max(peak, eq); maxDd = Math.max(maxDd, peak - eq); }
  await client.query(`UPDATE "EngineState" SET "peakEquity"=$1 WHERE id='singleton'`, [peak]);
  console.log(`inserted ${rows.length} trades; balance ${engine.sb} -> ${eq}; peak ${peak}; worst drawdown ${maxDd}`);
  if (dry) { await client.query("ROLLBACK"); console.log("dry run, rolled back"); }
  else { await client.query("COMMIT"); console.log("committed"); }
} catch (e) {
  await client.query("ROLLBACK");
  throw e;
} finally {
  await client.end();
}
