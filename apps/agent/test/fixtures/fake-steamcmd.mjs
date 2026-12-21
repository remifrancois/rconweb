// Fake SteamCMD for tests. Reads <install dir>/fake-steamcmd.json: { "failTimes": n, "binary": "hlds_run" }.
// Fails (exit 1) for the first n runs, then creates <install dir>/<binary> and exits 0.
import fs from "node:fs";
import path from "node:path";
const args = process.argv.slice(2);
const dir = args[args.indexOf("+force_install_dir") + 1];
console.log(`fake steamcmd ${args.join(" ")}`);
const ctlFile = path.join(dir, "fake-steamcmd.json");
const ctl = fs.existsSync(ctlFile) ? JSON.parse(fs.readFileSync(ctlFile, "utf8")) : {};
const countFile = path.join(dir, "fake-steamcmd.count");
const count = fs.existsSync(countFile) ? Number(fs.readFileSync(countFile, "utf8")) : 0;
fs.writeFileSync(countFile, String(count + 1));
if (count < (ctl.failTimes ?? 0)) {
  console.log("ERROR! Failed to install app (fake)");
  process.exit(1);
}
const binary = path.join(dir, ctl.binary ?? "hlds_run");
fs.mkdirSync(path.dirname(binary), { recursive: true });
fs.writeFileSync(binary, "#!/bin/sh\n", { mode: 0o755 });
console.log("Success! App fully installed (fake)");
