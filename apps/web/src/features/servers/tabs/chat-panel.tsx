import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, MessageSquare, ScrollText, Send } from "lucide-react";
import type { ChatMessage } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { teamColor } from "@/components/shared/team";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useLogLines } from "@/lib/live";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";

export function ChatPanel({ serverId }: { serverId: number }) {
  const canOperate = useCan("chat.send");
  const history = useQuery({ queryKey: ["chat", serverId], queryFn: () => api.chat({ serverId, limit: 150 }) });
  const lines = useLogLines(serverId);
  const [raw, setRaw] = useState(false);
  const [text, setText] = useState("");
  const scroll = useRef<HTMLDivElement>(null);
  const { t, formatTime } = useT();

  const messages = useMemo(() => {
    const past: ChatMessage[] = [...(history.data ?? [])].reverse();
    const since = past.at(-1)?.ts ?? "";
    const fresh = lines
      .filter((l) => l.event?.kind === "chat" && l.ts > since)
      .map((l, i) => {
        const e = l.event as Extract<NonNullable<typeof l.event>, { kind: "chat" }>;
        return { id: -i - 1, serverId, serverName: null, ts: l.ts, name: e.player.name, steamId: e.player.steamId, team: e.player.team, teamOnly: e.teamOnly, message: e.message };
      });
    return [...past, ...fresh];
  }, [history.data, lines, serverId]);

  useEffect(() => {
    scroll.current?.scrollTo({ top: scroll.current.scrollHeight });
  }, [messages.length, lines.length, raw]);

  const send = useMutation({
    mutationFn: () => api.say(serverId, text),
    onSuccess: () => setText(""),
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <div className="flex h-[min(70vh,640px)] flex-col overflow-hidden rounded-xl border bg-zinc-950">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-2 text-xs text-zinc-400">
        <span className="flex items-center gap-2">
          {raw ? <ScrollText className="size-3.5" /> : <MessageSquare className="size-3.5" />}
          {raw ? t("chat.rawTitle") : t("chat.title")}
        </span>
        <label className="flex items-center gap-2">
          {t("chat.rawToggle")} <Switch checked={raw} onCheckedChange={setRaw} />
        </label>
      </div>
      <div ref={scroll} className="flex-1 overflow-y-auto p-3 font-mono text-[12.5px] leading-relaxed">
        {raw
          ? lines.map((l, i) => (
              <div key={i} className={cn("break-words", l.event ? "text-zinc-200" : "text-zinc-500")}>
                <span className="text-zinc-600">{formatTime(l.ts)} </span>
                {l.raw}
              </div>
            ))
          : messages.map((m) => (
              <div key={`${m.id}-${m.ts}`} className="break-words">
                <span className="text-zinc-600">{formatTime(m.ts)} </span>
                {m.teamOnly && <span className="text-zinc-500">{t("chat.team")} </span>}
                <span className={cn("font-semibold", teamColor(m.team))}>{m.name}</span>
                <span className="text-zinc-500">: </span>
                <span className="text-zinc-100">{m.message}</span>
              </div>
            ))}
        {!raw && messages.length === 0 && <p className="text-zinc-500">{t("chat.empty")}</p>}
      </div>
      <form
        className="flex gap-2 border-t border-white/10 p-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (text.trim()) send.mutate();
        }}
      >
        <Input
          value={text}
          onChange={(e) => setText(e.target.value)}
          disabled={!canOperate}
          maxLength={180}
          placeholder={canOperate ? t("chat.placeholder") : t("chat.viewerPlaceholder")}
          className="border-white/10 bg-transparent text-zinc-100 dark:bg-transparent"
        />
        <Button type="submit" size="icon" disabled={!canOperate || !text.trim() || send.isPending} aria-label={t("console.send")}>
          {send.isPending ? <Loader2 className="animate-spin" /> : <Send />}
        </Button>
      </form>
    </div>
  );
}
