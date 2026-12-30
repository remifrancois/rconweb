# Contributing

```bash
pnpm install
pnpm dev          # API on :8742, web on http://127.0.0.1:5173
pnpm typecheck
pnpm test
pnpm build
```

Node.js 22.13+ and pnpm 10. No game server is needed: the tests use fake ones, and `pnpm --filter @rcon/server fake-cs2` starts one to play with.

- **Games** live in `packages/shared/src/games/`, one module each, with their commands in `packages/shared/src/games.ts`.
- **Text** shown in the web UI goes in the `en` and `fr` dictionaries (`apps/web/src/lib/i18n*.ts*`). The types require both.
- **Database changes** are new entries at the end of the migrations in `apps/server/src/lib/db.ts`. Never edit an existing one.
- **Anything sent to a game server** goes through the command templates or `sayCommand`, so player names and messages can't inject commands. Routes need a role guard and a zod schema.
- Add a test for each fix or feature.

Report vulnerabilities privately: see [SECURITY.md](SECURITY.md).
