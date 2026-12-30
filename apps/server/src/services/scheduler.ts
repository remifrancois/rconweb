import { GAMES, presetCommands, type GameId, type ServerConfig } from "@rcon/shared";
import { sanitizeText } from "./templates.js";
import type { MessageRepo, ScheduleRepo } from "./repos2.js";

export interface SchedulerDeps {
  messages: MessageRepo;
  schedules: ScheduleRepo;
  getServer: (id: number) => ServerConfig | null;
  script: (server: ServerConfig, lines: string[]) => Promise<{ ok: boolean }[]>;
  audit: (serverId: number | null, action: string, detail: string) => void;
  now?: () => Date;
  /** Extra work per tick (LAN reminders, auto-publish). */
  extraTick?: (now: Date) => Promise<void>;
  /** Servers that timed jobs must leave alone (rejected RCON password). */
  skip?: (serverId: number) => boolean;
  log?: (msg: string) => void;
}

/** Daily schedules missed by more than this (panel was down) are skipped until the next day. */
const DAILY_GRACE_MS = 60 * 60_000;

export function sayCommand(text: string, game?: GameId): string {
  const clean = sanitizeText(text, 180);
  // Minecraft prints the quotes of `say "..."`; every other game strips them.
  return game && GAMES[game].protocol === "minecraft-tcp" ? `say ${clean}` : `say "${clean}"`;
}

/** Adapts a `say "..."` line to the game's console syntax; other lines are unchanged. */
export function adaptSay(game: GameId, line: string): string {
  const m = /^say "(.*)"$/.exec(line);
  return m ? sayCommand(m[1]!, game) : line;
}

/** Is a daily HH:MM schedule due at `now`, given when it last ran? */
export function dailyDue(time: string, lastRunAt: string | null, now: Date): boolean {
  const m = /^(\d{2}):(\d{2})$/.exec(time);
  if (!m) return false;
  const at = new Date(now);
  at.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (now < at || now.getTime() - at.getTime() > DAILY_GRACE_MS) return false;
  return !lastRunAt || new Date(lastRunAt) < at;
}

export function intervalDue(intervalMin: number, last: string | null, now: Date): boolean {
  return !last || now.getTime() - new Date(last).getTime() >= intervalMin * 60_000 - 5_000;
}

/** Sends auto messages and runs scheduled commands. Ticks every 20 s. */
export class Scheduler {
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  private readonly now: () => Date;

  constructor(private readonly d: SchedulerDeps) {
    this.now = d.now ?? (() => new Date());
  }

  start(): void {
    this.timer = setInterval(() => void this.tick().catch((e: Error) => this.d.log?.(`scheduler: ${e.message}`)), 20_000);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      const now = this.now();
      for (const msg of this.d.messages.list()) {
        if (!msg.enabled || !msg.intervalMin || !intervalDue(msg.intervalMin, msg.lastSentAt, now)) continue;
        this.d.messages.markSent(msg.id, now.toISOString());
        await this.sendTo(this.reachable(msg.serverIds), [sayCommand(msg.text)], "auto-message", msg.text);
      }
      for (const s of this.d.schedules.list()) {
        if (!s.enabled) continue;
        const due = s.kind === "daily" ? !!s.time && dailyDue(s.time, s.lastRunAt, now) : !!s.intervalMin && intervalDue(s.intervalMin, s.lastRunAt, now);
        if (!due) continue;
        this.d.schedules.markRun(s.id, now.toISOString());
        await this.sendTo(this.reachable(s.serverIds), presetCommands(s.commands), `schedule:${s.name}`, s.commands);
      }
      await this.d.extraTick?.(now);
    } finally {
      this.running = false;
    }
  }

  private reachable(ids: number[]): number[] {
    return ids.filter((id) => !this.d.skip?.(id));
  }

  async sendTo(serverIds: number[], lines: string[], action: string, detail: string): Promise<{ serverId: number; ok: boolean }[]> {
    const out: { serverId: number; ok: boolean }[] = [];
    await Promise.all(
      serverIds.map(async (id) => {
        const server = this.d.getServer(id);
        if (!server || !server.hasPassword || !GAMES[server.game].caps.rcon) return;
        const res = await this.d.script(server, lines.map((l) => adaptSay(server.game, l)));
        const ok = res.every((r) => r.ok);
        this.d.audit(id, action, detail + (ok ? "" : " (failed)"));
        out.push({ serverId: id, ok });
      }),
    );
    return out;
  }
}
