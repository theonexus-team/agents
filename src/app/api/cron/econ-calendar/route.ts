import { NextRequest, NextResponse } from "next/server";
import { checkCronSecret } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { advanceEconCalendarSync } from "@/lib/providers/apify-forexfactory";

/**
 * Sunday-afternoon calendar refresh, ahead of the 6 PM ET futures open.
 *
 * The daily risk-watchdog heartbeat also syncs the calendar, but it only waits
 * 3s; if the Apify run isn't done by then it stays "running" until the next
 * morning, which on a Sunday is after the open. That would leave the news
 * blackout (and the Telegram "no red folder news" line) without the new week's
 * events. This route keeps stepping the sync until a run completes (or ~45s pass).
 */
export const maxDuration = 60;

export async function GET(req: NextRequest) {
  if (!checkCronSecret(req.headers.get("authorization"))) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const startedAt = Date.now();
  await advanceEconCalendarSync().catch(() => {});
  for (let i = 0; i < 9; i++) {
    const state = await prisma.econCalendarSync.findUnique({ where: { id: "singleton" } });
    if (state?.status !== "running") break;
    await new Promise((r) => setTimeout(r, 5000));
    await advanceEconCalendarSync().catch(() => {});
  }

  const [state, upcoming] = await Promise.all([
    prisma.econCalendarSync.findUnique({ where: { id: "singleton" } }),
    prisma.economicEvent.count({ where: { tagged: true, releaseAt: { gte: new Date() } } }),
  ]);
  return NextResponse.json({
    ok: true,
    status: state?.status ?? null,
    lastSuccessAt: state?.lastSuccessAt ?? null,
    upcomingHighImpact: upcoming,
    tookMs: Date.now() - startedAt,
  });
}
