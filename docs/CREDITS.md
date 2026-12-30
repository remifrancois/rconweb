# Credits

## Map pictures (`apps/web/public/maps/`)

Counter-Strike and its maps belong to Valve Corporation and the map authors. The pictures are used
as small previews only. Remove the folder to fall back to plain tiles.

| Game | Source | Licence |
| --- | --- | --- |
| CS2 | In-game screenshots extracted from the game depot by [MurkyYT/cs2-map-icons](https://github.com/MurkyYT/cs2-map-icons) | No licence stated by the repository; Valve content |
| CS 1.6, CS:Source | Screenshots uploaded to the [Counter-Strike Wiki](https://counterstrike.fandom.com) by its contributors (file pages list the authors) | CC BY-SA 3.0 |
| Community maps without a wiki picture (CS 1.6: aim_map, awp_map, cs_deagle5, de_cpl_mill, de_dust2_2x2, de_rotterdam, de_westwood, fy_iceworld, fy_pool_day; CS:S: aim_ag_texture2, aim_map, de_secretlab, de_survivor, de_vertigo, fy_iceworld, fy_pool_day) | 160x120 in-game previews from image.gametracker.com | Not stated |

`apps/web/scripts/fetch-map-images.mjs` rebuilds the folder and `src/lib/map-catalog.json`.

When a game has no picture of a map, the panel shows the same map from another game (for example `de_mirage` on a CS:Source server uses the CS2 picture).

## Fonts

Geist, Inter, Space Grotesk, Oxanium, Orbitron, JetBrains Mono and Atkinson Hyperlegible Next are bundled through [Fontsource](https://fontsource.org), under the SIL Open Font License 1.1.
