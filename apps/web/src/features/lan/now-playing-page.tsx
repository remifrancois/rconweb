import { useEffect, useState } from "react";
import { useParams } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Maximize } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DisplayControls } from "@/components/layout/display-controls";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { classifySchedule } from "./schedule-utils";
import { WallServerCard } from "./wall-server-card";
import { useScreen, WallCalls, WallNews } from "./wall-extras";

/** "Now playing / Up next": live matches, the next scheduled items and the latest match calls. Read-only, for any screen. */
export function NowPlayingPage() {
  const id = Number(useParams().id);
  const wall = useQuery({ queryKey: ["lan-wall", id], queryFn: () => api.lanWall(id), refetchInterval: 10_000 }).data;
  const screen = useScreen(id).data;
  const { t, formatTime } = useT();
  const [now, setNow] = useState(new Date());
  useEffect(() => {
    const i = setInterval(() => setNow(new Date()), 1000);
    return () => clearInterval(i);
  }, []);
  if (!wall || !screen) return <div className="flex h-svh items-center justify-center text-muted-foreground">{t("common.loading")}</div>;
  const live = wall.servers.filter((s) => s.match && s.match.phase !== "ended");
  const upcoming = classifySchedule(screen.schedule, now).filter((r) => r.phase === "now" || r.phase === "next" || r.phase === "later").slice(0, 5);
  const recent = screen.calls.filter((c) => !c.active).slice(0, 4);
  return (
    <div className="min-h-svh p-8">
      <header className="mb-8 flex items-center justify-between">
        <h1 className="text-5xl font-bold tracking-tight">{wall.event.name}</h1>
        <div className="flex items-center gap-4">
          <span className="font-mono text-5xl font-semibold tabular-nums">{formatTime(now, { hour: "2-digit", minute: "2-digit" })}</span>
          <DisplayControls />
          <Button variant="ghost" size="icon" onClick={() => void document.documentElement.requestFullscreen()} aria-label={t("wall.fullScreen")}>
            <Maximize />
          </Button>
        </div>
      </header>
      <WallCalls calls={screen.calls} />
      <h2 className="mb-3 text-3xl font-semibold">{t("lanx.now.playing")}</h2>
      {live.length ? (
        <section className="mb-10 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {live.map((s) => (
            <WallServerCard key={s.id} s={s} />
          ))}
        </section>
      ) : (
        <p className="mb-10 text-2xl text-muted-foreground">{t("lanx.now.nothing")}</p>
      )}
      <h2 className="mb-3 text-3xl font-semibold">{t("lanx.now.upNext")}</h2>
      <ul className="mb-10 grid gap-2">
        {upcoming.map(({ item, phase }) => (
          <li key={item.id} className="flex items-baseline gap-5 rounded-xl border px-5 py-3 text-2xl">
            <span className="w-28 font-mono">{formatTime(item.at, { hour: "2-digit", minute: "2-digit" })}</span>
            <span className="flex-1 font-medium">{item.title}</span>
            <span className="text-base uppercase tracking-wide text-muted-foreground">{t(`lanx.phase.${phase === "past" ? "now" : phase}`)}</span>
          </li>
        ))}
        {upcoming.length === 0 && <li className="text-2xl text-muted-foreground">{t("lanx.now.noSchedule")}</li>}
      </ul>
      {recent.length > 0 && (
        <>
          <h2 className="mb-3 text-3xl font-semibold">{t("lanx.now.lastCalls")}</h2>
          <ul className="mb-10 grid gap-1 text-xl text-muted-foreground">
            {recent.map((c) => (
              <li key={c.id}>
                {formatTime(c.createdAt, { hour: "2-digit", minute: "2-digit" })} · {[c.team1, c.team2].filter(Boolean).join(" vs ")} {c.seats && `· ${t("lanx.calls.seatsLabel", { seats: c.seats })}`}
              </li>
            ))}
          </ul>
        </>
      )}
      <WallNews screen={screen} />
    </div>
  );
}
