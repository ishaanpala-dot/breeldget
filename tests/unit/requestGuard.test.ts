import { describe, expect, it } from "vitest";
import { getRefusalReason } from "@/server/requestGuard";

const check = (method: string, headers: Record<string, string>) =>
  getRefusalReason({ method, headers: new Headers(headers) });

describe("getRefusalReason", () => {
  it.each(["127.0.0.1:3000", "localhost:3000", "[::1]:3000"])("allows reads via %s", (host) => {
    expect(check("GET", { host })).toBeNull();
  });

  it.each(["evil.example", "127.0.0.1.evil.example", "192.168.1.5:3000", ""])(
    "refuses even reads via %s",
    (host) => {
      expect(check("GET", { host })).not.toBeNull();
    },
  );

  it("allows changes made by the app itself", () => {
    const headers = { host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000" };
    expect(check("POST", { ...headers, "sec-fetch-site": "same-origin" })).toBeNull();
  });

  it.each([
    { origin: "https://evil.example" },
    { origin: "null" },
    { origin: "http://127.0.0.1:4000" },
    { "sec-fetch-site": "cross-site" },
    { "sec-fetch-site": "same-site" },
  ] as Record<string, string>[])("refuses changes requested from elsewhere: %o", (headers) => {
    expect(check("DELETE", { host: "127.0.0.1:3000", ...headers })).not.toBeNull();
  });
});
