import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { teamColor } from "@/components/shared/team";
import { api } from "@/lib/api";
import { useServers } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";

export function ChatLogPage() {
  const { data: servers = [] } = useServers();
  const [serverId, setServerId] = useState("all");
  const [q, setQ] = useState("");
  const [search, setSearch] = useState("");
  const { t, formatDateTime } = useT();
  const chat = useQuery({
    queryKey: ["chat-log", serverId, search],
    queryFn: () => api.chat({ serverId: serverId === "all" ? undefined : Number(serverId), q: search || undefined, limit: 300 }),
  });

  return (
    <div className="mx-auto grid max-w-6xl gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("nav.chat")}</h1>
        <p className="text-sm text-muted-foreground">{t("chatLog.subtitle")}</p>
      </div>
      <form
        className="flex flex-wrap gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setSearch(q.trim());
        }}
      >
        <Select value={serverId} onValueChange={setServerId}>
          <SelectTrigger className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">{t("rank.allServers")}</SelectItem>
            {servers.map((s) => (
              <SelectItem key={s.id} value={String(s.id)}>
                {s.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="relative min-w-64 flex-1">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-8" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("chatLog.search")} />
        </div>
      </form>
      <div className="overflow-hidden rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-44">{t("audit.time")}</TableHead>
              <TableHead className="w-40">{t("overview.server")}</TableHead>
              <TableHead className="w-48">{t("match.player")}</TableHead>
              <TableHead>{t("chatLog.message")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {chat.data?.map((m) => (
              <TableRow key={m.id}>
                <TableCell className="font-mono text-xs text-muted-foreground">{formatDateTime(m.ts)}</TableCell>
                <TableCell className="truncate text-sm text-muted-foreground">{m.serverName ?? `#${m.serverId}`}</TableCell>
                <TableCell className={cn("truncate font-medium", teamColor(m.team))} title={m.steamId ?? undefined}>
                  {m.name}
                </TableCell>
                <TableCell className="text-sm">
                  {m.teamOnly && <span className="text-muted-foreground">{t("chat.team")} </span>}
                  {m.message}
                </TableCell>
              </TableRow>
            ))}
            {chat.data?.length === 0 && (
              <TableRow>
                <TableCell colSpan={4} className="py-8 text-center text-muted-foreground">
                  {t("chatLog.empty")}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}
