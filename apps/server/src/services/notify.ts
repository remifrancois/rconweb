import type { WebhookEvent } from "@rcon/shared";
import type { WebhookRepo } from "./repos3.js";

const COLORS: Record<WebhookEvent, number> = {
  "match-start": 0x3b82f6,
  "match-end": 0x22c55e,
  "series-end": 0x22c55e,
  "tournament-end": 0xf59e0b,
  ban: 0xef4444,
  "server-down": 0xef4444,
  "server-up": 0x22c55e,
  "lan.schedule": 0x3b82f6,
  "lan.matchcall": 0xf59e0b,
};

export const WEBHOOK_EVENTS = Object.keys(COLORS) as WebhookEvent[];

/** Discord webhooks must point at Discord; JSON webhooks at any HTTPS endpoint. */
export function validateWebhookUrl(kind: "discord" | "json", raw: string): string {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    throw Object.assign(new Error("Invalid URL"), { statusCode: 400 });
  }
  if (u.protocol !== "https:") throw Object.assign(new Error("Webhook URLs must use https"), { statusCode: 400 });
  if (kind === "discord" && (!/^(?:canary\.|ptb\.)?discord(?:app)?\.com$/.test(u.hostname) || !u.pathname.startsWith("/api/webhooks/"))) {
    throw Object.assign(new Error("Not a Discord webhook URL (https://discord.com/api/webhooks/…)"), { statusCode: 400 });
  }
  return u.toString();
}

/** Posts events to configured webhooks. Failures are logged, never thrown. */
export class Notifier {
  constructor(
    private readonly repo: WebhookRepo,
    private readonly log: (msg: string) => void = () => undefined,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  send(event: WebhookEvent, text: string): void {
    for (const w of this.repo.list()) {
      if (!w.enabled || !w.events.includes(event)) continue;
      void this.post(w.id, w.kind, event, text);
    }
  }

  async test(id: number): Promise<boolean> {
    const w = this.repo.get(id);
    if (!w) return false;
    return this.post(w.id, w.kind, "server-up", "Test message from RCON Admin");
  }

  private async post(id: number, kind: "discord" | "json", event: WebhookEvent, text: string): Promise<boolean> {
    let url: string | null;
    try {
      url = this.repo.url(id); // decrypting fails if the secret key changed
    } catch (e) {
      this.log(`webhook ${id}: ${(e as Error).message}`);
      return false;
    }
    if (!url) return false;
    const body =
      kind === "discord"
        ? { username: "RCON Admin", allowed_mentions: { parse: [] }, embeds: [{ description: text.slice(0, 2000), color: COLORS[event], footer: { text: event }, timestamp: new Date().toISOString() }] }
        : { event, text, ts: new Date().toISOString() };
    try {
      const res = await this.fetchFn(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) this.log(`webhook ${id}: HTTP ${res.status}`);
      return res.ok;
    } catch (e) {
      this.log(`webhook ${id}: ${(e as Error).message}`);
      return false;
    }
  }
}
