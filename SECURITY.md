# Security policy

RCON Admin holds the RCON password of every server it manages, so security reports are welcome and handled first.

## Reporting a vulnerability

Please do not open a public issue. Use **Security → Report a vulnerability** on the GitHub repository (private vulnerability reporting) and include:

- the version or commit,
- what an attacker needs (no account, viewer, operator, a player on a game server, the local network…),
- steps to reproduce, or a proof of concept against your own installation.

Only the latest commit of `main` receives fixes.

## What counts

- Reaching the panel, its data or a game server's console without the right role.
- A player, a game server or a log line making the panel run commands, code or requests.
- Reading secrets: RCON passwords, log secrets, session cookies, webhook URLs, agent keys.
- Getting out of the agent's file area, or making it start another program.

## Known limits, by design

- Admins control everything, including the commands run on game servers. The console restrictions for roles without the *Unrestricted console* permission are a block list, not a sandbox.
- CS 1.6 and Quake III RCON send the password in clear text over UDP. Keep it on a LAN or a VPN.
- Anyone who can read `DATA_DIR` owns the panel: it holds the database and the encryption key.
- There is no two-factor authentication. Keep the panel on loopback, behind an SSH tunnel or a VPN.

The [security model](README.md#security-model) in the README lists the protections in place.
