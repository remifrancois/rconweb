import { useQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useT } from "@/lib/i18n";
import { type AgentRow, call } from "@/features/agents/agent-utils";
import { EnrollDialog } from "@/features/agents/enroll-dialog";
import { AgentCard } from "@/features/agents/agent-card";

export function AgentsPage() {
  const q = useQuery({ queryKey: ["agents"], queryFn: () => call<AgentRow[]>("GET", "/api/agents"), refetchInterval: 15_000 });
  const { t } = useT();
  return (
    <div className="mx-auto grid max-w-6xl gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("nav.agents")}</h1>
          <p className="text-sm text-muted-foreground">
            {t("agents.subtitle")}
          </p>
        </div>
        <EnrollDialog
          trigger={
            <Button>
              <Plus /> {t("agents.add")}
            </Button>
          }
        />
      </div>
      {q.data?.length === 0 && (
        <Card className="border-dashed">
          <CardContent className="grid gap-2 py-8 text-sm text-muted-foreground">
            <p className="font-medium text-foreground">{t("agents.empty")}</p>
            <ol className="ml-4 list-decimal space-y-1">
              <li>{t("agents.step1")}</li>
              <li>
                {t("agents.step2a")} <span className="font-mono">pnpm --filter @rcon/agent build</span>{t("agents.step2b")}{" "}
                <span className="font-mono">node apps/agent/dist/index.js enroll bundle.json</span>.
              </li>
              <li>
                {t("agents.step3a")} <span className="font-mono">node apps/agent/dist/index.js --config agent.json</span> {t("agents.step3b")}
              </li>
            </ol>
          </CardContent>
        </Card>
      )}
      {q.data?.map((r) => (
        <AgentCard key={r.agent.id} row={r} />
      ))}
    </div>
  );
}
