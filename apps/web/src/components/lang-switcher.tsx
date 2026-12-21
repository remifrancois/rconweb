import { LANGS, useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Two-button EN / FR toggle. */
export function LangSwitcher({ className }: { className?: string }) {
  const { lang, setLang, t } = useT();
  return (
    <div role="group" aria-label={t("lang.label")} className={cn("inline-flex rounded-md border p-0.5 text-xs font-medium", className)}>
      {LANGS.map((l) => (
        <button
          key={l}
          type="button"
          onClick={() => setLang(l)}
          aria-pressed={lang === l}
          title={t(l === "en" ? "lang.en" : "lang.fr")}
          className={cn(
            "rounded px-1.5 py-0.5 uppercase transition-colors",
            lang === l ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
