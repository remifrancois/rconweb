import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, RefreshCw, Undo2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { GAMES } from "@rcon/shared";
import { api, type ServerView } from "@/lib/api";
import { useT } from "@/lib/i18n";

export function BansPanel({ server }: { server: ServerView }) {
  const { t } = useT();
  // The console commands behind the list, for the games where people know them.
  const { family } = GAMES[server.game];
  const lists = family === "minecraft" ? "banlist" : family === "source2" ? "listid" : family === "source" || family === "goldsrc" ? "listid, listip" : null;
  const bans = useQuery({ queryKey: ["bans", server.id], queryFn: () => api.bans(server.id), enabled: server.hasPassword });
  const unban = useMutation({
    mutationFn: (b: { kind: "id" | "ip"; value: string }) => api.unban(server.id, b.kind, b.value),
    onSuccess: (r, b) => {
      if (r.ok) toast.success(t("bans.unbanned", { value: b.value }));
      else toast.error(r.results.find((x) => !x.ok)?.error ?? t("common.failed"));
      void bans.refetch();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          {t("bans.intro")}
          {lists && (
            <>
              {" "}(<span className="font-mono">{lists}</span>)
            </>
          )}
          . {GAMES[server.game].plugins.length > 1 && t("bans.pluginNote")}
        </p>
        <Button variant="outline" size="sm" onClick={() => void bans.refetch()} disabled={bans.isFetching}>
          <RefreshCw className={bans.isFetching ? "animate-spin" : ""} /> {t("common.refresh")}
        </Button>
      </div>
      {bans.error && (
        <Alert variant="destructive">
          <AlertDescription>{(bans.error as Error).message}</AlertDescription>
        </Alert>
      )}
      <div className="overflow-hidden rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-20">{t("overview.type")}</TableHead>
              <TableHead>{GAMES[server.game].join === "steam" ? "SteamID / IP" : t("bans.playerOrIp")}</TableHead>
              <TableHead>{t("bans.remaining")}</TableHead>
              <TableHead className="w-24" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {bans.isLoading ? (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center">
                  <Loader2 className="mx-auto size-4 animate-spin" />
                </TableCell>
              </TableRow>
            ) : (bans.data ?? []).length === 0 ? (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                  {t("bans.empty")}
                </TableCell>
              </TableRow>
            ) : (
              bans.data!.map((b) => (
                <TableRow key={`${b.kind}-${b.value}`}>
                  <TableCell>
                    <Badge variant="outline">{b.kind === "id" ? "ID" : "IP"}</Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{b.value}</TableCell>
                  <TableCell className="text-sm">{b.minutes === null ? t("bans.permanent") : t("bans.minutes", { n: b.minutes })}</TableCell>
                  <TableCell>
                    <Button variant="ghost" size="sm" disabled={unban.isPending} onClick={() => unban.mutate({ kind: b.kind, value: b.value })}>
                      <Undo2 /> {t("bans.unban")}
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
