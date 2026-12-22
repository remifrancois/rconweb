// One-off helper: downloads in-game map screenshots into public/maps/<game>/<map>.jpg and writes
// src/lib/map-catalog.json. Re-run to refresh. Images are © Valve / the map authors (previews only).
//   cs2  : in-game screenshots (1920x1080) from github.com/MurkyYT/cs2-map-icons (images/thumbs),
//          pass that repo's images/thumbs folder as argv[2]. Resized to 480x270.
//   cs16 : screenshots from the Counter-Strike Fandom wiki (CC BY-SA), first "<map>.jpg|png" found.
//   css  : screenshots from the same wiki (curated names below); maps without one fall back to the
//          160x120 image.gametracker.com preview.
// usage: node scripts/fetch-map-images.mjs /path/to/cs2-map-icons/images/thumbs   (macOS: uses `sips`)
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pub = path.join(root, "public/maps");
const WIKI = "https://counterstrike.fandom.com/api.php";
const UA = { "User-Agent": "rcon-map-images/1.0 (open-source CS RCON panel)" };
const catalog = { cs16: [], css: [], cs2: [] };
for (const g of Object.keys(catalog)) {
  fs.rmSync(path.join(pub, g), { recursive: true, force: true });
  fs.mkdirSync(path.join(pub, g), { recursive: true });
}

const CS16 = "as_oilrig as_tundra cs_747 cs_assault cs_backalley cs_estate cs_havana cs_italy cs_militia cs_office cs_siege cs_deagle5 de_aztec de_cbble de_chateau de_dust de_dust2 de_inferno de_nuke de_piranesi de_prodigy de_storm de_survivor de_torn de_train de_vegas de_vertigo de_cpl_mill de_cpl_strike de_tuscan de_season de_rotterdam de_dust2_2x2 es_jail fy_iceworld fy_pool_day aim_map awp_map aim_ag_texture2 aim_ak-colt de_westwood de_airstrip".split(" ");
const CSS = "cs_assault cs_compound cs_havana cs_italy cs_militia cs_office de_aztec de_cbble de_chateau de_dust de_dust2 de_inferno de_nuke de_piranesi de_port de_prodigy de_tides de_train de_vertigo de_secretlab de_survivor fy_iceworld aim_map aim_ag_texture2 fy_pool_day".split(" ");
const CSS_WIKI = {
  de_dust: "CSS_De_dust.jpg", de_dust2: "CSS_Dust2_Middle.jpg", de_inferno: "CSS_Inferno_Middle.jpg", cs_italy: "CSS_Italy_CT_spawn.jpg",
  cs_militia: "CSS_Militia_front_yard.jpg", de_cbble: "Css_cbble_big.jpg", de_chateau: "Css_chateau_big.jpg", cs_compound: "Css_compound_big.jpg",
  cs_havana: "Css_havana_big.jpg", de_piranesi: "Css_piranesi_big.jpg", de_port: "Css_port_big.jpg", de_prodigy: "Css_prodigy_big.jpg", de_tides: "Css_tides_big.jpg",
  de_aztec: "De_aztec_css.jpg", de_nuke: "Nuke_bombsite_a_css.jpg", de_train: "De_train_css_first_person_view.png",
  cs_office: "Cs_office_css_first_person_view.png", cs_assault: "Cs_assault_css_first_person_view.png",
};

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "maps-"));
async function save(url, out, w, h) {
  if (!url) return false;
  const res = await fetch(url, { headers: { ...UA, Referer: "https://counterstrike.fandom.com/" } });
  if (!res.ok) return false;
  const raw = path.join(tmp, "dl");
  fs.writeFileSync(raw, Buffer.from(await res.arrayBuffer()));
  const args = h ? ["-z", String(h), String(w)] : ["-Z", String(w)];
  execFileSync("sips", [...args, "-s", "format", "jpeg", "-s", "formatOptions", "72", raw, "--out", out], { stdio: "ignore" });
  return true;
}
/** Direct (static CDN) URL of a wiki file: Special:FilePath answers 403 to scripts. */
async function wikiFile(name) {
  const u = `${WIKI}?${new URLSearchParams({ action: "query", format: "json", titles: `File:${name}`, prop: "imageinfo", iiprop: "url" })}`;
  const d = await (await fetch(u, { headers: UA })).json();
  return Object.values(d.query.pages)[0]?.imageinfo?.[0]?.url ?? "";
}

async function wikiImagesFor(map) {
  const prefix = map[0].toUpperCase() + map.slice(1);
  const u = `${WIKI}?${new URLSearchParams({ action: "query", format: "json", list: "allimages", aiprefix: prefix, ailimit: "100", aiprop: "size|url" })}`;
  const d = await (await fetch(u, { headers: UA })).json();
  return d.query.allimages.filter((i) => i.width >= 800);
}

// ---- CS 1.6: "<Map>.jpg" (1600px) or "<Map>.png" (1024px) from the wiki, else the first big shot of that map
for (const m of CS16) {
  const imgs = await wikiImagesFor(m);
  const re = (ext) => new RegExp(`^${m}\\.${ext}$`, "i");
  const pick = imgs.find((i) => re("jpg").test(i.name)) ?? imgs.find((i) => re("png").test(i.name)) ?? imgs.find((i) => new RegExp(`^${m}0\\d+.*\\.(png|jpg)$`, "i").test(i.name));
  if (pick && (await save(pick.url, path.join(pub, "cs16", `${m}.jpg`), 480, 360))) catalog.cs16.push(m);
  else if (await save(`https://image.gametracker.com/images/maps/160x120/cs/${m}.jpg`, path.join(pub, "cs16", `${m}.jpg`), 160)) catalog.cs16.push(m);
}

// ---- CS:Source
for (const m of CSS) {
  const f = CSS_WIKI[m];
  if (f && (await save(await wikiFile(f), path.join(pub, "css", `${m}.jpg`), 480, 270))) catalog.css.push(m);
  else if (await save(`https://image.gametracker.com/images/maps/160x120/css/${m}.jpg`, path.join(pub, "css", `${m}.jpg`), 160)) catalog.css.push(m);
}

// ---- CS2
const thumbs = process.argv[2];
if (thumbs) {
  for (const f of fs.readdirSync(thumbs).filter((f) => /^[a-z]+_[a-z0-9_]+_png\.png$/.test(f) && !/_\d_png\.png$/.test(f) && !f.startsWith("lobby_")).sort()) {
    const n = f.replace(/_png\.png$/, "");
    execFileSync("sips", ["-z", "270", "480", "-s", "format", "jpeg", "-s", "formatOptions", "70", path.join(thumbs, f), "--out", path.join(pub, "cs2", `${n}.jpg`)], { stdio: "ignore" });
    catalog.cs2.push(n);
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
fs.writeFileSync(path.join(root, "src/lib/map-catalog.json"), JSON.stringify(catalog, null, 1) + "\n");
console.log(Object.fromEntries(Object.entries(catalog).map(([k, v]) => [k, v.length])));
