import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query, type MutationCtx, type QueryCtx } from "./_generated/server";
import { requireUser } from "./lib/auth";
import { findConflict, getOpenLoans } from "./lib/availability";
import { LIMITS } from "./lib/constants";
import {
  addDays,
  daysBetween,
  isIsoDate,
  rangesOverlap,
  resolveToday,
  toIsoDate,
} from "./lib/dates";
import { appError } from "./lib/errors";
import { assertAllowed, can } from "./lib/permissions";
import { activityKind, activityStatus, loanStatus } from "./lib/validators";
import { enqueueLoanEvent } from "./notifications";

/* ------------------------------------------------------------------ */
/* Queries                                                             */
/* ------------------------------------------------------------------ */

export const loanView = v.object({
  _id: v.id("loans"),
  toolName: v.string(),
  lenderName: v.string(),
  borrowerName: v.string(),
  borrowerIsTrusted: v.boolean(),
  lenderIsTrusted: v.boolean(),
  startDate: v.string(),
  endDate: v.string(),
  note: v.union(v.string(), v.null()),
  status: loanStatus,
  isOverdue: v.boolean(),
  requestedAt: v.number(),
  activity: v.array(
    v.object({ kind: activityKind, status: activityStatus, at: v.number() }),
  ),
});

/**
 * Shape a loan for display. Callers decide *which* loans a user may see;
 * this only ever exposes first names — never emails or user ids.
 */
export async function toLoanView(
  ctx: QueryCtx,
  loan: Doc<"loans">,
  today: string,
  options: { includeNote: boolean },
) {
  const [tool, lender, borrower, activity] = await Promise.all([
    ctx.db.get(loan.toolId),
    ctx.db.get(loan.ownerId),
    ctx.db.get(loan.borrowerId),
    ctx.db
      .query("automationActivity")
      .withIndex("by_loan", (q) => q.eq("loanId", loan._id))
      .order("desc")
      .take(5),
  ]);
  return {
    _id: loan._id,
    toolName: tool?.name ?? "Removed listing",
    lenderName: lender?.name ?? "A neighbor",
    borrowerName: borrower?.name ?? "A neighbor",
    lenderIsTrusted: lender?.isTrustedLender ?? false,
    borrowerIsTrusted: borrower?.isTrustedLender ?? false,
    startDate: loan.startDate,
    endDate: loan.endDate,
    note: options.includeNote ? (loan.note ?? null) : null,
    status: loan.status,
    isOverdue: loan.status === "approved" && loan.endDate < today,
    requestedAt: loan._creationTime,
    activity: activity
      .filter((entry) => entry.status !== "claimed")
      .map((entry) => ({
        kind: entry.kind,
        status: entry.status,
        at: entry.updatedAt,
      })),
  };
}

/** Requests the caller has made to borrow other people's tools. */
export const listMyRequests = query({
  args: { today: v.optional(v.string()) },
  returns: v.array(loanView),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
      .order("desc")
      .take(LIMITS.listPageSize);
    const today = resolveToday(args.today);
    return await Promise.all(
      loans.map((loan) => toLoanView(ctx, loan, today, { includeNote: true })),
    );
  },
});

/** Requests other people have made for the caller's tools. */
export const listIncoming = query({
  args: { today: v.optional(v.string()) },
  returns: v.array(loanView),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loans = await ctx.db
      .query("loans")
      .withIndex("by_owner", (q) => q.eq("ownerId", user._id))
      .order("desc")
      .take(LIMITS.listPageSize);
    const today = resolveToday(args.today);
    return await Promise.all(
      loans.map((loan) => toLoanView(ctx, loan, today, { includeNote: true })),
    );
  },
});

/* ------------------------------------------------------------------ */
/* Mutations                                                           */
/* ------------------------------------------------------------------ */

function validateRange(startDate: string, endDate: string, today: string) {
  if (!isIsoDate(startDate) || !isIsoDate(endDate)) {
    throw appError("INVALID_INPUT", "Please choose valid dates.");
  }
  if (endDate < startDate) {
    throw appError(
      "INVALID_INPUT",
      "The return date must be on or after the start date.",
    );
  }
  // One day of slack so a borrower west of UTC can still pick their "today".
  if (startDate < addDays(today, -1)) {
    throw appError("INVALID_INPUT", "The start date cannot be in the past.");
  }
  if (startDate > addDays(today, LIMITS.maxAdvanceDays)) {
    throw appError(
      "INVALID_INPUT",
      `Loans can start at most ${LIMITS.maxAdvanceDays} days from now.`,
    );
  }
  if (daysBetween(startDate, endDate) + 1 > LIMITS.maxLoanDays) {
    throw appError(
      "INVALID_INPUT",
      `A loan can be at most ${LIMITS.maxLoanDays} days long.`,
    );
  }
}

export const request = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
    note: v.optional(v.string()),
  },
  returns: v.id("loans"),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const today = toIsoDate(Date.now());
    validateRange(args.startDate, args.endDate, today);

    const note = args.note?.trim() || undefined;
    if (note !== undefined && note.length > LIMITS.requestNote) {
      throw appError(
        "INVALID_INPUT",
        `Notes must be at most ${LIMITS.requestNote} characters.`,
      );
    }

    const tool = await ctx.db.get(args.toolId);
    if (tool === null || tool.status !== "active") {
      throw appError("NOT_FOUND", "This listing no longer exists.");
    }
    if (tool.ownerId === user._id) {
      throw appError("INVALID_INPUT", "You cannot borrow your own tool.");
    }

    const open = await getOpenLoans(ctx, tool._id);
    if (findConflict(open, args.startDate, args.endDate, today)) {
      throw appError("CONFLICT", "This tool is already booked for those dates.");
    }

    const myPending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", tool._id).eq("status", "pending"),
      )
      .collect();
    if (myPending.some((loan) => loan.borrowerId === user._id)) {
      throw appError("CONFLICT", "You already have a pending request for this tool.");
    }

    const loanId = await ctx.db.insert("loans", {
      toolId: tool._id,
      ownerId: tool.ownerId,
      borrowerId: user._id,
      startDate: args.startDate,
      endDate: args.endDate,
      note,
      status: "pending",
    });
    await enqueueLoanEvent(ctx, {
      loanId,
      type: "request.created",
      recipientId: tool.ownerId,
      actorId: user._id,
    });
    return loanId;
  },
});

async function getLoan(ctx: MutationCtx, loanId: Id<"loans">) {
  const loan = await ctx.db.get(loanId);
  if (loan === null) throw appError("NOT_FOUND", "This request no longer exists.");
  return loan;
}

function assertStatus(loan: Doc<"loans">, expected: Doc<"loans">["status"]) {
  if (loan.status !== expected) {
    throw appError("CONFLICT", `This request is already ${loan.status}.`);
  }
}

export const approve = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loan = await getLoan(ctx, args.loanId);
    assertAllowed(can.manageLoanAsLender(user, loan));
    assertStatus(loan, "pending");

    const tool = await ctx.db.get(loan.toolId);
    if (tool === null || tool.status !== "active") {
      throw appError("NOT_FOUND", "This listing no longer exists.");
    }

    const today = toIsoDate(Date.now());
    if (loan.endDate < today) {
      throw appError(
        "CONFLICT",
        "The requested dates have passed. Decline this request instead.",
      );
    }

    // Convex mutations are serialisable transactions, so this check-then-write
    // cannot race with another approval for the same tool.
    const open = await getOpenLoans(ctx, loan.toolId);
    if (findConflict(open, loan.startDate, loan.endDate, today)) {
      throw appError("CONFLICT", "This tool is already booked for those dates.");
    }

    const now = Date.now();
    await ctx.db.patch(loan._id, { status: "approved", decidedAt: now });
    await enqueueLoanEvent(ctx, {
      loanId: loan._id,
      type: "request.approved",
      recipientId: loan.borrowerId,
      actorId: user._id,
    });

    // Other pending requests for overlapping dates can no longer be honoured.
    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", loan.toolId).eq("status", "pending"),
      )
      .collect();
    for (const other of pending) {
      if (
        other._id !== loan._id &&
        rangesOverlap(other.startDate, other.endDate, loan.startDate, loan.endDate)
      ) {
        await ctx.db.patch(other._id, { status: "declined", decidedAt: now });
        await enqueueLoanEvent(ctx, {
          loanId: other._id,
          type: "request.declined",
          recipientId: other.borrowerId,
          actorId: user._id,
        });
      }
    }
    return null;
  },
});

export const decline = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loan = await getLoan(ctx, args.loanId);
    assertAllowed(can.manageLoanAsLender(user, loan));
    assertStatus(loan, "pending");
    await ctx.db.patch(loan._id, { status: "declined", decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, {
      loanId: loan._id,
      type: "request.declined",
      recipientId: loan.borrowerId,
      actorId: user._id,
    });
    return null;
  },
});

/**
 * Call a request or an upcoming loan off.
 *  - pending: the borrower withdraws it.
 *  - approved but not started yet: either party may cancel, so plans can
 *    change without recording a "return" that never happened.
 * Once the start date arrives the tool is out, and only `markReturned` ends it.
 */
export const cancel = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loan = await getLoan(ctx, args.loanId);
    const isBorrower = can.cancelLoan(user, loan);
    const isLender = can.manageLoanAsLender(user, loan);

    if (loan.status === "pending") {
      assertAllowed(isBorrower);
    } else {
      assertAllowed(isBorrower || isLender);
      assertStatus(loan, "approved");
      if (loan.startDate <= toIsoDate(Date.now())) {
        throw appError(
          "CONFLICT",
          "This loan has already started. The lender can mark it returned.",
        );
      }
    }

    await ctx.db.patch(loan._id, { status: "cancelled", decidedAt: Date.now() });
    await enqueueLoanEvent(ctx, {
      loanId: loan._id,
      // A withdrawn request vs. an approved loan called off by either side.
      type: loan.status === "pending" ? "request.cancelled" : "loan.cancelled",
      recipientId: isBorrower ? loan.ownerId : loan.borrowerId,
      actorId: user._id,
    });
    return null;
  },
});

/**
 * The lender confirms the tool is back. Only the lender can do this: the
 * person who gets the tool back is the one who can vouch for it.
 */
export const markReturned = mutation({
  args: { loanId: v.id("loans") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const loan = await getLoan(ctx, args.loanId);
    assertAllowed(can.manageLoanAsLender(user, loan));
    assertStatus(loan, "approved");
    await ctx.db.patch(loan._id, { status: "returned", returnedAt: Date.now() });
    await enqueueLoanEvent(ctx, {
      loanId: loan._id,
      type: "loan.returned",
      recipientId: loan.borrowerId,
      actorId: user._id,
    });
    return null;
  },
});
