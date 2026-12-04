"use client";

import { usePreloadedQuery, type Preloaded } from "convex/react";
import type { api } from "@convex/_generated/api";
import { CATEGORY_LABELS } from "@convex/lib/constants";
import { Meta } from "@/components/ui/badge";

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
      <p className="rounded-2xl border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
        Nothing is available right now. Sign in and be the first to list a tool.
      </p>
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tools.map((tool) => (
        <li
          key={tool._id}
          className="flex h-12 items-center justify-between gap-4 rounded-xl border border-line bg-surface px-4"
        >
          <span className="truncate font-medium">{tool.name}</span>
          <Meta>{CATEGORY_LABELS[tool.category]}</Meta>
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
            className="h-12 rounded-xl border border-line bg-surface motion-safe:animate-pulse"
          />
        ))}
      </div>
    </div>
  );
}
