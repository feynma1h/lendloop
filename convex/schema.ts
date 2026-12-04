import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import {
  activityKind,
  activityStatus,
  eventDeliveryStatus,
  loanEventType,
  loanStatus,
  role,
  toolCategory,
  toolCondition,
  toolStatus,
} from "./lib/validators";

export default defineSchema({
  /**
   * Local mirror of the Clerk user. We deliberately keep the minimum we need:
   * a first name for display and an email for notifications. Authorisation
   * state (`role`, `isTrustedLender`) lives here — not in the JWT — so that it
   * can only be changed by a Convex function and revocation is immediate.
   */
  users: defineTable({
    tokenIdentifier: v.string(),
    name: v.string(),
    email: v.optional(v.string()),
    role,
    isTrustedLender: v.boolean(),
  })
    .index("by_token", ["tokenIdentifier"])
    .index("by_email", ["email"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: toolCategory,
    condition: toolCondition,
    description: v.string(),
    // Listings are soft-deleted so loan history and the audit trail stay intact.
    status: toolStatus,
    removedAt: v.optional(v.number()),
    removedBy: v.optional(v.id("users")),
  })
    .index("by_status", ["status"])
    .index("by_status_category", ["status", "category"])
    .index("by_owner_status", ["ownerId", "status"]),

  /**
   * A borrow request and the loan it may turn into are one record moving
   * through a small state machine:
   *   pending -> approved -> returned
   *           -> declined
   *           -> cancelled
   * `ownerId` is denormalised from the tool so ownership checks and the
   * "incoming requests" view never depend on a second lookup.
   */
  loans: defineTable({
    toolId: v.id("tools"),
    ownerId: v.id("users"),
    borrowerId: v.id("users"),
    startDate: v.string(), // ISO calendar date, YYYY-MM-DD
    endDate: v.string(), // ISO calendar date, inclusive
    note: v.optional(v.string()),
    status: loanStatus,
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
  })
    .index("by_tool_status", ["toolId", "status"])
    .index("by_borrower", ["borrowerId"])
    .index("by_owner", ["ownerId"])
    .index("by_status_endDate", ["status", "endDate"]),

  /**
   * Transactional outbox for Convex -> n8n webhooks. A row is written in the
   * same transaction as the state change it describes, then delivered (and
   * retried) by a scheduled action.
   */
  loanEvents: defineTable({
    loanId: v.id("loans"),
    type: loanEventType,
    recipientId: v.id("users"),
    actorId: v.id("users"),
    status: eventDeliveryStatus,
    attempts: v.number(),
    lastError: v.optional(v.string()),
    deliveredAt: v.optional(v.number()),
  })
    .index("by_status", ["status"])
    .index("by_loan", ["loanId"]),

  /**
   * What n8n reports back: one row per notification / reminder, keyed by an
   * idempotency key so retried write-backs update rather than duplicate.
   */
  automationActivity: defineTable({
    idempotencyKey: v.string(),
    loanId: v.id("loans"),
    kind: activityKind,
    status: activityStatus,
    channel: v.optional(v.string()),
    error: v.optional(v.string()),
    updatedAt: v.number(),
  })
    .index("by_key", ["idempotencyKey"])
    .index("by_loan", ["loanId"]),

  /** Failed n8n executions, reported by the n8n error workflow. */
  automationErrors: defineTable({
    executionId: v.string(),
    workflowName: v.string(),
    nodeName: v.optional(v.string()),
    message: v.string(),
  }).index("by_execution", ["executionId"]),

  /** Append-only record of privileged (admin) actions. */
  auditLog: defineTable({
    // Absent when the change was made with deployment credentials (CLI).
    actorId: v.optional(v.id("users")),
    action: v.union(
      v.literal("tool.removed_by_admin"),
      v.literal("user.trusted_lender_granted"),
      v.literal("user.trusted_lender_revoked"),
      v.literal("user.role_changed"),
    ),
    targetType: v.union(v.literal("tool"), v.literal("user")),
    targetId: v.string(),
    detail: v.optional(v.string()),
  }),
});
