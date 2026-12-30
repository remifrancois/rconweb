export interface RconClient {
  readonly connected: boolean;
  connect(): Promise<void>;
  exec(command: string): Promise<string>;
  close(): void;
}

/** Longest command output kept, in characters. A server that keeps sending is cut off here. */
export const MAX_OUTPUT = 4 * 1024 * 1024;
