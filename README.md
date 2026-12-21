# RCON Admin

A modern web panel to control **Counter-Strike 1.6**, **Counter-Strike: Source** and **Counter-Strike 2** dedicated servers. It replaces HLSW and Source Admin Tool with a browser UI built on React, Tailwind CSS and [shadcn/ui](https://ui.shadcn.com).

- Source RCON (TCP) for CSS and CS2, GoldSrc RCON (UDP) for CS 1.6
- Live status of every server (A2S): map, players, bots, ping
- Console with autocomplete and history, shared live between admins
- Players list with kick, ban, IP ban, mute and gag (vanilla, AMX Mod X, SourceMod, CounterStrikeSharp)
- Quick actions: bots, change map, Workshop maps, restart, warmup, pause, game mode, shutdown
- Broadcast a command to many servers
- Multi-user with roles and an audit log

See [docs/ROADMAP.md](docs/ROADMAP.md) for match presets (5v5, 1v1, practice), tournaments (single and double elimination, round robin, Swiss), LAN management and the server manager agent.

## Requirements

- Node.js 22.13 or newer (uses the built-in `node:sqlite`)
- pnpm 10

## Quick start

```bash
pnpm install
pnpm build
pnpm start            # http://127.0.0.1:8742
```

Open http://127.0.0.1:8742. The first visit asks you to create the admin account.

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

Then add a server: game **CS2**, host `127.0.0.1`, port `27115`, RCON password `demo-rcon`.

## Configuration

Copy `.env.example` to `.env`.

| Variable | Default | Meaning |
|---|---|---|
| `HOST` | `127.0.0.1` | Interface to listen on |
| `PORT` | `8742` | HTTP port |
| `DATA_DIR` | `./data` | SQLite database and generated keys |
| `RCON_SECRET_KEY` | generated | 64 hex chars used to encrypt RCON passwords |
| `POLL_INTERVAL` | `10` | Seconds between status queries |

## Server setup

Set an RCON password in each game server's `server.cfg`:

```
rcon_password "a-long-random-password"
```

- **CS2 / CSS**: RCON uses the game port over TCP (default 27015). If a CS2 server does not answer RCON, add `-usercon` to its launch options.
- **CS 1.6**: RCON uses the game port over UDP. The password travels in clear text, so keep it on your LAN or a VPN.
- Bots in CS 1.6 need ZBot or POD-Bot installed.
- Mute and gag need an admin plugin. Pick the plugin in the server settings so the panel sends the right commands.

## Security model

The panel holds the RCON password of every server, so treat it like a root console.

- It listens on **127.0.0.1 only** by default. To use it from another machine, use an SSH tunnel: `ssh -L 8742:127.0.0.1:8742 you@panel-host`. If you set `HOST` to another address, the panel prints a warning at startup.
- Local accounts with scrypt-hashed passwords. Sessions are stored in SQLite, with `HttpOnly` and `SameSite=Strict` cookies. Logins are rate-limited.
- Roles: **admin** (everything), **operator** (console, actions, moderation, broadcast), **viewer** (status and public player list only).
- RCON passwords are encrypted with AES-256-GCM. The key lives in `DATA_DIR/secret.key` (mode 600) or in `RCON_SECRET_KEY`. Passwords are never sent back to the browser.
- Requests with an unknown `Host` header are rejected (DNS-rebinding protection). Cross-origin writes and WebSocket upgrades are rejected (CSRF protection).
- Quick-action parameters are validated per type, so a map name or reason can't inject a second console command.
- Every command, moderation action, login and config change goes to the audit log.
- The status poller only uses A2S. A wrong RCON password is never retried automatically, so the panel won't trip `sv_rcon_maxfailures` bans.

## Project layout

```
apps/server     Fastify API, RCON/A2S protocols, SQLite, WebSocket
apps/web        React + Vite + Tailwind CSS v4 + shadcn/ui
packages/shared Types, game profiles, quick actions, moderation templates
docs/           Roadmap
```

Game-specific commands live in `packages/shared/src/games.ts`. Contributions with better per-game commands are welcome.

## Credits

Protocol references: [Valve Source RCON Protocol](https://developer.valvesoftware.com/wiki/Source_RCON_Protocol) and [Server queries](https://developer.valvesoftware.com/wiki/Server_queries). Inspired by HLSW, [Source Admin Tool](https://github.com/Drifter321/admintool) and [fpaezf's CS dedicated server admin tool](https://github.com/fpaezf/Counter-Strike-dedicated-server-admin-tool).

## License

MIT
