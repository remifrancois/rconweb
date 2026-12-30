import { Bot, MoreHorizontal } from "lucide-react";
import { actionFitsPlayer, countryFlag, type Player, type PlayerAction } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { TableCell, TableRow } from "@/components/ui/table";
import { type ServerView } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { ACTION_META } from "@/features/servers/tabs/players/player-action-dialog";

export function PlayerRow({ p, server, showId, onAction }: { p: Player; server: ServerView; showId: boolean; onAction: (a: PlayerAction) => void }) {
  const canOperate = useCan("players.moderate");
  const { t } = useT();
  const actions = server.playerActions.filter((a) => actionFitsPlayer(server.game, server.adminPlugin, a, p));
  return (
    <TableRow>
      <TableCell className="font-mono text-xs text-muted-foreground">{p.userId ?? "—"}</TableCell>
      <TableCell className="font-medium">
        <span className="flex items-center gap-1.5">
          {p.bot && <Bot className="size-3.5 text-muted-foreground" />}
          {p.steam?.avatar && <img src={p.steam.avatar} alt="" className="size-5 rounded" referrerPolicy="no-referrer" />}
          {p.country && (
            <span title={p.country} className="text-xs">
              {p.country === "LAN" ? <Badge variant="outline" className="h-4 px-1 text-[9px]">LAN</Badge> : countryFlag(p.country) || p.country}
            </span>
          )}
          {p.steam?.profileUrl ? (
            <a href={p.steam.profileUrl} target="_blank" rel="noreferrer noopener" className="hover:underline">
              {p.name}
            </a>
          ) : (
            p.name || <span className="text-muted-foreground">{t("players.connecting")}</span>
          )}
          {p.steam && (p.steam.vacBanned || p.steam.gameBans > 0) && (
            <Badge variant="destructive" className="h-4 px-1 text-[9px]" title={t("players.banTitle", { vac: p.steam.vacBans, game: p.steam.gameBans, days: p.steam.daysSinceLastBan })}>
              {p.steam.vacBanned ? "VAC" : t("players.gameBan")}
            </Badge>
          )}
        </span>
      </TableCell>
      {showId && <TableCell className="font-mono text-xs">{p.steamId ?? "—"}</TableCell>}
      <TableCell className="font-mono text-xs">{p.ip ?? "—"}</TableCell>
      <TableCell className="text-right tabular-nums">{p.score ?? "—"}</TableCell>
      <TableCell className="text-right tabular-nums">{p.ping ?? "—"}</TableCell>
      <TableCell className="text-right font-mono text-xs">{p.time ?? "—"}</TableCell>
      <TableCell>
        {canOperate && actions.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon-sm" aria-label={t("players.actionsFor", { name: p.name })}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel className="max-w-48 truncate">{p.name}</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {actions
                .map((a) => {
                  const m = ACTION_META[a];
                  return (
                    <DropdownMenuItem key={a} variant={m.danger ? "destructive" : "default"} onSelect={() => onAction(a)}>
                      <m.icon /> {t(m.label)}
                    </DropdownMenuItem>
                  );
                })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </TableCell>
    </TableRow>
  );
}

