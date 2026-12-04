import type { FunctionReturnType } from "convex/server";
import type { api } from "@convex/_generated/api";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@convex/lib/constants";
import { AvailabilityBadge } from "@/components/availability-badge";
import { Person } from "@/components/loan-card";
import { Badge, Meta } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/page";

export type Tool = FunctionReturnType<typeof api.tools.list>[number];

export function ToolCard({ tool, onRequest }: { tool: Tool; onRequest: () => void }) {
  return (
    <Card className="flex flex-col">
      <div className="flex items-start justify-between gap-3">
        <h3 className="font-medium">{tool.name}</h3>
        <AvailabilityBadge availability={tool.availability} />
      </div>
      <p className="mt-1">
        <Meta>
          {CATEGORY_LABELS[tool.category]} · {CONDITION_LABELS[tool.condition]}
        </Meta>
      </p>
      {tool.description && <p className="mt-3 text-sm text-ink/80">{tool.description}</p>}
      <div className="mt-auto flex flex-wrap items-center justify-between gap-3 pt-4 text-sm text-muted">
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
