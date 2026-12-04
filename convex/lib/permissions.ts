import type { Doc } from "../_generated/dataModel";
import { appError } from "./errors";

/**
 * Every authorisation rule in the app, in one place, as pure functions.
 *
 *   admin  remove any listing · view all loans · grant "Trusted Lender"
 *   user   create/edit/delete own listings · act on loans where they are the
 *          lender (approve / decline / mark returned) or the borrower (cancel)
 *
 * Admin is not a superuser: an admin cannot edit someone else's listing or
 * decide a request on someone else's tool. Each capability is granted
 * explicitly below rather than by a blanket `isAdmin` bypass.
 */

type User = Doc<"users">;
type Tool = Doc<"tools">;
type Loan = Doc<"loans">;

export const can = {
  editTool: (user: User, tool: Tool) => tool.ownerId === user._id,
  removeTool: (user: User, tool: Tool) =>
    tool.ownerId === user._id || user.role === "admin",
  /** Approve, decline, or mark returned: the lender only. */
  manageLoanAsLender: (user: User, loan: Loan) => loan.ownerId === user._id,
  /** Withdraw a pending request: the borrower only. (See `loans.cancel`.) */
  cancelLoan: (user: User, loan: Loan) => loan.borrowerId === user._id,
  viewLoan: (user: User, loan: Loan) =>
    loan.ownerId === user._id || loan.borrowerId === user._id || user.role === "admin",
};

export function assertAllowed(allowed: boolean): asserts allowed {
  if (!allowed) {
    throw appError("FORBIDDEN", "You are not allowed to do that.");
  }
}
