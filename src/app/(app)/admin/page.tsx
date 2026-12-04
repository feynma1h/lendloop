"use client";

import { useMutation, useQuery } from "convex/react";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { CATEGORY_LABELS } from "@convex/lib/constants";
import { LoanStatusBadge, AutomationActivity } from "@/components/loan-card";
import { Badge, Meta, TrustedBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card, EmptyState, ListSkeleton, PageHeader } from "@/components/ui/page";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useNow, useToday } from "@/hooks/use-clock";
import { useCurrentUser } from "@/hooks/use-current-user";
import { formatDateRange, formatRelative } from "@/lib/format";

const TABS = ["Loans", "Listings", "Members", "Automation"] as const;
type Tab = (typeof TABS)[number];

function AllLoans() {
  const today = useToday();
  const loans = useQuery(api.admin.listLoans, today ? { today } : "skip");
  if (loans === undefined) return <ListSkeleton />;
  if (loans.length === 0) return <EmptyState title="No loans yet" />;
  return (
    <div className="space-y-3">
      {loans.map((loan) => (
        <Card key={loan._id}>
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-medium">{loan.toolName}</h3>
            <LoanStatusBadge loan={loan} />
          </div>
          <p className="mt-1 text-sm text-muted tabular-nums">
            {formatDateRange(loan.startDate, loan.endDate)} · {loan.lenderName} →{" "}
            {loan.borrowerName}
          </p>
          <AutomationActivity activity={loan.activity} />
        </Card>
      ))}
    </div>
  );
}

function AllListings() {
  const today = useToday();
  const tools = useQuery(api.tools.list, today ? { today } : "skip");
  const remove = useAsyncAction(useMutation(api.tools.remove), {
    success: "Listing removed",
  });
  const [removing, setRemoving] = useState<{ id: Id<"tools">; name: string } | null>(
    null,
  );
  if (tools === undefined) return <ListSkeleton />;
  if (tools.length === 0) return <EmptyState title="No listings" />;
  return (
    <div className="space-y-3">
      {tools.map((tool) => (
        <Card
          key={tool._id}
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <div>
            <h3 className="font-medium">{tool.name}</h3>
            <p className="mt-1 text-sm text-muted">
              {CATEGORY_LABELS[tool.category]} · listed by{" "}
              {tool.isMine ? "you" : tool.ownerName}
            </p>
          </div>
          <Button
            variant="danger"
            size="sm"
            pending={remove.pending}
            onClick={() => setRemoving({ id: tool._id, name: tool.name })}
          >
            Remove listing
          </Button>
        </Card>
      ))}
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          // Close first: the result is reported in a toast, which a modal would hide.
          setRemoving(null);
          void remove.run({ toolId: removing.id });
        }}
        title={`Remove “${removing?.name}” for everyone?`}
        confirmLabel="Remove listing"
      >
        Its owner and every neighbor will lose it, and pending requests will be declined.
      </ConfirmDialog>
    </div>
  );
}

function Members() {
  const users = useQuery(api.admin.listUsers);
  const setTrusted = useAsyncAction(useMutation(api.admin.setTrustedLender));
  if (users === undefined) return <ListSkeleton />;
  return (
    <div className="space-y-3">
      {users.map((user) => (
        <Card
          key={user._id}
          className="flex flex-wrap items-center justify-between gap-3"
        >
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="font-medium">{user.name}</h3>
              {user.role === "admin" && <Meta>Admin</Meta>}
              {user.isTrustedLender && <TrustedBadge />}
            </div>
            <p className="mt-1 text-sm text-muted">
              {user.maskedEmail ?? "No email"} · {user.activeListings} active listing
              {user.activeListings === 1 ? "" : "s"}
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            pending={setTrusted.pending}
            onClick={() =>
              void setTrusted.run({ userId: user._id, trusted: !user.isTrustedLender })
            }
          >
            {user.isTrustedLender ? "Revoke Trusted Lender" : "Mark as Trusted Lender"}
          </Button>
        </Card>
      ))}
    </div>
  );
}

const PROBLEM_LABEL = {
  failed: { label: "Failed", hint: "n8n could not be reached after every retry." },
  skipped: { label: "Not sent", hint: "Skipped before sending." },
  stuck: { label: "Stuck", hint: "Still queued long after it should have been sent." },
  unconfirmed: {
    label: "Unconfirmed",
    hint: "n8n accepted it but never reported the notification as sent.",
  },
} as const;

function AutomationHealth() {
  const health = useQuery(api.admin.automationHealth);
  const now = useNow();
  const retry = useAsyncAction(useMutation(api.admin.retryEvent), {
    success: "Queued for another delivery attempt",
  });
  if (health === undefined || now === null) return <ListSkeleton />;

  const { eventProblems, workflowErrors } = health;
  if (eventProblems.length === 0 && workflowErrors.length === 0) {
    return (
      <EmptyState title="All clear">
        Every notification was delivered and confirmed, and no n8n execution has failed.
      </EmptyState>
    );
  }
  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-3 text-sm font-medium">Notifications that need attention</h2>
        {eventProblems.length === 0 ? (
          <p className="text-sm text-muted">None.</p>
        ) : (
          <div className="space-y-3">
            {eventProblems.map((event) => (
              <Card
                key={event._id}
                className="flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">
                      {event.type} · {event.toolName}
                    </h3>
                    <Badge tone={event.problem === "failed" ? "danger" : "warn"}>
                      {PROBLEM_LABEL[event.problem].label}
                    </Badge>
                  </div>
                  <p className="mt-1 text-sm text-muted">
                    {formatRelative(event.createdAt, now)} · {event.attempts} attempt
                    {event.attempts === 1 ? "" : "s"}
                  </p>
                  <p className="mt-1 text-sm break-words text-ink/80">
                    {event.lastError ?? PROBLEM_LABEL[event.problem].hint}
                  </p>
                </div>
                <Button
                  variant="secondary"
                  size="sm"
                  pending={retry.pending}
                  onClick={() => void retry.run({ eventId: event._id })}
                >
                  Retry
                </Button>
              </Card>
            ))}
          </div>
        )}
      </section>
      <section>
        <h2 className="mb-3 text-sm font-medium">Failed n8n executions</h2>
        {workflowErrors.length === 0 ? (
          <p className="text-sm text-muted">None.</p>
        ) : (
          <div className="space-y-3">
            {workflowErrors.map((error) => (
              <Card key={error._id}>
                <h3 className="font-medium">
                  {error.workflowName}
                  {error.nodeName && ` · ${error.nodeName}`}
                </h3>
                <p className="mt-1 text-sm text-muted">
                  {formatRelative(error.createdAt, now)}
                </p>
                <p className="mt-1 text-sm break-words text-danger">{error.message}</p>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default function AdminPage() {
  const user = useCurrentUser();
  const [tab, setTab] = useState<Tab>("Loans");

  // Cosmetic guard so non-admins get a clear message instead of failed
  // queries. The real check is `requireAdmin` in every admin Convex function.
  if (user.role !== "admin") {
    return (
      <EmptyState title="Admins only">
        You don&apos;t have access to this page.
      </EmptyState>
    );
  }

  return (
    <>
      <PageHeader
        title="Admin"
        description="All loans, listing moderation, Trusted Lenders and automation health"
      />
      <div role="group" aria-label="Admin sections" className="mb-6 flex flex-wrap gap-2">
        {TABS.map((name) => (
          <button
            key={name}
            type="button"
            aria-pressed={tab === name}
            onClick={() => setTab(name)}
            className={`h-8 rounded-lg border px-3 text-sm transition-colors ${
              tab === name
                ? "border-ink bg-ink text-canvas"
                : "border-line bg-surface text-muted hover:text-ink"
            }`}
          >
            {name}
          </button>
        ))}
      </div>
      <div>
        {tab === "Loans" && <AllLoans />}
        {tab === "Listings" && <AllListings />}
        {tab === "Members" && <Members />}
        {tab === "Automation" && <AutomationHealth />}
      </div>
    </>
  );
}
