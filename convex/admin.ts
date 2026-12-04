import { v } from "convex/values";
import { internal } from "./_generated/api";
import { mutation, query } from "./_generated/server";
import { requireAdmin } from "./lib/auth";
import { LIMITS } from "./lib/constants";
import { resolveToday } from "./lib/dates";
import { appError } from "./lib/errors";
import { loanEventType, role } from "./lib/validators";
import { loanView, toLoanView } from "./loans";
import { notificationKey } from "./automation";
import { STUCK_AFTER_MS } from "./notifications";

/**
 * Admin-only functions. Each one starts with `requireAdmin`, which reads the
 * role from the database on every call — hiding the Admin page in the UI is
 * a convenience, not the control.
 */

/** Every loan in the system. Borrower notes are private and left out. */
export const listLoans = query({
  args: { today: v.optional(v.string()) },
  returns: v.array(loanView),
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const today = resolveToday(args.today);
    const loans = await ctx.db.query("loans").order("desc").take(LIMITS.listPageSize);
    return await Promise.all(
      loans.map((loan) => toLoanView(ctx, loan, today, { includeNote: false })),
    );
  },
});

/** j***@example.com — enough to tell two "Sam"s apart, without the address. */
function maskEmail(email: string | undefined): string | null {
  if (!email) return null;
  const [local, domain] = email.split("@");
  if (!local || !domain) return null;
  return `${local[0]}***@${domain}`;
}

export const listUsers = query({
  args: {},
  returns: v.array(
    v.object({
      _id: v.id("users"),
      name: v.string(),
      maskedEmail: v.union(v.string(), v.null()),
      role,
      isTrustedLender: v.boolean(),
      activeListings: v.number(),
    }),
  ),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").order("desc").take(LIMITS.listPageSize);
    return await Promise.all(
      users.map(async (user) => {
        const listings = await ctx.db
          .query("tools")
          .withIndex("by_owner_status", (q) =>
            q.eq("ownerId", user._id).eq("status", "active"),
          )
          .collect();
        return {
          _id: user._id,
          name: user.name,
          maskedEmail: maskEmail(user.email),
          role: user.role,
          isTrustedLender: user.isTrustedLender,
          activeListings: listings.length,
        };
      }),
    );
  },
});

export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const admin = await requireAdmin(ctx);
    const target = await ctx.db.get(args.userId);
    if (target === null) throw appError("NOT_FOUND", "User not found.");
    if (target.isTrustedLender === args.trusted) return null;

    await ctx.db.patch(target._id, { isTrustedLender: args.trusted });
    await ctx.db.insert("auditLog", {
      actorId: admin._id,
      action: args.trusted
        ? "user.trusted_lender_granted"
        : "user.trusted_lender_revoked",
      targetType: "user",
      targetId: target._id,
    });
    return null;
  },
});

const eventProblem = v.union(
  v.literal("failed"), // gave up after every retry
  v.literal("skipped"), // not sent: n8n not configured, or no recipient email
  v.literal("stuck"), // still pending long after it should have been sent
  v.literal("unconfirmed"), // n8n accepted it but never reported sending it
);

/**
 * Where automation problems become visible instead of failing silently:
 * every webhook that did not end in a confirmed notification, and every
 * failed n8n execution.
 */
export const automationHealth = query({
  args: {},
  returns: v.object({
    eventProblems: v.array(
      v.object({
        _id: v.id("loanEvents"),
        problem: eventProblem,
        type: loanEventType,
        toolName: v.string(),
        attempts: v.number(),
        lastError: v.union(v.string(), v.null()),
        createdAt: v.number(),
      }),
    ),
    workflowErrors: v.array(
      v.object({
        _id: v.id("automationErrors"),
        workflowName: v.string(),
        nodeName: v.union(v.string(), v.null()),
        message: v.string(),
        createdAt: v.number(),
      }),
    ),
  }),
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const cutoff = Date.now() - STUCK_AFTER_MS;
    const byStatus = (status: "failed" | "skipped" | "pending" | "delivered") =>
      ctx.db
        .query("loanEvents")
        .withIndex("by_status", (q) => q.eq("status", status))
        .order("desc")
        .take(25);
    const [failed, skipped, pending, delivered, errors] = await Promise.all([
      byStatus("failed"),
      byStatus("skipped"),
      byStatus("pending"),
      byStatus("delivered"),
      ctx.db.query("automationErrors").order("desc").take(20),
    ]);

    // "Delivered" only means n8n answered 200. Cross-check that it also
    // reported the notification as sent.
    const unconfirmed = [];
    for (const event of delivered) {
      if (event._creationTime > cutoff) continue;
      const activity = await ctx.db
        .query("automationActivity")
        .withIndex("by_key", (q) => q.eq("idempotencyKey", notificationKey(event._id)))
        .unique();
      if (activity?.status !== "sent") unconfirmed.push(event);
    }

    const problems = [
      ...failed.map((event) => ({ event, problem: "failed" as const })),
      ...skipped.map((event) => ({ event, problem: "skipped" as const })),
      ...pending
        .filter((event) => event._creationTime <= cutoff)
        .map((event) => ({ event, problem: "stuck" as const })),
      ...unconfirmed.map((event) => ({ event, problem: "unconfirmed" as const })),
    ].sort((a, b) => b.event._creationTime - a.event._creationTime);

    return {
      eventProblems: await Promise.all(
        problems.map(async ({ event, problem }) => {
          const loan = await ctx.db.get(event.loanId);
          const tool = loan ? await ctx.db.get(loan.toolId) : null;
          return {
            _id: event._id,
            problem,
            type: event.type,
            toolName: tool?.name ?? "Removed listing",
            attempts: event.attempts,
            lastError: event.lastError ?? null,
            createdAt: event._creationTime,
          };
        }),
      ),
      workflowErrors: errors.map((error) => ({
        _id: error._id,
        workflowName: error.workflowName,
        nodeName: error.nodeName ?? null,
        message: error.message,
        createdAt: error._creationTime,
      })),
    };
  },
});

/**
 * Put an event back in the delivery queue. Safe for any event that is not
 * currently being delivered: n8n claims each event id before sending, so a
 * notification that already went out is not sent twice.
 */
export const retryEvent = mutation({
  args: { eventId: v.id("loanEvents") },
  returns: v.null(),
  handler: async (ctx, args) => {
    await requireAdmin(ctx);
    const event = await ctx.db.get(args.eventId);
    if (event === null) throw appError("NOT_FOUND", "Event not found.");
    const inFlight =
      event.status === "pending" && event._creationTime > Date.now() - STUCK_AFTER_MS;
    if (inFlight) {
      throw appError("CONFLICT", "This event is still being delivered.");
    }
    await ctx.db.patch(event._id, {
      status: "pending",
      attempts: 0,
      lastError: undefined,
    });
    await ctx.scheduler.runAfter(0, internal.notifications.deliver, {
      eventId: event._id,
    });
    return null;
  },
});
