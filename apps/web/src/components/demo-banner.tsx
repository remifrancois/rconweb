import type { ReactNode } from "react";
import { FlaskConical } from "lucide-react";
import { STATIC_DEMO } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** Shown only in the static demo build (VITE_STATIC_DEMO=1). Stays at the top of the column it is placed in. */
export function DemoBanner({ className }: { className?: string }) {
  const { t } = useT();
  return (
    <div
      role="status"
      className={cn(
        "sticky top-0 z-20 flex h-(--demo-banner-h) shrink-0 items-center justify-center gap-2 bg-foreground px-3 text-center text-[11px] leading-tight font-semibold tracking-wide text-background sm:text-xs",
        className,
      )}
    >
      <FlaskConical className="size-3.5 shrink-0" />
      {t("status.demoBanner")}
    </div>
  );
}

/** Puts the demo banner above a full-screen page without a sidebar (sign-in, wall, now playing). Does nothing in the real panel. */
export function DemoFrame({ children }: { children: ReactNode }) {
  if (!STATIC_DEMO) return children;
  return (
    <>
      <DemoBanner className="fixed inset-x-0" />
      <div className="static-demo-body">{children}</div>
    </>
  );
}
