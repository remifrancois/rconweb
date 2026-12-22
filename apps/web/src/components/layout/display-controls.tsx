import { useEffect, useState } from "react";
import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useT } from "@/lib/i18n";
import { useTextSize } from "@/lib/text-size";
import { cn } from "@/lib/utils";

const group = "inline-flex items-center rounded-md border p-0.5 text-xs font-medium";
const item = (active: boolean) =>
  cn(
    "inline-flex h-6 min-w-6 items-center justify-center rounded px-1.5 transition-colors disabled:pointer-events-none disabled:opacity-40",
    active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
  );

/** Light / dark / system switch. */
export function ThemeSwitcher({ className }: { className?: string }) {
  const { theme, setTheme } = useTheme();
  const { t } = useT();
  // next-themes only knows the stored theme after mount.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const current = mounted ? (theme ?? "dark") : "dark";
  const options = [
    { value: "light", icon: Sun, label: t("display.light") },
    { value: "dark", icon: Moon, label: t("display.dark") },
    { value: "system", icon: Monitor, label: t("display.system") },
  ] as const;
  return (
    <div role="radiogroup" aria-label={t("display.theme")} className={cn(group, className)}>
      {options.map((o) => (
        <Tooltip key={o.value}>
          <TooltipTrigger asChild>
            <button type="button" role="radio" aria-checked={current === o.value} aria-label={o.label} className={item(current === o.value)} onClick={() => setTheme(o.value)}>
              <o.icon className="size-3.5" />
            </button>
          </TooltipTrigger>
          <TooltipContent>{o.label}</TooltipContent>
        </Tooltip>
      ))}
    </div>
  );
}

/** A− / A / A+ text size control. */
export function TextSizeSwitcher({ className }: { className?: string }) {
  const s = useTextSize();
  const { t } = useT();
  return (
    <div role="group" aria-label={t("display.textSize")} className={cn(group, className)}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" className={item(false)} disabled={!s.canDecrease} onClick={s.decrease} aria-label={t("display.textSmaller")}>
            <span className="text-[0.7rem] leading-none">A−</span>
          </button>
        </TooltipTrigger>
        <TooltipContent>{t("display.textSmaller")}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" className={cn(item(false), "tabular-nums")} onClick={s.reset} aria-label={t("display.textReset")}>
            {s.percent}%
          </button>
        </TooltipTrigger>
        <TooltipContent>{t("display.textReset")}</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <button type="button" className={item(false)} disabled={!s.canIncrease} onClick={s.increase} aria-label={t("display.textLarger")}>
            <span className="text-sm leading-none">A+</span>
          </button>
        </TooltipTrigger>
        <TooltipContent>{t("display.textLarger")}</TooltipContent>
      </Tooltip>
    </div>
  );
}

export function DisplayControls({ className }: { className?: string }) {
  return (
    <div className={cn("flex items-center gap-1.5", className)}>
      <TextSizeSwitcher />
      <ThemeSwitcher />
    </div>
  );
}
