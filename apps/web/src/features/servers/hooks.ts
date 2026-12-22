import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";

export function useLive(serverId: number) {
  return useQuery({ queryKey: ["live", serverId], queryFn: () => api.live(serverId) });
}

export function useMatch(serverId: number) {
  return useQuery({ queryKey: ["match", serverId], queryFn: () => api.match(serverId) });
}

