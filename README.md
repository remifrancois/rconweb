# RCON Admin

A modern web panel to control **Counter-Strike 1.6**, **Counter-Strike: Source** and **Counter-Strike 2** dedicated servers, and [many other games](#supported-games). It replaces HLSW and Source Admin Tool with a browser UI built on React, Tailwind CSS and [shadcn/ui](https://ui.shadcn.com).

- Source RCON (TCP) for CSS and CS2, GoldSrc RCON (UDP) for CS 1.6, and the admin protocols of the [other engines](#supported-games)
- Live status of every server (A2S): map, players, bots, ping
- Console with autocomplete and history, shared live between admins
- Players list with kick, ban, IP ban, mute and gag (vanilla, AMX Mod X, SourceMod, CounterStrikeSharp)
- Quick actions: bots, change map, Workshop maps, restart, warmup, pause, game mode, shutdown
- Broadcast a command to many servers
- Multi-user with built-in and custom roles, and an audit log
- Skins: nine colour themes (navy blue, military green, high contrast…), a live colour editor with contrast warnings, a font picker, and themes shared with everyone
- **Matches**: 5v5, 2v2 wingman, 1v1 aim duel. Players type `!ready`; CS2 knife round with `!stay` / `!switch`; LO3 on CSS and 1.6; `!pause`, `!tech`, `!unpause`; live score and winner
- **Live logs**: in-game chat (searchable history), kill feed, scoreboard, raw log
- Config presets (built-in practice, deathmatch, bot training, or your own cfgs)
- Saved messages with auto-repeat, scheduled commands (daily or every X minutes)
- Ban list and unban, Steam profiles with VAC/game bans, GeoIP country flags
- **Server overview** tab: running or down, players, map, ping, version, live score, top players
- **Rank**: kills, deaths, headshots, assists, bomb plays, rounds, weapons and an ELO-style skill per server and overall. Players type `!rank`, `/rank`, `!top` or `!stats`
- **Tournaments**: single elimination, double elimination, round robin groups, Swiss. BO1/BO3/BO5, map veto, seeding, and a **“Start this game”** button that previews and runs the whole RCON workflow on a free server, reads the score from the logs and moves the bracket on
- **LAN events**: servers, player check-in (CSV import), bulk actions, big-screen wall view, schedule with reminders, match calls, seating map, team registrations, rules and news, "Now playing" screen, results archive and a static public page ([docs/LAN-PUBLIC-SITE.md](docs/LAN-PUBLIC-SITE.md))
- **Server manager**: an agent on each game host installs and updates servers with SteamCMD, starts/stops/supervises them, edits cfg files, and adds them to the panel in one click (mutual TLS)
- **Appendix**: CS: Source and CS2 console commands, and how to start your own server, inside the panel
- Plugin command sets (Metamod, SourceMod, AMX Mod X, CounterStrikeSharp), Discord/JSON webhooks, Prometheus metrics, French/English UI, Docker

[docs/ROADMAP.md](docs/ROADMAP.md) lists everything per phase.

## Supported games

Run console commands, change maps, kick or ban players, follow the chat and read the server log. What you can do depends on the engine, and the panel only shows what a game supports.

| Engine | Games | Console | Players, kick | Ban | Change map | Chat and log |
| --- | --- | :-: | :-: | :-: | :-: | :-: |
| GoldSrc | Counter-Strike 1.6 | ✓ | ✓ | ✓ | ✓ | ✓ |
| Source, Source 2 | Counter-Strike: Source, Counter-Strike 2 | ✓ | ✓ | ✓ | ✓ | ✓ |
| Source | Team Fortress 2, Left 4 Dead 2, Garry's Mod | ✓ | ✓ | ✓ | ✓ | – |
| Quake 3 | Quake III Arena | ✓ | ✓ | – | ✓ | – |
| QuakeWorld | QuakeWorld (qwsv, MVDSV, FTE) | ✓ | ✓ | by IP | ✓ | – |
| id Tech 4 | Doom 3, Quake 4 | ✓ | ✓ | – | ✓ | – |
| Medal of Honor | Medal of Honor: Allied Assault | ✓ | ✓ | by IP, permanent, OpenMoHAA only | ✓ | – |
| Refractor | Battlefield 1942 | ✓ | ✓ | ✓ | ✓ | chat only |
| Refractor 2 | Battlefield 2 | ✓ | ✓ | ✓ | ✓ (maps in its list) | chat only, needs ModManager |
| Frostbite | Battlefield: Bad Company 2, Battlefield 3, Battlefield 4 | ✓ | ✓ | ✓ | ✓ | ✓ |
| BattlEye | Arma 3 | ✓ | ✓ | ✓ | ✓ (missions) | ✓ |
| BattlEye | DayZ | ✓ | ✓ | ✓ | – | ✓ |
| Hell Let Loose | Hell Let Loose | ✓ | ✓ | ✓ | ✓ | ✓ |
| Rust (WebRCON) | Rust | ✓ | ✓ | ✓ | – | ✓ |
| PunkBuster UCON | Any game server running PunkBuster | ✓ | ✓ | ✓ | – | log only |
| TrackMania (GBX) | TrackMania Forever, Trackmania (2020) | ✓ | ✓ | permanent only | ✓ | ✓ |
| Minecraft | Minecraft Java | ✓ | ✓ | ✓ | – | – |

- **Status and players only:** Quake Live, Unreal Tournament 99 and 2004. **Tournaments with results typed in by hand:** Warcraft III, Fortnite.
- Matches, rank, live scores, config presets and the server manager are for the Counter-Strike games.
- **Not tried on real servers yet:** QuakeWorld, id Tech 4, Medal of Honor, all Battlefield games, BattlEye, Hell Let Loose, Rust, PunkBuster and TrackMania were only tested against simulated servers. Try them on a test server first, and please [report](https://github.com/remifrancois/rconweb/issues) what you find.
- **Scan servers** finds Source, GoldSrc, Quake III, Unreal Tournament and Minecraft servers. Add the others by address.
- The server form explains what to set up for each engine. [docs/ROADMAP.md](docs/ROADMAP.md) has more detail per game.

## Requirements

- Node.js 22.13 or newer (uses the built-in `node:sqlite`; CI tests 22.13 and 24, the Docker image runs 24)
- pnpm 10

## Quick start

```bash
pnpm install
pnpm build
pnpm start            # http://127.0.0.1:8742
```

Open http://127.0.0.1:8742. The first visit asks you to create the admin account. If the panel can be reached from other machines (`HOST` is not loopback, `PANEL_URL` or `ALLOWED_HOSTS` is set, or it runs in Docker), it also asks for the **setup code** printed in its log at startup.

On an empty panel, a popup then asks what you want to do: start a LAN, start a tournament, or manage a server (pick the game, then enter its IP and RCON password). **Get started** on the dashboard opens it again.

### Development

```bash
pnpm dev              # API on :8742 + Vite on http://127.0.0.1:5173 (with hot reload)
pnpm test             # protocol, parser and API tests
pnpm typecheck
```

No game server at hand? Start a fake CS2 server that speaks RCON and A2S:

```bash
pnpm --filter @rcon/server fake-cs2
```

Then add a server: game **CS2**, host `127.0.0.1`, port `27115`, RCON password `demo-rcon`. Turn on **Live logs** in the server header and start a 5v5 from the **Match** tab: ten fake players ready up, play a knife round and a full match. `FAKE_SPEED=5` makes it faster.

## Configuration

Copy `.env.example` to `.env`.

| Variable | Default | Meaning |
|---|---|---|
| `HOST` | `127.0.0.1` | Interface to listen on |
| `PORT` | `8742` | HTTP port |
| `DATA_DIR` | `./data` | SQLite database and generated keys |
| `RCON_SECRET_KEY` | generated | 64 hex chars used to encrypt RCON passwords |
| `POLL_INTERVAL` | `10` | Seconds between status queries |
| `LOG_HOST` | `127.0.0.1` | Interface of the game log receiver (UDP + HTTP) |
| `LOG_PORT` | `8743` | Log receiver port. `0` disables it |
| `LOG_PUBLIC_ADDRESS` | `LOG_HOST` | Address the game servers send logs to |
| `STEAM_API_KEY` | – | Steam Web API key for avatars and VAC/game bans |
| `GEOIP_DB` | – | Path to a MaxMind GeoLite2-Country `.mmdb` for country flags |
| `METRICS_TOKEN` | – | Enables `GET /metrics` (Prometheus) with `Authorization: Bearer <token>` |
| `ALLOWED_HOSTS` | – | Extra Host names the panel answers to, comma separated |
| `PANEL_URL` | – | Public address behind a reverse proxy, e.g. `https://rcon.example.org` |
| `TRUSTED_PROXIES` | this machine | Proxies whose `X-Forwarded-*` headers are believed (used with `PANEL_URL`) |
| `RETENTION_DAYS` | `0` | Days of chat, audit log and finished matches to keep. `0` keeps everything |

### Live logs

Chat, kill feed, scores and the `!ready` system need the game server to send its log to the panel. The **Live logs** switch sends the right commands:

- CS 1.6: `logaddress_add <ip> <port>` over UDP. Packets are accepted only from the server's IP and port.
- CSS: `sv_logsecret <random>` + `logaddress_add <ip>:<port>` over UDP. Packets must carry the secret.
- CS2: `logaddress_add_http "http://<ip>:<port>/log/<id>/<secret>"` over HTTP.

The panel re-sends these every 5 minutes if a server stops sending logs (for example after a restart).

The default `127.0.0.1` works when the game servers run on the same machine. For game servers on other LAN machines, set `LOG_HOST` and `LOG_PUBLIC_ADDRESS` to the panel's LAN IP. Only the log receiver listens there; the panel stays on `HOST`. Keep `LOG_PORT` closed to the internet.

### Docker

```bash
docker compose up -d                              # http://127.0.0.1:8742
docker compose logs rcon | grep "Setup code"      # needed to create the admin account
```

`compose.yaml` publishes the panel and the log receiver on `127.0.0.1` only and keeps data in the `rcon-data` volume. If game servers on other machines must send logs, publish port 8743 on the Docker host's LAN IP and set `LOG_PUBLIC_ADDRESS` (see the comments in `compose.yaml`).

### Behind an HTTPS reverse proxy (VPS)

An SSH tunnel is the safest way in. If you need a public address, keep `HOST=127.0.0.1`, set `PANEL_URL=https://rcon.example.org` and let a proxy on the same machine handle TLS. With [Caddy](https://caddyserver.com):

```
rcon.example.org {
  reverse_proxy 127.0.0.1:8742
}
```

Restrict the address to your own IPs or a VPN when you can, and never open port 8742 itself.

### Online demo

`pnpm --filter @rcon/web build:demo` builds a static demo with fake data and no server. [docs/AMPLIFY.md](docs/AMPLIFY.md) explains how to host it.

## Tournaments

1. **Tournaments → New tournament**: format, series length, map pool, config preset, server pool, players per team, knife round, demos, auto next map.
2. Add the teams (one per line, best seed first) and click **Generate bracket**.
3. Open a match: run the **map veto** (bans and picks per team, decider automatic), then **Preview RCON workflow** to see every command, and **Start this game**. On the server, the panel:
   - turns on live logs if needed and prepares GOTV (`tv_enable 1`) before the map load,
   - changes the map and waits for it, applies the config, sets `mp_teamname_1/2`, the password and the hostname, and starts the demo,
   - opens warmup and waits for every player's `!ready`, then plays the knife round (CS2) or LO3 (CSS / 1.6).
4. When the game ends, the score is recorded, the demo stops and the next map of the series starts by itself on the same server. The winner moves on in the bracket. Results can also be entered or corrected by hand.

## Server manager (agent)

The agent (`apps/agent`) runs on each game host. The panel is its only client, over HTTPS with mutual TLS: the panel generates a private CA (`DATA_DIR/agent-pki.json`) and issues one certificate per agent.

1. **Server manager → Add agent**: enter an id and its URL (`https://<host LAN IP>:8744`) and download the enrollment bundle. It contains the agent's private key: copy it to the host privately.
2. On the game host:
   ```bash
   pnpm install && pnpm --filter @rcon/agent build
   node apps/agent/dist/index.js enroll rcon-agent-<id>.bundle.json
   node apps/agent/dist/index.js --config agent.json   # listenHost = the host's LAN IP
   ```
3. Back in the panel: install SteamCMD, add a server (game, port, map, slots, GSLT), **Install**, **Start**, then **Add to panel**. That writes a random `rcon_password` into `server.cfg` and creates the RCON server entry.

See [apps/agent/README.md](apps/agent/README.md) for the agent's config, API and security model. Keep port 8744 on your LAN.

## Server setup

Set an RCON password in each game server's `server.cfg`:

```
rcon_password "a-long-random-password"
```

- **CS2 / CSS**: RCON uses the game port over TCP (default 27015). If a CS2 server does not answer RCON, add `-usercon` to its launch options.
- **CS 1.6**: RCON uses the game port over UDP. The password travels in clear text, so keep it on your LAN or a VPN.
- **Other games**: the RCON password setting and port differ. Pick the game in the server form and follow the note shown there.
- Bots in CS 1.6 need ZBot or POD-Bot installed.
- Mute and gag need an admin plugin. Pick the plugin in the server settings so the panel sends the right commands.

## Security model

The panel holds the RCON password of every server, so treat it like a root console.

- It listens on **127.0.0.1 only** by default. To use it from another machine, use an SSH tunnel: `ssh -L 8742:127.0.0.1:8742 you@panel-host`. If you set `HOST` to another address, the panel prints a warning at startup.
- The first admin account can only be created with the setup code from the panel's log, unless the panel is reachable from its own machine only.
- Local accounts with scrypt-hashed passwords; trivial passwords are refused. Sessions are stored in SQLite, with `HttpOnly` and `SameSite=Strict` cookies (`Secure` with an https `PANEL_URL`). They end after 7 days without use and 30 days in any case. Logins are rate-limited.
- Changing a password or role, deleting a user or signing out ends the matching sessions and their live feeds at once. Everyone can change their own password.
- Built-in roles: **admin** (everything), **operator** (servers, matches, tournaments and LAN events day to day), **viewer** (read-only: no console output, raw logs, join passwords or team contacts).
- Custom roles: on **Roles** (under Users) an admin picks what each role may do, permission by permission. Five are ready to use: LAN administrator, Tournament admin, Referee, Moderator, Server technician. Only admins manage users and roles, and changes apply at once.
- Without the *Unrestricted console* permission nobody can stop servers, change RCON access, load plugins or create in-game admins, in the console, in presets or in schedules. This is a block list against mistakes and obvious bypasses, not a sandbox: only give console access to people you trust with your servers.
- RCON passwords are encrypted with AES-256-GCM. The key lives in `DATA_DIR/secret.key` (mode 600) or in `RCON_SECRET_KEY`. Passwords are never sent back to the browser.
- Requests with an unknown `Host` header are rejected (DNS-rebinding protection). Cross-origin writes and WebSocket upgrades are rejected (CSRF protection).
- Quick-action parameters are validated per type, so a map name or reason can't inject a second console command.
- Every command, moderation action, login and config change goes to the audit log. RCON passwords, log secrets and Steam tokens are blanked there and in console output.
- The status poller uses each game's public status query, without a password. Hell Let Loose, PunkBuster and TrackMania have none, so it uses the admin connection there. Automatic jobs (log keeper) skip servers whose last RCON login failed, so the panel won't trip `sv_rcon_maxfailures` bans.
- The log receiver only accepts lines from enabled servers that prove who they are (per-server secret, or source address for CS 1.6). It never accepts commands.
- Scheduled commands run unattended, so creating them needs its own permission, which the operator and viewer roles don't have. The same goes for the server manager, tournament setup and webhooks.
- Agents: mutual TLS with a CA private to your panel, pinned on both sides; the agent checks the panel's certificate name and the panel only accepts the last certificate it issued to that agent. No shell is ever used to launch processes, launch arguments are validated, and the file editor is limited to cfg, mapcycle and motd files.
- Webhook URLs (they contain tokens) are encrypted at rest and never returned to the browser; Discord webhooks must point at discord.com.
- `/metrics` is off unless `METRICS_TOKEN` is set.

Known limits: there is no two-factor authentication, almost every game sends the RCON password in clear text or weakly protected (it is hashed on Battlefield 2, Frostbite and modern QuakeWorld servers), so keep RCON on a LAN or a VPN, and anyone who can read `DATA_DIR` can read everything in it.

Found a vulnerability? See [SECURITY.md](SECURITY.md).

## Project layout

```
apps/server     Fastify API, RCON/A2S protocols, logs, matches, tournaments, rank, SQLite, WebSocket
apps/web        React + Vite + Tailwind CSS v4 + shadcn/ui (English / French)
apps/agent      Server manager agent for game hosts (SteamCMD, supervision, mTLS)
packages/shared Types, game profiles, presets, tournament engine, agent API contract
docs/           Roadmap, LAN public page, static demo hosting, credits
```

Game-specific commands live in `packages/shared/src/games.ts`. Contributions with better per-game commands are welcome: see [CONTRIBUTING.md](CONTRIBUTING.md).

## Credits

Protocol references: [Valve Source RCON Protocol](https://developer.valvesoftware.com/wiki/Source_RCON_Protocol) and [Server queries](https://developer.valvesoftware.com/wiki/Server_queries). Inspired by HLSW, [Source Admin Tool](https://github.com/Drifter321/admintool) and [fpaezf's CS dedicated server admin tool](https://github.com/fpaezf/Counter-Strike-dedicated-server-admin-tool).

## License

[MIT](LICENSE) for the code. The map pictures in `apps/web/public/maps/` belong to their authors and are not covered by it: see [docs/CREDITS.md](docs/CREDITS.md).

This project is not affiliated with or endorsed by Valve or any other game publisher.
