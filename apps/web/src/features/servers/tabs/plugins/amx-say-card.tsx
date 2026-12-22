import { useState } from "react";
import { Megaphone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { type PluginAction } from "@/lib/api";
import { useT } from "@/lib/i18n";

const COLORS = ["white", "red", "green", "blue", "yellow", "magenta", "cyan"] as const;
const COLOR_CLASS: Record<(typeof COLORS)[number], string> = {
  white: "bg-zinc-200",
  red: "bg-red-500",
  green: "bg-emerald-500",
  blue: "bg-blue-500",
  yellow: "bg-yellow-400",
  magenta: "bg-fuchsia-500",
  cyan: "bg-cyan-400",
};

export function AmxSayCard({ onSend, pending, canOperate }: { onSend: (a: PluginAction) => void; pending: boolean; canOperate: boolean }) {
  const { t } = useT();
  const [msg, setMsg] = useState("");
  const [color, setColor] = useState<(typeof COLORS)[number]>("green");
  const [position, setPosition] = useState<"center" | "top">("center");
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Megaphone className="size-4" /> {t("plg.sayTitle")}
        </CardTitle>
        <CardDescription className="font-mono text-xs">amx_csay / amx_tsay</CardDescription>
      </CardHeader>
      <CardContent>
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (msg.trim()) onSend({ action: "say", message: { text: msg, color, position } });
          }}
        >
          <Input className="min-w-64 flex-1" value={msg} maxLength={150} onChange={(e) => setMsg(e.target.value)} placeholder={t("plg.sayPlaceholder")} />
          <Select value={color} onValueChange={(v) => setColor(v as (typeof COLORS)[number])}>
            <SelectTrigger className="w-32">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {COLORS.map((c) => (
                <SelectItem key={c} value={c}>
                  <span className={`mr-1.5 inline-block size-2.5 rounded-full ${COLOR_CLASS[c]}`} />
                  {c}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={position} onValueChange={(v) => setPosition(v as "center" | "top")}>
            <SelectTrigger className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="center">{t("plg.center")}</SelectItem>
              <SelectItem value="top">{t("plg.top")}</SelectItem>
            </SelectContent>
          </Select>
          <Button type="submit" disabled={!canOperate || !msg.trim() || pending}>
            {t("plg.send")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
