/**
 * ForexFactory economic calendar (red folder news), high-impact USD only.
 *
 * Reads ForexFactory's own public weekly JSON feed. This used to go through the Apify
 * actor scrapemint/forexfactory-economic-calendar, but its timestamps came back
 * 6 hours late, so it was dropped. File name kept so imports don't change.
 */

import { prisma } from "@/lib/prisma";
import { fetchHighImpactEarnings } from "@/lib/providers/earnings";

const REFRESH_INTERVAL_MS = 6 * 60 * 60 * 1000; // re-fetch at most every 6h

/**
 * ForexFactory's own public weekly feed. Its dates carry a real UTC offset
 * (e.g. "2026-12-23T08:30:00-05:00"), unlike the Apify actor, whose timestamps
 * came back 6 hours late (Core PCE stored at 2:30 PM ET instead of 8:30 AM),
 * which put the news blackout on the wrong hour. Free, ~1s, no per-row cost.
 */
const FF_FEED_URL = "https://nfs.faireconomy.media/ff_calendar_thisweek.json";

type FeedEvent = { title: string; country: string; date: string; impact: string };

async function fetchFeedEvents() {
  const res = await fetch(FF_FEED_URL, { cache: "no-store", headers: { "User-Agent": "Mozilla/5.0" } });
  if (!res.ok) throw new Error(`ForexFactory feed fetch failed (${res.status})`);
  const items = (await res.json()) as FeedEvent[];
  return items
    .filter((e) => e.impact === "High" && e.country === "USD") // high-impact USD only, per user request
    .map((e) => ({ title: e.title, country: e.country, releaseAt: new Date(e.date), tagged: true }))
    .filter((e) => !Number.isNaN(e.releaseAt.getTime()));
}

/**
 * Refreshes the week's red folder events (at most every 6h). Name kept so the
 * existing callers (dashboard, risk-watchdog, Sunday econ-calendar cron) work unchanged.
 * If the feed fails, the previous events stay in place.
 */
export async function advanceEconCalendarSync(): Promise<void> {
  const state = await prisma.econCalendarSync.upsert({
    where: { id: "singleton" },
    create: { id: "singleton" },
    update: {},
  });
  const dueForRefresh =
    !state.lastSuccessAt || Date.now() - state.lastSuccessAt.getTime() > REFRESH_INTERVAL_MS;
  if (!dueForRefresh && state.status !== "running") return;

  const events = await fetchFeedEvents();
  // Mega-cap earnings count as red folder news too (never blocks the sync if Finnhub fails).
  events.push(...(await fetchHighImpactEarnings().catch(() => [])));

  await prisma.$transaction([
    prisma.economicEvent.deleteMany({}),
    prisma.economicEvent.createMany({ data: events }),
    prisma.econCalendarSync.update({
      where: { id: "singleton" },
      data: { status: "idle", apifyRunId: null, lastSuccessAt: new Date() },
    }),
  ]);
}
