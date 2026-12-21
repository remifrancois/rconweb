import { useQuery } from "@tanstack/react-query";
import type { Role } from "@rcon/shared";
import { api } from "./api";

export const useAuth = () => useQuery({ queryKey: ["auth"], queryFn: api.authState, staleTime: 60_000 });

export const useMeta = () => useQuery({ queryKey: ["meta"], queryFn: api.meta, staleTime: Infinity });

export const useServers = () => useQuery({ queryKey: ["servers"], queryFn: api.servers });

export const useServer = (id: number) => useQuery({ queryKey: ["server", id], queryFn: () => api.server(id) });

const RANK: Record<Role, number> = { viewer: 0, operator: 1, admin: 2 };

export function useCan(role: Role): boolean {
  const { data } = useAuth();
  return !!data?.user && RANK[data.user.role] >= RANK[role];
}
