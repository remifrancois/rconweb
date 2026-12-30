# Static demo on AWS Amplify Hosting

The `demo` branch builds a **static demo**: the React app with a browser-side mock API
(`apps/web/src/demo/`). There is no server, no database and no RCON traffic. A top banner says
"FOR DEMO ONLY · CANNOT MANAGE SERVERS · DEPLOY LOCALLY OR TO A VPS", and anyone can click "Enter demo mode" (that is the demo bypass). Nothing is saved.

## Create the app

1. Amplify console → Create new app → GitHub → `remifrancois/rconweb`, branch **`demo`**.
2. Build settings: Amplify detects `amplify.yml` at the repo root. Leave "monorepo" unchecked.
3. Access control: none needed (public demo, fake data). Do not connect `main`: it would build the
   real panel UI, which needs a backend.
4. Optional rewrite (Rewrites and redirects), instead of the built-in `404.html` fallback:
   source `</^[^.]+$|\.(?!(css|gif|ico|jpg|js|png|txt|svg|woff|woff2|ttf|map|json|webmanifest)$)([^.]+$)/>`,
   target `/index.html`, type `200 (Rewrite)`.

## Refresh the fake data

```bash
pnpm demo                                  # terminal 1, wait ~2 min
node apps/web/scripts/snapshot-demo.mjs    # terminal 2, rewrites apps/web/src/demo/snapshot.json
```

## Local check

```bash
pnpm --filter @rcon/web build:demo && pnpm --filter @rcon/web preview
```

## Map pictures

`apps/web/public/maps/` holds preview images for CS 1.6, CS:Source and CS2 maps
(`apps/web/scripts/fetch-map-images.mjs`). The images belong to Valve and the map authors; they are
used here as previews only. Remove the folder to fall back to plain tiles.
