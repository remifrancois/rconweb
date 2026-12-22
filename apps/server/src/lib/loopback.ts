const LOOPBACK = ["127.0.0.1", "localhost", "[::1]", "::1"];

export const isLoopback = (host: string): boolean => LOOPBACK.includes(host);

/** DEMO_BYPASS (password-less admin) is only acceptable on a loopback-only panel. */
export function assertDemoBypassAllowed(enabled: boolean, host: string): void {
  if (enabled && !isLoopback(host)) throw new Error("DEMO_BYPASS=1 is only allowed when HOST is loopback (127.0.0.1). Refusing to start.");
}
