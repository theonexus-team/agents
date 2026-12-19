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
};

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
  return [
    `${label} · <b>${escapeHtml(market(s.symbol))}</b> ${s.direction}`,
    `Entry <code>${price(s.entryPrice, s.symbol)}</code> → Exit <code>${price(s.exitPrice, s.symbol)}</code>`,
    `<b>${money(s.net)}</b>${r}`,
  ].join("\n");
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
