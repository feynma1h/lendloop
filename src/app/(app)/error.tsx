"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/page";
import { getErrorMessage } from "@/lib/errors";

/** Shown when a page (usually a Convex query) throws while rendering. */
export default function AppError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    // In production this is where an error tracker (e.g. Sentry) would hook in.
    console.error(error);
  }, [error]);

  return (
    <EmptyState title="This page couldn't be loaded">
      <p className="mb-4">{getErrorMessage(error)}</p>
      <Button variant="secondary" size="sm" onClick={retry}>
        Try again
      </Button>
    </EmptyState>
  );
}
