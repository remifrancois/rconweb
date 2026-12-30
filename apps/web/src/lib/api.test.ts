import { afterEach, describe, expect, it, vi } from "vitest";
import { api, ApiError, onSessionLost } from "./api";

const respond = (status: number, body: string) => vi.stubGlobal("fetch", async () => new Response(body, { status, statusText: "Nope" }));

afterEach(() => vi.unstubAllGlobals());

describe("api client", () => {
  it("shows the server's error message", async () => {
    respond(400, '{"error":"Bad thing"}');
    await expect(api.servers()).rejects.toThrow("Bad thing");
  });

  it("copes with a proxy's HTML error page", async () => {
    respond(502, "<html>Bad gateway</html>");
    await expect(api.servers()).rejects.toMatchObject({ status: 502, message: "502 Nope" });
  });

  it("reports a lost session, but not a failed sign-in", async () => {
    const lost = vi.fn();
    onSessionLost(lost);
    respond(401, '{"error":"Invalid username or password"}');
    await expect(api.login("a", "b")).rejects.toBeInstanceOf(ApiError);
    expect(lost).not.toHaveBeenCalled();
    await expect(api.servers()).rejects.toBeInstanceOf(ApiError);
    expect(lost).toHaveBeenCalledOnce();
  });
});
