import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, RefreshCw, Undo2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api, type ServerView } from "@/lib/api";

export function BansPanel({ server }: { server: ServerView }) {
  const bans = useQuery({ queryKey: ["bans", server.id], queryFn: () => api.bans(server.id), enabled: server.hasPassword });
  const unban = useMutation({
    mutationFn: (b: { kind: "id" | "ip"; value: string }) => api.unban(server.id, b.kind, b.value),
    onSuccess: (r, b) => {
      if (r.ok) toast.success(`Unbanned ${b.value}`);
      else toast.error(r.results.find((x) => !x.ok)?.error ?? "Failed");
      void bans.refetch();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <div className="grid gap-3">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Server ban lists (<span className="font-mono">listid</span>
          {server.game !== "cs2" && (
            <>
              , <span className="font-mono">listip</span>
            </>
          )}
          ). Plugin bans stored in a database (SourceBans, SimpleAdmin) don't show here, but unban still goes through the plugin.
        </p>
        <Button variant="outline" size="sm" onClick={() => void bans.refetch()} disabled={bans.isFetching}>
          <RefreshCw className={bans.isFetching ? "animate-spin" : ""} /> Refresh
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
              <TableHead className="w-20">Type</TableHead>
              <TableHead>SteamID / IP</TableHead>
              <TableHead>Remaining</TableHead>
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
                  No bans.
                </TableCell>
              </TableRow>
            ) : (
              bans.data!.map((b) => (
                <TableRow key={`${b.kind}-${b.value}`}>
                  <TableCell>
                    <Badge variant="outline">{b.kind === "id" ? "ID" : "IP"}</Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{b.value}</TableCell>
                  <TableCell className="text-sm">{b.minutes === null ? "Permanent" : `${b.minutes} min`}</TableCell>
                  <TableCell>
                    <Button variant="ghost" size="sm" disabled={unban.isPending} onClick={() => unban.mutate({ kind: b.kind, value: b.value })}>
                      <Undo2 /> Unban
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
