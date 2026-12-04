/// <reference types="vite/client" />
import { convexTest, type TestConvex } from "convex-test";
import { vi } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";
import { signPayload } from "./lib/hmac";

/**
 * Shared setup for the Convex function tests. Convex does not deploy files
 * with more than one dot in the name, so `*.test.ts` and `*.helpers.ts` stay
 * out of the bundle.
 */

export const modules = import.meta.glob([
  "./**/*.ts",
  "./**/*.js",
  "!./**/*.test.ts",
  "!./**/*.helpers.ts",
  "!./**/*.d.ts",
]);

export const WEBHOOK_SECRET = "test-webhook-secret";
export const CALLBACK_SECRET = "test-callback-secret";
/** A fixed "now": 2026-12-04T12:00:00Z. */
export const NOW = Date.UTC(2026, 11, 4, 12);
export const TODAY = "2026-12-04";

export type T = TestConvex<typeof schema>;

export function setup(): T {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  return convexTest(schema, modules);
}

/** Sign in as a named test user and make sure their row exists. */
export async function signIn(t: T, name: string) {
  const session = t.withIdentity({
    subject: name,
    issuer: "https://test.clerk.accounts.dev",
    tokenIdentifier: `https://test.clerk.accounts.dev|${name}`,
    givenName: name,
    email: `${name.toLowerCase()}@example.com`,
  });
  await session.mutation(api.users.store, {});
  return session;
}

export async function makeAdmin(t: T, name: string) {
  await t.run(async (ctx) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", `${name.toLowerCase()}@example.com`))
      .unique();
    await ctx.db.patch(user!._id, { role: "admin" });
  });
}

export const drill = {
  name: "Cordless drill",
  category: "power_tools",
  condition: "good",
  description: "18V, two batteries.",
} as const;

/** Run everything the scheduler has queued (webhook deliveries and retries). */
export async function flushScheduled(t: T) {
  await t.finishAllScheduledFunctions(vi.runAllTimers);
}

export async function signedHeaders(secret: string, body: string, atMs = Date.now()) {
  const timestamp = Math.floor(atMs / 1000);
  return {
    "Content-Type": "application/json",
    "X-LendLoop-Timestamp": String(timestamp),
    "X-LendLoop-Signature": await signPayload(secret, timestamp, body),
  };
}

/** Matches the `ConvexError({ code })` our functions throw. */
export const withCode = (code: string) => ({ data: { code } });
