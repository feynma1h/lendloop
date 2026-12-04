"use client";

import { useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import Link from "next/link";
import { useState } from "react";
import { api } from "@convex/_generated/api";
import { CATEGORY_LABELS, CONDITION_LABELS } from "@convex/lib/constants";
import { AvailabilityBadge } from "@/components/availability-badge";
import { ToolForm, type ToolFormValues } from "@/components/tool-form";
import { Badge, Meta } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Card, EmptyState, ListSkeleton, PageHeader } from "@/components/ui/page";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useToday } from "@/hooks/use-clock";

type Listing = FunctionReturnType<typeof api.tools.listMine>[number];
type Editing = { mode: "create" } | { mode: "edit"; listing: Listing } | null;

export default function MyListingsPage() {
  const today = useToday();
  const listings = useQuery(api.tools.listMine, today ? { today } : "skip");
  const [editing, setEditing] = useState<Editing>(null);
  const [removing, setRemoving] = useState<Listing | null>(null);

  const create = useAsyncAction(useMutation(api.tools.create), {
    success: "Tool listed",
    inlineError: true,
  });
  const update = useAsyncAction(useMutation(api.tools.update), {
    success: "Listing updated",
    inlineError: true,
  });
  const remove = useAsyncAction(useMutation(api.tools.remove), {
    success: "Listing removed",
  });

  const handleSubmit = async (values: ToolFormValues) => {
    const ok =
      editing?.mode === "edit"
        ? await update.run({ toolId: editing.listing._id, ...values })
        : await create.run(values);
    if (ok) setEditing(null);
  };

  const openEditor = (next: NonNullable<Editing>) => {
    create.clearError();
    update.clearError();
    setEditing(next);
  };

  // Close first: the result is reported in a toast, which a modal would hide.
  const handleRemove = (listing: Listing) => {
    setRemoving(null);
    void remove.run({ toolId: listing._id });
  };

  return (
    <>
      <PageHeader
        title="My listings"
        description="Tools you are willing to lend"
        action={
          <Button onClick={() => openEditor({ mode: "create" })}>List a tool</Button>
        }
      />

      {listings === undefined ? (
        <ListSkeleton />
      ) : listings.length === 0 ? (
        <EmptyState title="You haven't listed anything yet">
          Got a drill gathering dust? List it and help a neighbor out.
        </EmptyState>
      ) : (
        <div className="space-y-3">
          {listings.map((listing) => (
            <Card key={listing._id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-medium">{listing.name}</h3>
                    <AvailabilityBadge availability={listing.availability} />
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1">
                    <Meta>
                      {CATEGORY_LABELS[listing.category]} ·{" "}
                      {CONDITION_LABELS[listing.condition]}
                    </Meta>
                    {listing.pendingRequestCount > 0 && (
                      <Link href="/incoming">
                        <Badge tone="warn">
                          {listing.pendingRequestCount} pending request
                          {listing.pendingRequestCount === 1 ? "" : "s"}
                        </Badge>
                      </Link>
                    )}
                  </div>
                  {listing.description && (
                    <p className="mt-3 text-sm text-ink/80">{listing.description}</p>
                  )}
                </div>
                <div className="flex shrink-0 gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => openEditor({ mode: "edit", listing })}
                  >
                    Edit
                  </Button>
                  <Button
                    variant="danger"
                    size="sm"
                    pending={remove.pending}
                    onClick={() => setRemoving(listing)}
                  >
                    Remove
                  </Button>
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing?.mode === "edit" ? "Edit listing" : "List a tool"}
      >
        {editing && (
          <ToolForm
            key={editing.mode === "edit" ? editing.listing._id : "new"}
            initial={
              editing.mode === "edit"
                ? {
                    name: editing.listing.name,
                    category: editing.listing.category,
                    condition: editing.listing.condition,
                    description: editing.listing.description,
                  }
                : undefined
            }
            submitLabel={editing.mode === "edit" ? "Save changes" : "List tool"}
            pending={create.pending || update.pending}
            error={editing.mode === "edit" ? update.error : create.error}
            onSubmit={handleSubmit}
            onCancel={() => setEditing(null)}
          />
        )}
      </Dialog>

      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => removing && handleRemove(removing)}
        title={`Remove “${removing?.name}”?`}
        confirmLabel="Remove listing"
      >
        {removing && removing.pendingRequestCount > 0
          ? `Neighbors will no longer see it, and ${removing.pendingRequestCount} pending request${
              removing.pendingRequestCount === 1 ? "" : "s"
            } will be declined.`
          : "Neighbors will no longer see it or be able to request it."}
      </ConfirmDialog>
    </>
  );
}
