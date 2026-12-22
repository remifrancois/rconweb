import fs from "node:fs";
import path from "node:path";
import type { LanPublishInfo } from "@rcon/shared";
import { zipStored, type ZipEntry } from "../../lib/zip.js";
import { APP_JS, indexHtml, STYLE_CSS } from "./public-assets.js";
import { buildPublicData, type PublicDeps } from "./public-data.js";
import { LanError } from "./util.js";

export interface PublisherDeps extends PublicDeps {
  /** Data directory; the site goes to <dataDir>/public/<slug>/. Unset (tests, memory db) disables writing. */
  dataDir: string | undefined;
  now?: () => Date;
}

/** Builds the static site files (pure, deterministic for a given state and time). */
export function siteFiles(d: PublicDeps, eventId: number, now: Date): ZipEntry[] {
  const data = buildPublicData(d, eventId, now);
  return [
    { name: "index.html", data: Buffer.from(indexHtml(data)) },
    { name: "style.css", data: Buffer.from(STYLE_CSS) },
    { name: "app.js", data: Buffer.from(APP_JS) },
    { name: "data.json", data: Buffer.from(JSON.stringify(data, null, 2) + "\n") },
  ];
}

export class Publisher {
  constructor(private readonly d: PublisherDeps) {}

  private slug(eventId: number): string {
    const ev = this.d.lan.get(eventId);
    if (!ev) throw new LanError("Event not found", 404);
    return this.d.extras.settings(eventId, ev.name).slug;
  }

  /** Writes the site, replacing each file atomically so a host syncing the folder never sees a half-written file. */
  publish(eventId: number): LanPublishInfo {
    if (!this.d.dataDir) throw new LanError("Publishing needs a data directory", 409);
    const slug = this.slug(eventId);
    const now = this.d.now?.() ?? new Date();
    const dir = path.join(this.d.dataDir, "public", slug);
    fs.mkdirSync(dir, { recursive: true });
    const files = siteFiles(this.d, eventId, now);
    for (const f of files) {
      const tmp = path.join(dir, `.${f.name}.tmp`);
      fs.writeFileSync(tmp, f.data);
      fs.renameSync(tmp, path.join(dir, f.name));
    }
    this.d.extras.markPublished(eventId, now.toISOString());
    return { slug, dir, files: files.map((f) => f.name), publishedAt: now.toISOString() };
  }

  zip(eventId: number): { name: string; data: Buffer } {
    const slug = this.slug(eventId);
    const now = this.d.now?.() ?? new Date();
    const files = siteFiles(this.d, eventId, now).map((f) => ({ ...f, name: `${slug}/${f.name}` }));
    return { name: `${slug}.zip`, data: zipStored(files, now) };
  }
}
