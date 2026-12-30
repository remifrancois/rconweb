import { isBuiltinRole, type RoleInfo } from "@rcon/shared";
import { rolesEn } from "./i18n-roles";
import { useT } from "./i18n";

const seeds: Record<string, { name: string; description: string }> = rolesEn.seed;

/**
 * Role names in the reader's language. Built-in and ready-made roles are translated;
 * a role someone renamed or wrote themselves is shown as typed.
 */
export function useRoleText() {
  const { t, tx } = useT();
  const name = (id: string, typed: string | null): string => {
    if (isBuiltinRole(id)) return t(`roles.${id}`);
    return typed !== null && seeds[id]?.name === typed ? tx(`roles.seed.${id}.name`, typed) : (typed ?? id);
  };
  const description = (r: RoleInfo): string => {
    if (isBuiltinRole(r.id)) return t(`roles.builtinHelp.${r.id}`);
    return seeds[r.id]?.description === r.description ? tx(`roles.seed.${r.id}.description`, r.description) : r.description;
  };
  return { name, description };
}
