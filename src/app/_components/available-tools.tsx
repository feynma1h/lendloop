"use client";

import { usePreloadedQuery, type Preloaded } from "convex/react";
import type { api } from "@convex/_generated/api";
import { CATEGORY_LABELS } from "@convex/lib/constants";
import { Meta } from "@/components/ui/badge";
import { CategoryMark } from "@/components/tool-glyph";

/**
 * Read-only board for the landing page. The query it subscribes to
 * (`tools.listPublic`) returns name and category only, so there is nothing
 * about owners in this component to leak.
 */
export function AvailableTools({
  preloaded,
}: {
  preloaded: Preloaded<typeof api.tools.listPublic>;
}) {
  const tools = usePreloadedQuery(preloaded);

  if (tools.length === 0) {
    return (
      <p className="pegboard rounded-2xl px-6 py-12 text-center text-sm text-muted">
        <span className="pegboard-label">
          Nothing is available right now. Sign in and be the first to list a tool.
        </span>
      </p>
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map((tool) => (
        <li
          key={tool._id}
          className="flex items-center gap-3 rounded-2xl border border-line bg-surface p-3 shadow-card"
        >
          <CategoryMark category={tool.category} />
          <span className="min-w-0 flex-1 truncate font-medium">{tool.name}</span>
          <span className="pr-1">
            <Meta>{CATEGORY_LABELS[tool.category]}</Meta>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function AvailableToolsSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Loading available tools…</span>
      <div aria-hidden="true" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 6 }, (_, index) => (
          <div
            key={index}
            className="skeleton h-[3.875rem] rounded-2xl border border-line"
          />
        ))}
      </div>
    </div>
  );
}
