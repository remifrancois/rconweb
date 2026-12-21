// Demo-only stand-in for SteamCMD: prints progress, then creates the server binaries for every game.
import fs from "node:fs";
import path from "node:path";
const args = process.argv.slice(2);
const dir = args[args.indexOf("+force_install_dir") + 1];
const app = args[args.indexOf("+app_update") + 1];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
console.log("Redirecting stderr to 'logs/stderr.txt'");
console.log("[  0%] Checking for available updates...");
console.log("Logging in user 'anonymous' to Steam Public...OK");
for (let p = 5; p <= 100; p += 15) {
  await wait(400);
  console.log(` Update state (0x61) downloading, progress: ${Math.min(p, 100).toFixed(2)} (${p * 31457280} / 3145728000)`);
}
for (const bin of ["hlds_run", "srcds_run", "game/bin/linuxsteamrt64/cs2"]) {
  const f = path.join(dir, bin);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, "#!/bin/sh\n", { mode: 0o755 });
}
for (const cfg of ["cstrike/cfg", "game/csgo/cfg"]) {
  fs.mkdirSync(path.join(dir, cfg), { recursive: true });
  fs.writeFileSync(path.join(dir, cfg, "server.cfg"), 'hostname "Demo server"\nsv_lan 1\n');
}
console.log(`Success! App '${app}' fully installed.`);
