import { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Lock, Plus, Users } from "lucide-react";
import type { RoleInfo } from "@rcon/shared";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { useIsAdmin } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { useRoleText } from "@/lib/role-names";
import { cn } from "@/lib/utils";
import { RoleEditor, type RoleDraft } from "./role-editor";

export function RolesPage() {
  const isAdmin = useIsAdmin();
  const roles = useQuery({ queryKey: ["roles"], queryFn: api.roles, enabled: isAdmin });
  const [selectedId, setSelectedId] = useState("admin");
  /** A role being written that is not stored yet. */
  const [fresh, setFresh] = useState<RoleDraft | null>(null);
  const { t, tp } = useT();
  const text = useRoleText();
  const editor = useRef<HTMLDivElement>(null);

  if (!isAdmin) return <p className="text-sm text-muted-foreground">{t("roles.adminOnly")}</p>;
  const list = roles.data ?? [];
  const selected = list.find((r) => r.id === selectedId) ?? list[0];

  /** On a phone the editor is below the list: bring it into view. */
  const reveal = () => requestAnimationFrame(() => {
    if (window.matchMedia("(max-width: 767px)").matches) editor.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  });
  const write = (draft: RoleDraft) => {
    setFresh(draft);
    reveal();
  };
  /** Keeps generated names unique, so a copy can be saved straight away. */
  const freeName = (base: string) => {
    const taken = new Set(list.map((r) => r.name.toLowerCase()));
    let name = base.slice(0, 40);
    for (let i = 2; taken.has(name.toLowerCase()); i++) name = `${base.slice(0, 36)} ${i}`;
    return name;
  };
  const open = (id: string) => {
    setFresh(null);
    setSelectedId(id);
    reveal();
  };
  const copy = (r: RoleInfo) => write({ name: freeName(t("roles.copyOf", { name: text.name(r.id, r.name) })), description: text.description(r), permissions: r.permissions });

  return (
    <div className="mx-auto grid max-w-6xl gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("roles.title")}</h1>
          <p className="text-sm text-muted-foreground">{t("roles.subtitle")}</p>
        </div>
        <Button onClick={() => write({ name: freeName(t("roles.newName")), description: "", permissions: [] })}>
          <Plus /> {t("roles.add")}
        </Button>
      </div>

      <div className="grid items-start gap-4 md:grid-cols-[16rem_1fr]">
        <nav aria-label={t("roles.title")} className="grid gap-1">
          {list.map((r) => {
            const active = !fresh && r.id === selected?.id;
            return (
              <button
                key={r.id}
                type="button"
                aria-current={active || undefined}
                onClick={() => open(r.id)}
                className={cn("grid gap-0.5 rounded-lg border px-3 py-2 text-left transition-colors", active ? "border-ring bg-accent text-accent-foreground" : "border-transparent hover:bg-muted")}
              >
                <span className="flex items-center justify-between gap-2 text-sm font-medium">
                  <span className="truncate">{text.name(r.id, r.name)}</span>
                  {r.builtin && (
                    <Badge variant="outline" className="shrink-0">
                      <Lock /> {t("roles.builtin")}
                    </Badge>
                  )}
                </span>
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Users className="size-3" /> {tp("roles.users", r.users)} · {tp("roles.count", r.permissions.length)}
                </span>
              </button>
            );
          })}
        </nav>

        <div ref={editor} className="scroll-mt-4">
        {fresh ? (
          <RoleEditor key={`new:${fresh.name}`} draft={fresh} onDone={(r) => (r ? open(r.id) : setFresh(null))} />
        ) : (
          selected && <RoleEditor key={selected.id} role={selected} draft={selected} onDone={() => setSelectedId("admin")} onCopy={() => copy(selected)} />
        )}
        </div>
      </div>
    </div>
  );
}
