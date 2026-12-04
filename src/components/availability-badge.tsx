import type { FunctionReturnType } from "convex/server";
import type { api } from "@convex/_generated/api";
import { Badge } from "@/components/ui/badge";
import { formatDate } from "@/lib/format";

type Availability = FunctionReturnType<typeof api.tools.list>[number]["availability"];

export function AvailabilityBadge({ availability }: { availability: Availability }) {
  if (availability.status === "available") {
    return (
      <Badge tone="brand">
        Available
        {availability.nextBookedFrom &&
          ` · booked from ${formatDate(availability.nextBookedFrom)}`}
      </Badge>
    );
  }
  return availability.isOverdue ? (
    <Badge tone="danger">On loan · overdue</Badge>
  ) : (
    <Badge tone="warn">On loan until {formatDate(availability.dueDate)}</Badge>
  );
}
