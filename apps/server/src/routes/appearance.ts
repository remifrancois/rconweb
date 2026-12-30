import crypto from "node:crypto";
import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { FONT_IDS, THEME_COLORS, type ThemeColor } from "@rcon/shared";
import { MAX_THEMES } from "../services/appearance.js";
import { user } from "./shared.js";
import type { AppContext } from "./context.js";

const color = z.string().regex(/^#[0-9a-f]{6}$/, "Colours are written #rrggbb");
const palette = z.strictObject(Object.fromEntries(THEME_COLORS.map((c) => [c, color])) as Record<ThemeColor, typeof color>);
const themeInput = z.strictObject({
  name: z.string().trim().min(1).max(40).regex(/^[^\u0000-\u001f\u007f]+$/, "Invalid name"),
  font: z.enum(FONT_IDS),
  light: palette,
  dark: palette,
});
const themeId = z.string().regex(/^[a-z0-9-]{1,64}$/);

/** Shared skins. Each person's own choice stays in their browser. */
export function registerAppearanceRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { guard, audit, appearance, hub } = ctx;
  const changed = () => hub.emit({ type: "appearance-changed" });

  // No guard: the sign-in page has the panel's colours too. It gets nothing else.
  app.get("/api/appearance", async (req) => appearance.view(!!req.user));

  app.put("/api/appearance/default", guard.can("settings.manage"), async (req, reply) => {
    const { id } = z.object({ id: themeId }).parse(req.body);
    if (!appearance.exists(id)) return reply.code(404).send({ error: "Theme not found" });
    appearance.setDefault(id);
    audit.add(user(req), null, "theme-default", id);
    changed();
    return appearance.view(true);
  });

  app.post("/api/appearance/themes", guard.can("settings.manage"), async (req, reply) => {
    const input = themeInput.parse(req.body);
    if (appearance.themes().length >= MAX_THEMES) return reply.code(400).send({ error: `The panel keeps at most ${MAX_THEMES} themes` });
    const theme = appearance.save(`theme-${crypto.randomUUID()}`, input);
    audit.add(user(req), null, "theme-create", theme.name);
    changed();
    return reply.code(201).send(theme);
  });

  app.put("/api/appearance/themes/:id", guard.can("settings.manage"), async (req, reply) => {
    const { id } = z.object({ id: themeId }).parse(req.params);
    const input = themeInput.parse(req.body);
    if (!appearance.themes().some((t) => t.id === id)) return reply.code(404).send({ error: "Theme not found" });
    const theme = appearance.save(id, input);
    audit.add(user(req), null, "theme-update", theme.name);
    changed();
    return theme;
  });

  app.delete("/api/appearance/themes/:id", guard.can("settings.manage"), async (req, reply) => {
    const { id } = z.object({ id: themeId }).parse(req.params);
    const theme = appearance.themes().find((t) => t.id === id);
    if (!theme || !appearance.delete(id)) return reply.code(404).send({ error: "Theme not found" });
    audit.add(user(req), null, "theme-delete", theme.name);
    changed();
    return { ok: true };
  });
}
