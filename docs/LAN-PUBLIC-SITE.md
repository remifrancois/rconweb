# LAN public page

The panel holds the RCON password of every server, so it must never be reachable from the internet.
To show an event to the public, the panel **exports a static, read-only site** that you can host anywhere.
Nothing is deployed for you.

## Publish

On the event page, tab "Results & public page" (admin only):

- **Publish now** writes the site to `<data dir>/public/<event-slug>/` (`DATA_DIR`, default `./data`).
  The slug is the event name plus its id, for example `spring-lan-3`.
- **Download .zip** returns the same files as one archive (stored zip, no compression, generated without a dependency).
- **Auto-publish** (event settings, minutes, 0 = off) rewrites the folder from the scheduler tick (every 20 s) when that many minutes have passed since the last publish. It stops when the event is closed. Files are replaced one by one through a temporary name, so a sync tool never sees a half-written file.

API: `POST /api/lan/:id/publish` and `GET /api/lan/:id/public.zip` (admin).

## Files

| File | Content |
|---|---|
| `index.html` | The page, with the data embedded so it also works when opened from disk (`file://`) |
| `style.css`, `app.js` | Black and white responsive layout; `app.js` builds the page with DOM text nodes (no `innerHTML`) |
| `data.json` | The same data. When served over HTTP(S), the page re-fetches it every 60 s |

A Content-Security-Policy meta tag limits the page to its own files.

## What is in it

Event name, venue and dates; schedule (with a now / next marker); rules and announcements (parsed from the safe Markdown subset);
accepted teams with tag and player names; seating (seat, player name, team); brackets and standings of the event's started tournaments;
live scores of matches in progress (labelled "Server A", "Server B"); the last five match calls; podiums, event MVP, best K/D and best headshot rate.
When the event is closed, results come from the frozen archive.

## What is never in it

- SteamIDs in any format, IP addresses (IPv4 or IPv6), server names, hosts, ports, RCON data
- Team contacts, registration notes, panel user names, audit data, webhook URLs
- Demo names, rank tables, the bulk-action console
- MVP candidates outside the event's players, unless no player of the event has a SteamID (then everyone seen on its servers competes)

On top of leaving these fields out, every string of the export is scrubbed: SteamID and IP patterns typed by hand into a team name,
announcement or schedule text are replaced by "…". `apps/server/test/lan-extras.test.ts` checks the generated files for the RCON password, host, port,
server name, SteamIDs (several formats), IP addresses, contact and user names. Still read the page before sharing the link: player names and free text are published as typed.

## Hosting

Copy or sync the folder to any static host. Examples (run them yourself):

```sh
# Amazon S3 (static website hosting or CloudFront in front)
aws s3 sync "$DATA_DIR/public/spring-lan-3/" s3://my-bucket/spring-lan-3/ --delete

# GitHub Pages: copy the folder into the branch served by Pages and push
# Any web server: rsync -a --delete "$DATA_DIR/public/spring-lan-3/" host:/var/www/lan/
```

A cron job or a file sync can run next to the auto-publish setting. Serve `data.json` with a short cache (or none) so the 60-second refresh sees new data.
