"use client";

import { useMutation, useQuery } from "convex/react";
import { api } from "@convex/_generated/api";
import { LoanCard, Person, type LoanView } from "@/components/loan-card";
import { Button, buttonClass } from "@/components/ui/button";
import { EmptyState, ListSkeleton, PageHeader } from "@/components/ui/page";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useToday } from "@/hooks/use-clock";
import Link from "next/link";

/** Pending requests, and approved loans that have not started yet. */
function canCancel(loan: LoanView, today: string | null) {
  return (
    loan.status === "pending" ||
    (loan.status === "approved" && today !== null && loan.startDate > today)
  );
}

export default function MyRequestsPage() {
  const today = useToday();
  const loans = useQuery(api.loans.listMyRequests, today ? { today } : "skip");
  const cancel = useAsyncAction(useMutation(api.loans.cancel), {
    success: "Request cancelled",
  });

  return (
    <>
      <PageHeader
        title="My requests"
        description="Tools you have asked to borrow and what you currently have out"
      />
      {loans === undefined ? (
        <ListSkeleton />
      ) : loans.length === 0 ? (
        <EmptyState title="No requests yet">
          <p className="mb-4">Find something you need and ask to borrow it.</p>
          <Link href="/tools" className={buttonClass("secondary", "sm")}>
            Browse tools
          </Link>
        </EmptyState>
      ) : (
        <div className="space-y-3">
          {loans.map((loan) => (
            <LoanCard
              key={loan._id}
              loan={loan}
              counterpart={
                <>
                  from <Person name={loan.lenderName} trusted={loan.lenderIsTrusted} />
                </>
              }
              actions={
                canCancel(loan, today) && (
                  <Button
                    variant="secondary"
                    size="sm"
                    pending={cancel.pending}
                    onClick={() => void cancel.run({ loanId: loan._id })}
                  >
                    {loan.status === "pending" ? "Cancel request" : "Cancel loan"}
                  </Button>
                )
              }
            />
          ))}
        </div>
      )}
    </>
  );
}
