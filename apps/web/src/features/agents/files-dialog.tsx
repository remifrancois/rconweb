import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { FileCog, RefreshCw, Save } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useT } from "@/lib/i18n";
import { call, err } from "@/features/agents/agent-utils";

export function FilesDialog({ base, name, disabled }: { base: string; name: string; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState("cfg/server.cfg");
  const [content, setContent] = useState("");
  const { t } = useT();
  const files = useQuery({ queryKey: ["agent-files", base], queryFn: () => call<{ name: string; dir: boolean; size: number }[]>("GET", `${base}/files?dir=cfg`), enabled: open });
  const load = useMutation({ mutationFn: (p: string) => call<{ content: string }>("GET", `${base}/file?path=${encodeURIComponent(p)}`), onSuccess: (r) => setContent(r.content), onError: (e) => (setContent(""), err(e)) });
  const save = useMutation({ mutationFn: () => call("PUT", `${base}/file`, { path: file, content }), onSuccess: () => toast.success(t("agents.fileSaved", { file })), onError: err });
  useEffect(() => {
    if (open) load.mutate(file);
  }, [open]);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="xs" variant="outline" disabled={disabled}>
          <FileCog /> {t("agents.files")}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{t("agents.configFiles", { name })}</DialogTitle>
          <DialogDescription>{t("agents.configFilesDescription")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 md:grid-cols-[14rem_1fr]">
          <div className="grid max-h-[60vh] content-start gap-1 overflow-y-auto">
            {["cfg/server.cfg", "mapcycle.txt", "motd.txt"].map((p) => (
              <Button key={p} size="xs" variant={p === file ? "secondary" : "ghost"} className="justify-start font-mono" onClick={() => (setFile(p), load.mutate(p))}>
                {p}
              </Button>
            ))}
            {files.data
              ?.filter((x) => !x.dir && `cfg/${x.name}` !== "cfg/server.cfg")
              .map((x) => (
                <Button key={x.name} size="xs" variant={`cfg/${x.name}` === file ? "secondary" : "ghost"} className="justify-start font-mono" onClick={() => (setFile(`cfg/${x.name}`), load.mutate(`cfg/${x.name}`))}>
                  cfg/{x.name}
                </Button>
              ))}
            <Button size="xs" variant="ghost" onClick={() => void files.refetch()}>
              <RefreshCw /> {t("common.refresh")}
            </Button>
          </div>
          <div className="grid gap-2">
            <Input className="font-mono" value={file} onChange={(e) => setFile(e.target.value)} />
            <Textarea rows={22} className="font-mono text-xs" value={content} onChange={(e) => setContent(e.target.value)} spellCheck={false} />
            <Button className="justify-self-end" onClick={() => save.mutate()} disabled={save.isPending}>
              <Save /> {t("common.save")}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
