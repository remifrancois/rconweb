import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { GameBadge, StatusDot } from "@/components/server-bits";
import { useServers } from "@/lib/hooks";

export function ServerPicker({ value, onChange }: { value: number[]; onChange: (ids: number[]) => void }) {
  const { data: servers = [] } = useServers();
  const selected = new Set(value);
  const groups = [...new Set(servers.map((s) => s.group || "Servers"))];
  const toggle = (id: number) => onChange(selected.has(id) ? value.filter((x) => x !== id) : [...value, id]);

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap gap-1.5">
        <Button type="button" variant="outline" size="xs" onClick={() => onChange(servers.map((s) => s.id))}>
          All
        </Button>
        {groups.map((g) => (
          <Button key={g} type="button" variant="outline" size="xs" onClick={() => onChange(servers.filter((s) => (s.group || "Servers") === g).map((s) => s.id))}>
            {g}
          </Button>
        ))}
        <Button type="button" variant="ghost" size="xs" onClick={() => onChange([])}>
          None
        </Button>
      </div>
      <div className="grid max-h-56 gap-1.5 overflow-y-auto sm:grid-cols-2">
        {servers.map((s) => (
          <label key={s.id} className="flex cursor-pointer items-center gap-2 rounded-md border px-2.5 py-1.5 text-sm hover:bg-muted/50 has-[[data-state=checked]]:border-primary">
            <Checkbox checked={selected.has(s.id)} onCheckedChange={() => toggle(s.id)} />
            <StatusDot status={s.status} />
            <span className="flex-1 truncate">{s.name}</span>
            <GameBadge game={s.game} />
          </label>
        ))}
      </div>
    </div>
  );
}
