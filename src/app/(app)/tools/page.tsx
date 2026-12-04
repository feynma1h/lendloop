"use client";

import { useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import {
  CATEGORY_LABELS,
  TOOL_CATEGORIES,
  type ToolCategory,
} from "@convex/lib/constants";
import { RequestDialog } from "@/components/request-dialog";
import { ToolCard, type Tool } from "@/components/tool-card";
import { EmptyState, ListSkeleton, PageHeader } from "@/components/ui/page";
import { useToday } from "@/hooks/use-clock";

function CategoryFilter({
  value,
  onChange,
}: {
  value: ToolCategory | null;
  onChange: (value: ToolCategory | null) => void;
}) {
  const options: { value: ToolCategory | null; label: string }[] = [
    { value: null, label: "All" },
    ...TOOL_CATEGORIES.map((category) => ({
      value: category,
      label: CATEGORY_LABELS[category],
    })),
  ];
  return (
    <div
      role="group"
      aria-label="Filter by category"
      className="mb-6 flex flex-wrap gap-2"
    >
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.label}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(option.value)}
            className={`rounded-full border px-3 py-1 text-sm transition-colors ${
              active
                ? "border-brand bg-brand text-white"
                : "border-line bg-surface text-muted hover:text-ink"
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export default function BrowseToolsPage() {
  const today = useToday();
  const [category, setCategory] = useState<ToolCategory | null>(null);
  const [requesting, setRequesting] = useState<Tool | null>(null);
  const tools = useQuery(
    api.tools.list,
    today ? { today, category: category ?? undefined } : "skip",
  );

  return (
    <>
      <PageHeader
        title="Browse tools"
        description="Everything your neighbors are willing to lend."
      />
      <CategoryFilter value={category} onChange={setCategory} />

      {tools === undefined ? (
        <ListSkeleton />
      ) : tools.length === 0 ? (
        <EmptyState title="Nothing here yet">
          {category
            ? "No tools in this category. Try another one."
            : "Be the first to list a tool under “My listings”."}
        </EmptyState>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tools.map((tool) => (
            <ToolCard key={tool._id} tool={tool} onRequest={() => setRequesting(tool)} />
          ))}
        </div>
      )}

      {requesting && today && (
        <RequestDialog
          key={requesting._id}
          tool={requesting}
          today={today}
          onClose={() => setRequesting(null)}
        />
      )}
    </>
  );
}
