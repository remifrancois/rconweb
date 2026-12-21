import crypto from "node:crypto";
import type { MatchState, ServerConfig, ServerStatus } from "@rcon/shared";

export interface MetricsSource {
  servers: () => ServerConfig[];
  status: (id: number) => ServerStatus | undefined;
  match: (id: number) => MatchState | null;
  counters: () => { commands: number; commandErrors: number; logLines: Map<number, number> };
}

const esc = (v: string) => v.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");

/** Prometheus text exposition (format 0.0.4). */
export function renderMetrics(src: MetricsSource): string {
  const out: string[] = [];
  const metric = (name: string, help: string, type: "gauge" | "counter", rows: [Record<string, string>, number][]) => {
    out.push(`# HELP ${name} ${help}`, `# TYPE ${name} ${type}`);
    for (const [labels, v] of rows) {
      const l = Object.entries(labels)
        .map(([k, x]) => `${k}="${esc(x)}"`)
        .join(",");
      out.push(`${name}${l ? `{${l}}` : ""} ${Number.isFinite(v) ? v : 0}`);
    }
  };
  const servers = src.servers();
  const lbl = (s: ServerConfig) => ({ server: s.name, id: String(s.id), game: s.game });
  const st = (s: ServerConfig) => src.status(s.id);
  metric("rcon_server_up", "1 when the server answers A2S queries", "gauge", servers.map((s) => [lbl(s), st(s)?.online ? 1 : 0]));
  metric("rcon_server_players", "Players connected (including bots)", "gauge", servers.map((s) => [lbl(s), st(s)?.info?.players ?? 0]));
  metric("rcon_server_bots", "Bots connected", "gauge", servers.map((s) => [lbl(s), st(s)?.info?.bots ?? 0]));
  metric("rcon_server_max_players", "Player slots", "gauge", servers.map((s) => [lbl(s), st(s)?.info?.maxPlayers ?? 0]));
  metric("rcon_server_ping_ms", "A2S round-trip time", "gauge", servers.filter((s) => st(s)?.ping != null).map((s) => [lbl(s), st(s)!.ping!]));
  metric(
    "rcon_match_live",
    "1 when a panel match is running (any phase but ended)",
    "gauge",
    servers.map((s) => {
      const m = src.match(s.id);
      return [lbl(s), m && m.phase !== "ended" ? 1 : 0];
    }),
  );
  const c = src.counters();
  metric("rcon_commands_total", "RCON commands sent", "counter", [[{}, c.commands]]);
  metric("rcon_command_errors_total", "RCON commands that failed", "counter", [[{}, c.commandErrors]]);
  metric("rcon_log_lines_total", "Game log lines received", "counter", servers.map((s) => [lbl(s), c.logLines.get(s.id) ?? 0]));
  return out.join("\n") + "\n";
}

export function checkBearer(header: string | undefined, token: string): boolean {
  const m = /^Bearer (.+)$/.exec(header ?? "");
  if (!m) return false;
  const a = crypto.createHash("sha256").update(m[1]!).digest();
  const b = crypto.createHash("sha256").update(token).digest();
  return crypto.timingSafeEqual(a, b);
}
