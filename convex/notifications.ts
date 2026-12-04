import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
} from "./_generated/server";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, signPayload } from "./lib/hmac";
import { loanEventType, type LoanEventType } from "./lib/validators";

/**
 * Convex -> n8n "request notification" webhook, built as a transactional
 * outbox:
 *
 *   1. A mutation changes a loan and calls `enqueueLoanEvent` in the same
 *      transaction, so an event exists if and only if the change committed.
 *   2. `deliver` (an action) signs the payload and POSTs it to n8n.
 *   3. Failures are retried with exponential backoff; after MAX_ATTEMPTS the
 *      event is parked as `failed`, where admins can see and retry it.
 */

export const MAX_ATTEMPTS = 5;
const BASE_BACKOFF_MS = 30_000;
const REQUEST_TIMEOUT_MS = 10_000;

export async function enqueueLoanEvent(
  ctx: MutationCtx,
  event: {
    loanId: Id<"loans">;
    type: LoanEventType;
    recipientId: Id<"users">;
    actorId: Id<"users">;
  },
): Promise<void> {
  const eventId = await ctx.db.insert("loanEvents", {
    ...event,
    status: "pending",
    attempts: 0,
  });
  await ctx.scheduler.runAfter(0, internal.notifications.deliver, { eventId });
}

/**
 * The webhook body. Data minimisation: n8n gets exactly what it needs to
 * write one message to one person — a first name and address for the
 * recipient, the other party's first name, the tool name and the dates.
 * No user ids, no second email address, no listing description or note.
 */
const webhookPayload = v.object({
  eventId: v.id("loanEvents"),
  type: loanEventType,
  occurredAt: v.string(),
  recipient: v.object({ firstName: v.string(), email: v.string() }),
  actorFirstName: v.string(),
  loan: v.object({
    id: v.id("loans"),
    toolName: v.string(),
    startDate: v.string(),
    endDate: v.string(),
  }),
});
type WebhookPayload = typeof webhookPayload.type;

const deliveryPlan = v.union(
  v.object({ kind: v.literal("send"), payload: webhookPayload }),
  v.object({ kind: v.literal("skip"), reason: v.string() }),
  v.object({ kind: v.literal("done") }),
);
type DeliveryPlan = typeof deliveryPlan.type;

export const planDelivery = internalQuery({
  args: { eventId: v.id("loanEvents") },
  returns: deliveryPlan,
  handler: async (ctx, args): Promise<DeliveryPlan> => {
    const event = await ctx.db.get(args.eventId);
    if (event === null || event.status !== "pending") return { kind: "done" };

    const [loan, recipient, actor] = await Promise.all([
      ctx.db.get(event.loanId),
      ctx.db.get(event.recipientId),
      ctx.db.get(event.actorId),
    ]);
    const tool = loan ? await ctx.db.get(loan.toolId) : null;
    if (!loan || !tool || !recipient) {
      return { kind: "skip", reason: "Loan, tool or recipient no longer exists." };
    }
    if (!recipient.email) {
      return { kind: "skip", reason: "Recipient has no email address on file." };
    }
    return {
      kind: "send",
      payload: {
        eventId: event._id,
        type: event.type,
        occurredAt: new Date(event._creationTime).toISOString(),
        recipient: { firstName: recipient.name, email: recipient.email },
        actorFirstName: actor?.name ?? "A neighbor",
        loan: {
          id: loan._id,
          toolName: tool.name,
          startDate: loan.startDate,
          endDate: loan.endDate,
        },
      },
    };
  },
});

export const deliver = internalAction({
  args: { eventId: v.id("loanEvents") },
  returns: v.null(),
  handler: async (ctx, args): Promise<null> => {
    const plan: DeliveryPlan = await ctx.runQuery(
      internal.notifications.planDelivery,
      args,
    );
    if (plan.kind === "done") return null;

    const url = process.env.N8N_WEBHOOK_URL;
    const secret = process.env.N8N_WEBHOOK_SIGNING_SECRET;
    const skipReason =
      plan.kind === "skip"
        ? plan.reason
        : !url || !secret
          ? "N8N_WEBHOOK_URL / N8N_WEBHOOK_SIGNING_SECRET are not set."
          : null;
    if (plan.kind === "skip" || !url || !secret) {
      await ctx.runMutation(internal.notifications.markSkipped, {
        eventId: args.eventId,
        reason: skipReason ?? "Skipped.",
      });
      return null;
    }

    try {
      await postSigned(url, secret, plan.payload);
      await ctx.runMutation(internal.notifications.markDelivered, args);
    } catch (error) {
      await ctx.runMutation(internal.notifications.recordFailure, {
        eventId: args.eventId,
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return null;
  },
});

async function postSigned(url: string, secret: string, payload: WebhookPayload) {
  // Sign the exact bytes we send; the receiver verifies the raw body.
  const body = JSON.stringify(payload);
  const timestamp = Math.floor(Date.now() / 1000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        [TIMESTAMP_HEADER]: String(timestamp),
        [SIGNATURE_HEADER]: await signPayload(secret, timestamp, body),
        // Lets the receiver de-duplicate if we retry after a lost response.
        "X-LendLoop-Event-Id": payload.eventId,
      },
      body,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`n8n webhook responded with HTTP ${response.status}`);
    }
  } finally {
    clearTimeout(timer);
  }
}

export const markDelivered = internalMutation({
  args: { eventId: v.id("loanEvents") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (event === null) return null;
    await ctx.db.patch(args.eventId, {
      status: "delivered",
      attempts: event.attempts + 1,
      deliveredAt: Date.now(),
      lastError: undefined,
    });
    return null;
  },
});

export const markSkipped = internalMutation({
  args: { eventId: v.id("loanEvents"), reason: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    // Not an error, but never silent: logged here and listed for admins.
    console.warn(`loanEvent ${args.eventId} skipped: ${args.reason}`);
    await ctx.db.patch(args.eventId, {
      status: "skipped",
      lastError: args.reason,
    });
    return null;
  },
});

export const recordFailure = internalMutation({
  args: { eventId: v.id("loanEvents"), error: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const event = await ctx.db.get(args.eventId);
    if (event === null || event.status !== "pending") return null;

    const attempts = event.attempts + 1;
    const lastError = args.error.slice(0, 300);
    if (attempts >= MAX_ATTEMPTS) {
      // Terminal: surfaced in the admin "Automation health" panel and in logs.
      console.error(
        `loanEvent ${event._id} (${event.type}) failed after ${attempts} attempts: ${lastError}`,
      );
      await ctx.db.patch(event._id, { status: "failed", attempts, lastError });
      return null;
    }
    await ctx.db.patch(event._id, { attempts, lastError });
    // 30s, 1m, 2m, 4m
    const delay = BASE_BACKOFF_MS * 2 ** (attempts - 1);
    await ctx.scheduler.runAfter(delay, internal.notifications.deliver, {
      eventId: event._id,
    });
    return null;
  },
});

/** Longer than the whole retry schedule, so a live delivery is never doubled. */
export const STUCK_AFTER_MS = 15 * 60 * 1000;

/**
 * Safety net, run by cron. Scheduled actions run at most once, so if a
 * delivery action dies between "POST" and "record the outcome" its event
 * would sit in `pending` forever. This puts such events back in the queue.
 * Re-delivery is safe: n8n de-duplicates on the event id.
 */
export const sweepStuck = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const cutoff = Date.now() - STUCK_AFTER_MS;
    const stuck = await ctx.db
      .query("loanEvents")
      .withIndex("by_status", (q) =>
        q.eq("status", "pending").lt("_creationTime", cutoff),
      )
      .take(50);
    for (const event of stuck) {
      console.warn(`Re-queueing stuck loanEvent ${event._id} (${event.type}).`);
      await ctx.scheduler.runAfter(0, internal.notifications.deliver, {
        eventId: event._id,
      });
    }
    return stuck.length;
  },
});
