import { useState, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Loader2, Plus, Trash2 } from "lucide-react";
import type { Role } from "@rcon/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/hooks";
import { useT, type TKey } from "@/lib/i18n";

const ROLES: { value: Role; label: TKey; help: TKey }[] = [
  { value: "admin", label: "roles.admin", help: "users.help.admin" },
  { value: "operator", label: "roles.operator", help: "users.help.operator" },
  { value: "viewer", label: "roles.viewer", help: "users.help.viewer" },
];

export function UsersPage() {
  const qc = useQueryClient();
  const { data: auth } = useAuth();
  const users = useQuery({ queryKey: ["users"], queryFn: api.users });
  const { t, formatDate } = useT();

  const update = useMutation({
    mutationFn: (v: { id: number; role: Role }) => api.updateUser(v.id, { role: v.role }),
    onSuccess: () => {
      toast.success(t("users.roleUpdated"));
      void qc.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const remove = useMutation({
    mutationFn: (id: number) => api.deleteUser(id),
    onSuccess: () => {
      toast.success(t("users.removed"));
      void qc.invalidateQueries({ queryKey: ["users"] });
    },
    onError: (e) => toast.error((e as Error).message),
  });

  return (
    <div className="mx-auto grid max-w-4xl gap-4">
      <div className="flex items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("nav.users")}</h1>
          <p className="text-sm text-muted-foreground">{t("users.subtitle")}</p>
        </div>
        <CreateUserDialog />
      </div>
      <div className="overflow-hidden rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>{t("login.username")}</TableHead>
              <TableHead className="w-48">{t("users.role")}</TableHead>
              <TableHead>{t("users.created")}</TableHead>
              <TableHead className="w-10" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {users.data?.map((u) => (
              <TableRow key={u.id}>
                <TableCell className="font-medium">
                  {u.username} {u.id === auth?.user?.id && <span className="text-xs text-muted-foreground">{t("users.you")}</span>}
                </TableCell>
                <TableCell>
                  <Select value={u.role} onValueChange={(v) => update.mutate({ id: u.id, role: v as Role })}>
                    <SelectTrigger size="sm" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {ROLES.map((r) => (
                        <SelectItem key={r.value} value={r.value}>
                          {t(r.label)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </TableCell>
                <TableCell className="text-sm text-muted-foreground">{formatDate(u.createdAt)}</TableCell>
                <TableCell>
                  {u.id !== auth?.user?.id && (
                    <Button variant="ghost" size="icon-sm" aria-label={t("users.deleteUser", { name: u.username })} onClick={() => remove.mutate(u.id)}>
                      <Trash2 />
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <div className="grid gap-1 text-xs text-muted-foreground">
        {ROLES.map((r) => (
          <p key={r.value}>
            <span className="font-medium text-foreground">{t(r.label)}</span>{t("users.helpSeparator")}{t(r.help)}
          </p>
        ))}
      </div>
    </div>
  );
}

function CreateUserDialog() {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState<Role>("operator");
  const { t } = useT();

  const create = useMutation({
    mutationFn: () => api.createUser(username, password, role),
    onSuccess: () => {
      toast.success(t("users.createdToast"));
      void qc.invalidateQueries({ queryKey: ["users"] });
      setOpen(false);
      setUsername("");
      setPassword("");
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    create.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button>
          <Plus /> {t("users.add")}
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-sm">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t("users.add")}</DialogTitle>
            <DialogDescription>{t("users.dialogDescription")}</DialogDescription>
          </DialogHeader>
          <div className="grid gap-2">
            <Label htmlFor="new-username">{t("login.username")}</Label>
            <Input id="new-username" value={username} onChange={(e) => setUsername(e.target.value)} pattern="[A-Za-z0-9_.\-]{3,32}" required />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="new-password">{t("login.password")}</Label>
            <Input id="new-password" type="password" autoComplete="new-password" minLength={10} value={password} onChange={(e) => setPassword(e.target.value)} required />
          </div>
          <div className="grid gap-2">
            <Label>{t("users.role")}</Label>
            <Select value={role} onValueChange={(v) => setRole(v as Role)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {ROLES.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {t(r.label)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={create.isPending}>
              {create.isPending && <Loader2 className="animate-spin" />}
              {t("common.create")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
