import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Crosshair, FlaskConical, Loader2 } from "lucide-react";
import type { Role } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { LangSwitcher } from "@/components/layout/lang-switcher";
import { DisplayControls } from "@/components/layout/display-controls";

export function LoginPage({ setup, codeRequired, demo }: { setup: boolean; codeRequired?: boolean; demo?: { username: string; role: Role | null }[] }) {
  const qc = useQueryClient();
  const { t } = useT();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (setup && password !== confirm) {
      setError(t("login.mismatch"));
      return;
    }
    setBusy(true);
    try {
      if (setup) await api.setup(username, password, codeRequired ? code : undefined);
      else await api.login(username, password);
      await qc.invalidateQueries({ queryKey: ["auth"] });
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative flex min-h-svh items-center justify-center overflow-hidden p-4">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top,var(--color-primary)/12%,transparent_60%)]" />
      <div className="absolute right-4 top-4 flex items-center gap-1.5">
        <DisplayControls />
        <LangSwitcher />
      </div>
      <Card className="relative w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <div className="mx-auto mb-2 flex size-11 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <Crosshair className="size-5" />
          </div>
          <CardTitle>{setup ? t("login.setupTitle") : t("login.title")}</CardTitle>
          <CardDescription>
            {setup ? t("login.setupDescription") : t("login.description")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="username">{t("login.username")}</Label>
              <Input id="username" autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required autoFocus />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="password">{t("login.password")}</Label>
              <Input
                id="password"
                type="password"
                autoComplete={setup ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={setup ? 10 : undefined}
                required
              />
              {setup && <p className="text-xs text-muted-foreground">{t("login.minLength")}</p>}
            </div>
            {setup && (
              <div className="grid gap-2">
                <Label htmlFor="confirm">{t("login.confirm")}</Label>
                <Input id="confirm" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
              </div>
            )}
            {setup && codeRequired && (
              <div className="grid gap-2">
                <Label htmlFor="setup-code">{t("login.setupCode")}</Label>
                <Input id="setup-code" className="font-mono" autoComplete="off" spellCheck={false} value={code} onChange={(e) => setCode(e.target.value)} aria-describedby="setup-code-help" required />
                <p id="setup-code-help" className="text-xs text-muted-foreground">{t("login.setupCodeHelp")}</p>
              </div>
            )}
            {error && (
              <Alert variant="destructive">
                <AlertDescription>{error}</AlertDescription>
              </Alert>
            )}
            <Button type="submit" disabled={busy} size="lg">
              {busy && <Loader2 className="animate-spin" />}
              {setup ? t("login.createAccount") : t("login.signIn")}
            </Button>
          </form>
          {demo && demo.length > 0 && !setup && <DemoEntry accounts={demo} />}
        </CardContent>
      </Card>
    </div>
  );
}

function DemoEntry({ accounts }: { accounts: { username: string; role: Role | null }[] }) {
  const qc = useQueryClient();
  const { t } = useT();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const enter = async (username: string) => {
    setBusy(username);
    setError(null);
    try {
      await api.demoLogin(username);
      await qc.invalidateQueries({ queryKey: ["auth"] });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const [first, ...others] = accounts;
  return (
    <div className="mt-5 grid gap-3">
      <div className="flex items-center gap-3 text-xs text-muted-foreground">
        <div className="h-px flex-1 bg-border" />
        {t("login.or")}
        <div className="h-px flex-1 bg-border" />
      </div>
      <Button variant="outline" size="lg" className="border-amber-500/40 text-amber-600 dark:text-amber-400 hover:text-amber-300" disabled={!!busy} onClick={() => void enter(first!.username)}>
        {busy === first!.username ? <Loader2 className="animate-spin" /> : <FlaskConical />}
        {t("login.demoEnter")}
      </Button>
      <p className="text-center text-xs text-muted-foreground">{t("login.demoHint")}</p>
      {others.length > 0 && (
        <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs">
          {others.map((a) => (
            <button key={a.username} type="button" className="text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" disabled={!!busy} onClick={() => void enter(a.username)}>
              {t("login.demoAs", { name: a.username, role: a.role ?? "?" })}
            </button>
          ))}
        </div>
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
    </div>
  );
}
