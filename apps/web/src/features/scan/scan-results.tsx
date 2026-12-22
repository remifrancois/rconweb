import { Link } from "react-router";
import { Check, Plus } from "lucide-react";
import { GAMES, type ScanHit } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { GameBadge } from "@/components/shared/server-bits";
import { ServerFormDialog } from "@/features/servers/server-form-dialog";
import { useT } from "@/lib/i18n";

export function ScanResults({ hits, onAdded }: { hits: ScanHit[]; onAdded: () => void }) {
  const { t } = useT();
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>{t("scan.colGame")}</TableHead>
          <TableHead>{t("scan.colName")}</TableHead>
          <TableHead>{t("scan.colAddress")}</TableHead>
          <TableHead>{t("scan.colMap")}</TableHead>
          <TableHead className="text-right">{t("scan.colPlayers")}</TableHead>
          <TableHead className="text-right">{t("scan.colPing")}</TableHead>
          <TableHead />
        </TableRow>
      </TableHeader>
      <TableBody>
        {hits.map((h) => (
          <TableRow key={`${h.game}-${h.host}-${h.port}-${h.queryPort}`}>
            <TableCell>
              <GameBadge game={h.game} />
            </TableCell>
            <TableCell className="max-w-64 truncate font-medium">{h.name || GAMES[h.game].name}</TableCell>
            <TableCell className="font-mono text-xs">
              {h.host}:{h.port}
              {h.queryPort !== h.port && <span className="block text-muted-foreground">{t("scan.queryPort", { port: h.queryPort })}</span>}
            </TableCell>
            <TableCell className="font-mono text-xs">{h.map || "—"}</TableCell>
            <TableCell className="text-right tabular-nums">
              {h.players}/{h.maxPlayers}
            </TableCell>
            <TableCell className="text-right font-mono text-xs tabular-nums">{h.ping} ms</TableCell>
            <TableCell className="text-right">
              {h.existingServerId ? (
                <Button size="sm" variant="ghost" asChild>
                  <Link to={`/servers/${h.existingServerId}`}>
                    <Check /> {t("scan.added")}
                  </Link>
                </Button>
              ) : (
                <ServerFormDialog
                  initial={{ name: h.name || GAMES[h.game].name, game: h.game, host: h.host, port: h.port, rconPort: null }}
                  onSaved={onAdded}
                  trigger={
                    <Button size="sm" variant="secondary">
                      <Plus /> {t("scan.add")}
                    </Button>
                  }
                />
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
