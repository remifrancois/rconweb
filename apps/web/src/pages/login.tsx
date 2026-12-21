import { useState, type FormEvent } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Crosshair, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { LangSwitcher } from "@/components/lang-switcher";

export function LoginPage({ setup }: { setup: boolean }) {
  const qc = useQueryClient();
  const { t } = useT();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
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
      if (setup) await api.setup(username, password);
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
      <LangSwitcher className="absolute right-4 top-4" />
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
        </CardContent>
      </Card>
    </div>
  );
}
