import { ConvexError } from "convex/values";

export type AppErrorCode =
  "UNAUTHENTICATED" | "FORBIDDEN" | "NOT_FOUND" | "INVALID_INPUT" | "CONFLICT";

/**
 * Errors thrown with `ConvexError` reach the client with their payload intact
 * (plain `Error` messages are redacted in production), so every expected
 * failure goes through here with a stable code and a user-safe message.
 */
export function appError(code: AppErrorCode, message: string) {
  return new ConvexError({ code, message });
}
