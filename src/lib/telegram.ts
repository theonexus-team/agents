/**
 * Posts accepted trade signals to Telegram (the TheoNexus University group).
 *
 * Uses @Theonexusbot, the same bot Nikki uses. Only sendMessage is called here,
 * which works alongside Nikki's webhook on that bot (getUpdates would not).
 *
 * Env:
 *   TELEGRAM_BOT_TOKEN       the bot's token from BotFather
 *   TELEGRAM_SIGNALS_CHAT_ID the group's chat id (negative, e.g. -100123...)
 * If either is missing, nothing is sent and trading is unaffected.
 */

const DISPLAY: Record<string, { name: string; root: string }> = {
  MGC: { name: "GOLD", root: "GC" },
  HG: { name: "COPPER", root: "HG" },
  MNQ: { name: "NASDAQ", root: "NQ" },
  MES: { name: "S&P 500", root: "ES" },
};

const SESSION_LABEL: Record<string, string> = {
  TOKYO: "🇯🇵 Tokyo session",
  SHANGHAI: "🇨🇳 Shanghai session",
  LONDON: "🇬🇧 London session",
  NEW_YORK: "🇺🇸 New York session",
};

export const SIGNAL_STRATEGY_NAME = "Theonexus · ORB Sweep & Retest";

function market(symbol: string): string {
  const d = DISPLAY[symbol];
  return d ? `${d.name} (${d.root})` : symbol;
}

const DECIMALS: Record<string, number> = { MGC: 1, HG: 4, MNQ: 2, MES: 2 };

function price(n: number, symbol: string): string {
  const d = DECIMALS[symbol] ?? 2;
  return n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

function money(n: number): string {
  const sign = n < 0 ? "−" : "+";
  return `${sign}$${Math.abs(n).toLocaleString("en-US", { maximumFractionDigits: 0 })}`;
}

function nyTime(d: Date): string {
  return d.toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric", minute: "2-digit" }) + " ET";
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export type EntrySignal = {
  symbol: string;
  direction: "LONG" | "SHORT";
  session: string;
  entryPrice: number;
  stopPrice: number;
  targetPrice: number;
  at?: Date;
  notes?: EntryNotes;
};

/** The "why this trade" details. Every field is optional: a missing one just drops its line. */
export type EntryNotes = {
  orHigh?: number;
  orLow?: number;
  /** How far price ran past the broken level before the retest. */
  flushTo?: number;
  /** RETEST, LEVEL (key-level/order-block rejection on the pullback), FREE (key level, no ORB), BREAKOUT. */
  trigger?: string;
  vwap?: number;
  /** 1 = the last liquidity sweep took the lows, -1 = it took the highs, 0 = none yet. */
  lastSweep?: number;
  /** "clear" = calendar checked, nothing high-impact soon; a string = the next event; undefined = calendar not loaded. */
  news?: "clear" | string;
  /** e.g. "NVDA after the close" for high-impact earnings today (New York date). */
  earnings?: string;
  moon?: string;
};

export type ExitSignal = {
  symbol: string;
  direction: "LONG" | "SHORT";
  entryPrice: number;
  exitPrice: number;
  net: number;
  /** Profit or loss as a multiple of the risk (e.g. 3 = +3R, -1 = -1R). */
  rMultiple: number | null;
  outcome: string;
  heldMinutes?: number;
  today?: { trades: number; wins: number; net: number };
};

function noteLines(s: EntrySignal): string[] {
  const n = s.notes;
  if (!n) return [];
  const long = s.direction === "LONG";
  const p = (v: number) => price(v, s.symbol);
  const out: string[] = [];
  if (n.orHigh != null && n.orLow != null) out.push(`Opening range: ${p(n.orLow)} – ${p(n.orHigh)}`);
  const level = long ? n.orHigh : n.orLow;
  if (n.trigger === "BREAKOUT") {
    out.push(`First candle to close ${long ? "above" : "below"} the range`);
  } else if (level != null) {
    out.push(n.flushTo != null ? `Broke ${long ? "above" : "below"} the range, ran to ${p(n.flushTo)}` : `Broke ${long ? "above" : "below"} the range`);
    if (n.trigger === "RETEST") out.push(`Came back and the retest held at ${p(level)}`);
    else if (n.trigger === "LEVEL") out.push(`Pullback rejected a key level and closed back ${long ? "above" : "below"} ${p(level)}`);
  }
  if (n.trigger === "FREE") out.push("Key-level rejection");
  if (n.vwap != null) {
    const above = s.entryPrice > n.vwap;
    const agrees = above === long;
    out.push(`Price ${above ? "above" : "below"} VWAP (${p(n.vwap)})${agrees ? `, so ${long ? "buys" : "sells"} only` : ""}`);
  }
  if (n.lastSweep === (long ? 1 : -1)) out.push(`Last liquidity sweep took the ${long ? "lows" : "highs"}, agrees with a ${long ? "buy" : "sell"}`);
  if (n.news === "clear") out.push("No red folder news in the next 30 min");
  else if (n.news) out.push(`⚠️ Heads up: ${escapeHtml(n.news)}`);
  if (n.earnings) out.push(`📣 Earnings today: ${escapeHtml(n.earnings)}`);
  const bullets = out.map((l) => `• ${l}`);
  if (n.moon) bullets.push(`• ${escapeHtml(n.moon)}`);
  return bullets.length ? ["", "📝 <b>Why this trade</b>", ...bullets] : [];
}

export function formatEntry(s: EntrySignal): string {
  const risk = Math.abs(s.entryPrice - s.stopPrice);
  const reward = Math.abs(s.targetPrice - s.entryPrice);
  const rr = risk > 0 ? Math.round((reward / risk) * 10) / 10 : null;
  const head = s.direction === "LONG" ? "🟢 <b>LONG</b>" : "🔴 <b>SHORT</b>";
  return [
    `${head} · <b>${escapeHtml(market(s.symbol))}</b>`,
    escapeHtml(SIGNAL_STRATEGY_NAME),
    SESSION_LABEL[s.session] ?? escapeHtml(s.session),
    "",
    `Entry   <code>${price(s.entryPrice, s.symbol)}</code>`,
    `Stop    <code>${price(s.stopPrice, s.symbol)}</code>`,
    `Target  <code>${price(s.targetPrice, s.symbol)}</code>`,
    rr ? `Risk 1 : Reward ${rr}` : "",
    ...noteLines(s),
    "",
    `⏰ ${nyTime(s.at ?? new Date())}`,
    "<i>Timing, not financial advice.</i>",
  ]
    .filter((l, i, a) => !(l === "" && a[i - 1] === ""))
    .join("\n");
}

export function formatExit(s: ExitSignal): string {
  const win = s.net >= 0;
  const label =
    s.outcome === "HIT_TARGET" ? "✅ <b>TARGET HIT</b>"
    : s.outcome === "CLOSED_AT_DAY_END" ? (win ? "🏁 <b>CLOSED IN PROFIT</b>" : "🏁 <b>CLOSED</b>")
    : win ? "✅ <b>CLOSED IN PROFIT</b>"
    : "🛑 <b>STOPPED OUT</b>";
  const r = s.rMultiple != null && Number.isFinite(s.rMultiple)
    ? ` (${s.rMultiple >= 0 ? "+" : "−"}${Math.abs(Math.round(s.rMultiple * 10) / 10)}R)`
    : "";
  const held = s.heldMinutes != null ? ` · held ${s.heldMinutes < 60 ? `${s.heldMinutes} min` : `${Math.floor(s.heldMinutes / 60)}h ${s.heldMinutes % 60}m`}` : "";
  const lines = [
    `${label} · <b>${escapeHtml(market(s.symbol))}</b> ${s.direction}`,
    `Entry <code>${price(s.entryPrice, s.symbol)}</code> → Exit <code>${price(s.exitPrice, s.symbol)}</code>`,
    `<b>${money(s.net)}</b>${r}${held}`,
  ];
  if (s.today) {
    const t = s.today;
    lines.push("", `📊 Today: ${t.trades} trade${t.trades === 1 ? "" : "s"} · ${t.wins} win${t.wins === 1 ? "" : "s"} · ${money(t.net)}`);
    if (!win) lines.push("One win pays for three losses. On to the next session.");
  }
  return lines.join("\n");
}

/** Sends one message. Never throws: a Telegram problem must never break a trade. */
export async function sendTelegram(text: string, chatId = process.env.TELEGRAM_SIGNALS_CHAT_ID): Promise<{ ok: boolean; error?: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token || !chatId) return { ok: false, error: "Telegram not configured" };
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: "HTML", disable_web_page_preview: true }),
      signal: AbortSignal.timeout(5000),
    });
    const body = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (!body.ok) {
      console.error("Telegram signal failed:", body.description ?? res.status);
      return { ok: false, error: body.description ?? `HTTP ${res.status}` };
    }
    return { ok: true };
  } catch (e) {
    console.error("Telegram signal failed:", e instanceof Error ? e.message : e);
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
