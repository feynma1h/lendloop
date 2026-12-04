import { Infer, v } from "convex/values";
import { TOOL_CATEGORIES, TOOL_CONDITIONS } from "./constants";

const literals = <T extends string>(values: readonly [T, T, ...T[]]) => {
  const [first, second, ...rest] = values.map((value) => v.literal(value));
  return v.union(first, second, ...rest);
};

export const role = v.union(v.literal("user"), v.literal("admin"));
export type Role = Infer<typeof role>;

export const toolCategory = literals(TOOL_CATEGORIES);
export const toolCondition = literals(TOOL_CONDITIONS);
export const toolStatus = v.union(v.literal("active"), v.literal("removed"));

export const loanStatus = v.union(
  v.literal("pending"),
  v.literal("approved"),
  v.literal("declined"),
  v.literal("cancelled"),
  v.literal("returned"),
);
export type LoanStatus = Infer<typeof loanStatus>;

export const loanEventType = v.union(
  v.literal("request.created"),
  v.literal("request.approved"),
  v.literal("request.declined"),
  v.literal("request.cancelled"),
  v.literal("loan.cancelled"),
  v.literal("loan.returned"),
);
export type LoanEventType = Infer<typeof loanEventType>;

export const eventDeliveryStatus = v.union(
  v.literal("pending"),
  v.literal("delivered"),
  v.literal("failed"),
  v.literal("skipped"),
);

export const activityKind = v.union(v.literal("notification"), v.literal("reminder"));
export type ActivityKind = Infer<typeof activityKind>;

export const activityStatus = v.union(
  v.literal("claimed"),
  v.literal("sent"),
  v.literal("failed"),
);
export type ActivityStatus = Infer<typeof activityStatus>;
