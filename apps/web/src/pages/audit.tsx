import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { RefreshCw, Search } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";

export function AuditPage() {
  const q = useQuery({ queryKey: ["audit"], queryFn: () => api.audit(500) });
  const [filter, setFilter] = useState("");
  const f = filter.toLowerCase();
  const rows = (q.data ?? []).filter((r) => !f || `${r.username} ${r.serverName ?? ""} ${r.action} ${r.detail}`.toLowerCase().includes(f));

  return (
    <div className="mx-auto grid max-w-7xl gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Audit log</h1>
          <p className="text-sm text-muted-foreground">Every command, moderation action, login and config change.</p>
        </div>
        <div className="flex gap-2">
          <div className="relative">
            <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="w-64 pl-8" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />
          </div>
          <Button variant="outline" onClick={() => void q.refetch()}>
            <RefreshCw className={q.isFetching ? "animate-spin" : ""} />
          </Button>
        </div>
      </div>
      <div className="overflow-hidden rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-44">Time</TableHead>
              <TableHead>User</TableHead>
              <TableHead>Server</TableHead>
              <TableHead>Action</TableHead>
              <TableHead>Detail</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((r) => (
              <TableRow key={r.id}>
                <TableCell className="font-mono text-xs text-muted-foreground">{new Date(r.ts).toLocaleString()}</TableCell>
                <TableCell>{r.username}</TableCell>
                <TableCell className="text-muted-foreground">{r.serverName ?? "—"}</TableCell>
                <TableCell>
                  <Badge variant={r.action.includes("failed") || r.action.includes("delete") ? "destructive" : "outline"} className="font-mono">
                    {r.action}
                  </Badge>
                </TableCell>
                <TableCell className="max-w-md truncate font-mono text-xs" title={r.detail}>
                  {r.detail}
                </TableCell>
              </TableRow>
            ))}
            {rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="py-8 text-center text-muted-foreground">
                  Nothing logged yet.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
