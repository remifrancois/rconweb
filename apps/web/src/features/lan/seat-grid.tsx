import { useState } from "react";
import { rowLetter, type SeatGrid as Grid } from "@rcon/shared";
import { cn } from "@/lib/utils";
import { buildGrid, teamShade, teamTag, type Cell, type SeatPlayer } from "./seat-utils";

interface Props {
  grid: Grid;
  players: SeatPlayer[];
  /** Click on a seat; omit for a read-only plan. */
  onSeat?: (seat: string) => void;
  /** A player was dragged onto a seat. */
  onDropPlayer?: (playerId: number, seat: string) => void;
  /** Grabs a seated player to drag. */
  draggable?: boolean;
  /** Bigger text for the wall. */
  large?: boolean;
  highlightTeam?: string;
}

/** Room plan: rows A.., seat numbers, team shown by a grey level and a short tag. */
export function SeatGridView({ grid, players, onSeat, onDropPlayer, draggable, large, highlightTeam }: Props) {
  const cells = buildGrid(grid, players);
  const teams = [...new Set(players.map((p) => p.team).filter(Boolean))].sort();
  const [over, setOver] = useState<string | null>(null);
  const interactive = !!onSeat;
  return (
    <div className="overflow-x-auto">
      <div className="inline-grid gap-1" style={{ gridTemplateColumns: `auto repeat(${grid.cols}, minmax(${large ? 5.5 : 4}rem, 1fr))` }}>
        <span />
        {Array.from({ length: grid.cols }, (_, c) => (
          <span key={c} className="text-center text-xs text-muted-foreground">
            {c + 1}
          </span>
        ))}
        {cells.map((row, r) => (
          <RowCells key={r} label={rowLetter(r)} row={row}>
            {(c: Cell) => {
              const p = c.player;
              const shade = p?.team ? teamShade(p.team, teams) : 100;
              return (
                <button
                  key={c.seat}
                  type="button"
                  disabled={!interactive}
                  draggable={!!draggable && !!p}
                  onDragStart={(e) => p && e.dataTransfer.setData("text/plain", String(p.id))}
                  onDragOver={(e) => {
                    if (!onDropPlayer) return;
                    e.preventDefault();
                    setOver(c.seat);
                  }}
                  onDragLeave={() => setOver(null)}
                  onDrop={(e) => {
                    setOver(null);
                    const id = Number(e.dataTransfer.getData("text/plain"));
                    if (onDropPlayer && id) onDropPlayer(id, c.seat);
                  }}
                  onClick={() => onSeat?.(c.seat)}
                  title={p ? `${p.name}${p.team ? ` · ${p.team}` : ""} (${c.seat})` : c.seat}
                  className={cn(
                    "flex min-h-12 flex-col items-center justify-center rounded-md border px-1 text-[0.65rem] leading-tight",
                    large && "min-h-16 text-sm",
                    p ? "border-foreground/60" : "border-dashed text-muted-foreground",
                    interactive && "hover:ring-2 hover:ring-foreground/60",
                    over === c.seat && "ring-2 ring-foreground",
                    highlightTeam && p?.team === highlightTeam && "ring-2 ring-foreground",
                  )}
                  style={p ? { backgroundColor: `hsl(0 0% ${shade}%)`, color: shade > 55 ? "#000" : "#fff" } : undefined}
                >
                  <span className="max-w-full truncate font-medium">{p ? p.name : c.seat}</span>
                  {p && <span className="opacity-70">{p.team ? teamTag(p.team) : c.seat}</span>}
                </button>
              );
            }}
          </RowCells>
        ))}
      </div>
      {teams.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {teams.map((tm) => (
            <span key={tm} className="flex items-center gap-1.5 rounded-full border px-2 py-0.5">
              <span className="size-3 rounded-sm border" style={{ backgroundColor: `hsl(0 0% ${teamShade(tm, teams)}%)` }} /> {tm}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function RowCells({ label, row, children }: { label: string; row: Cell[]; children: (c: Cell) => React.ReactNode }) {
  return (
    <>
      <span className="flex items-center pr-1 text-xs font-medium text-muted-foreground">{label}</span>
      {row.map((c) => children(c))}
    </>
  );
}
