import type {
  LanAnnouncement,
  LanMatchCall,
  LanPlayer,
  LanPublishInfo,
  LanRegStatus,
  LanRegistration,
  LanResults,
  LanScheduleItem,
  LanSettings,
  LanSettingsInput,
  SeatAssignment,
} from "@rcon/shared";
import { request } from "./api";

export type CallView = LanMatchCall & { active: boolean };
export type ScheduleInput = Pick<LanScheduleItem, "at" | "title" | "kind" | "description" | "tournamentId" | "matchId" | "announceMin">;
export type RegistrationInput = { team: string; tag: string; contact: string; tournamentId: number | null; note: string; players: { name: string; steamId: string }[] };
export interface CallInput {
  tournamentId: number | null;
  matchId: string | null;
  team1: string;
  team2: string;
  text: string;
  serverId: number | null;
  seats: string | null;
  allServers: boolean;
  ttlMin: number;
}

/** What the wall and "Now playing" screens need besides the wall payload. */
export interface LanScreen {
  now: string;
  closed: boolean;
  schedule: LanScheduleItem[];
  calls: CallView[];
  announcements: LanAnnouncement[];
  seating: { rows: number; cols: number; seats: { seat: string; name: string; team: string }[] };
}

export const lanApi = {
  screen: (id: number) => request<LanScreen>("GET", `/api/lan/${id}/screen`),
  settings: (id: number) => request<LanSettings>("GET", `/api/lan/${id}/settings`),
  saveSettings: (id: number, s: LanSettingsInput) => request<LanSettings>("PUT", `/api/lan/${id}/settings`, s),

  schedule: (id: number) => request<LanScheduleItem[]>("GET", `/api/lan/${id}/schedule`),
  addScheduleItem: (id: number, i: ScheduleInput) => request<LanScheduleItem>("POST", `/api/lan/${id}/schedule`, i),
  updateScheduleItem: (id: number, i: ScheduleInput) => request<LanScheduleItem>("PUT", `/api/lan/schedule/${id}`, i),
  deleteScheduleItem: (id: number) => request<{ ok: true }>("DELETE", `/api/lan/schedule/${id}`),

  calls: (id: number) => request<CallView[]>("GET", `/api/lan/${id}/calls`),
  call: (id: number, c: CallInput) => request<CallView & { said: number[] }>("POST", `/api/lan/${id}/calls`, c),
  ackCall: (id: number) => request<CallView>("POST", `/api/lan/calls/${id}/ack`, {}),

  assignSeats: (id: number, assignments: SeatAssignment[]) => request<LanPlayer[]>("PUT", `/api/lan/${id}/seating`, { assignments }),

  registrations: (id: number) => request<LanRegistration[]>("GET", `/api/lan/${id}/registrations`),
  addRegistration: (id: number, r: RegistrationInput) => request<LanRegistration>("POST", `/api/lan/${id}/registrations`, r),
  importRegistrations: (id: number, csv: string) => request<{ added: number }>("POST", `/api/lan/${id}/registrations/import`, { csv }),
  setRegistrationStatus: (id: number, status: LanRegStatus, force = false) => request<LanRegistration>("POST", `/api/lan/registrations/${id}/status`, { status, force }),
  deleteRegistration: (id: number) => request<{ ok: true }>("DELETE", `/api/lan/registrations/${id}`),

  announcements: (id: number) => request<LanAnnouncement[]>("GET", `/api/lan/${id}/announcements`),
  addAnnouncement: (id: number, a: Pick<LanAnnouncement, "title" | "body" | "pinned">) => request<LanAnnouncement>("POST", `/api/lan/${id}/announcements`, a),
  updateAnnouncement: (id: number, a: Pick<LanAnnouncement, "title" | "body" | "pinned">) => request<LanAnnouncement>("PUT", `/api/lan/announcements/${id}`, a),
  deleteAnnouncement: (id: number) => request<{ ok: true }>("DELETE", `/api/lan/announcements/${id}`),

  results: (id: number) => request<LanResults>("GET", `/api/lan/${id}/results`),
  captureBaseline: (id: number) => request<{ players: number }>("POST", `/api/lan/${id}/baseline`, {}),
  closeEvent: (id: number) => request<LanResults>("POST", `/api/lan/${id}/close`, {}),
  reopenEvent: (id: number) => request<{ ok: true }>("POST", `/api/lan/${id}/reopen`, {}),
  publish: (id: number) => request<LanPublishInfo>("POST", `/api/lan/${id}/publish`, {}),
  zipUrl: (id: number) => `/api/lan/${id}/public.zip`,
};
