import { request } from "@/lib/api";
import { toast } from "sonner";
import { type AgentBundle, type AgentInfo, type AgentRecord } from "@rcon/shared";
import { type TKey } from "@/lib/i18n";

export type AgentRow = { agent: AgentRecord; info: AgentInfo | null; error: string | null };

export type InstanceAction = "install" | "update" | "validate" | "start" | "stop" | "restart";

export const ACTION_DONE: Record<InstanceAction, TKey> = {
  install: "agents.done.install",
  update: "agents.done.update",
  validate: "agents.done.validate",
  start: "agents.done.start",
  stop: "agents.done.stop",
  restart: "agents.done.restart",
};

export const call = request;

export const err = (e: unknown) => toast.error((e as Error).message);

export function downloadBundle(b: AgentBundle) {
  const blob = new Blob([JSON.stringify(b, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `rcon-agent-${b.agentId}.bundle.json`;
  a.click();
  URL.revokeObjectURL(a.href);
}
