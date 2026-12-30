import https from "node:https";
import tls from "node:tls";
import { agentCn, type AgentInfo, type AgentInstance, type AgentInstanceConfig, type AgentJob } from "@rcon/shared";

/**
 * HTTPS + mutual TLS client for a server manager agent. The agent's certificate must chain to the
 * panel CA and carry CN = rcon-agent:<agentId>; hostname/SAN matching is replaced by that CN check,
 * so plain IP URLs work.
 */

/**
 * Error from the agent. `status` is the agent's HTTP status, or 502 when the agent could not be
 * reached / the TLS handshake failed, or 504 on timeout.
 */
export class AgentError extends Error {
  constructor(
    readonly status: number,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "AgentError";
  }
}

export interface AgentClientOptions {
  /** e.g. https://192.168.1.20:8744 */
  url: string;
  agentId: string;
  credentials: { ca: string; cert: string; key: string };
  timeoutMs?: number;
  /** SHA-256 fingerprint of the only certificate accepted (the latest one issued). */
  fingerprint?: string | null;
}

export interface AgentFileEntry {
  name: string;
  size: number;
  dir: boolean;
}

const ID_RE = /^[a-z0-9-]{1,32}$/;
const MAX_RESPONSE_BYTES = 8 * 1024 * 1024;

type Method = "GET" | "PUT" | "POST" | "DELETE";

export class AgentClient {
  private readonly base: URL;
  private readonly agent: https.Agent;
  private readonly timeoutMs: number;
  readonly agentId: string;

  constructor(opts: AgentClientOptions) {
    if (!ID_RE.test(opts.agentId)) throw new Error("invalid agentId");
    const url = new URL(opts.url);
    if (url.protocol !== "https:") throw new Error("agent URL must be https://");
    if (url.username || url.password) throw new Error("agent URL must not contain credentials");
    this.base = new URL(url.origin);
    this.agentId = opts.agentId;
    this.timeoutMs = opts.timeoutMs ?? 30_000;
    const expectedCn = agentCn(opts.agentId);
    const fingerprint = opts.fingerprint;
    this.agent = new https.Agent({
      ca: opts.credentials.ca,
      cert: opts.credentials.cert,
      key: opts.credentials.key,
      rejectUnauthorized: true,
      minVersion: "TLSv1.2",
      keepAlive: true,
      // Called only after the chain was verified against the pinned CA.
      checkServerIdentity: (_host: string, cert: tls.PeerCertificate): Error | undefined => {
        const cn: unknown = cert.subject?.CN;
        if (typeof cn === "string" && cn === expectedCn) {
          if (!fingerprint || cert.fingerprint256 === fingerprint) return undefined;
          return new Error("the agent uses a replaced certificate: enroll it with the latest bundle");
        }
        return new Error(`agent certificate CN ${JSON.stringify(cn)} does not match ${JSON.stringify(expectedCn)}`);
      },
    });
  }

  /** Closes pooled connections. */
  close(): void {
    this.agent.destroy();
  }

  private request<T>(method: Method, pathname: string, query?: Record<string, string>, body?: unknown): Promise<T> {
    const url = new URL(pathname, this.base);
    for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
    const payload = body === undefined ? undefined : Buffer.from(JSON.stringify(body), "utf8");
    const headers: Record<string, string> = { accept: "application/json" };
    if (payload) {
      headers["content-type"] = "application/json";
      headers["content-length"] = String(payload.length);
    }
    return new Promise<T>((resolve, reject) => {
      const req = https.request(url, { method, agent: this.agent, headers }, (res) => {
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (c: Buffer) => {
          size += c.length;
          if (size > MAX_RESPONSE_BYTES) {
            req.destroy(new AgentError(502, "agent response too large"));
            return;
          }
          chunks.push(c);
        });
        res.on("end", () => {
          const status = res.statusCode ?? 502;
          const text = Buffer.concat(chunks).toString("utf8");
          let json: unknown = undefined;
          try {
            json = text ? JSON.parse(text) : undefined;
          } catch {
            // non-JSON body
          }
          if (status >= 400) {
            const msg =
              typeof json === "object" && json !== null && "error" in json && typeof json.error === "string" ? json.error : res.statusMessage || `HTTP ${status}`;
            reject(new AgentError(status, msg));
            return;
          }
          if (json === undefined) {
            reject(new AgentError(502, "agent returned an invalid response"));
            return;
          }
          resolve(json as T);
        });
        res.on("error", (e) => reject(e instanceof AgentError ? e : new AgentError(502, `agent response error: ${e.message}`, { cause: e })));
      });
      req.setTimeout(this.timeoutMs, () => req.destroy(new AgentError(504, "agent request timed out")));
      req.on("error", (e) => reject(e instanceof AgentError ? e : new AgentError(502, `agent unreachable: ${e.message}`, { cause: e })));
      req.end(payload);
    });
  }

  private static id(id: string): string {
    if (!ID_RE.test(id)) throw new AgentError(400, "invalid instance id");
    return encodeURIComponent(id);
  }

  async info(): Promise<AgentInfo> {
    return this.request("GET", "/v1/info");
  }

  async instances(): Promise<AgentInstance[]> {
    return this.request("GET", "/v1/instances");
  }

  async putInstance(cfg: AgentInstanceConfig): Promise<AgentInstance> {
    return this.request("PUT", `/v1/instances/${AgentClient.id(cfg.id)}`, undefined, cfg);
  }

  async deleteInstance(id: string, deleteFiles: boolean): Promise<void> {
    await this.request<unknown>("DELETE", `/v1/instances/${AgentClient.id(id)}`, { files: deleteFiles ? "true" : "false" });
  }

  async install(id: string): Promise<AgentJob> {
    return this.request("POST", `/v1/instances/${AgentClient.id(id)}/install`);
  }

  async update(id: string): Promise<AgentJob> {
    return this.request("POST", `/v1/instances/${AgentClient.id(id)}/update`);
  }

  async validate(id: string): Promise<AgentJob> {
    return this.request("POST", `/v1/instances/${AgentClient.id(id)}/validate`);
  }

  async start(id: string): Promise<AgentInstance> {
    return this.request("POST", `/v1/instances/${AgentClient.id(id)}/start`);
  }

  async stop(id: string): Promise<AgentInstance> {
    return this.request("POST", `/v1/instances/${AgentClient.id(id)}/stop`);
  }

  async restart(id: string): Promise<AgentInstance> {
    return this.request("POST", `/v1/instances/${AgentClient.id(id)}/restart`);
  }

  async console(id: string, lines?: number): Promise<string[]> {
    const query = lines === undefined ? undefined : { lines: String(lines) };
    const res = await this.request<{ lines: string[] }>("GET", `/v1/instances/${AgentClient.id(id)}/console`, query);
    return res.lines;
  }

  async listFiles(id: string, dir: string): Promise<AgentFileEntry[]> {
    return this.request("GET", `/v1/instances/${AgentClient.id(id)}/files`, { dir });
  }

  async readFile(id: string, path: string): Promise<string> {
    const res = await this.request<{ path: string; content: string }>("GET", `/v1/instances/${AgentClient.id(id)}/file`, { path });
    return res.content;
  }

  async writeFile(id: string, path: string, content: string): Promise<void> {
    await this.request<unknown>("PUT", `/v1/instances/${AgentClient.id(id)}/file`, { path }, { content });
  }

  async jobs(): Promise<AgentJob[]> {
    return this.request("GET", "/v1/jobs");
  }

  async job(jobId: string): Promise<AgentJob> {
    if (!/^[0-9a-f-]{36}$/.test(jobId)) throw new AgentError(400, "invalid job id");
    return this.request("GET", `/v1/jobs/${jobId}`);
  }

  async installSteamcmd(): Promise<AgentJob> {
    return this.request("POST", "/v1/steamcmd/install");
  }
}
