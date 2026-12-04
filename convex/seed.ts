import { v } from "convex/values";
import { internalMutation } from "./_generated/server";
import type { ToolCategory, ToolCondition } from "./lib/constants";

/**
 * Demo data so the public board is not empty on a fresh deployment:
 *   npx convex run seed:demo
 * Internal (deployment credentials only) and safe to run twice.
 */

const NEIGHBORS = ["Ada", "Grace", "Linus"];

const TOOLS: [string, ToolCategory, ToolCondition, string][] = [
  ["Cordless drill", "power_tools", "good", "18V with two batteries and a bit set."],
  ["Circular saw", "power_tools", "fair", "Corded, 7¼ inch. Blade is fairly new."],
  ["Socket wrench set", "hand_tools", "like_new", "Metric and imperial, 40 pieces."],
  ["Hedge trimmer", "garden", "good", "Electric, 20 inch. Extension cord included."],
  ["Wheelbarrow", "garden", "well_used", "Squeaks, but carries anything."],
  ["Stand mixer", "kitchen", "like_new", "5 quart, with dough hook and whisk."],
  ["4-person tent", "camping", "good", "Three-season, packs down small."],
  ["Camping stove", "camping", "good", "Two burners. Bring your own gas."],
  ["Carpet cleaner", "cleaning", "fair", "Upright. Takes standard solution."],
];

export const demo = internalMutation({
  args: {},
  returns: v.string(),
  handler: async (ctx) => {
    const marker = await ctx.db
      .query("users")
      .withIndex("by_token", (q) => q.eq("tokenIdentifier", "seed|ada"))
      .unique();
    if (marker !== null) return "Demo data already present; nothing to do.";

    const ownerIds = [];
    for (const name of NEIGHBORS) {
      ownerIds.push(
        await ctx.db.insert("users", {
          tokenIdentifier: `seed|${name.toLowerCase()}`,
          name,
          email: `${name.toLowerCase()}@example.com`,
          role: "user",
          isTrustedLender: name === "Ada",
        }),
      );
    }
    for (const [index, [name, category, condition, description]] of TOOLS.entries()) {
      await ctx.db.insert("tools", {
        ownerId: ownerIds[index % ownerIds.length],
        name,
        category,
        condition,
        description,
        status: "active",
      });
    }
    return `Seeded ${NEIGHBORS.length} neighbors and ${TOOLS.length} tools.`;
  },
});
