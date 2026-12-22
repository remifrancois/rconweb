import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { TerminalSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useT } from "@/lib/i18n";
import { call } from "@/features/agents/agent-utils";

export function ConsoleDialog({ base, name }: { base: string; name: string }) {
  const [open, setOpen] = useState(false);
  const { t } = useT();
  const q = useQuery({ queryKey: ["agent-console", base], queryFn: () => call<{ lines: string[] }>("GET", `${base}/console?lines=400`), enabled: open, refetchInterval: open ? 2000 : false });
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="xs" variant="outline">
          <TerminalSquare /> {t("serverTabs.console")}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>{t("agents.processOutput", { name })}</DialogTitle>
          <DialogDescription>{t("agents.processOutputDescription")}</DialogDescription>
        </DialogHeader>
        <pre className="h-[60vh] overflow-auto rounded-lg bg-zinc-950 p-3 font-mono text-[11px] leading-relaxed text-zinc-300">{q.data?.lines.join("\n") ?? "…"}</pre>
      </DialogContent>
    </Dialog>
  );
}
