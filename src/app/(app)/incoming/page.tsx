"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { LoanCard, Person, type LoanView } from "@/components/loan-card";
import { Button } from "@/components/ui/button";
import { EmptyState, ListSkeleton, PageHeader } from "@/components/ui/page";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useToday } from "@/hooks/use-clock";

function LenderActions({ loan, today }: { loan: LoanView; today: string | null }) {
  const cancel = useAsyncAction(useMutation(api.loans.cancel), {
    success: "Loan cancelled.",
  });
  const approve = useAsyncAction(useMutation(api.loans.approve), {
    success: "Request approved.",
  });
  const decline = useAsyncAction(useMutation(api.loans.decline), {
    success: "Request declined.",
  });
  const markReturned = useAsyncAction(useMutation(api.loans.markReturned), {
    success: "Marked as returned.",
  });

  if (loan.status === "pending") {
    const busy = approve.pending || decline.pending;
    return (
      <>
        <Button
          variant="secondary"
          size="sm"
          pending={busy}
          onClick={() => void decline.run({ loanId: loan._id })}
        >
          Decline
        </Button>
        <Button
          size="sm"
          pending={busy}
          onClick={() => void approve.run({ loanId: loan._id })}
        >
          Approve
        </Button>
      </>
    );
  }
  if (loan.status === "approved") {
    // Before the start date the tool has not left yet, so the loan can still
    // be called off; after that the only way to close it is a return.
    return today !== null && loan.startDate > today ? (
      <Button
        variant="secondary"
        size="sm"
        pending={cancel.pending}
        onClick={() => void cancel.run({ loanId: loan._id })}
      >
        Cancel loan
      </Button>
    ) : (
      <Button
        variant="secondary"
        size="sm"
        pending={markReturned.pending}
        onClick={() => void markReturned.run({ loanId: loan._id })}
      >
        Mark returned
      </Button>
    );
  }
  return null;
}

export default function IncomingRequestsPage() {
  const today = useToday();
  const loans = useQuery(api.loans.listIncoming, today ? { today } : "skip");

  return (
    <>
      <PageHeader
        title="Incoming requests"
        description="Requests for your tools. Approve, decline, and mark loans returned."
      />
      {loans === undefined ? (
        <ListSkeleton />
      ) : loans.length === 0 ? (
        <EmptyState title="No requests for your tools yet">
          When a neighbor asks to borrow something, it will show up here.
        </EmptyState>
      ) : (
        <div className="space-y-3">
          {loans.map((loan) => (
            <LoanCard
              key={loan._id}
              loan={loan}
              counterpart={
                <>
                  requested by{" "}
                  <Person name={loan.borrowerName} trusted={loan.borrowerIsTrusted} />
                </>
              }
              actions={<LenderActions loan={loan} today={today} />}
            />
          ))}
        </div>
      )}
    </>
  );
}
