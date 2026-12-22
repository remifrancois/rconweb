import { useEffect, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, Loader2 } from "lucide-react";
import { type AgentBundle, type AgentRecord } from "@rcon/shared";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useT } from "@/lib/i18n";
import { call, err, downloadBundle } from "@/features/agents/agent-utils";

export function EnrollDialog({ trigger }: { trigger: ReactNode }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [id, setId] = useState("");
  const [name, setName] = useState("");
  const [url, setUrl] = useState("https://192.168.1.20:8744");
  const [bundle, setBundle] = useState<AgentBundle | null>(null);
  const { t } = useT();
  const create = useMutation({
    mutationFn: () => call<{ agent: AgentRecord; bundle: AgentBundle }>("POST", "/api/agents", { id, name, url }),
    onSuccess: (r) => {
      setBundle(r.bundle);
      void qc.invalidateQueries({ queryKey: ["agents"] });
    },
    onError: err,
  });
  useEffect(() => {
    if (!open) setBundle(null);
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("agents.enrollTitle")}</DialogTitle>
          <DialogDescription>{t("agents.enrollDescription")}</DialogDescription>
        </DialogHeader>
        {bundle ? (
          <div className="grid gap-3">
            <Alert>
              <AlertDescription>{t("agents.bundleOnce")}</AlertDescription>
            </Alert>
            <Button onClick={() => downloadBundle(bundle)}>
              <Download /> {t("agents.downloadBundle")}
            </Button>
          </div>
        ) : (
          <form
            className="grid gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              create.mutate();
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="grid gap-2">
                <Label htmlFor="aid">{t("agents.id")}</Label>
                <Input id="aid" value={id} onChange={(e) => setId(e.target.value.toLowerCase())} pattern="[a-z0-9-]{1,32}" required placeholder="lan-box-1" />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="aname">{t("servers.name")}</Label>
                <Input id="aname" value={name} onChange={(e) => setName(e.target.value)} required maxLength={64} placeholder={t("agents.namePlaceholder")} />
              </div>
            </div>
            <div className="grid gap-2">
              <Label htmlFor="aurl">{t("agents.url")}</Label>
              <Input id="aurl" value={url} onChange={(e) => setUrl(e.target.value)} required />
            </div>
            <DialogFooter>
              <Button type="submit" disabled={create.isPending}>
                {create.isPending && <Loader2 className="animate-spin" />}
                {t("agents.createIssue")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
