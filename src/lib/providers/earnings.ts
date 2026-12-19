/**
 * High-impact earnings (the mega-caps that move NQ / the whole tape), from
 * Finnhub's free earnings calendar. Stored alongside the ForexFactory events as
 * tagged EconomicEvent rows (country "EARNINGS") so the news blackout, the
 * dashboard and the Telegram signal notes all treat them as red folder news.
 *
 * Finnhub gives a session ("bmo" before market open / "amc" after close), not an
 * exact time, so we use the usual release times: 7:00 AM ET and 4:05 PM ET.
 * Unknown session defaults to after the close (where most of these report).
 */
import { DateTime } from "luxon";

export const HIGH_IMPACT_EARNINGS = ["NVDA", "AAPL", "MSFT", "AMZN", "GOOGL", "META", "TSLA", "AVGO", "NFLX"] as const;

type FinnhubEarning = { symbol: string; date: string; hour?: string };

export type EarningsEvent = { title: string; country: string; releaseAt: Date; tagged: boolean };

export async function fetchHighImpactEarnings(days = 14): Promise<EarningsEvent[]> {
  const token = process.env.FINNHUB_API_KEY;
  if (!token) return [];
  const from = DateTime.now().setZone("America/New_York").toISODate();
  const to = DateTime.now().setZone("America/New_York").plus({ days }).toISODate();

  const results = await Promise.all(
    HIGH_IMPACT_EARNINGS.map(async (symbol) => {
      try {
        const res = await fetch(
          `https://finnhub.io/api/v1/calendar/earnings?from=${from}&to=${to}&symbol=${symbol}&token=${token}`,
          { signal: AbortSignal.timeout(4000) }
        );
        if (!res.ok) return [];
        const body = (await res.json()) as { earningsCalendar?: FinnhubEarning[] };
        return (body.earningsCalendar ?? []).filter((e) => e.symbol === symbol);
      } catch {
        return [];
      }
    })
  );

  return results.flat().flatMap((e) => {
    const before = e.hour === "bmo";
    const at = DateTime.fromISO(e.date, { zone: "America/New_York" }).set(
      before ? { hour: 7, minute: 0 } : { hour: 16, minute: 5 }
    );
    if (!at.isValid) return [];
    return [{
      title: `${e.symbol} earnings (${before ? "before the open" : "after the close"})`,
      country: "EARNINGS",
      releaseAt: at.toJSDate(),
      tagged: true,
    }];
  });
}
