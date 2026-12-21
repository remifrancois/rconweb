import fs from "node:fs";
import path from "node:path";
import type { JobContext } from "./jobs.js";

const CDN = "https://steamcdn-a.akamaihd.net/client/installer";
const MAX_DOWNLOAD_BYTES = 64 * 1024 * 1024;

export function steamcmdDir(dataDir: string): string {
  return path.join(dataDir, "steamcmd");
}

/** Where the downloaded SteamCMD entry point lives for this platform. */
export function steamcmdBinary(dataDir: string, platform: NodeJS.Platform): string {
  return path.join(steamcmdDir(dataDir), platform === "win32" ? "steamcmd.exe" : "steamcmd.sh");
}

export function steamcmdArchive(platform: NodeJS.Platform): string {
  if (platform === "win32") return "steamcmd.zip";
  if (platform === "darwin") return "steamcmd_osx.tar.gz";
  return "steamcmd_linux.tar.gz";
}

/** PowerShell single-quoted string literal. */
const psQuote = (s: string) => `'${s.replace(/'/g, "''")}'`;

/** Downloads and extracts SteamCMD into `<dataDir>/steamcmd`. Returns the entry point path. */
export async function downloadSteamcmd(dataDir: string, platform: NodeJS.Platform, ctx: JobContext): Promise<string> {
  const dir = steamcmdDir(dataDir);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const archiveName = steamcmdArchive(platform);
  const url = `${CDN}/${archiveName}`;
  ctx.log(`downloading ${url}`);
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(5 * 60_000) });
  if (!res.ok || !res.body) throw new Error(`download failed: HTTP ${res.status}`);
  const chunks: Uint8Array[] = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.byteLength;
    if (total > MAX_DOWNLOAD_BYTES) throw new Error("download too large");
    chunks.push(chunk);
  }
  const archive = path.join(dir, archiveName);
  fs.writeFileSync(archive, Buffer.concat(chunks), { mode: 0o600 });
  ctx.log(`downloaded ${total} bytes, extracting`);

  const { code } =
    platform === "win32"
      ? await ctx.run("powershell.exe", [
          "-NoProfile",
          "-NonInteractive",
          "-Command",
          `Expand-Archive -LiteralPath ${psQuote(archive)} -DestinationPath ${psQuote(dir)} -Force`,
        ])
      : await ctx.run("tar", ["-xzf", archive, "-C", dir]);
  if (code !== 0) throw new Error(`extraction failed (exit code ${code ?? "null"})`);
  fs.rmSync(archive, { force: true });
  const bin = steamcmdBinary(dataDir, platform);
  if (!fs.existsSync(bin)) throw new Error(`extraction did not produce ${path.basename(bin)}`);
  ctx.log(`SteamCMD installed at ${bin}`);
  return bin;
}
