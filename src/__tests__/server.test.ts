jest.mock("expo-constants", () => ({ expoConfig: { extra: { allowLanHttp: true } } }));
import { jwtExp, normalizeServerUrl } from "../auth/server";

describe("normalizeServerUrl", () => {
  it("adds https and trims slashes", () => {
    expect(normalizeServerUrl(" api.waqti.tn/ ")).toEqual({ ok: true, url: "https://api.waqti.tn", host: "api.waqti.tn", insecure: false });
  });
  it("refuses plain http on the internet", () => {
    expect(normalizeServerUrl("http://api.waqti.tn")).toEqual({ ok: false, reason: "https_only" });
  });
  it("accepts plain http on a private network in pilot builds", () => {
    const r = normalizeServerUrl("http://192.168.1.20:8080");
    expect(r.ok && r.insecure).toBe(true);
  });
  it("refuses credentials in the URL and other schemes", () => {
    expect(normalizeServerUrl("https://user:pw@evil.tn").ok).toBe(false);
    expect(normalizeServerUrl("ftp://x.tn").ok).toBe(false);
    expect(normalizeServerUrl("").ok).toBe(false);
  });
});

describe("jwtExp", () => {
  it("reads exp in ms", () => {
    const payload = Buffer.from(JSON.stringify({ exp: 1700000000 })).toString("base64url");
    expect(jwtExp(`h.${payload}.s`)).toBe(1700000000000);
  });
  it("returns 0 on garbage", () => expect(jwtExp("nope")).toBe(0));
});
