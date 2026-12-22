import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Megaphone, Pin, PinOff, Trash2 } from "lucide-react";
import { Markdown } from "@/components/shared/markdown";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { lanApi } from "@/lib/api-lan";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { onError, useRefresh } from "./hooks";

export function AnnouncementsCard({ eventId, closed }: { eventId: number; closed: boolean }) {
  const { t, formatDateTime } = useT();
  const canPost = useCan("operator") && !closed;
  const refresh = useRefresh(eventId);
  const q = useQuery({ queryKey: ["lan-announcements", eventId], queryFn: () => lanApi.announcements(eventId) });
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [pinned, setPinned] = useState(false);
  const done = () => refresh("lan-announcements", "lan-screen");
  const post = useMutation({
    mutationFn: () => lanApi.addAnnouncement(eventId, { title, body, pinned }),
    onSuccess: () => {
      setTitle("");
      setBody("");
      setPinned(false);
      done();
    },
    onError,
  });
  const pin = useMutation({ mutationFn: (a: { id: number; title: string; body: string; pinned: boolean }) => lanApi.updateAnnouncement(a.id, { title: a.title, body: a.body, pinned: !a.pinned }), onSuccess: done, onError });
  const del = useMutation({ mutationFn: (id: number) => lanApi.deleteAnnouncement(id), onSuccess: done, onError });
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-sm">
          <Megaphone className="size-4" /> {t("lanx.news.title")}
        </CardTitle>
      </CardHeader>
      <CardContent className="grid gap-3">
        {canPost && (
          <div className="grid gap-2 rounded-lg border p-3">
            <Input placeholder={t("lanx.news.titlePlaceholder")} maxLength={80} value={title} onChange={(e) => setTitle(e.target.value)} />
            <Textarea rows={3} placeholder={t("lanx.news.bodyPlaceholder")} maxLength={4000} value={body} onChange={(e) => setBody(e.target.value)} />
            <div className="flex items-center gap-2">
              <Button size="sm" disabled={!body.trim() || post.isPending} onClick={() => post.mutate()}>
                {t("lanx.news.post")}
              </Button>
              <Button size="sm" variant={pinned ? "default" : "outline"} onClick={() => setPinned(!pinned)}>
                <Pin /> {t("lanx.news.pin")}
              </Button>
            </div>
          </div>
        )}
        <ul className="grid gap-2">
          {(q.data ?? []).map((a) => (
            <li key={a.id} className="grid gap-1 rounded-lg border p-3">
              <div className="flex items-center gap-2 text-sm">
                {a.pinned && <Pin className="size-3.5" />}
                <strong>{a.title || t("lanx.news.untitled")}</strong>
                <span className="text-xs text-muted-foreground">{formatDateTime(a.createdAt, { dateStyle: "short", timeStyle: "short" })}</span>
                {canPost && (
                  <span className="ml-auto flex">
                    <Button size="icon-xs" variant="ghost" aria-label={t("lanx.news.pin")} onClick={() => pin.mutate(a)}>
                      {a.pinned ? <PinOff /> : <Pin />}
                    </Button>
                    <Button size="icon-xs" variant="ghost" aria-label={t("common.remove")} onClick={() => del.mutate(a.id)}>
                      <Trash2 />
                    </Button>
                  </span>
                )}
              </div>
              <Markdown text={a.body} />
            </li>
          ))}
          {(q.data ?? []).length === 0 && <li className="py-4 text-center text-sm text-muted-foreground">{t("lanx.news.empty")}</li>}
        </ul>
      </CardContent>
    </Card>
  );
}
