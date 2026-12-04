import { describe, expect, test } from "vitest";
import { addDays, daysBetween, isIsoDate, rangesOverlap, toIsoDate } from "./dates";
import { signPayload, verifySignature } from "./hmac";

describe("dates", () => {
  test("isIsoDate accepts real calendar dates only", () => {
    expect(isIsoDate("2026-12-04")).toBe(true);
    expect(isIsoDate("2028-02-29")).toBe(true);
    expect(isIsoDate("2026-02-30")).toBe(false);
    expect(isIsoDate("2026-1-4")).toBe(false);
    expect(isIsoDate("2026-12-04T00:00:00Z")).toBe(false);
  });

  test("date arithmetic", () => {
    expect(toIsoDate(Date.UTC(2026, 11, 31, 23, 59))).toBe("2026-12-31");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(daysBetween("2026-12-02", "2026-12-04")).toBe(2);
  });

  test("ranges are inclusive", () => {
    expect(rangesOverlap("2026-12-01", "2026-12-03", "2026-12-03", "2026-12-05")).toBe(
      true,
    );
    expect(rangesOverlap("2026-12-01", "2026-12-03", "2026-12-04", "2026-12-05")).toBe(
      false,
    );
  });
});

describe("hmac", () => {
  const nowMs = 1_800_000_000_000;
  const timestamp = nowMs / 1000;

  test("matches a known HMAC-SHA256 vector", async () => {
    // echo -n '1800000000.{"a":1}' | openssl dgst -sha256 -hmac secret
    expect(await signPayload("secret", timestamp, '{"a":1}')).toBe(
      "sha256=440dfbb83aabca24d9e5027629cfd81cb45254690f8d410bb28f1cc17c990dbc",
    );
  });

  test("round-trips and rejects anything altered", async () => {
    const signature = await signPayload("secret", timestamp, "body");
    const verify = (overrides: Partial<Parameters<typeof verifySignature>[0]>) =>
      verifySignature({
        secret: "secret",
        rawBody: "body",
        timestampHeader: String(timestamp),
        signatureHeader: signature,
        nowMs,
        ...overrides,
      });

    expect(await verify({})).toEqual({ ok: true });
    expect(await verify({ rawBody: "body!" })).toEqual({ ok: false, reason: "mismatch" });
    expect(await verify({ secret: "other" })).toEqual({ ok: false, reason: "mismatch" });
    expect(await verify({ timestampHeader: String(timestamp + 1) })).toEqual({
      ok: false,
      reason: "mismatch",
    });
    expect(await verify({ nowMs: nowMs + 6 * 60 * 1000 })).toEqual({
      ok: false,
      reason: "stale",
    });
    expect(await verify({ signatureHeader: null })).toEqual({
      ok: false,
      reason: "missing",
    });
    expect(await verify({ timestampHeader: "soon" })).toEqual({
      ok: false,
      reason: "missing",
    });
  });
});
