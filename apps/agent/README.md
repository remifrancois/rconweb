# @rcon/agent: server manager agent

The agent runs on a game host. It lets the RCON panel install and update Counter-Strike 1.6, Counter-Strike: Source and Counter-Strike 2 dedicated servers with SteamCMD, edit their config files, and start, stop and supervise them.

The panel is its only client. The agent exposes an HTTPS API that accepts **mutual TLS only**: the panel owns a private certificate authority, issues the agent's server certificate, and authenticates with its own client certificate.

## Quick start

```sh
pnpm --filter @rcon/agent build
cd apps/agent
# 1. In the panel, create the agent and download its enrollment bundle (bundle.json).
# 2. Install the bundle (copied to the config's "bundle" path with mode 0600):
node dist/index.js enroll ~/Downloads/bundle.json
# 3. Start:
node dist/index.js --config agent.json
```

Delete the downloaded bundle after enrolling: it contains the agent's private key.

## Configuration

`agent.json` (default `./agent.json`; if missing, the defaults below are used). Relative paths are resolved against the config file's folder.

```json
{
  "bundle": "./bundle.json",
  "listenHost": "127.0.0.1",
  "port": 8744,
  "dataDir": "./agent-data",
  "instancesRoot": "./servers",
  "steamcmdPath": null
}
```

| Key | Meaning |
| --- | --- |
| `bundle` | Enrollment bundle (CA cert, agent cert and key). Keep it mode 0600. |
| `listenHost` | Bind address. Defaults to loopback. When the panel runs on another machine, set it to this host's **LAN IP**. |
| `port` | HTTPS port, default 8744. |
| `dataDir` | Agent state: `instances.json` (mode 0600, holds GSLT tokens) and the downloaded SteamCMD. |
| `instancesRoot` | One folder per server instance (`<instancesRoot>/<id>`). |
| `steamcmdPath` | Use an existing SteamCMD binary instead of downloading one. |

> **Network exposure.** Keep the agent port on your LAN. Never forward or publish it to the internet, even though it requires mutual TLS. Restrict it with the host firewall to the panel's IP when you can. The agent prints a warning when `listenHost` is not a loopback address.

When the panel and the agent are on different hosts and you don't want a LAN bind, keep `listenHost` on `127.0.0.1` and reach it through an SSH tunnel (`ssh -L 8744:127.0.0.1:8744 gamehost`).

## Security model

- TLS 1.2+ with `requestCert` and `rejectUnauthorized`: a client must present a certificate signed by the panel CA. After the handshake, the agent also requires the certificate subject CN to be `rcon-panel` and answers 403 otherwise.
- The panel pins its CA and accepts the agent only if its certificate CN is `rcon-agent:<agentId>` and it is the last one issued for that agent (downloading a new bundle retires the old one), so plain IP URLs work without relying on SANs.
- No shell is ever used: every process is started with `spawn(cmd, args, { shell: false })`.
- Every id is validated (`[a-z0-9-]{1,32}`). Launch options are validated: port 1024-65535, max players 1-64, map `[A-Za-z0-9_-.]{1,64}`, each extra argument token `[A-Za-z0-9_-+.:=/,"]+` (shell metacharacters such as `;`, `&`, `|`, `$`, backticks and parentheses are rejected).
- The file API only reaches the game config area: `cfg/**`, plus `mapcycle.txt` and `motd.txt` for CS 1.6/CSS, and `gamemodes_server.txt` for CS2. Only `.cfg`, `.txt` and `.ini` files up to 1 MB, text only. `..`, absolute paths, drive letters, backslashes and NUL bytes are rejected, and the path is checked again after resolving symlinks, so a symlink pointing outside (or to nothing) is refused.
- The GSLT is write-only: it is stored in `instances.json` (mode 0600), returned as `"***"`, masked in console output, and never logged. It is passed on the server command line (`+sv_setsteamaccount`), so local users of the host who can list processes can see it.
- Deleting an instance's files only removes `<instancesRoot>/<id>` after checking that the resolved path is a direct child of the instances root and not a symlink.

## API (JSON, prefix `/v1`)

| Method | Path | Result |
| --- | --- | --- |
| GET | `/v1/info` | `AgentInfo` |
| GET | `/v1/instances` | `AgentInstance[]` |
| PUT | `/v1/instances/:id` | body `AgentInstanceConfig` (id must match). `gslt: "***"` keeps the stored token, `""` clears it. |
| DELETE | `/v1/instances/:id?files=true\|false` | 409 while running or while a SteamCMD job runs |
| POST | `/v1/instances/:id/install` · `update` · `validate` | `AgentJob` (202). One SteamCMD job per instance (409 otherwise); refused while the server runs. |
| POST | `/v1/instances/:id/start` · `stop` · `restart` | `AgentInstance` |
| GET | `/v1/instances/:id/console?lines=200` | `{ lines }` (last 2000 lines of stdout+stderr are kept) |
| GET | `/v1/instances/:id/files?dir=cfg` | `{ name, size, dir }[]` |
| GET | `/v1/instances/:id/file?path=cfg/server.cfg` | `{ path, content }` |
| PUT | `/v1/instances/:id/file?path=cfg/server.cfg` | body `{ content }` |
| GET | `/v1/jobs`, `/v1/jobs/:id` | `AgentJob[]`, `AgentJob` |
| POST | `/v1/steamcmd/install` | `AgentJob` (202): downloads SteamCMD into `dataDir/steamcmd` |

File paths are relative to the game folder: `cstrike/` for CS 1.6 and CSS, `game/csgo/` for CS2. Errors are `{ "error": "..." }` with a matching status code.

## SteamCMD

`POST /v1/steamcmd/install` downloads the official archive (`steamcmd_linux.tar.gz`, `steamcmd.zip` on Windows, `steamcmd_osx.tar.gz` on macOS) and extracts it with `tar` or PowerShell `Expand-Archive`. On Linux, SteamCMD needs 32-bit libraries (Debian/Ubuntu: `lib32gcc-s1`).

Installs run `steamcmd +force_install_dir <dir> +login anonymous +app_update <appid> [validate] +quit` with app ids 90 (CS 1.6, plus `+app_set_config 90 mod cstrike`), 232330 (CSS) and 730 (CS2). CS 1.6 installs often fail on the first `app_update`; the agent retries once.

## Launch and supervision

| Game | Linux | Windows |
| --- | --- | --- |
| CS 1.6 | `./hlds_run -game cstrike -console -port P +maxplayers N +map M` | `hlds.exe -console -game cstrike ...` |
| CSS | `./srcds_run -game cstrike -console -usercon -port P +maxplayers N +map M` | `srcds.exe -console -game cstrike -usercon ...` |
| CS2 | `game/bin/linuxsteamrt64/cs2 -dedicated -usercon -port P -maxplayers N +map M` | `game\bin\win64\cs2.exe -dedicated ...` |

CSS and CS2 get `+sv_setsteamaccount <GSLT>` when a token is set; extra arguments are appended last. The working directory is the instance folder. macOS uses the Linux layout.

- **Stop**: writes `quit` to the server console, sends SIGTERM to the server's process group after 3 s, then SIGKILL 10 s later (Windows: `child.kill()`).
- **Auto restart**: when `autoRestart` is on and the server exits without a stop request, it is restarted after 5 s, doubling up to 5 min; the delay resets once a run lasted 10 min. `status.restarts` and `status.lastExit` track this.
- **Agent shutdown**: on SIGINT/SIGTERM the agent stops every game server cleanly (as above) and terminates running SteamCMD jobs before exiting. Game servers are not restarted automatically when the agent starts again. If the agent is killed (SIGKILL, crash), its game servers keep running until it starts again: it then stops them, because it could no longer control them (Linux and macOS; on Windows stop them by hand).

## Test-only hooks

These environment variables exist **only for automated tests**; the agent prints a warning when they are set:

- `RCON_AGENT_FAKE_LAUNCH=<script.mjs>`: spawn `node <script> <launch args...>` instead of the game binary (no install needed).
- `RCON_AGENT_FAKE_STEAMCMD=<script.mjs>`: spawn `node <script> <steamcmd args...>` instead of SteamCMD.

## Manual check with curl

With the panel's CA and client certificate exported to PEM files:

```sh
curl --cacert ca.pem --cert panel.pem --key panel.key https://127.0.0.1:8744/v1/info
```

The macOS system curl (LibreSSL) fails the TLS 1.3 client-certificate handshake with "tlsv1 alert decode error"; add `--tls-max 1.2` there.

## Development

```sh
pnpm --filter @rcon/agent typecheck
pnpm --filter @rcon/agent test
pnpm --filter @rcon/agent build
```

`createAgentServer(options)` (exported from `src/server.ts`) starts the agent in-process; the panel's tests use it with a PKI generated on the fly.
