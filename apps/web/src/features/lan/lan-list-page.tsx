import { Link, useNavigate } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { MapPin, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useCreateIntent } from "@/features/intro/create-intent";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { LanDialog } from "@/features/lan/lan-dialog";

export function LanListPage() {
  const canManage = useCan("lan.manage");
  const navigate = useNavigate();
  const create = useCreateIntent();
  const q = useQuery({ queryKey: ["lan-events"], queryFn: api.lanEvents });
  const { t, tp, formatDate } = useT();
  return (
    <div className="mx-auto grid max-w-5xl gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("nav.lan")}</h1>
          <p className="text-sm text-muted-foreground">{t("lan.subtitle")}</p>
        </div>
        {canManage && (
          <LanDialog
            defaultOpen={create}
            onSaved={(e) => navigate(`/lan/${e.id}`)}
            trigger={
              <Button>
                <Plus /> {t("lan.new")}
              </Button>
            }
          />
        )}
      </div>
      {q.data?.length === 0 && <p className="text-sm text-muted-foreground">{t("lan.empty")}</p>}
      <div className="grid gap-3 md:grid-cols-2">
        {q.data?.map((e) => (
          <Link key={e.id} to={`/lan/${e.id}`}>
            <Card className="h-full transition-colors hover:border-primary/50">
              <CardHeader>
                <CardTitle className="text-base">{e.name}</CardTitle>
                <CardDescription className="flex items-center gap-1.5">
                  {e.venue && (
                    <>
                      <MapPin className="size-3.5" /> {e.venue} ·{" "}
                    </>
                  )}
                  {e.startsAt ? formatDate(e.startsAt) : t("lan.noDate")} · {tp("lan.serverCount", e.serverIds.length)}
                </CardDescription>
              </CardHeader>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
