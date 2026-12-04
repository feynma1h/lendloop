import { ConvexError } from "convex/values";

/**
 * Convex functions throw `ConvexError({ code, message })` for expected
 * failures; anything else is unexpected and gets a generic message.
 */
export function getErrorMessage(error: unknown): string {
  if (error instanceof ConvexError) {
    const data: unknown = error.data;
    if (
      typeof data === "object" &&
      data !== null &&
      "message" in data &&
      typeof data.message === "string"
    ) {
      return data.message;
    }
  }
  return "Something went wrong. Please try again.";
}
