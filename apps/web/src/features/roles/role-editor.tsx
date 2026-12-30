import { useState, type FormEvent } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, Loader2, ShieldAlert, Trash2 } from "lucide-react";
import { PERMISSION_GROUPS, PERMISSION_NEEDS, SENSITIVE_PERMISSIONS, normalizePermissions, type Permission, type RoleInfo, type RoleInput } from "@rcon/shared";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { useRoleText } from "@/lib/role-names";

export type RoleDraft = RoleInput;

interface Props {
  /** The stored role, or nothing for a new one. */
  role?: RoleInfo;
  draft: RoleDraft;
  /** Called with the saved new role, or without anything after a cancel or a delete. */
  onDone: (created?: RoleInfo) => void;
  onCopy?: () => void;
}

const neededBy = (p: Permission, chosen: readonly Permission[]) => chosen.find((c) => PERMISSION_NEEDS[c] === p);

export function RoleEditor({ role, draft, onDone, onCopy }: Props) {
  const qc = useQueryClient();
  const { t } = useT();
  const text = useRoleText();
  const locked = !!role?.builtin;
  const [name, setName] = useState(draft.name);
  const [description, setDescription] = useState(draft.description);
  const [chosen, setChosen] = useState<Permission[]>(() => normalizePermissions(draft.permissions));
  const changed = !role || name.trim() !== role.name || description.trim() !== role.description || chosen.join() !== normalizePermissions(role.permissions).join();

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["roles"] });
    void qc.invalidateQueries({ queryKey: ["users"] });
  };
  const save = useMutation({
    mutationFn: () => {
      const input: RoleInput = { name: name.trim(), description: description.trim(), permissions: chosen };
      return role ? api.updateRole(role.id, input) : api.createRole(input);
    },
    onSuccess: async (saved) => {
      toast.success(t(role ? "roles.saved" : "roles.createdToast"));
      refresh();
      if (role) return;
      await qc.refetchQueries({ queryKey: ["roles"] });
      onDone(saved);
    },
    onError: (e) => toast.error((e as Error).message),
  });
  const remove = useMutation({
    mutationFn: () => api.deleteRole(role!.id),
    onSuccess: () => {
      toast.success(t("roles.deleted"));
      refresh();
      onDone();
    },
    onError: (e) => toast.error((e as Error).message),
  });

  const toggle = (p: Permission, on: boolean) => setChosen((list) => normalizePermissions(on ? [...list, p] : list.filter((x) => x !== p)));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const shownName = role ? text.name(role.id, role.name) : name;

  return (
    <Card>
      <form onSubmit={submit} className="contents">
        <CardHeader>
          <CardTitle className="flex flex-wrap items-center justify-between gap-2">
            <span>{shownName}</span>
            <span className="flex gap-2">
              {onCopy && (
                <Button type="button" variant="outline" size="sm" onClick={onCopy}>
                  <Copy /> {t("roles.duplicate")}
                </Button>
              )}
              {role && !locked && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button type="button" variant="outline" size="sm" disabled={role.users > 0} title={role.users > 0 ? t("roles.inUse") : undefined}>
                      <Trash2 /> {t("common.delete")}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t("roles.deleteTitle", { name: shownName })}</AlertDialogTitle>
                      <AlertDialogDescription>{t("roles.deleteText")}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t("common.cancel")}</AlertDialogCancel>
                      <AlertDialogAction onClick={() => remove.mutate()}>{t("common.delete")}</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </span>
          </CardTitle>
          <CardDescription>{locked ? `${text.description(role)} ${t("roles.builtinLocked")}` : t("roles.always")}</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-5">
          {!locked && (
            <div className="grid gap-3 sm:grid-cols-[14rem_1fr]">
              <div className="grid content-start gap-2">
                <Label htmlFor="role-name">{t("roles.name")}</Label>
                <Input id="role-name" value={name} onChange={(e) => setName(e.target.value)} minLength={2} maxLength={40} required />
              </div>
              <div className="grid content-start gap-2">
                <Label htmlFor="role-description">{t("roles.description")}</Label>
                <Textarea id="role-description" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={300} placeholder={t("roles.descriptionPlaceholder")} />
              </div>
            </div>
          )}
          <h2 className="text-sm font-medium">{t("roles.permissions")}</h2>
          <div className="grid gap-5 lg:grid-cols-2">
            {PERMISSION_GROUPS.map((g) => (
              <fieldset key={g.id} className="grid content-start gap-3">
                <legend className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">{t(`roles.group.${g.id}`)}</legend>
                {g.permissions.map((p) => {
                  const on = chosen.includes(p);
                  const by = on ? neededBy(p, chosen) : undefined;
                  const id = `perm-${p}`;
                  return (
                    <div key={p} className="flex items-start gap-2.5">
                      <Checkbox id={id} className="mt-0.5" checked={on} disabled={locked || !!by} aria-describedby={`${id}-help`} onCheckedChange={(v) => toggle(p, v === true)} />
                      <div className="grid gap-0.5">
                        <Label htmlFor={id} className="flex-wrap">
                          {t(`roles.perm.${p}.label`)}
                          {SENSITIVE_PERMISSIONS.includes(p) && (
                            <Badge variant="outline" title={t("roles.sensitiveHelp")}>
                              <ShieldAlert /> {t("roles.sensitive")}
                            </Badge>
                          )}
                        </Label>
                        <p id={`${id}-help`} className="text-xs text-muted-foreground">
                          {t(`roles.perm.${p}.help`)}
                          {by && !locked && ` ${t("roles.neededBy", { name: t(`roles.perm.${by}.label`) })}.`}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </fieldset>
            ))}
          </div>
          {!locked && chosen.some((p) => SENSITIVE_PERMISSIONS.includes(p)) && (
            <p className="flex gap-2 rounded-md border px-3 py-2 text-xs text-muted-foreground">
              <ShieldAlert className="size-4 shrink-0" /> {t("roles.sensitiveHelp")}
            </p>
          )}
          {!locked && (
            <div className="flex items-center justify-end gap-3">
              {role && changed && <span className="text-xs text-muted-foreground">{t("roles.unsaved")}</span>}
              {!role && (
                <Button type="button" variant="outline" onClick={() => onDone()}>
                  {t("common.cancel")}
                </Button>
              )}
              <Button type="submit" disabled={!changed || save.isPending || name.trim().length < 2}>
                {save.isPending && <Loader2 className="animate-spin" />}
                {t(role ? "common.save" : "common.create")}
              </Button>
            </div>
          )}
        </CardContent>
      </form>
    </Card>
  );
}
