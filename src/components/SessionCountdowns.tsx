"use client";

import { useEffect, useMemo, useState } from "react";
import { fmtCountdown } from "@/lib/format";
import type { DashboardData } from "@/lib/types";

export function SessionCountdowns({ sessions }: { sessions: DashboardData["sessions"] }) {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const withRemaining = useMemo(
    () => sessions.map((s) => ({ ...s, remaining: new Date(s.opensAt).getTime() - now })),
    [sessions, now]
  );
  const nextSession = withRemaining.reduce(
    (soonest, s) => (s.remaining < soonest.remaining ? s : soonest),
    withRemaining[0]
  );

  return (
    <section className="grid grid-cols-2 gap-3.5 sm:grid-cols-4">
      {withRemaining.map((s) => {
        const active = s.session === nextSession?.session;
        return (
          <div
            key={s.session}
            className={`card p-4.5 ${active ? "card-neon" : ""}`}
            style={
              active
                ? undefined
                : undefined
            }
          >
            <div
              className="font-mono text-[11px] font-semibold tracking-[0.2em] uppercase"
              style={{ color: active ? "#3ef0ff" : "var(--muted)" }}
            >
              {s.label}
            </div>
            <div
              className="nx-num mt-2.5 text-[24px] leading-none sm:text-[28px]"
              style={active ? { textShadow: "0 0 18px rgba(62,240,255,0.45)" } : undefined}
            >
              {fmtCountdown(s.remaining)}
            </div>
            <div className="mt-1.5 text-xs" style={{ color: active ? "#b79bff" : "var(--muted)" }}>
              opens in
            </div>
          </div>
        );
      })}
    </section>
  );
}
