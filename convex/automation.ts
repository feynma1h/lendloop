import { v } from "convex/values";
import { internalMutation, internalQuery } from "./_generated/server";
import { daysBetween } from "./lib/dates";
import { activityKind, activityStatus } from "./lib/validators";

/**
 * Internal functions behind the n8n-facing HTTP endpoints in `http.ts`.
 * They are `internal*`, so the only way in is through an HTTP action that
 * has already verified the request signature.
 */

const DEDUPE_WINDOW_MS = 24 * 60 * 60 * 1000;

/** A claim that never progressed (n8n crashed mid-run) can be retaken. */
const CLAIM_TTL_MS = 10 * 60 * 1000;

export const reminderKey = (loanId: string, date: string) => `reminder:${loanId}:${date}`;
export const notificationKey = (eventId: string) => `notification:${eventId}`;

/**
 * Overdue = approved, not returned, due date before today. Loans that
 * already have a reminder *sent* today are left out, so re-running the
 * workflow on the same day is a no-op.
 */
export const overdueLoans = internalQuery({
  args: { today: v.string() },
  returns: v.array(
    v.object({
      loanId: v.id("loans"),
      idempotencyKey: v.string(),
      toolName: v.string(),
      dueDate: v.string(),
      daysOverdue: v.number(),
      borrower: v.object({ firstName: v.string(), email: v.string() }),
    }),
  ),
  handler: async (ctx, args) => {
    const overdue = await ctx.db
      .query("loans")
      .withIndex("by_status_endDate", (q) =>
        q.eq("status", "approved").lt("endDate", args.today),
      )
      .take(500);

    const result = [];
    for (const loan of overdue) {
      const idempotencyKey = reminderKey(loan._id, args.today);
      const [existing, borrower, tool] = await Promise.all([
        ctx.db
          .query("automationActivity")
          .withIndex("by_key", (q) => q.eq("idempotencyKey", idempotencyKey))
          .unique(),
        ctx.db.get(loan.borrowerId),
        ctx.db.get(loan.toolId),
      ]);
      if (existing?.status === "sent") continue;
      if (!borrower?.email || !tool) continue;
      // Only what a reminder needs: who to remind, about what, due when.
      result.push({
        loanId: loan._id,
        idempotencyKey,
        toolName: tool.name,
        dueDate: loan.endDate,
        daysOverdue: daysBetween(loan.endDate, args.today),
        borrower: { firstName: borrower.name, email: borrower.email },
      });
    }
    return result;
  },
});

/**
 * Idempotent write-back from n8n, used by both workflows as
 * claim -> send -> confirm:
 *
 *   claimed  "I am about to send this." Answered with `proceed: false` if it
 *            was already sent or is being sent, so a retried or duplicated
 *            run does not notify twice.
 *   sent     Terminal. Repeating it changes nothing.
 *   failed   Recorded, and the key can be claimed again by a later run.
 *
 * Everything is keyed by `idempotencyKey`, so replays update one row.
 */
export const recordActivity = internalMutation({
  args: {
    idempotencyKey: v.string(),
    loanId: v.string(),
    kind: activityKind,
    status: activityStatus,
    channel: v.optional(v.string()),
    error: v.optional(v.string()),
  },
  returns: v.union(
    v.object({
      ok: v.literal(true),
      result: v.union(v.literal("created"), v.literal("updated"), v.literal("duplicate")),
      proceed: v.boolean(),
    }),
    v.object({ ok: v.literal(false), error: v.string() }),
  ),
  handler: async (ctx, args) => {
    const loanId = ctx.db.normalizeId("loans", args.loanId);
    const loan = loanId ? await ctx.db.get(loanId) : null;
    if (!loanId || !loan) return { ok: false as const, error: "Unknown loan." };

    // The key must be one this deployment would have issued for this loan.
    if (!(await isKeyValidForLoan(ctx, args.kind, args.idempotencyKey, loanId))) {
      return { ok: false as const, error: "Idempotency key does not match loan." };
    }

    const now = Date.now();
    const fields = {
      status: args.status,
      channel: args.channel?.slice(0, 40),
      error: args.status === "failed" ? args.error?.slice(0, 300) : undefined,
      updatedAt: now,
    };
    const existing = await ctx.db
      .query("automationActivity")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .unique();

    if (existing === null) {
      await ctx.db.insert("automationActivity", {
        idempotencyKey: args.idempotencyKey,
        loanId,
        kind: args.kind,
        ...fields,
      });
      return {
        ok: true as const,
        result: "created" as const,
        proceed: args.status === "claimed",
      };
    }

    const duplicate = { ok: true as const, result: "duplicate" as const, proceed: false };
    if (existing.status === "sent") return duplicate;

    if (args.status === "claimed") {
      const claimIsStale =
        existing.status === "claimed" && now - existing.updatedAt > CLAIM_TTL_MS;
      if (existing.status !== "failed" && !claimIsStale) return duplicate;
      await ctx.db.patch(existing._id, fields);
      return { ok: true as const, result: "updated" as const, proceed: true };
    }

    await ctx.db.patch(existing._id, fields);
    return { ok: true as const, result: "updated" as const, proceed: false };
  },
});

async function isKeyValidForLoan(
  ctx: { db: import("./_generated/server").QueryCtx["db"] },
  kind: "notification" | "reminder",
  key: string,
  loanId: import("./_generated/dataModel").Id<"loans">,
): Promise<boolean> {
  if (kind === "reminder") {
    return new RegExp(`^reminder:${loanId}:\\d{4}-\\d{2}-\\d{2}$`).test(key);
  }
  const prefix = "notification:";
  if (!key.startsWith(prefix)) return false;
  const eventId = ctx.db.normalizeId("loanEvents", key.slice(prefix.length));
  const event = eventId ? await ctx.db.get(eventId) : null;
  return event !== null && event.loanId === loanId;
}

/** Reported by the n8n error workflow; idempotent per n8n execution. */
export const recordError = internalMutation({
  args: {
    executionId: v.string(),
    workflowName: v.string(),
    nodeName: v.optional(v.string()),
    message: v.string(),
  },
  returns: v.object({ result: v.union(v.literal("created"), v.literal("duplicate")) }),
  handler: async (ctx, args) => {
    const executionId = args.executionId.slice(0, 100);
    // n8n execution ids are only unique per n8n instance (they restart at 1
    // if its database is reset), so a match only counts as a retry of the
    // same report when it is recent and from the same workflow.
    const recent = await ctx.db
      .query("automationErrors")
      .withIndex("by_execution", (q) =>
        q
          .eq("executionId", executionId)
          .gt("_creationTime", Date.now() - DEDUPE_WINDOW_MS),
      )
      .collect();
    if (recent.some((row) => row.workflowName === args.workflowName.slice(0, 120))) {
      return { result: "duplicate" as const };
    }
    await ctx.db.insert("automationErrors", {
      executionId,
      workflowName: args.workflowName.slice(0, 120),
      nodeName: args.nodeName?.slice(0, 120),
      message: args.message.slice(0, 500),
    });
    return { result: "created" as const };
  },
});
