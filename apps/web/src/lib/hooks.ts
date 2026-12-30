import { useQuery } from "@tanstack/react-query";
import { hasPermission, type Permission } from "@rcon/shared";
import { api } from "./api";

export const useAuth = () => useQuery({ queryKey: ["auth"], queryFn: api.authState, staleTime: 60_000 });

export const useMeta = () => useQuery({ queryKey: ["meta"], queryFn: api.meta, staleTime: Infinity });

export const useServers = () => useQuery({ queryKey: ["servers"], queryFn: api.servers });

export const useServer = (id: number) => useQuery({ queryKey: ["server", id], queryFn: () => api.server(id) });

/** True when the signed-in user has at least one of the permissions. The server checks again on every call. */
export function useCan(...anyOf: Permission[]): boolean {
  const { data } = useAuth();
  return hasPermission(data?.user, ...anyOf);
}

/** The built-in admin role: the only one that manages users and roles. */
export function useIsAdmin(): boolean {
  const { data } = useAuth();
  return data?.user?.role === "admin";
}
