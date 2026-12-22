// One-off helper: downloads map preview images into public/maps/<game>/<map>.jpg and writes
// src/lib/map-catalog.json. Run again to refresh. Images are © Valve / their authors and come from:
//   cs16, css : image.gametracker.com (160x120 previews; a map is listed only if an image exists)
//   cs2       : github.com/MurkyYT/cs2-map-icons (icons extracted from the game depot), resized to 320px
// usage: node scripts/fetch-map-images.mjs /path/to/cs2-map-icons/images
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pub = path.join(root, "public/maps");
const catalog = { cs16: [], css: [], cs2: [] };

const CS16 = "as_oilrig as_tundra cs_747 cs_assault cs_backalley cs_estate cs_havana cs_italy cs_militia cs_office cs_siege cs_deagle5 de_aztec de_cbble de_chateau de_dust de_dust2 de_inferno de_nuke de_piranesi de_prodigy de_storm de_survivor de_torn de_train de_vegas de_vertigo de_cpl_mill de_cpl_strike de_tuscan de_season de_rotterdam de_dust2_2x2 es_jail fy_iceworld fy_pool_day aim_map awp_map aim_ag_texture2 aim_ak-colt de_westwood de_airstrip de_cobble de_nuke_2k".split(" ");
const CSS = "cs_assault cs_compound cs_havana cs_italy cs_militia cs_office de_aztec de_cbble de_chateau de_dust de_dust2 de_inferno de_nuke de_piranesi de_port de_prodigy de_tides de_train de_vertigo de_secretlab de_survivor fy_iceworld aim_map aim_ag_texture2 fy_pool_day".split(" ");

async function gt(game, dir, names) {
  for (const n of names) {
    const res = await fetch(`https://image.gametracker.com/images/maps/160x120/${dir}/${n}.jpg`);
    if (!res.ok) continue;
    fs.writeFileSync(path.join(pub, game, `${n}.jpg`), Buffer.from(await res.arrayBuffer()));
    catalog[game].push(n);
  }
}
await gt("cs16", "cs", CS16);
await gt("css", "css", CSS);

const icons = process.argv[2];
if (icons) {
  for (const f of fs.readdirSync(icons).filter((f) => f.endsWith(".png")).sort()) {
    const n = f.replace(/\.png$/, "");
    if (n.startsWith("lobby_")) continue;
    execFileSync("sips", ["-Z", "320", "-s", "format", "jpeg", "-s", "formatOptions", "72", path.join(icons, f), "--out", path.join(pub, "cs2", `${n}.jpg`)], { stdio: "ignore" });
    catalog.cs2.push(n);
  }
}
fs.writeFileSync(path.join(root, "src/lib/map-catalog.json"), JSON.stringify(catalog, null, 1) + "\n");
console.log(Object.fromEntries(Object.entries(catalog).map(([k, v]) => [k, v.length])));
