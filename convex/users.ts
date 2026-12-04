import { v } from "convex/values";
import { internalMutation, mutation, query } from "./_generated/server";
import { getCurrentUser } from "./lib/auth";
import { appError } from "./lib/errors";
import { role } from "./lib/validators";

/**
 * Create or refresh the caller's row from their verified Clerk identity.
 * Called once by the client after sign-in. It takes no arguments: everything
 * is read from the JWT, and `role` / `isTrustedLender` are never touched
 * here, so a client cannot use it to escalate privileges.
 */
export const store = mutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (identity === null) {
      throw appError("UNAUTHENTICATED", "Please sign in to continue.");
    }
    // Keep only what the app needs: a first name and a contact email.
    const name = (identity.givenName ?? identity.name?.split(" ")[0] ?? "Neighbor").slice(
      0,
      60,
    );
    // Notifications are sent to this address, so never trust one that the
    // identity provider says is unverified.
    const email =
      identity.emailVerified === false ? undefined : identity.email?.toLowerCase();

    const existing = await getCurrentUser(ctx);
    if (existing === null) {
      await ctx.db.insert("users", {
        tokenIdentifier: identity.tokenIdentifier,
        name,
        email,
        role: "user",
        isTrustedLender: false,
      });
    } else if (existing.name !== name || existing.email !== email) {
      await ctx.db.patch(existing._id, { name, email });
    }
    return null;
  },
});

/** The caller's own profile, or null while signed out / not yet stored. */
export const me = query({
  args: {},
  returns: v.union(
    v.null(),
    v.object({
      _id: v.id("users"),
      name: v.string(),
      role,
      isTrustedLender: v.boolean(),
      /** False when the sign-in token carried no (verified) email. */
      hasEmail: v.boolean(),
    }),
  ),
  handler: async (ctx) => {
    const user = await getCurrentUser(ctx);
    if (user === null) return null;
    return {
      _id: user._id,
      name: user.name,
      role: user.role,
      isTrustedLender: user.isTrustedLender,
      hasEmail: user.email !== undefined,
    };
  },
});

/**
 * Bootstrap / break-glass role assignment. Internal: it can only be run with
 * deployment credentials (`npx convex run users:setRole ...` or the Convex
 * dashboard), never from a browser.
 */
export const setRole = internalMutation({
  args: {
    role,
    // Identify the user by email, or by their `users` document id.
    email: v.optional(v.string()),
    userId: v.optional(v.id("users")),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    let user = args.userId ? await ctx.db.get(args.userId) : null;
    if (user === null && args.email !== undefined) {
      const email = args.email.toLowerCase();
      const matches = await ctx.db
        .query("users")
        .withIndex("by_email", (q) => q.eq("email", email))
        .take(2);
      if (matches.length > 1) {
        throw new Error(`More than one user has email ${args.email}; pass userId.`);
      }
      user = matches[0] ?? null;
    }
    if (user === null) {
      throw new Error(
        "User not found. They must sign in once first; pass their email or userId.",
      );
    }
    if (user.role !== args.role) {
      await ctx.db.patch(user._id, { role: args.role });
      await ctx.db.insert("auditLog", {
        action: "user.role_changed",
        targetType: "user",
        targetId: user._id,
        detail: `${user.role} -> ${args.role} (via deployment credentials)`,
      });
    }
    return null;
  },
});
