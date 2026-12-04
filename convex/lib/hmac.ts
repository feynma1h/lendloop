/**
 * HMAC-SHA256 request signing shared by both directions of the n8n
 * integration.
 *
 *   signature = hex( HMAC_SHA256( secret, `${timestamp}.${rawBody}` ) )
 *
 * sent as:
 *   X-LendLoop-Timestamp: <unix seconds>
 *   X-LendLoop-Signature: sha256=<hex>
 *
 * The timestamp is part of the signed string, so a captured request cannot
 * be replayed outside the tolerance window.
 */

export const SIGNATURE_HEADER = "X-LendLoop-Signature";
export const TIMESTAMP_HEADER = "X-LendLoop-Timestamp";
export const SIGNATURE_TOLERANCE_SECONDS = 5 * 60;

const encoder = new TextEncoder();

async function importKey(secret: string, usage: "sign" | "verify") {
  return await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
}

function fromHex(hex: string): Uint8Array<ArrayBuffer> | null {
  if (hex.length !== 64 || !/^[0-9a-f]+$/.test(hex)) return null;
  const bytes = new Uint8Array(new ArrayBuffer(32));
  for (let i = 0; i < 32; i++) {
    bytes[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export async function signPayload(
  secret: string,
  timestamp: number,
  rawBody: string,
): Promise<string> {
  const key = await importKey(secret, "sign");
  const mac = await crypto.subtle.sign(
    "HMAC",
    key,
    encoder.encode(`${timestamp}.${rawBody}`),
  );
  return `sha256=${toHex(mac)}`;
}

export type VerifyResult =
  { ok: true } | { ok: false; reason: "missing" | "stale" | "mismatch" };

export async function verifySignature(args: {
  secret: string;
  rawBody: string;
  timestampHeader: string | null;
  signatureHeader: string | null;
  nowMs: number;
}): Promise<VerifyResult> {
  const { secret, rawBody, timestampHeader, signatureHeader, nowMs } = args;
  if (!timestampHeader || !signatureHeader) {
    return { ok: false, reason: "missing" };
  }
  if (!/^\d{1,12}$/.test(timestampHeader)) {
    return { ok: false, reason: "missing" };
  }
  const timestamp = Number(timestampHeader);
  if (Math.abs(nowMs / 1000 - timestamp) > SIGNATURE_TOLERANCE_SECONDS) {
    return { ok: false, reason: "stale" };
  }
  const provided = fromHex(signatureHeader.replace(/^sha256=/, ""));
  if (provided === null) return { ok: false, reason: "mismatch" };

  // `subtle.verify` recomputes the MAC and compares in constant time.
  const key = await importKey(secret, "verify");
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    provided,
    encoder.encode(`${timestamp}.${rawBody}`),
  );
  return valid ? { ok: true } : { ok: false, reason: "mismatch" };
}
