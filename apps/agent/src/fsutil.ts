import fs from "node:fs";
import path from "node:path";

/** Writes a file atomically with owner-only permissions (tmp file + rename). */
export function writePrivateFile(file: string, content: string): void {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const tmp = path.join(dir, `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmp, content, { mode: 0o600, flag: "wx" });
  try {
    fs.renameSync(tmp, file);
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw e;
  }
  // rename keeps the tmp file's mode, but enforce it in case of an odd umask/filesystem.
  if (process.platform !== "win32") fs.chmodSync(file, 0o600);
}
