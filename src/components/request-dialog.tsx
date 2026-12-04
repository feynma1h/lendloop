"use client";

import { useMutation } from "convex/react";
import { useState, type FormEvent } from "react";
import { api } from "@convex/_generated/api";
import type { Id } from "@convex/_generated/dataModel";
import { LIMITS } from "@convex/lib/constants";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { useAsyncAction } from "@/hooks/use-async-action";
import { addDaysIso } from "@/lib/format";

export function RequestDialog({
  tool,
  today,
  onClose,
}: {
  tool: { _id: Id<"tools">; name: string; ownerName: string };
  today: string;
  onClose: () => void;
}) {
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(addDaysIso(today, 2));
  const [note, setNote] = useState("");
  const { run, pending } = useAsyncAction(useMutation(api.loans.request), {
    success: `Request sent to ${tool.ownerName}.`,
  });

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const ok = await run({ toolId: tool._id, startDate, endDate, note });
    if (ok) onClose();
  };

  return (
    <Dialog open onClose={onClose} title={`Borrow ${tool.name}`}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="From">
            <Input
              type="date"
              required
              min={today}
              max={addDaysIso(today, LIMITS.maxAdvanceDays)}
              value={startDate}
              onChange={(event) => {
                setStartDate(event.target.value);
                if (event.target.value > endDate) setEndDate(event.target.value);
              }}
            />
          </Field>
          <Field label="Until">
            <Input
              type="date"
              required
              min={startDate}
              max={addDaysIso(startDate, LIMITS.maxLoanDays - 1)}
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
            />
          </Field>
        </div>
        <Field label="Note for the owner" hint="Optional">
          <Textarea
            maxLength={LIMITS.requestNote}
            placeholder="What you need it for, when you can pick it up…"
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </Field>
        <p className="text-xs text-muted">
          {tool.ownerName} will be notified and can approve or decline. Loans can be up to{" "}
          {LIMITS.maxLoanDays} days.
        </p>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" pending={pending}>
            Send request
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
