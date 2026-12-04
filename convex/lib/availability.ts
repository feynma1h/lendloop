import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { rangesOverlap } from "./dates";

type Loan = Doc<"loans">;

/** Approved loans that have not been returned yet, for one tool. */
export async function getOpenLoans(ctx: QueryCtx, toolId: Id<"tools">): Promise<Loan[]> {
  return await ctx.db
    .query("loans")
    .withIndex("by_tool_status", (q) => q.eq("toolId", toolId).eq("status", "approved"))
    .collect();
}

export type Availability =
  | { status: "available"; nextBookedFrom: string | null }
  | { status: "on_loan"; dueDate: string; isOverdue: boolean };

/**
 * A tool is "on loan" from the start date of an approved loan until the
 * lender marks it returned — so an overdue tool stays unavailable.
 */
export function availabilityOn(openLoans: Loan[], today: string): Availability {
  const current = openLoans
    .filter((loan) => loan.startDate <= today)
    .sort((a, b) => a.endDate.localeCompare(b.endDate))[0];
  if (current) {
    return {
      status: "on_loan",
      dueDate: current.endDate,
      isOverdue: current.endDate < today,
    };
  }
  const upcoming = openLoans
    .map((loan) => loan.startDate)
    .sort((a, b) => a.localeCompare(b))[0];
  return { status: "available", nextBookedFrom: upcoming ?? null };
}

const OPEN_ENDED = "9999-12-31";

/**
 * Does [startDate, endDate] collide with an open loan? An overdue loan has no
 * known end — the tool is still out — so it blocks every later date until
 * the lender marks it returned.
 */
export function findConflict(
  openLoans: Loan[],
  startDate: string,
  endDate: string,
  today: string,
): Loan | undefined {
  return openLoans.find((loan) => {
    const effectiveEnd = loan.endDate < today ? OPEN_ENDED : loan.endDate;
    return rangesOverlap(startDate, endDate, loan.startDate, effectiveEnd);
  });
}
