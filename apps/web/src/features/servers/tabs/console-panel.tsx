import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { toast } from "sonner";
import { CornerDownLeft, Eraser, Loader2, TerminalSquare } from "lucide-react";
import { GAMES, type GameId } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { api } from "@/lib/api";
import { addLocalLine, clearConsole, isLiveConnected, useConsoleLines } from "@/lib/live";
import { useAuth, useCan } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/i18n";

const HISTORY_KEY = "rcon.history";
const loadHistory = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
};

export function ConsolePanel({ serverId, game }: { serverId: number; game: GameId }) {
  const lines = useConsoleLines(serverId);
  const canOperate = useCan("console.use");
  const { data: auth } = useAuth();
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  const [history, setHistory] = useState<string[]>(loadHistory);
  const [histIdx, setHistIdx] = useState(-1);
  const [sel, setSel] = useState(0);
  const [showSuggest, setShowSuggest] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const { t, formatTime } = useT();

  const commands = GAMES[game].commands;
  const suggestions = useMemo(() => {
    const word = value.trimStart();
    if (!word || word.includes(" ")) return [];
    const lower = word.toLowerCase();
    const starts = commands.filter((c) => c.toLowerCase().startsWith(lower) && c !== word);
    const contains = commands.filter((c) => !c.toLowerCase().startsWith(lower) && c.toLowerCase().includes(lower));
    return [...starts, ...contains].slice(0, 8);
  }, [value, commands]);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [lines.length]);

  useEffect(() => setSel(0), [value]);

  const send = async () => {
    const command = value.trim();
    if (!command || busy) return;
    setBusy(true);
    setShowSuggest(false);
    const next = [command, ...history.filter((h) => h !== command)].slice(0, 100);
    setHistory(next);
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
    setHistIdx(-1);
    try {
      const res = await api.command(serverId, command);
      if (!isLiveConnected()) {
        addLocalLine({
          serverId,
          ts: new Date().toISOString(),
          username: auth?.user?.username ?? t("console.you"),
          command,
          output: res.ok ? res.output : (res.error ?? ""),
          ok: res.ok,
        });
      }
      if (!res.ok) toast.error(res.error ?? t("console.failed"));
      setValue("");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    const open = showSuggest && suggestions.length > 0;
    if (e.key === "Tab" && open) {
      e.preventDefault();
      setValue(`${suggestions[sel]} `);
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      if (open && value.trim() !== suggestions[sel]) {
        setValue(`${suggestions[sel]} `);
        return;
      }
      void send();
      return;
    }
    if (e.key === "Escape") {
      setShowSuggest(false);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      const down = e.key === "ArrowDown";
      if (open) {
        setSel((s) => (s + (down ? 1 : -1) + suggestions.length) % suggestions.length);
        return;
      }
      const idx = Math.max(-1, Math.min(history.length - 1, histIdx + (down ? -1 : 1)));
      setHistIdx(idx);
      setValue(idx === -1 ? "" : history[idx]!);
      setShowSuggest(false);
    }
  };

  return (
    <div className="flex h-[min(70vh,640px)] flex-col overflow-hidden rounded-xl border bg-zinc-950">
      <div className="flex items-center justify-between border-b border-white/10 px-3 py-2">
        <div className="flex items-center gap-2 text-xs text-zinc-400">
          <TerminalSquare className="size-3.5" />
          {t("console.header")}
        </div>
        <Button variant="ghost" size="xs" className="text-zinc-400" onClick={() => clearConsole(serverId)}>
          <Eraser /> {t("console.clear")}
        </Button>
      </div>
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3 font-mono text-[12.5px] leading-relaxed">
        {lines.length === 0 ? (
          <p className="text-zinc-500">
            {t("console.emptyBefore")} <span className="text-zinc-300">status</span>. {t("console.emptyAfter")}
          </p>
        ) : (
          lines.map((l) => (
            <div key={l.id} className="mb-2">
              <div className="flex gap-2 text-zinc-500">
                <span>{formatTime(l.ts)}</span>
                <span className="text-sky-400">{l.username}</span>
                <span className="text-emerald-400">❯</span>
                <span className="text-zinc-100">{l.command}</span>
              </div>
              {l.output && (
                <pre className={cn("whitespace-pre-wrap break-words pl-4", l.ok ? "text-zinc-300" : "text-red-400")}>{l.output}</pre>
              )}
            </div>
          ))
        )}
      </div>
      <div className="relative border-t border-white/10 p-2">
        {showSuggest && suggestions.length > 0 && (
          <ul className="absolute bottom-full left-2 mb-1 w-72 overflow-hidden rounded-lg border bg-popover py-1 text-sm shadow-lg">
            {suggestions.map((s, i) => (
              <li key={s}>
                <button
                  type="button"
                  className={cn("w-full px-3 py-1 text-left font-mono", i === sel && "bg-accent text-accent-foreground")}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setValue(`${s} `);
                  }}
                >
                  {s}
                </button>
              </li>
            ))}
          </ul>
        )}
        <div className="flex gap-2">
          <span className="flex items-center pl-1 font-mono text-emerald-400">❯</span>
          <Input
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setShowSuggest(true);
            }}
            onKeyDown={onKey}
            onBlur={() => setShowSuggest(false)}
            disabled={!canOperate}
            placeholder={canOperate ? t("console.placeholder") : t("console.viewerPlaceholder")}
            className="border-white/10 bg-transparent font-mono text-zinc-100 dark:bg-transparent"
            spellCheck={false}
            autoComplete="off"
            aria-label={t("console.inputLabel")}
          />
          <Button onClick={() => void send()} disabled={!canOperate || busy || !value.trim()} size="icon" aria-label={t("console.send")}>
            {busy ? <Loader2 className="animate-spin" /> : <CornerDownLeft />}
          </Button>
        </div>
      </div>
    </div>
  );
}
