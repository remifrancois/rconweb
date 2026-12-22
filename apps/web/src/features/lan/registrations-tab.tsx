import { useQuery } from "@tanstack/react-query";
import { ClipboardList } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { lanApi } from "@/lib/api-lan";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { RegistrationCard } from "./registration-card";
import { RegistrationForm } from "./registration-form";

export function RegistrationsTab({ eventId, closed }: { eventId: number; closed: boolean }) {
  const { t, tp } = useT();
  const canEdit = useCan("operator") && !closed;
  const q = useQuery({ queryKey: ["lan-registrations", eventId], queryFn: () => lanApi.registrations(eventId) });
  const list = q.data ?? [];
  const accepted = list.filter((r) => r.status === "accepted").length;
  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-sm">
            <ClipboardList className="size-4" /> {t("lanx.reg.title", { accepted, total: list.length })}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-3">
          <ul className="grid gap-2">
            {list.map((r) => (
              <RegistrationCard key={r.id} r={r} eventId={eventId} canEdit={canEdit} />
            ))}
            {list.length === 0 && <li className="py-6 text-center text-sm text-muted-foreground">{t("lanx.reg.empty")}</li>}
          </ul>
          <p className="text-xs text-muted-foreground">{tp("lanx.reg.hint", accepted)}</p>
        </CardContent>
      </Card>
      {canEdit && <RegistrationForm eventId={eventId} />}
    </div>
  );
}
