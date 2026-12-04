import { v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { mutation, query, type MutationCtx } from "./_generated/server";
import { requireUser } from "./lib/auth";
import { availabilityOn, getOpenLoans } from "./lib/availability";
import { LIMITS } from "./lib/constants";
import { resolveToday } from "./lib/dates";
import { appError } from "./lib/errors";
import { assertAllowed, can } from "./lib/permissions";
import { toolCategory, toolCondition } from "./lib/validators";
import { enqueueLoanEvent } from "./notifications";

const availability = v.union(
  v.object({
    status: v.literal("available"),
    nextBookedFrom: v.union(v.string(), v.null()),
  }),
  v.object({
    status: v.literal("on_loan"),
    dueDate: v.string(),
    isOverdue: v.boolean(),
  }),
);

/**
 * Public, unauthenticated list for the landing page. The projection is
 * explicit: name and category only — no owner, description, or ids of people.
 */
export const listPublic = query({
  args: { today: v.optional(v.string()) },
  returns: v.array(
    v.object({ _id: v.id("tools"), name: v.string(), category: toolCategory }),
  ),
  handler: async (ctx, args) => {
    const today = resolveToday(args.today);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .order("desc")
      .take(LIMITS.listPageSize);

    const available = [];
    for (const tool of tools) {
      const open = await getOpenLoans(ctx, tool._id);
      if (availabilityOn(open, today).status === "available") {
        available.push({
          _id: tool._id,
          name: tool.name,
          category: tool.category,
        });
      }
    }
    return available;
  },
});

/** All active tools with availability, for signed-in neighbours. */
export const list = query({
  args: {
    category: v.optional(toolCategory),
    today: v.optional(v.string()),
  },
  returns: v.array(
    v.object({
      _id: v.id("tools"),
      name: v.string(),
      category: toolCategory,
      condition: toolCondition,
      description: v.string(),
      ownerName: v.string(),
      ownerIsTrusted: v.boolean(),
      isMine: v.boolean(),
      hasMyPendingRequest: v.boolean(),
      availability,
    }),
  ),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const today = resolveToday(args.today);
    const { category } = args;

    const tools = await (
      category === undefined
        ? ctx.db.query("tools").withIndex("by_status", (q) => q.eq("status", "active"))
        : ctx.db
            .query("tools")
            .withIndex("by_status_category", (q) =>
              q.eq("status", "active").eq("category", category),
            )
    )
      .order("desc")
      .take(LIMITS.listPageSize);

    const myPending = new Set(
      (
        await ctx.db
          .query("loans")
          .withIndex("by_borrower", (q) => q.eq("borrowerId", user._id))
          .collect()
      )
        .filter((loan) => loan.status === "pending")
        .map((loan) => loan.toolId),
    );

    return await Promise.all(
      tools.map(async (tool) => {
        const [owner, open] = await Promise.all([
          ctx.db.get(tool.ownerId),
          getOpenLoans(ctx, tool._id),
        ]);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          // First name and badge only; never the owner's email or id.
          ownerName: owner?.name ?? "A neighbor",
          ownerIsTrusted: owner?.isTrustedLender ?? false,
          isMine: tool.ownerId === user._id,
          hasMyPendingRequest: myPending.has(tool._id),
          availability: availabilityOn(open, today),
        };
      }),
    );
  },
});

export const listMine = query({
  args: { today: v.optional(v.string()) },
  returns: v.array(
    v.object({
      _id: v.id("tools"),
      name: v.string(),
      category: toolCategory,
      condition: toolCondition,
      description: v.string(),
      availability,
      pendingRequestCount: v.number(),
    }),
  ),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const today = resolveToday(args.today);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner_status", (q) =>
        q.eq("ownerId", user._id).eq("status", "active"),
      )
      .order("desc")
      .collect();

    return await Promise.all(
      tools.map(async (tool) => {
        const [open, pending] = await Promise.all([
          getOpenLoans(ctx, tool._id),
          ctx.db
            .query("loans")
            .withIndex("by_tool_status", (q) =>
              q.eq("toolId", tool._id).eq("status", "pending"),
            )
            .collect(),
        ]);
        return {
          _id: tool._id,
          name: tool.name,
          category: tool.category,
          condition: tool.condition,
          description: tool.description,
          availability: availabilityOn(open, today),
          pendingRequestCount: pending.length,
        };
      }),
    );
  },
});

const toolFields = {
  name: v.string(),
  category: toolCategory,
  condition: toolCondition,
  description: v.string(),
};

function cleanToolInput(input: { name: string; description: string }) {
  const name = input.name.trim();
  const description = input.description.trim();
  if (name.length === 0 || name.length > LIMITS.toolName) {
    throw appError(
      "INVALID_INPUT",
      `Name must be between 1 and ${LIMITS.toolName} characters.`,
    );
  }
  if (description.length > LIMITS.toolDescription) {
    throw appError(
      "INVALID_INPUT",
      `Description must be at most ${LIMITS.toolDescription} characters.`,
    );
  }
  return { name, description };
}

async function getActiveTool(ctx: MutationCtx, toolId: Doc<"tools">["_id"]) {
  const tool = await ctx.db.get(toolId);
  if (tool === null || tool.status !== "active") {
    throw appError("NOT_FOUND", "This listing no longer exists.");
  }
  return tool;
}

export const create = mutation({
  args: toolFields,
  returns: v.id("tools"),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const { name, description } = cleanToolInput(args);
    // `ownerId` always comes from the session, never from the client.
    return await ctx.db.insert("tools", {
      ownerId: user._id,
      name,
      description,
      category: args.category,
      condition: args.condition,
      status: "active",
    });
  },
});

export const update = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await getActiveTool(ctx, args.toolId);
    assertAllowed(can.editTool(user, tool));
    const { name, description } = cleanToolInput(args);
    await ctx.db.patch(tool._id, {
      name,
      description,
      category: args.category,
      condition: args.condition,
    });
    return null;
  },
});

/**
 * Remove a listing: the owner (their own) or an admin (any).
 *
 * The listing is soft-deleted so loan history survives. Pending requests are
 * declined (and the borrowers notified). An owner cannot remove a tool that
 * is currently lent out; an admin can, and the open loan simply runs its
 * course.
 */
export const remove = mutation({
  args: { toolId: v.id("tools") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const user = await requireUser(ctx);
    const tool = await getActiveTool(ctx, args.toolId);
    assertAllowed(can.removeTool(user, tool));

    const isOwner = tool.ownerId === user._id;
    const open = await getOpenLoans(ctx, tool._id);
    if (isOwner && open.length > 0) {
      throw appError(
        "CONFLICT",
        "This tool has an approved loan. Mark it returned before removing the listing.",
      );
    }

    const pending = await ctx.db
      .query("loans")
      .withIndex("by_tool_status", (q) =>
        q.eq("toolId", tool._id).eq("status", "pending"),
      )
      .collect();
    for (const loan of pending) {
      await ctx.db.patch(loan._id, { status: "declined", decidedAt: Date.now() });
      await enqueueLoanEvent(ctx, {
        loanId: loan._id,
        type: "request.declined",
        recipientId: loan.borrowerId,
        actorId: user._id,
      });
    }

    await ctx.db.patch(tool._id, {
      status: "removed",
      removedAt: Date.now(),
      removedBy: user._id,
    });

    if (!isOwner) {
      await ctx.db.insert("auditLog", {
        actorId: user._id,
        action: "tool.removed_by_admin",
        targetType: "tool",
        targetId: tool._id,
        detail: tool.name,
      });
    }
    return null;
  },
});
