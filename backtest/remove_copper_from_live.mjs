// Gold only (Dec 19 2026): take copper's backfilled trades off the live account and hide HG.
// Copper's backtest legs stay under Backtests. Re-add with backfill_tv_trades_to_live.mjs if wanted.
process.env.TZ = "UTC";
import pg from "pg";
const dry = process.argv.includes("--dry");
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
const q = async (s, p = []) => (await c.query(s, p)).rows;
try {
  await c.query("BEGIN");
  console.log("deleted live copper trades", (await c.query(`DELETE FROM "Trade" WHERE id LIKE 'tvbt_%' AND "instrumentSymbol"='HG'`)).rowCount);
  // recompute peak along the remaining primary-account trades
  const eng = (await q(`select "startingBalance"::float sb from "EngineState" where id='singleton'`))[0];
  const tr = await q(`select net::float net from "Trade" where "accountId" is null order by "closedAt"`);
  let eq = eng.sb, pk = eng.sb, dd = 0; for (const t of tr) { eq += t.net; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); }
  await c.query(`UPDATE "EngineState" SET "peakEquity"=$1 WHERE id='singleton'`, [pk]);
  await c.query(`UPDATE "Instrument" SET tradeable=false, paused=true WHERE symbol='HG'`);
  console.log({ trades: tr.length, balance: eq, peak: pk, worstDrawdown: dd });
  await c.query(dry ? "ROLLBACK" : "COMMIT"); console.log(dry ? "dry run, rolled back" : "committed");
} catch (e) { await c.query("ROLLBACK"); throw e; } finally { await c.end(); }
