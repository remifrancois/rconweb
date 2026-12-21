export interface RconClient {
  readonly connected: boolean;
  connect(): Promise<void>;
  exec(command: string): Promise<string>;
  close(): void;
}
