import { FlaskConical } from "lucide-react";
import { useT } from "@/lib/i18n";

/** Shown only in the static demo build (VITE_STATIC_DEMO=1). */
export function DemoBanner() {
  const { t } = useT();
  return (
    <div role="status" className="fixed inset-x-0 top-0 z-[100] flex h-7 items-center justify-center gap-2 bg-white px-3 text-xs font-semibold tracking-wide text-black">
      <FlaskConical className="size-3.5" />
      {t("status.demoBanner")}
    </div>
  );
}
