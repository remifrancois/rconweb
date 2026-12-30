import { useEffect, useState, type CSSProperties } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTheme } from "next-themes";
import { toast } from "sonner";
import { Check, RotateCcw, Share2, Trash2, TriangleAlert } from "lucide-react";
import { PRESET_THEMES, THEME_COLORS, contrastRatio, isHexColor, lowContrast, themeVariables, type FontId, type Theme, type ThemeColor, type ThemeInput } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { previewSkin, setSkin, useSkin } from "@/lib/skin";

type Mode = "light" | "dark";

interface Props {
  start: Theme;
  /** Font picked for this browser, or null for the theme's own. */
  font: FontId | null;
  mode: Mode;
  canShare: boolean;
  onClose: () => void;
}

export function ThemeEditor({ start, font, mode, canShare, onClose }: Props) {
  const { t, formatNumber } = useT();
  const { panel } = useSkin();
  const { setTheme } = useTheme();
  const qc = useQueryClient();
  // Presets are fixed: what is edited is always a copy, unless it is a shared theme.
  const shared = panel.themes.some((x) => x.id === start.id);
  const [draft, setDraft] = useState<Theme>({ ...start, id: shared ? start.id : "custom" });
  const edited: Theme = { ...draft, font: font ?? draft.font };
  const colors = draft[mode];
  const warnings = lowContrast(colors);

  useEffect(() => previewSkin(edited, font), [edited, font]);

  const close = () => {
    previewSkin(null);
    onClose();
  };
  const refresh = () => qc.invalidateQueries({ queryKey: ["appearance"] });
  const onError = (e: unknown) => toast.error((e as Error).message);
  const input = (): ThemeInput => ({ name: draft.name.trim() || t("skin.mine"), font: edited.font, light: draft.light, dark: draft.dark });

  const share = useMutation({
    mutationFn: () => (shared ? api.updateTheme(draft.id, input()) : api.createTheme(input())),
    onSuccess: async (saved) => {
      await refresh();
      toast.success(t("skin.sharedToast"));
      setSkin({ theme: saved.id });
      close();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: () => api.deleteTheme(draft.id),
    onSuccess: async () => {
      setSkin({ theme: "panel" });
      await refresh();
      toast.success(t("skin.deleted"));
      close();
    },
    onError,
  });
  const keep = () => {
    setSkin({ theme: "custom", custom: { ...input(), id: "custom" } });
    toast.success(t("skin.kept"));
    close();
  };
  const paint = (c: ThemeColor, v: string) => setDraft((d) => ({ ...d, [mode]: { ...d[mode], [c]: v.toLowerCase() } }));

  // The editor keeps neutral colours of its own, so a bad pick can always be seen and undone.
  return (
    <section aria-label={t("skin.editing")} className="grid gap-4 rounded-lg border bg-card p-3 text-foreground" style={themeVariables(PRESET_THEMES[0]![mode]) as CSSProperties}>
      <div>
        <h3 className="text-sm font-medium">{t("skin.editing")}</h3>
        <p className="text-xs text-muted-foreground">{t("skin.editHelp")}</p>
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-2">
          <Label htmlFor="skin-name">{t("skin.name")}</Label>
          <Input id="skin-name" className="w-56" value={draft.name} maxLength={40} onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </div>
        {/* The mode being edited is the mode being shown. */}
        <Tabs value={mode} onValueChange={(v) => setTheme(v)}>
          <TabsList aria-label={t("skin.mode")}>
            <TabsTrigger value="light">{t("skin.light")}</TabsTrigger>
            <TabsTrigger value="dark">{t("skin.dark")}</TabsTrigger>
          </TabsList>
        </Tabs>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {THEME_COLORS.map((c) => (
          <ColorField key={`${mode}-${c}`} id={`skin-${c}`} label={t(`skin.color.${c}`)} hexLabel={t("skin.hex", { name: t(`skin.color.${c}`) })} value={colors[c]} onChange={(v) => paint(c, v)} />
        ))}
      </div>
      <ul className="grid gap-1 text-xs text-muted-foreground" aria-live="polite">
        {warnings.map(([a, b]) => (
          <li key={a + b} className="flex items-center gap-1.5 text-foreground">
            <TriangleAlert className="size-3.5 shrink-0" />
            {t("skin.badContrast", { text: t(`skin.color.${a}`), background: t(`skin.color.${b}`), ratio: formatNumber(contrastRatio(colors[a], colors[b]), { maximumFractionDigits: 1 }) })}
          </li>
        ))}
        {warnings.length === 0 && (
          <li className="flex items-center gap-1.5">
            <Check className="size-3.5" /> {t("skin.goodContrast")}
          </li>
        )}
      </ul>
      <div className="flex flex-wrap gap-2">
        {/* A shared theme is kept as is and copied for this person. */}
        <Button onClick={keep}>{t("skin.keep")}</Button>
        {canShare && (
          <Button variant="outline" disabled={share.isPending} onClick={() => share.mutate()}>
            <Share2 /> {t(shared ? "skin.updateShared" : "skin.share")}
          </Button>
        )}
        <Button variant="outline" onClick={() => setDraft({ ...(PRESET_THEMES.find((x) => x.id === start.id) ?? start), name: draft.name, id: draft.id })}>
          <RotateCcw /> {t("skin.reset")}
        </Button>
        {canShare && shared && (
          <Button variant="outline" disabled={remove.isPending} onClick={() => remove.mutate()}>
            <Trash2 /> {t("skin.delete")}
          </Button>
        )}
        <Button variant="ghost" onClick={close}>
          {t("common.cancel")}
        </Button>
      </div>
    </section>
  );
}

/** Native colour picker and its hex value, kept in step. */
function ColorField({ id, label, hexLabel, value, onChange }: { id: string; label: string; hexLabel: string; value: string; onChange: (v: string) => void }) {
  /** What is being typed, until it is a full colour. */
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      <input id={id} type="color" value={value} onChange={(e) => onChange(e.target.value)} className="size-8 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5" />
      <Label htmlFor={id} className="flex-1">
        {label}
      </Label>
      <Input
        aria-label={hexLabel}
        className="h-8 w-24 font-mono text-xs"
        value={typed ?? value}
        maxLength={7}
        spellCheck={false}
        onChange={(e) => {
          const v = e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`;
          setTyped(v);
          if (isHexColor(v)) onChange(v);
        }}
        onBlur={() => setTyped(null)}
      />
    </div>
  );
}
