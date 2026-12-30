import { FlaskConical } from "lucide-react";
import { useT } from "@/lib/i18n";

/** Shown only in the static demo build (VITE_STATIC_DEMO=1). */
export function DemoBanner() {
  const { t } = useT();
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-[100] flex h-(--demo-banner-h) items-center justify-center gap-2 bg-white px-3 text-center text-[11px] leading-tight font-semibold tracking-wide text-black sm:text-xs">
      <FlaskConical className="size-3.5 shrink-0" />
      {t("status.demoBanner")}
    </div>
  );
}
