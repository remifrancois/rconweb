import { describe, expect, it } from "vitest";
import { splitAddress } from "./address";

describe("splitAddress", () => {
  it("splits host:port", () => {
    expect(splitAddress("192.168.1.50:27016")).toEqual({ host: "192.168.1.50", port: 27016 });
    expect(splitAddress(" cs.example.com:27015 ")).toEqual({ host: "cs.example.com", port: 27015 });
  });
  it("leaves everything else alone", () => {
    for (const v of ["", "192.168.1.50", "192.168.1.50:", "192.168.1.50:0", "192.168.1.50:70000", "::1", "fe80::1:27015"]) {
      expect(splitAddress(v), v).toBeNull();
    }
  });
});
