import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Radar } from "lucide-react";
import type { ScanMode, ScanResponse } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { api } from "@/lib/api";
import { useCan } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { ScanResults } from "./scan-results";

const MODES: ScanMode[] = ["local", "subnet", "custom"];

/** Finds game servers on this machine or the LAN and offers to add them. Admin only (the API checks it too). */
export function ScanPage() {
  const { t, tp } = useT();
  const canManage = useCan("servers.manage");
  const [mode, setMode] = useState<ScanMode>("local");
  const [subnet, setSubnet] = useState("");
  const [custom, setCustom] = useState("");
  const [result, setResult] = useState<ScanResponse | null>(null);
  const nets = useQuery({ queryKey: ["scan-networks"], queryFn: api.scanNetworks, enabled: canManage });
  const cidr = subnet || nets.data?.[0]?.cidr || "";

  const scan = useMutation({
    mutationFn: () => api.scan({ mode, target: mode === "subnet" ? cidr : mode === "custom" ? custom : undefined }),
    onSuccess: (r) => setResult(r),
    onError: (e) => toast.error((e as Error).message),
  });

  const hint = { local: t("scan.modeLocalHint"), subnet: t("scan.modeSubnetHint"), custom: t("scan.modeCustomHint") };
  const label = { local: t("scan.modeLocal"), subnet: t("scan.modeSubnet"), custom: t("scan.modeCustom") };
  const disabled = !canManage || scan.isPending || (mode === "subnet" && !cidr) || (mode === "custom" && !custom.trim());
  const hostsLabel = mode === "local" ? tp("scan.hosts", 1) : mode === "subnet" ? tp("scan.hosts", 254) : custom;

  return (
    <div className="mx-auto grid max-w-6xl gap-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-semibold tracking-tight">
          <Radar className="size-6" /> {t("scan.title")}
        </h1>
        <p className="max-w-3xl text-sm text-muted-foreground">{t("scan.description")}</p>
      </div>

      <Card>
        <CardHeader>
          <div className="grid gap-2 sm:grid-cols-3">
            {MODES.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                aria-pressed={mode === m}
                className={cn("rounded-lg border p-3 text-left transition-colors hover:border-primary/60", mode === m && "border-primary bg-primary/5 ring-1 ring-primary")}
              >
                <div className="text-sm font-medium">{label[m]}</div>
                <div className="text-xs text-muted-foreground">{hint[m]}</div>
              </button>
            ))}
          </div>
        </CardHeader>
        <CardContent className="grid gap-3">
          {mode === "subnet" &&
            (nets.data && nets.data.length > 0 ? (
              <Select value={cidr} onValueChange={setSubnet}>
                <SelectTrigger className="w-full sm:w-96">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {nets.data.map((n) => (
                    <SelectItem key={n.cidr} value={n.cidr}>
                      {n.cidr} · {n.name} ({n.address})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <p className="text-sm text-muted-foreground">{nets.isLoading ? "…" : t("scan.noNetworks")}</p>
            ))}
          {mode === "custom" && <Input className="font-mono sm:w-[32rem]" value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={t("scan.customPlaceholder")} />}
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => scan.mutate()} disabled={disabled}>
              {scan.isPending ? <Loader2 className="animate-spin" /> : <Radar />}
              {scan.isPending ? t("scan.running", { hosts: hostsLabel }) : t("scan.run")}
            </Button>
            <CardDescription className="text-xs">{t("scan.ports")}</CardDescription>
          </div>
        </CardContent>
      </Card>

      {result && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              {t("scan.summary", { found: result.hits.length, hosts: tp("scan.hosts", result.hosts), probes: result.probes, seconds: (result.durationMs / 1000).toFixed(1) })}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {result.hits.length ? <ScanResults hits={result.hits} onAdded={() => scan.mutate()} /> : <p className="text-sm text-muted-foreground">{t("scan.none")}</p>}
          </CardContent>
        </Card>
      )}
    </div>
  );
}
