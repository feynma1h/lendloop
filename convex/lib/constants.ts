/**
 * Domain constants shared by Convex functions and the Next.js UI.
 * This file must stay free of server-only imports.
 */

export const TOOL_CATEGORIES = [
  "power_tools",
  "hand_tools",
  "garden",
  "kitchen",
  "camping",
  "cleaning",
  "other",
] as const;
export type ToolCategory = (typeof TOOL_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<ToolCategory, string> = {
  power_tools: "Power tools",
  hand_tools: "Hand tools",
  garden: "Garden",
  kitchen: "Kitchen",
  camping: "Camping",
  cleaning: "Cleaning",
  other: "Other",
};

export const TOOL_CONDITIONS = ["like_new", "good", "fair", "well_used"] as const;
export type ToolCondition = (typeof TOOL_CONDITIONS)[number];

export const CONDITION_LABELS: Record<ToolCondition, string> = {
  like_new: "Like new",
  good: "Good",
  fair: "Fair",
  well_used: "Well used",
};

export const LIMITS = {
  toolName: 80,
  toolDescription: 500,
  requestNote: 280,
  maxLoanDays: 30,
  /** How far ahead a loan may start. */
  maxAdvanceDays: 90,
  listPageSize: 200,
} as const;
