import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Check, Palette, Pencil } from "lucide-react";
import { DEFAULT_THEME_ID, FONTS, FONT_IDS, PRESET_THEMES, type FontId, type Theme } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { previewSkin, resolveSkin, setSkin, useSkin } from "@/lib/skin";
import { cn } from "@/lib/utils";
import { ThemeEditor } from "./theme-editor";

const FROM_THEME = "theme";

/** Skin gallery, font picker and colour editor. Open to every account; sharing needs the settings permission. */
export function AppearanceCard() {
  const { t, tx } = useT();
  const { choice, panel, theme } = useSkin();
  const { resolvedTheme } = useTheme();
  const mode = resolvedTheme === "light" ? "light" : "dark";
  const canShare = useCan("settings.manage");
  const [editing, setEditing] = useState<Theme | null>(null);
  const qc = useQueryClient();
  const onError = (e: unknown) => toast.error((e as Error).message);

  // Leaving the page with the editor open drops the preview.
  useEffect(() => () => previewSkin(null), []);

  const themeName = (x: Theme) => tx(`skin.preset.${x.id}`, x.name);
  const fontName = (f: FontId) => tx(`skin.fontName.${f}`, FONTS[f].label);
  const panelTheme = resolveSkin({ theme: "panel", font: null, custom: null }, panel);

  const makeDefault = useMutation({
    mutationFn: (x: Theme) => api.setDefaultTheme(x.id).then(() => x),
    onSuccess: (x) => {
      toast.success(t("skin.defaultToast", { name: themeName(x) }));
      void qc.invalidateQueries({ queryKey: ["appearance"] });
    },
    onError,
  });

  const pick = (id: string) => {
    setEditing(null);
    setSkin({ theme: id });
  };
  const tiles: { id: string; theme: Theme; label: string; badge?: string }[] = [
    { id: "panel", theme: panelTheme, label: t("skin.panel") },
    ...PRESET_THEMES.map((x) => ({ id: x.id, theme: x, label: themeName(x) })),
    ...panel.themes.map((x) => ({ id: x.id, theme: x, label: x.name, badge: t("skin.shared") })),
    ...(choice.custom ? [{ id: "custom", theme: choice.custom, label: choice.custom.name || t("skin.mine"), badge: t("skin.mine") }] : []),
  ];
  const sharable = choice.theme !== "panel" && choice.theme !== "custom" && theme.id !== panelTheme.id;

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Palette className="size-4" /> {t("skin.title")}
        </CardTitle>
        <CardDescription>{t("skin.description")}</CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <div role="radiogroup" aria-label={t("skin.themes")} className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
          {tiles.map((x) => {
            const active = choice.theme === x.id;
            return (
              <button
                key={x.id}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => pick(x.id)}
                className={cn("grid gap-1.5 rounded-lg border p-1.5 text-left text-sm transition-colors hover:bg-muted", active && "border-ring ring-2 ring-ring/40")}
              >
                <Swatch theme={x.theme} mode={mode} />
                <span className="flex items-center gap-1 px-0.5 font-medium">
                  {active && <Check className="size-3.5 shrink-0" />}
                  <span className="truncate">{x.label}</span>
                </span>
                {x.badge && x.badge !== x.label && <Badge variant="outline">{x.badge}</Badge>}
              </button>
            );
          })}
        </div>
        {choice.theme === "panel" && <p className="text-xs text-muted-foreground">{t("skin.panelHelp", { name: themeName(panelTheme) })}</p>}

        <div className="flex flex-wrap items-end gap-3">
          <div className="grid gap-2">
            <Label id="skin-font">{t("skin.font")}</Label>
            <Select value={choice.font ?? FROM_THEME} onValueChange={(v) => setSkin({ font: v === FROM_THEME ? null : (v as FontId) })}>
              <SelectTrigger className="w-64" aria-labelledby="skin-font">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={FROM_THEME}>{t("skin.fontFromTheme", { name: fontName(theme.font) })}</SelectItem>
                {FONT_IDS.map((f) => (
                  <SelectItem key={f} value={f}>
                    <span style={{ fontFamily: FONTS[f].stack }}>{fontName(f)}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <p className="pb-1.5 text-sm text-muted-foreground">{t("skin.fontSample")}</p>
        </div>

        {editing ? (
          <ThemeEditor key={editing.id} start={editing} font={choice.font} mode={mode} canShare={canShare} onClose={() => setEditing(null)} />
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setEditing({ ...theme, name: theme.id === DEFAULT_THEME_ID ? t("skin.mine") : themeName(theme) })}>
              <Pencil /> {t("skin.edit")}
            </Button>
            {canShare && sharable && (
              <Button variant="outline" disabled={makeDefault.isPending} onClick={() => makeDefault.mutate(theme)}>
                {t("skin.setDefault")}
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
}

/** A tiny drawing of the panel in the theme's own colours. */
function Swatch({ theme, mode }: { theme: Theme; mode: "light" | "dark" }) {
  const c = theme[mode];
  const bar = (width: string, color: string) => <span className="h-1 rounded-full" style={{ width, background: color }} />;
  return (
    <span aria-hidden className="flex h-14 overflow-hidden rounded-md border" style={{ background: c.background, borderColor: c.border }}>
      <span className="grid w-1/4 content-start gap-1 border-r p-1.5" style={{ background: c.sidebar, borderColor: c.border }}>
        {bar("100%", c.primary)}
        {bar("80%", c.muted)}
        {bar("90%", c.muted)}
      </span>
      <span className="flex flex-1 items-center p-1.5">
        <span className="grid w-full gap-1 rounded border p-1.5" style={{ background: c.card, borderColor: c.border }}>
          {bar("70%", c.foreground)}
          {bar("50%", c.muted)}
          <span className="flex gap-1">
            <span className="h-2 w-5 rounded-sm" style={{ background: c.primary }} />
            <span className="h-2 w-5 rounded-sm" style={{ background: c.accent }} />
          </span>
        </span>
      </span>
    </span>
  );
}
