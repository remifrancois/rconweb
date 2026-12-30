import { useState } from "react";
import { useNavigate } from "react-router";
import { ChevronRight, Network, Server, Trophy } from "lucide-react";
import { gamesByFamily, type GameId } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ConnectForm } from "@/features/intro/connect-form";
import { CREATE_INTENT } from "@/features/intro/create-intent";
import { useT } from "@/lib/i18n";

type Step = { name: "goal" } | { name: "game" } | { name: "connect"; game: GameId };

/** First-run popup: start a LAN, start a tournament, or connect a game server (game, then address and RCON password). */
export function IntroDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        {/* Mounted with the popup, so it always starts at the first step. */}
        <IntroSteps onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function IntroSteps({ onClose }: { onClose: () => void }) {
  const [step, setStep] = useState<Step>({ name: "goal" });
  const navigate = useNavigate();
  const { t, tx } = useT();

  const go = (path: string, state?: object) => {
    onClose();
    void navigate(path, { state });
  };

  if (step.name === "connect") {
    return <ConnectForm game={step.game} onBack={() => setStep({ name: "game" })} onDone={(id) => go(`/servers/${id}`)} />;
  }

  if (step.name === "game") {
    return (
      <>
        <DialogHeader>
          <DialogTitle>{t("intro.gameTitle")}</DialogTitle>
          <DialogDescription>{t("intro.gameText")}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3">
          {gamesByFamily().map((fam) => (
            <div key={fam.family} className="grid gap-1.5">
              <div className="text-xs text-muted-foreground">{tx(`family.${fam.family}`, fam.label)}</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {fam.games.map((g) => (
                  <Button key={g.id} variant="outline" className="justify-start" onClick={() => setStep({ name: "connect", game: g.id })}>
                    {g.name}
                  </Button>
                ))}
              </div>
            </div>
          ))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setStep({ name: "goal" })}>
            {t("intro.back")}
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{t("intro.title")}</DialogTitle>
        <DialogDescription>{t("intro.text")}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-2">
        <Goal icon={Network} title={t("intro.lan")} text={t("intro.lanText")} onClick={() => go("/lan", CREATE_INTENT)} />
        <Goal icon={Trophy} title={t("intro.tournament")} text={t("intro.tournamentText")} onClick={() => go("/tournaments", CREATE_INTENT)} />
        <Goal icon={Server} title={t("intro.server")} text={t("intro.serverText")} onClick={() => setStep({ name: "game" })} />
      </div>
      <DialogFooter>
        <Button variant="ghost" onClick={onClose}>
          {t("intro.skip")}
        </Button>
      </DialogFooter>
    </>
  );
}

function Goal({ icon: Icon, title, text, onClick }: { icon: typeof Server; title: string; text: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex items-center gap-3 rounded-lg border p-3 text-left transition-colors outline-none hover:border-primary/60 hover:bg-muted/50 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
        <Icon className="size-4" />
      </span>
      <span className="grid flex-1">
        <span className="font-medium">{title}</span>
        <span className="text-xs text-muted-foreground">{text}</span>
      </span>
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </button>
  );
}
