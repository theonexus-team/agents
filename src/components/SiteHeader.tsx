"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV_TABS = [
  { href: "/", label: "My Dashboard" },
  { href: "/live", label: "Live Strategy" },
  { href: "/backtests", label: "Backtests" },
];

export function SiteHeader({
  showNav = true,
  status,
}: {
  /** Client-account dashboards get the wordmark + status pill only, no internal nav. */
  showNav?: boolean;
  status?: { label: string; tone: "accent" | "warn" | "neutral" };
}) {
  const pathname = usePathname();
  const tone = status?.tone ?? "accent";

  return (
    <header
      className="sticky top-0 z-20 flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 sm:px-6"
      style={{
        background: "rgba(5,4,11,0.72)",
        backdropFilter: "blur(16px)",
        boxShadow: "0 1px 0 rgba(139,92,255,0.25), 0 8px 30px rgba(0,0,0,0.35)",
      }}
    >
      <div className="mr-auto flex items-baseline gap-2.5">
        <span className="nx-holo-text font-heading text-[18px] font-black tracking-[0.12em] uppercase">TheoNexus</span>
        <span className="nx-kicker">Trading Oracle</span>
      </div>

      {showNav && (
        <nav className="flex min-w-0 gap-1">
          {NAV_TABS.map((t) => {
            const active = t.href === "/" ? pathname === "/" : pathname.startsWith(t.href);
            return (
              <Link key={t.href} href={t.href} className="nx-tab" data-active={active}>
                {t.label}
              </Link>
            );
          })}
        </nav>
      )}

      {status && (
        <div
          className="flex flex-none items-center gap-2 whitespace-nowrap rounded-full border px-3 py-1.5"
          style={
            tone === "accent"
              ? { borderColor: "rgba(62,240,255,0.45)", background: "rgba(62,240,255,0.08)", boxShadow: "0 0 18px rgba(62,240,255,0.2)" }
              : tone === "warn"
                ? { borderColor: "#7a5a24", background: "rgba(230,181,103,0.14)" }
                : { borderColor: "var(--panel-border)", background: "color-mix(in srgb, var(--foreground) 6%, transparent)" }
          }
        >
          <span
            className="h-[7px] w-[7px] rounded-full"
            style={{
              background: tone === "accent" ? "#3ef0ff" : tone === "warn" ? "#e6b567" : "var(--muted)",
              animation: "pulseDot 2.4s ease-in-out infinite",
            }}
          />
          <span
            className="text-xs tracking-wide uppercase"
            style={{ color: tone === "accent" ? "#9af8ff" : tone === "warn" ? "#f5cf94" : "var(--muted)" }}
          >
            {status.label}
          </span>
        </div>
      )}
    </header>
  );
}
