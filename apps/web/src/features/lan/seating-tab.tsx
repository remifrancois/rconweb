import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Armchair, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { api } from "@/lib/api";
import { lanApi } from "@/lib/api-lan";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { onError, useRefresh } from "./hooks";
import { SeatGridView } from "./seat-grid";
import { moveAssignments, planTeamFill, teamTag } from "./seat-utils";

/** Click a player (or a whole team), then a seat; or drag a player onto a seat. Taking a taken seat swaps. */
export function SeatingTab({ eventId, closed }: { eventId: number; closed: boolean }) {
  const { t } = useT();
  const canSeat = useCan("operator") && !closed;
  const refresh = useRefresh(eventId);
  const settings = useQuery({ queryKey: ["lan-settings", eventId], queryFn: () => lanApi.settings(eventId) });
  const players = useQuery({ queryKey: ["lan-players", eventId], queryFn: () => api.lanPlayers(eventId) });
  const [picked, setPicked] = useState<{ kind: "player"; id: number } | { kind: "team"; team: string } | null>(null);
  const assign = useMutation({
    mutationFn: (a: { playerId: number; seat: string }[]) => lanApi.assignSeats(eventId, a),
    onSuccess: () => {
      setPicked(null);
      refresh("lan-players", "lan-screen");
    },
    onError,
  });
  const list = players.data ?? [];
  const grid = settings.data ? { rows: settings.data.seatRows, cols: settings.data.seatCols } : null;
  if (!grid) return null;
  const unseated = list.filter((p) => !p.seat);
  const teams = [...new Set(unseated.map((p) => p.team).filter(Boolean))].sort();
  const seatClick = (seat: string) => {
    if (!picked) {
      const here = list.find((p) => p.seat.toUpperCase() === seat);
      if (here) setPicked({ kind: "player", id: here.id });
      return;
    }
    const a = picked.kind === "player" ? moveAssignments(list, picked.id, seat) : planTeamFill(grid, list, picked.team, seat);
    if (a.length) assign.mutate(a);
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_18rem]">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <Armchair className="size-4" /> {t("lanx.seating.title", { rows: grid.rows, cols: grid.cols })}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <SeatGridView
            grid={grid}
            players={list}
            onSeat={canSeat ? seatClick : undefined}
            draggable={canSeat}
            onDropPlayer={canSeat ? (id, seat) => assign.mutate(moveAssignments(list, id, seat)) : undefined}
            highlightTeam={picked?.kind === "team" ? picked.team : undefined}
          />
          {canSeat && <p className="mt-3 text-xs text-muted-foreground">{t("lanx.seating.hint")}</p>}
        </CardContent>
      </Card>
      {canSeat && (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">{t("lanx.seating.unseated", { n: unseated.length })}</CardTitle>
          </CardHeader>
          <CardContent className="grid gap-3">
            {picked && (
              <Button size="sm" variant="outline" onClick={() => setPicked(null)}>
                <X /> {t("lanx.seating.cancelPick")}
              </Button>
            )}
            {teams.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {teams.map((tm) => (
                  <Button key={tm} size="xs" variant={picked?.kind === "team" && picked.team === tm ? "default" : "outline"} onClick={() => setPicked({ kind: "team", team: tm })}>
                    {tm}
                  </Button>
                ))}
              </div>
            )}
            <ul className="grid max-h-96 gap-1 overflow-y-auto">
              {unseated.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    draggable
                    onDragStart={(e) => e.dataTransfer.setData("text/plain", String(p.id))}
                    onClick={() => setPicked({ kind: "player", id: p.id })}
                    className={cn("flex w-full items-center justify-between rounded-md border px-2 py-1 text-left text-sm", picked?.kind === "player" && picked.id === p.id && "bg-foreground text-background")}
                  >
                    <span className="truncate">{p.name}</span>
                    {p.team && <span className="text-xs opacity-70">{teamTag(p.team)}</span>}
                  </button>
                </li>
              ))}
              {unseated.length === 0 && <li className="text-sm text-muted-foreground">{t("lanx.seating.allSeated")}</li>}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
