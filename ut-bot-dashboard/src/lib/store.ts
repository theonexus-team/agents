/**
 * Durable event log: Supabase (table `events`) when SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY are set, else Vercel Blob
 * (private store). The first Supabase read copies any events still in Blob over, so nothing is lost in the switch. Every server instance reads the same data, so signals received by
 * one instance show on every page. One small JSON file per event:
 *   events/<ms time, 13 digits>-signal-<ticker>-<side>-<bar_time>.json   (deterministic name = de-duplication)
 *   events/<ms time>-window_end-<id>.json    3:00 PM close with the prices used
 *   events/<ms time>-reset-<id>.json         paper account reset
 * Paper trading is rebuilt by replaying the events in order, so it survives restarts too.
 * Without BLOB_READ_WRITE_TOKEN (local tests) it falls back to memory.
 */
import { put, list, get } from "@vercel/blob";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Signal } from "./types";
import { applySignal, closeAllAtWindowEnd, resetPaper } from "./paper";
import { ACTIVE_TICKERS } from "./symbols";

export type StoredEvent =
  | { kind: "signal"; at: number; signal: Signal; marks: Record<string, number> }
  | { kind: "window_end"; at: number; prices: Record<string, number> }
  | { kind: "reset"; at: number; starting_balance?: number };

const PREFIX = "events/";
const useBlob = () => !!process.env.BLOB_READ_WRITE_TOKEN;
const g = globalThis as unknown as { __utEvents?: Map<string, StoredEvent>; __utLoadedAt?: number; __utBuiltFrom?: string; __utSb?: SupabaseClient; __utImported?: boolean };
const sb = () => {
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return (g.__utSb ??= createClient(url, key, { auth: { persistSession: false } }));
};
const row = (name: string, e: StoredEvent) => ({ name, kind: e.kind, at: e.kind === "signal" ? e.signal.bar_close_time : e.at, body: e });

/** Best-effort copy of a signal into the `signals` table (for querying in Supabase). The event log stays the source of truth. */
async function mirrorSignal(db: SupabaseClient, s: Signal) {
  const { sample: _s, ...rest } = s;
  const { error } = await db.from("signals").upsert({ ...rest, raw_json: s }, { onConflict: "ticker,side,bar_time", ignoreDuplicates: true });
  if (error) console.warn("signals mirror:", error.message);
}

/** One-time: copy events that only exist in Vercel Blob into Supabase. */
async function importFromBlob(db: SupabaseClient) {
  if (g.__utImported || !useBlob()) return;
  g.__utImported = true;
  const { count } = await db.from("events").select("name", { count: "exact", head: true });
  if (count) return;
  const names: string[] = [];
  let cursor: string | undefined;
  do {
    const r = await list({ prefix: PREFIX, cursor, limit: 1000 });
    names.push(...r.blobs.map((b) => b.pathname));
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  const rows: ReturnType<typeof row>[] = [];
  for (const n of names) {
    const r = await get(n, { access: "private" });
    if (r && "stream" in r && r.stream) rows.push(row(n, JSON.parse(await new Response(r.stream).text()) as StoredEvent));
  }
  for (let i = 0; i < rows.length; i += 200) {
    const { error } = await db.from("events").upsert(rows.slice(i, i + 200), { onConflict: "name", ignoreDuplicates: true });
    if (error) { g.__utImported = false; throw new Error(`Blob → Supabase import: ${error.message}`); }
  }
  for (const r of rows) if (r.body.kind === "signal") await mirrorSignal(db, r.body.signal);
}
g.__utEvents ??= new Map();
const pad = (n: number) => String(Math.max(0, Math.round(n))).padStart(13, "0");
const safe = (s: string) => s.replace(/[^A-Za-z0-9_!.-]/g, "_");

/** Append one event. Returns false if that exact signal was already stored (TradingView retries). */
export async function appendEvent(e: StoredEvent): Promise<boolean> {
  const name = e.kind === "signal"
    ? `${PREFIX}${pad(e.signal.bar_close_time)}-signal-${safe(e.signal.ticker)}-${e.signal.side}-${e.signal.bar_time}.json`
    : `${PREFIX}${pad(e.at)}-${e.kind}-${crypto.randomUUID().slice(0, 8)}.json`;
  if (e.kind === "signal" && [...g.__utEvents!.values()].some((x) => x.kind === "signal" && x.signal.ticker === e.signal.ticker && x.signal.side === e.signal.side && x.signal.bar_time === e.signal.bar_time)) return false;
  const db = sb();
  if (db) {
    const { error } = await db.from("events").insert(row(name, e));
    if (error) {
      if (error.code === "23505") return false; // duplicate name = TradingView retry
      throw new Error(`Supabase: ${error.message}`);
    }
    if (e.kind === "signal") await mirrorSignal(db, e.signal);
  } else if (useBlob()) {
    try {
      await put(name, JSON.stringify(e), { access: "private", contentType: "application/json", addRandomSuffix: false, allowOverwrite: false });
    } catch (err) {
      if (/already exists/i.test((err as Error).message)) return false;
      throw err;
    }
  }
  g.__utEvents!.set(name, e);
  return true;
}

/** Load all events (new files only; contents cached per instance). */
async function load() {
  const db = sb();
  if (!db && !useBlob()) return;
  if (g.__utLoadedAt && Date.now() - g.__utLoadedAt < 3_000) return;
  if (db) {
    await importFromBlob(db);
    const all = new Map<string, StoredEvent>();
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from("events").select("name, body").order("name").range(from, from + 999);
      if (error) throw new Error(`Supabase: ${error.message}`);
      for (const r of data ?? []) all.set(r.name as string, r.body as StoredEvent);
      if (!data || data.length < 1000) break;
    }
    g.__utEvents = all;
    g.__utLoadedAt = Date.now();
    return;
  }
  const names: string[] = [];
  let cursor: string | undefined;
  do {
    const r = await list({ prefix: PREFIX, cursor, limit: 1000 });
    names.push(...r.blobs.map((b) => b.pathname));
    cursor = r.hasMore ? r.cursor : undefined;
  } while (cursor);
  const keep = new Set(names);
  for (const k of [...g.__utEvents!.keys()]) if (!keep.has(k)) g.__utEvents!.delete(k); // removed in the store
  const missing = names.filter((n) => !g.__utEvents!.has(n));
  for (let i = 0; i < missing.length; i += 20) {
    await Promise.all(missing.slice(i, i + 20).map(async (n) => {
      const r = await get(n, { access: "private" });
      if (r && "stream" in r && r.stream) g.__utEvents!.set(n, JSON.parse(await new Response(r.stream).text()) as StoredEvent);
    }));
  }
  g.__utLoadedAt = Date.now();
}

const ordered = () => [...g.__utEvents!.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, e]) => e);

/** Bring signals + paper account up to date. Call before reading either. */
export async function syncState() {
  await load();
  const evs = ordered();
  const key = `${evs.length}:${g.__utEvents!.size}:${[...g.__utEvents!.keys()].sort().at(-1) ?? ""}`;
  if (g.__utBuiltFrom === key) return;
  resetPaper(undefined, true);
  for (const e of evs) {
    if (e.kind === "reset") resetPaper(e.starting_balance, true);
    else if (e.kind === "signal") { if (e.signal.status !== "context_only") applySignal(e.signal, e.marks); }
    else await closeAllAtWindowEnd(async (t) => e.prices[t] ?? null, new Date(e.at));
  }
  g.__utBuiltFrom = key;
}

export function listSignals(): Signal[] {
  return ordered().flatMap((e) => (e.kind === "signal" && ACTIVE_TICKERS.includes(e.signal.ticker) ? [e.signal] : [])).sort((a, b) => b.bar_close_time - a.bar_close_time);
}

export const lastWebhookAt = () => listSignals().reduce<string | null>((m, s) => (!m || s.received_at > m ? s.received_at : m), null);
