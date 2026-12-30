# Roadmap

The in-app page `/roadmap` shows a short version of this file. Keep both in sync.

## Phase 1: Core RCON (v0.1, available)

| Feature | Notes |
|---|---|
| Server list | Groups (LAN, Scrims…), live A2S status every `POLL_INTERVAL` s, map, players/max, bots, ping |
| RCON protocols | Source RCON over TCP (CSS, CS:GO, CS2), with multi-packet responses. GoldSrc challenge RCON over UDP (CS 1.6), with split packets |
| A2S | `A2S_INFO` (Source `I` and GoldSrc `m` formats, challenge handling), `A2S_PLAYER` |
| Console | Per-game command autocomplete, history (↑/↓), output shared live over WebSocket |
| Players | `status` parsers for CS 1.6, CSS/CS:GO and CS2; A2S fallback; score merge |
| Moderation | Kick, ban (ID), ban IP, mute, gag. Commands depend on the game and admin plugin (vanilla, AMX Mod X, SourceMod, CounterStrikeSharp + CS2-SimpleAdmin) |
| Quick actions | Change map, Workshop map/collection, restart, warmup, pause, swap teams, bots (add/quota/difficulty/kick), CS2 game mode, password, exec, shutdown |
| Maps | Stock lists, `maps *` from the server, one-click change level |
| Broadcast | One command to many servers, per-server result |
| Security | Local accounts (scrypt), sessions in SQLite, roles admin/operator/viewer, audit log, RCON passwords AES-256-GCM at rest, loopback bind, Host and Origin checks. See the README's security model |

## Phase 2: Match operations (v0.2, available)

| Feature | Notes |
|---|---|
| Built-in presets | 5v5 (CS2 MR12 + OT; CSS/1.6 MR15), 2v2 wingman (CS2), 1v1 aim duel, practice/nades, deathmatch (CS2), bot training |
| Saved presets | Per-game cfg bodies in the DB; copy a built-in one to tune it. Applied in `;`-joined batches |
| Log receiver | UDP for CS 1.6 (source address) and CSS (`sv_logsecret`), HTTP for CS2 (`logaddress_add_http` with per-server token). Log keeper re-points servers that went quiet |
| Live state | Chat (stored, searchable), kill feed, CT/T score, K/D/HS per player, raw log view |
| Match manager | Warmup with `!ready`/`!unready` and reminders; CS2 knife round with `!stay`/`!switch`; LO3 on CSS/1.6; `!pause`/`!tech`/`!unpause` (both teams); manual halftime on CSS/1.6; score via player rosters, so side swaps are followed; end on CS2 "Game Over" or win limit; admin force-start, skip, fix sides, end; survives panel restarts |
| Messages | Saved announcements, send now or every X minutes |
| Scheduler | Daily HH:MM (skipped if missed by more than 1 h) or every X minutes; admin only |
| Bans | `listid`/`listip`, unban via vanilla commands or the admin plugin |
| Enrichment | Steam Web API (avatar, profile, VAC/game bans; SteamIDs taken from logs for CS2) and local MaxMind GeoIP |

Moved to phase 3: plugin command sets (Metamod, SourceMod, AMX Mod X, CounterStrikeSharp plugin lists and reloads).

## Phase 3: Tournaments, LAN and server manager (v1.0, available)

### Tournaments
| Feature | Notes |
|---|---|
| Formats | Single elimination (standard seeding, byes, optional third place), double elimination (lower bracket drop-ins rotated to avoid rematches, grand final with optional reset), round robin (snake-seeded groups, circle schedule), Swiss (score groups, no rematches, byes, Buchholz) |
| Series | BO1 / BO3 / BO5, separate length for the final(s) |
| Veto | BO1: alternate bans to a decider. BO3: ban, ban, pick, pick, bans, decider. BO5: ban, ban, 4 picks, decider |
| Standings | Points, Buchholz (Swiss), head-to-head, map and round difference, seed |
| Start this game | Preview and run: logs on, GOTV, changelevel (waits for the map), config, team names, password, hostname, demo, warmup, `!ready` × players, knife (CS2 BO1 / decider) or LO3 |
| Results | Read from the logs at game over (sides tracked by roster), next map auto-launched, demo stopped, bracket progression, manual entry and corrections (blocked once dependent matches started) |
| Webhooks | Series and tournament results |

### LAN events
- Event with venue, dates, servers; player list with check-in and CSV import; bulk say / command / restart / preset / logs on
- Wall view (`/wall/:id`): clock, check-in count, every server's live score, brackets of linked tournaments, full screen; now also the highlighted match calls, the schedule (now / next / later), news and a read-only room plan
- See "LAN event management" below for the schedule, match calls, seating, registrations, rules, results and public page

### LAN event management (phase 5, available)
| Feature | Notes |
|---|---|
| Schedule | Timeline items (doors, check-in close, tournament round linked to a tournament and match, break, final, prize-giving, custom). Optional "announce N minutes before": an in-game `say` on the event's servers and the `lan.schedule` webhook. Fired by the scheduler tick (every 20 s), claimed in the database before sending, so each reminder fires once and survives restarts. A reminder missed by more than 2 minutes (panel down) is dropped. Changing the time or the reminder re-arms it |
| Match calls | "Team A vs Team B -> server X, seats C1-C5" from a tournament match or free text. In-game `say` on that server (or all event servers), highlighted on the wall until acknowledged or the delay (1-120 min) ends, `lan.matchcall` webhook, history on the event page. Seats come from the players' seats unless typed |
| Seating | Rows x columns room plan per event (up to 26 x 40, seats "A1"..), click or drag to seat players or fill a row with a team, swaps, atomic validation (grid bounds, duplicates), team shown by grey level and tag, read-only plan on the wall |
| Registrations | Teams with a roster of names and SteamIDs in any format (`STEAM_0:x:y`, `[U:1:n]`, 64-bit). Checks: size min/max (event, or the linked tournament's players per team up to the event maximum), invalid or missing SteamID, duplicates in a team or across teams, already in the event, duplicate team name. Statuses pending / accepted / rejected / waitlist. Accept creates the LAN players (check-in list), leaving "accepted" removes them. CSV import `team,player,steamid[,tag,contact]` |
| Rules and news | Per-event rules and announcements (pin) in a small Markdown subset: headings, lists, bold, italic, http(s)/mailto links with `rel="noopener noreferrer"`. No raw HTML: it is parsed into a tree and rendered as elements |
| Now playing | `/live/:id` (viewer role, full screen, read-only): live matches of the event servers with scores, the next scheduled items, latest match calls and news |
| Results archive | Podium per tournament (champion, finalist, third place; top 3 of the standings for round robin and Swiss), MVP rules below, demo names, "Close event" freezes the archive and locks the event until reopened |
| Public page | "Publish" writes a static site to `<data dir>/public/<event>/` (and a .zip download). See [LAN-PUBLIC-SITE.md](LAN-PUBLIC-SITE.md). Optional auto-publish every N minutes |

MVP rules (`apps/server/src/services/lan/results.ts`): rank data has no time series, so the panel stores a baseline of the event servers' per-player counters when the event starts (first scheduler tick after the start time, or "Capture rank baseline"). MVP = most skill points gained since the baseline among the event's players (matched by SteamID; everyone seen on the event servers if no player has a SteamID), with at least 10 rounds. Best K/D and best headshot rate need at least 10 kills. Per tournament, only players listed in that tournament's teams compete. Without a baseline the numbers are lifetime stats of the event servers (shown as such). Demos: a tournament with recording on (CS2, CS:S) names each demo `t<id>_<match>_m<n>_<map>`; the file stays on the game server and the panel lists names only.

Roles: viewers read everything; operators edit the schedule, announcements, calls, seating, registrations and capture the baseline; admins change event settings (rules, room size, team size, auto-publish), close or reopen the event and publish.

Webhook events added: `lan.schedule`, `lan.matchcall` (enable them in Settings, Notifications).

### Server manager agent (`apps/agent`)
- mTLS (panel CA, CN-pinned both ways), loopback by default
- SteamCMD install (Linux, Windows, macOS download), install / update / validate jobs (CS 1.6 `app_set_config 90 mod cstrike` with retry)
- Start / stop / restart without a shell, process groups, crash restart with backoff, console ring buffer
- Config file editor restricted to cfg/mapcycle/motd, GSLT write-only
- Panel: enrollment bundles, instance control, console, files, "Add to panel" (random `rcon_password` written to server.cfg)

### Rank and overview
- Server Overview tab: running/down, players, map, ping, version, VAC, live score or match, kill feed, top players
- Rank built from logs per server and overall: kills, deaths, HS, assists, team kills, plants, defuses, rounds won, playtime, weapons, ELO-style skill. `!rank`, `/rank`, `!top`, `!stats` in chat (per-server switch, cooldown)

### Plugin command sets
- Metamod (`meta list`, `meta version`), AMX Mod X (`amxx plugins`, `amxx modules`, `amx_reloadadmins`), SourceMod (`sm plugins list/refresh/reload`, `sm_reloadadmins`), CounterStrikeSharp (`css_plugins list/restart`)
- Admin tab (AMX Mod X on CS 1.6, SourceMod on CS:S / CS2), with the command output shown:
  - AMX Mod X: `amx_who`, `amx_pause`, `amx_addban`, `amx_unban`, `amx_leave`, `amx_cvar`, `amx_cfg`, `amx_pausecfg`, `amxx version/modules/plugins/cvars/cmds`, `amx_say`, `amx_chat`, `amx_tsay`, `amx_csay`, `amx_votemap`, `amx_vote`, `amx_cancelvote`
  - SourceMod: `sm_who`, `sm_help`, `sm_map`, `sm_execcfg`, `sm_cvar`, `sm_resetcvar`, `sm_addban`, `sm_banip`, `sm_unban`, group actions on `@all/@ct/@t/@alive/@dead/@humans/@bots` (beacon, slay, burn, slap, mute, gag, silence and their undo), `sm_play`, `sm_say`, `sm_chat`, `sm_csay`, `sm_hsay`, `sm_msay`, `sm_tsay`, `sm_vote`, `sm_votemap`, `sm_votegravity`, `sm_voteff`, `sm_votealltalk`, `sm_cancelvote`
  - Player menu: slay, slap (damage), private message, vote kick/ban (both plugins); burn, beacon, rename, silence/unsilence, vote slay/burn (SourceMod)
  - In-game only (listed for reference, not sent over RCON): AMX menus (`amxmodmenu`…), chat stats (`/hp`, `/statsme`, `/top15`…), `sm_admin`, `sm_revote`

## Phase 4: Integrations and packaging (v1.0, available)
- Discord and JSON webhooks: match live, match end, series result, tournament winner, bans, server down (after 2 failed polls) / back up
- Prometheus `/metrics` (bearer token): server up, players, bots, slots, ping, live matches, RCON commands and errors, log lines
- French / English interface (language switch in the sidebar and on the login page)
- Docker image and compose file, ports published on 127.0.0.1

## Later ideas
- Containerised agent image with SteamCMD
- Agent: scheduled updates
- Two-factor authentication
- Public read-only tournament page (opt-in, separate from the admin panel)
- Demo upload/browser

## Phase 6: Game modules (available)
Each game is a module (`packages/shared/src/games/<id>.ts`) with its protocol, status query, default ports, capabilities, maps, console commands and moderation templates. The UI and the API only offer what a module can do.

| Game | Protocol | What works |
| --- | --- | --- |
| Counter-Strike 1.6 / Source / 2 | GoldSrc UDP / Source TCP RCON, A2S | Everything (logs, matches, rank, presets, quick settings, server manager) |
| Team Fortress 2, Left 4 Dead 2, Garry's Mod | Source TCP RCON, A2S | Status, players, console, kick/ban, map change, say, SourceMod (per-game group targets) |
| Quake III Arena | Q3 UDP RCON, getstatus | Status, players, console, kick by slot, map change, map_restart, say |
| Quake Live | getstatus | Status and players (RCON needs ZeroMQ, not supported) |
| Minecraft Java | Minecraft RCON (TCP), Server List Ping | Status, players, console, kick/ban/pardon/ban-ip, whitelist, op/deop, time, weather, difficulty, gamemode, save-all |
| Unreal Tournament 99 / 2004 | GameSpy v1 query (port +1 / +10) | Status, map, players (administration in WebAdmin) |
| QuakeWorld (qwsv, MVDSV, FTE) | QuakeWorld UDP RCON (hashed password on MVDSV and FTE), status | Status, players, console, kick, IP ban, map change, say |
| Doom 3, Quake 4 | id Tech 4 UDP RCON, getInfo | Status, players, console, kick, map change, restart, say. No ban command, no scores |
| Medal of Honor: Allied Assault | MoH UDP RCON, getstatus, GameSpy for scores | Status, players, console, kick, map change, restart, say. Bans on OpenMoHAA only, by IP, permanent |
| Battlefield 1942 | Remote console (TCP 4711), GameSpy | Status, players, console, kick, ban, IP ban, map change, restart, say, live chat |
| Battlefield 2 | Admin script RCON (TCP 4711), GameSpy 3 | Same; only maps already in the map list, live chat needs ModManager |
| Battlefield: Bad Company 2, 3, 4 | Frostbite admin protocol (TCP 48888 / 47200) | Status, players, console, kick, ban, slay, private message, map change, restart, join password, say, live chat and events |
| Arma 3 | BattlEye RCon v2 (UDP), A2S | Status, players, console, kick, ban, IP ban, missions, restart, say, live chat and log |
| DayZ | BattlEye RCon v2 (UDP), A2S | Same, without mission change or restart |
| Hell Let Loose | RCON v2 (TCP) | Status, players, console, kick, ban (whole hours), punish, private message, map change, say, live chat and log |
| Rust | WebRCON (WebSocket), A2S | Status, players, console, kick, ban, kill, say, live chat and log |
| PunkBuster | UCON (UDP) | Player count, players, console, kick, ban (timed bans are lost at a restart), say, live log |
| TrackMania Forever, Trackmania (2020) | GBXRemote 2 (TCP 5000) | Status, players, console, kick, permanent ban, map change, restart, join password, say, live chat and events |
| Warcraft III, Fortnite | none | Tournaments with manual results (Warcraft III map veto) |

### Scan servers
Admin page that finds game servers and adds them in one click: "This machine" (127.0.0.1, ports 27000-27200, 27950-27970, UT query 7778-7798/7878-7898, Minecraft 25565-25570), "Local network" (a /24 of this machine's private networks) or a custom private CIDR (/24 or smaller) / IP list. It sends only the public status queries (A2S, Quake getstatus, GameSpy, Minecraft Server List Ping), identifies the game module (Steam app id / folder, Quake Live vs Quake III, UT99 vs UT2004), and marks servers already in the panel. Public addresses are refused; one scan at a time, 6 per minute, audit-logged.

The scan does not look for the engines from QuakeWorld to TrackMania in the table above: add those servers by address.

Only tested against the fake servers in `apps/server/test` and `pnpm demo`.

