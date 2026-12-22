import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { toast } from "sonner";
import { Plus, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { lanApi } from "@/lib/api-lan";
import { useT } from "@/lib/i18n";
import { onError, useRefresh } from "./hooks";

/** Parses "name, steamid" lines (any SteamID format; the server checks them). */
export function parsePlayerLines(text: string): { name: string; steamId: string }[] {
  return text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      const [name = "", steamId = ""] = l.split(/[,;\t]/).map((x) => x.trim());
      return { name: name.slice(0, 32), steamId: steamId.slice(0, 32) };
    });
}

export function RegistrationForm({ eventId }: { eventId: number }) {
  const { t } = useT();
  const refresh = useRefresh(eventId);
  const [team, setTeam] = useState("");
  const [tag, setTag] = useState("");
  const [contact, setContact] = useState("");
  const [players, setPlayers] = useState("");
  const [csv, setCsv] = useState("");
  const add = useMutation({
    mutationFn: () => lanApi.addRegistration(eventId, { team, tag, contact, tournamentId: null, note: "", players: parsePlayerLines(players) }),
    onSuccess: () => {
      setTeam("");
      setTag("");
      setContact("");
      setPlayers("");
      refresh("lan-registrations");
    },
    onError,
  });
  const imp = useMutation({
    mutationFn: () => lanApi.importRegistrations(eventId, csv),
    onSuccess: (r) => {
      toast.success(t("lanx.reg.imported", { n: r.added }));
      setCsv("");
      refresh("lan-registrations");
    },
    onError,
  });
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="grid content-start gap-2 rounded-lg border p-3">
        <div className="grid grid-cols-[1fr_5rem] gap-2">
          <div className="grid gap-1.5">
            <Label htmlFor="rteam">{t("bracket.team")}</Label>
            <Input id="rteam" maxLength={40} value={team} onChange={(e) => setTeam(e.target.value)} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="rtag">{t("lanx.reg.tag")}</Label>
            <Input id="rtag" maxLength={8} value={tag} onChange={(e) => setTag(e.target.value)} />
          </div>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="rcontact">{t("lanx.reg.contact")}</Label>
          <Input id="rcontact" maxLength={120} value={contact} onChange={(e) => setContact(e.target.value)} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="rplayers">{t("lanx.reg.players")}</Label>
          <Textarea id="rplayers" rows={5} className="font-mono text-xs" value={players} onChange={(e) => setPlayers(e.target.value)} placeholder={"ZywOo, STEAM_0:1:123\napEX, [U:1:456]\nmezii, 76561198000000000"} />
        </div>
        <Button disabled={!team.trim() || add.isPending} onClick={() => add.mutate()}>
          <Plus /> {t("lanx.reg.add")}
        </Button>
      </div>
      <div className="grid content-start gap-2 rounded-lg border p-3">
        <Label htmlFor="rcsv">{t("lanx.reg.importCsv")}</Label>
        <Textarea id="rcsv" rows={8} className="font-mono text-xs" value={csv} onChange={(e) => setCsv(e.target.value)} placeholder={"team,player,steamid,tag,contact\nVitality,ZywOo,STEAM_0:1:123,VIT,cap@example.org\nVitality,apEX,[U:1:456]"} />
        <Button variant="secondary" disabled={!csv.trim() || imp.isPending} onClick={() => imp.mutate()}>
          <Upload /> {t("lan.import")}
        </Button>
      </div>
    </div>
  );
}
