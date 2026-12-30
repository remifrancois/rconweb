import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { lanApi } from "@/lib/api-lan";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { onError, useRefresh } from "./hooks";

/** Static public page: generated read-only files, never the panel itself. */
export function PublishCard({ eventId }: { eventId: number }) {
  const { t, formatDateTime } = useT();
  const canManage = useCan("lan.manage");
  const refresh = useRefresh(eventId);
  const q = useQuery({ queryKey: ["lan-settings", eventId], queryFn: () => lanApi.settings(eventId) });
  const publish = useMutation({
    mutationFn: () => lanApi.publish(eventId),
    onSuccess: (r) => {
      toast.success(t("lanx.publish.done", { dir: r.dir }));
      refresh("lan-settings");
    },
    onError,
  });
  const s = q.data;
  if (!s) return null;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <Globe className="size-4" /> {t("lanx.publish.title")}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3 text-sm">
        <p className="text-muted-foreground">{t("lanx.publish.description")}</p>
        <p className="font-mono text-xs">
          {t("lanx.publish.folder")}: &lt;data&gt;/public/{s.slug}/
        </p>
        <p className="text-xs text-muted-foreground">
          {s.lastPublishedAt ? t("lanx.publish.last", { date: formatDateTime(s.lastPublishedAt, { dateStyle: "short", timeStyle: "short" }) }) : t("lanx.publish.never")}
          {s.autoPublishMin > 0 && ` · ${t("lanx.publish.auto", { n: s.autoPublishMin })}`}
        </p>
        {canManage ? (
          <div className="flex flex-wrap gap-2">
            <Button disabled={publish.isPending} onClick={() => publish.mutate()}>
              <Globe /> {t("lanx.publish.now")}
            </Button>
            <Button variant="outline" asChild>
              <a href={lanApi.zipUrl(eventId)} download>
                <Download /> {t("lanx.publish.zip")}
              </a>
            </Button>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">{t("lanx.publish.adminOnly")}</p>
        )}
      </CardContent>
    </Card>
  );
}
