import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { ExternalLink } from "lucide-react";
import { GAMES } from "@rcon/shared";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CopyButton } from "@/features/docs/copy-button";
import { DOC_OSES, setupGuide, type DocOs, type GuideStep } from "@/features/docs/setup-guide";
import { DOC_GAMES, isDocGame, type DocGame } from "@/features/docs/types";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";

const OS_LABEL: Record<DocOs, string> = { linux: "Linux", windows: "Windows" };

/** Appendix: how to start your own CS: Source or CS2 server, step by step. */
export function ServerSetupPage() {
  const { t } = useT();
  const canManage = useCan("agents.manage");
  const [params, setParams] = useSearchParams();
  const asked = params.get("game") ?? undefined;
  const game: DocGame = isDocGame(asked) ? asked : "cs2";
  const [os, setOs] = useState<DocOs>("linux");

  return (
    <div className="mx-auto grid max-w-4xl gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("docs.setupTitle", { game: GAMES[game].name })}</h1>
        <p className="text-sm text-muted-foreground">{t("docs.setupText")}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Tabs value={game} onValueChange={(v) => setParams({ game: v }, { replace: true })}>
          <TabsList aria-label={t("servers.game")}>
            {DOC_GAMES.map((g) => (
              <TabsTrigger key={g} value={g} className="px-3">
                {GAMES[g].name}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        <Tabs value={os} onValueChange={(v) => setOs(v as DocOs)}>
          <TabsList aria-label={t("docs.os")}>
            {DOC_OSES.map((o) => (
              <TabsTrigger key={o} value={o} className="px-3">
                {OS_LABEL[o]}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      <ol className="grid gap-3">
        {setupGuide(game, os).map((s, i) => (
          <Step key={s.title.en} n={i + 1} step={s} />
        ))}
      </ol>
      <Card>
        <CardHeader>
          <CardTitle className="text-base">{t("docs.thenTitle")}</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <p>{t("docs.thenText")}</p>
          {canManage && <p className="text-muted-foreground">{t("docs.agentText")}</p>}
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            <DocLink to="/">{t("nav.dashboard")}</DocLink>
            {canManage && <DocLink to="/agents">{t("nav.agents")}</DocLink>}
            <DocLink to={`/docs/commands/${game}`}>{t("docs.commandsTitle", { game: GAMES[game].name })}</DocLink>
          </p>
        </CardContent>
      </Card>
    </div>
  );
}

function DocLink({ to, children }: { to: string; children: string }) {
  return (
    <Link to={to} className="underline underline-offset-4">
      {children}
    </Link>
  );
}

function Step({ n, step }: { n: number; step: GuideStep }) {
  const { lang } = useT();
  return (
    <li className="min-w-0">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2.5 text-base">
            <span aria-hidden className="flex size-6 shrink-0 items-center justify-center rounded-full bg-muted text-xs tabular-nums">
              {n}
            </span>
            {step.title[lang]}
          </CardTitle>
        </CardHeader>
        <CardContent className="grid min-w-0 gap-2 text-sm">
          {step.body.map((b) => (
            <p key={b.en}>{b[lang]}</p>
          ))}
          {step.link && (
            <a href={step.link.href} target="_blank" rel="noopener noreferrer" className="inline-flex w-fit items-center gap-1.5 underline underline-offset-4">
              {step.link.label} <ExternalLink className="size-3.5" />
            </a>
          )}
          {step.code && (
            <div className="min-w-0 rounded-md border bg-muted/50">
              {step.code.file && <div className="border-b px-3 py-1.5 font-mono text-xs text-muted-foreground [overflow-wrap:anywhere]">{step.code.file}</div>}
              <div className="flex items-start gap-2 p-2 pl-3">
                <pre className="min-w-0 flex-1 overflow-x-auto py-1 font-mono text-xs leading-5">{step.code.value}</pre>
                <CopyButton value={step.code.value} />
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </li>
  );
}
