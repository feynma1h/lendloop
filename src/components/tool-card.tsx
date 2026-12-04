import type { FunctionReturnType } from "convex/server";
import type { api } from "@convex/_generated/api";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@convex/lib/constants";
import { AvailabilityBadge } from "@/components/availability-badge";
import { Person } from "@/components/loan-card";
import { Badge, Meta } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/page";
import { CategoryMark } from "@/components/tool-glyph";

export type Tool = FunctionReturnType<typeof api.tools.list>[number];

export function ToolCard({ tool, onRequest }: { tool: Tool; onRequest: () => void }) {
  return (
    <Card className="flex flex-col">
      <div className="flex items-start gap-3">
        <CategoryMark category={tool.category} />
        <div className="min-w-0">
          <h3 className="leading-5 font-medium break-words">{tool.name}</h3>
          <p className="mt-0.5">
            <Meta>
              {CATEGORY_LABELS[tool.category]}, {CONDITION_LABELS[tool.condition]}
            </Meta>
          </p>
        </div>
      </div>
      <p className="mt-4">
        <AvailabilityBadge availability={tool.availability} />
      </p>
      {tool.description && (
        <p className="mt-2 line-clamp-4 text-sm text-ink/80">{tool.description}</p>
      )}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-5 text-sm text-muted">
        {tool.isMine ? (
          <span>Your listing</span>
        ) : (
          <Person name={tool.ownerName} trusted={tool.ownerIsTrusted} />
        )}
        {!tool.isMine &&
          (tool.hasMyPendingRequest ? (
            <Badge tone="warn">Request pending</Badge>
          ) : (
            <Button size="sm" onClick={onRequest}>
              Request to borrow
            </Button>
          ))}
      </div>
    </Card>
  );
}
