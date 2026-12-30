import { useState } from "react";
import { Link, Navigate, useParams } from "react-router";
import { Search } from "lucide-react";
import { GAMES } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { commandName, COMMANDS, filterCommands, type DocGroup } from "@/features/docs/commands";
import { CopyButton } from "@/features/docs/copy-button";
import { isDocGame } from "@/features/docs/types";
import { useT } from "@/lib/i18n";

/** Appendix: the manual console commands of CS: Source or CS2. */
export function CommandsPage() {
  const { game } = useParams();
  const { t, lang } = useT();
  const [query, setQuery] = useState("");
  if (!isDocGame(game)) return <Navigate to="/docs/commands/cs2" replace />;
  const groups = filterCommands(COMMANDS[game], query, lang);

  return (
    <div className="mx-auto grid max-w-5xl gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("docs.commandsTitle", { game: GAMES[game].name })}</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">{t("docs.commandsText")}</p>
      </div>
      <div className="relative sm:max-w-sm">
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input type="search" className="pl-8" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("docs.search")} aria-label={t("docs.search")} />
      </div>
      {groups.map((g) => (
        <CommandGroup key={g.id} group={g} />
      ))}
      {groups.length === 0 && <p className="text-sm text-muted-foreground">{t("docs.noResult", { query })}</p>}
      <p className="text-sm text-muted-foreground">
        <Link to={`/docs/server-setup?game=${game}`} className="underline underline-offset-4 hover:text-foreground">
          {t("docs.toSetup", { game: GAMES[game].name })}
        </Link>
      </p>
    </div>
  );
}

function CommandGroup({ group }: { group: DocGroup }) {
  const { t, lang } = useT();
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">{group.title[lang]}</CardTitle>
        {group.note && <CardDescription>{group.note[lang]}</CardDescription>}
      </CardHeader>
      <CardContent>
        <Table className="table-fixed">
          <TableHeader>
            <TableRow>
              <TableHead className="w-[45%] sm:w-[42%]">{t("docs.colCommand")}</TableHead>
              <TableHead className="hidden w-20 sm:table-cell">{t("docs.colDefault")}</TableHead>
              <TableHead>{t("docs.colHelp")}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {group.commands.map((c) => (
              <TableRow key={c.usage}>
                <TableCell className="align-top whitespace-normal">
                  <span className="flex items-start gap-1">
                    <code className="min-w-0 flex-1 text-xs leading-5 [overflow-wrap:anywhere]">{c.usage}</code>
                    <CopyButton value={commandName(c)} className="hidden sm:inline-flex" />
                  </span>
                </TableCell>
                <TableCell className="hidden align-top font-mono text-xs leading-5 text-muted-foreground sm:table-cell">{c.def ?? "—"}</TableCell>
                <TableCell className="align-top whitespace-normal">
                  {c.help[lang]}
                  {c.def !== undefined && <span className="text-muted-foreground sm:hidden"> ({t("docs.defaultInline", { value: c.def })})</span>}
                  {c.cheat && (
                    <Badge variant="outline" className="ml-2">
                      sv_cheats 1
                    </Badge>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
