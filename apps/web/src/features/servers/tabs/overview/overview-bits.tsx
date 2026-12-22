import type { ReactNode } from "react";
import { Users } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { type TFn } from "@/lib/i18n";

export const ago = (t: TFn, formatDateTime: (d: string) => string, iso: string | null | undefined) => {
  if (!iso) return t("overview.never");
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  return s < 60 ? t("overview.secondsAgo", { n: s }) : s < 3600 ? t("overview.minutesAgo", { n: Math.round(s / 60) }) : formatDateTime(iso);
};

export function Tile({ icon: Icon, label, value, sub, tone }: { icon: typeof Users; label: string; value: ReactNode; sub?: string; tone?: "good" | "bad" }) {
  return (
    <Card className="py-4">
      <CardContent className="flex items-start gap-3 px-4">
        <div className={cn("flex size-9 shrink-0 items-center justify-center rounded-lg", tone === "good" ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : tone === "bad" ? "bg-red-500/15 text-red-600 dark:text-red-400" : "bg-muted text-muted-foreground")}>
          <Icon className="size-4" />
        </div>
        <div className="min-w-0">
          <div className="text-xs text-muted-foreground">{label}</div>
          <div className="truncate text-lg font-semibold">{value}</div>
          {sub && <div className="truncate text-xs text-muted-foreground">{sub}</div>}
        </div>
      </CardContent>
    </Card>
  );
}

export function Row({ k, v }: { k: string; v: ReactNode }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] items-center gap-2">
      <span className="text-muted-foreground">{k}</span>
      <span className="min-w-0 truncate">{v}</span>
    </div>
  );
}

