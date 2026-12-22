import { useQuery } from "@tanstack/react-query";
import { Megaphone, Pin } from "lucide-react";
import { lanApi, type CallView, type LanScreen } from "@/lib/api-lan";
import { Markdown } from "@/components/shared/markdown";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { SeatGridView } from "./seat-grid";
import { classifySchedule } from "./schedule-utils";

/** Extras for the big screens, refreshed every 10 s and on every "lan" WebSocket event. */
export function useScreen(eventId: number) {
  return useQuery({ queryKey: ["lan-screen", eventId], queryFn: () => lanApi.screen(eventId), refetchInterval: 10_000 });
}

/** Match calls that are still highlighted (not acknowledged, not expired). */
export function WallCalls({ calls }: { calls: CallView[] }) {
  const { t } = useT();
  const active = calls.filter((c) => c.active);
  if (!active.length) return null;
  return (
    <section className="mb-8 grid gap-3" aria-live="polite">
      {active.map((c) => (
        <div key={c.id} className="flex flex-wrap items-center gap-x-6 gap-y-1 rounded-2xl border-4 border-foreground bg-foreground px-6 py-4 text-background animate-pulse">
          <Megaphone className="size-9 shrink-0" />
          <span className="text-4xl font-bold">{[c.team1, c.team2].filter(Boolean).join("  vs  ") || c.text}</span>
          <span className="text-2xl">
            {c.text && c.team1 ? `${c.text} · ` : ""}
            {c.seats && t("lanx.calls.seatsLabel", { seats: c.seats })}
          </span>
        </div>
      ))}
    </section>
  );
}

/** Now / next / later. */
export function WallSchedule({ screen, now, limit = 6 }: { screen: LanScreen; now: Date; limit?: number }) {
  const { t, formatTime } = useT();
  const rows = classifySchedule(screen.schedule, now).filter((r) => r.phase !== "past").slice(0, limit);
  if (!rows.length) return null;
  return (
    <section className="mb-10">
      <h2 className="mb-3 text-3xl font-semibold">{t("lanx.schedule.title2")}</h2>
      <ul className="grid gap-2">
        {rows.map(({ item, phase }) => (
          <li key={item.id} className={cn("flex items-baseline gap-5 rounded-xl border px-5 py-3 text-2xl", phase === "now" && "border-foreground bg-foreground text-background", phase === "later" && "text-muted-foreground")}>
            <span className="w-28 font-mono">{formatTime(item.at, { hour: "2-digit", minute: "2-digit" })}</span>
            <span className="flex-1 font-medium">{item.title}</span>
            <span className="text-base uppercase tracking-wide">{t(`lanx.phase.${phase}`)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function WallNews({ screen }: { screen: LanScreen }) {
  const { t } = useT();
  const items = screen.announcements.slice(0, 3);
  if (!items.length) return null;
  return (
    <section className="mb-10">
      <h2 className="mb-3 text-3xl font-semibold">{t("lanx.news.title")}</h2>
      <div className="grid gap-3 md:grid-cols-3">
        {items.map((a) => (
          <div key={a.id} className="rounded-xl border p-4">
            <div className="mb-1 flex items-center gap-2 text-lg font-semibold">
              {a.pinned && <Pin className="size-4" />} {a.title}
            </div>
            <Markdown text={a.body} className="text-base" />
          </div>
        ))}
      </div>
    </section>
  );
}

/** Read-only room plan. */
export function WallSeating({ screen }: { screen: LanScreen }) {
  const { t } = useT();
  const s = screen.seating;
  if (!s.seats.length) return null;
  const players = s.seats.map((x, i) => ({ id: i, name: x.name, team: x.team, seat: x.seat }));
  return (
    <section className="mb-10">
      <h2 className="mb-3 text-3xl font-semibold">{t("lanx.seating.wallTitle")}</h2>
      <SeatGridView grid={{ rows: s.rows, cols: s.cols }} players={players} large />
    </section>
  );
}
