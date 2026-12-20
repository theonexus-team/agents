process.env.TZ = "UTC";
import pg from "pg";
const dry = process.argv.includes("--dry");
const c = new pg.Client({ connectionString: process.env.DATABASE_URL });
await c.connect();
const q = async (s, p = []) => (await c.query(s, p)).rows;
try {
  await c.query("BEGIN");
  const refs = await q(`select tc.table_name, kcu.column_name from information_schema.table_constraints tc join information_schema.key_column_usage kcu on tc.constraint_name=kcu.constraint_name join information_schema.constraint_column_usage ccu on ccu.constraint_name=tc.constraint_name where tc.constraint_type='FOREIGN KEY' and ccu.table_name='BacktestRun'`);
  console.log("tables referencing BacktestRun:", refs.map(r => r.table_name + "." + r.column_name).join(", "));
  const runs = (await q(`select r.id from "BacktestRun" r join "PortfolioRun" p on p.id=r."portfolioRunId" where p.label like '%ORB Sweep%' and r."instrumentSymbol"='MNQ'`)).map(r => r.id);
  for (const ref of refs) {
    const n = await c.query(`DELETE FROM "${ref.table_name}" WHERE "${ref.column_name}" = ANY($1)`, [runs]);
    console.log("deleted", n.rowCount, "from", ref.table_name);
  }
  console.log("deleted runs", (await c.query(`DELETE FROM "BacktestRun" WHERE id = ANY($1)`, [runs])).rowCount);
  const lab = await c.query(`UPDATE "PortfolioRun" SET label = replace(label, 'Gold · Copper · NASDAQ', 'Gold · Copper') WHERE label like '%ORB Sweep%'`);
  console.log("relabelled portfolios", lab.rowCount);
  console.log("deleted live NQ trades", (await c.query(`DELETE FROM "Trade" WHERE id LIKE 'tvbt_%' AND "instrumentSymbol"='MNQ'`)).rowCount);
  // recompute peak along the remaining primary-account trades
  const eng = (await q(`select "startingBalance"::float sb from "EngineState" where id='singleton'`))[0];
  const tr = await q(`select net::float net from "Trade" where "accountId" is null order by "closedAt"`);
  let eq = eng.sb, pk = eng.sb, dd = 0; for (const t of tr) { eq += t.net; pk = Math.max(pk, eq); dd = Math.max(dd, pk - eq); }
  await c.query(`UPDATE "EngineState" SET "peakEquity"=$1 WHERE id='singleton'`, [pk]);
  await c.query(`UPDATE "Instrument" SET tradeable=false, paused=true WHERE symbol='MNQ'`);
  console.log({ trades: tr.length, balance: eq, peak: pk, worstDrawdown: dd });
  await c.query(dry ? "ROLLBACK" : "COMMIT"); console.log(dry ? "dry run, rolled back" : "committed");
} catch (e) { await c.query("ROLLBACK"); throw e; } finally { await c.end(); }
