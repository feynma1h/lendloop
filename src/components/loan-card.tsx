"use client";

import type { FunctionReturnType } from "convex/server";
import type { ReactNode } from "react";
import type { api } from "@convex/_generated/api";
import { Badge, TrustedBadge } from "@/components/ui/badge";
import { Card } from "@/components/ui/page";
import { useNow } from "@/hooks/use-clock";
import { formatDateRange, formatRelative } from "@/lib/format";

export type LoanView = FunctionReturnType<typeof api.loans.listMyRequests>[number];

const STATUS: Record<
  LoanView["status"],
  { label: string; tone: "neutral" | "brand" | "warn" | "danger" }
> = {
  pending: { label: "Pending", tone: "warn" },
  approved: { label: "Approved", tone: "brand" },
  declined: { label: "Declined", tone: "neutral" },
  cancelled: { label: "Cancelled", tone: "neutral" },
  returned: { label: "Returned", tone: "neutral" },
};

export function LoanStatusBadge({ loan }: { loan: LoanView }) {
  if (loan.isOverdue) return <Badge tone="danger">Overdue</Badge>;
  const { label, tone } = STATUS[loan.status];
  return <Badge tone={tone}>{label}</Badge>;
}

const ACTIVITY_LABEL = {
  notification: { sent: "Notification sent", failed: "Notification failed" },
  reminder: { sent: "Overdue reminder sent", failed: "Overdue reminder failed" },
} as const;

/** "Overdue reminder sent 2 days ago" — what n8n has reported back for a loan. */
export function AutomationActivity({ activity }: { activity: LoanView["activity"] }) {
  const now = useNow();
  const reported = activity.flatMap((entry) =>
    entry.status === "claimed" ? [] : [{ ...entry, status: entry.status }],
  );
  if (reported.length === 0 || now === null) return null;
  return (
    <ul className="mt-3 space-y-1 border-t border-line pt-3 text-xs text-muted">
      {reported.slice(0, 3).map((entry) => (
        <li
          key={`${entry.kind}-${entry.at}`}
          className="flex items-center gap-2 tabular-nums"
        >
          <span
            aria-hidden="true"
            className={`size-1.5 rounded-full ${
              entry.status === "failed" ? "bg-danger" : "bg-brand"
            }`}
          />
          {ACTIVITY_LABEL[entry.kind][entry.status]} {formatRelative(entry.at, now)}
        </li>
      ))}
    </ul>
  );
}

export function LoanCard({
  loan,
  counterpart,
  actions,
}: {
  loan: LoanView;
  /** Who the viewer is dealing with, e.g. "from Ada" / "to Grace". */
  counterpart: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium">{loan.toolName}</h3>
            <LoanStatusBadge loan={loan} />
          </div>
          <p className="mt-1 text-sm text-muted tabular-nums">
            {formatDateRange(loan.startDate, loan.endDate)} · {counterpart}
          </p>
          {loan.note && <p className="mt-2 text-sm text-ink/80">“{loan.note}”</p>}
        </div>
        {actions && <div className="flex shrink-0 gap-2">{actions}</div>}
      </div>
      <AutomationActivity activity={loan.activity} />
    </Card>
  );
}

export function Person({ name, trusted }: { name: string; trusted: boolean }) {
  return (
    <span className="inline-flex items-center gap-2">
      {name}
      {trusted && <TrustedBadge />}
    </span>
  );
}
