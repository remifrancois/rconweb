import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import type { AgentInstanceConfig } from "@rcon/shared";
import { writePrivateFile } from "./fsutil.js";
import { storedInstanceSchema } from "./validation.js";

const fileSchema = z.object({ version: z.literal(1), instances: z.array(storedInstanceSchema) });

/** instances.json in the agent data dir (mode 0600: it holds GSLT tokens). */
export class InstanceStore {
  readonly file: string;
  private items = new Map<string, AgentInstanceConfig>();

  constructor(dataDir: string) {
    this.file = path.join(dataDir, "instances.json");
    if (fs.existsSync(this.file)) {
      const parsed = fileSchema.safeParse(JSON.parse(fs.readFileSync(this.file, "utf8")));
      if (!parsed.success) throw new Error(`${this.file} is invalid`);
      for (const i of parsed.data.instances) this.items.set(i.id, i);
    }
  }

  list(): AgentInstanceConfig[] {
    return [...this.items.values()].sort((a, b) => a.id.localeCompare(b.id));
  }

  get(id: string): AgentInstanceConfig | undefined {
    return this.items.get(id);
  }

  put(cfg: AgentInstanceConfig): void {
    this.items.set(cfg.id, cfg);
    this.save();
  }

  delete(id: string): void {
    this.items.delete(id);
    this.save();
  }

  private save(): void {
    writePrivateFile(this.file, JSON.stringify({ version: 1, instances: this.list() }, null, 2) + "\n");
  }
}
