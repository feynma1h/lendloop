"use client";

import { useEffect } from "react";
import { Logo } from "@/components/logo";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/page";

/** Last-resort boundary for anything thrown outside the signed-in pages. */
export default function RootError({
  error,
  retry,
}: {
  error: unknown;
  retry: () => void;
}) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-4 py-16">
      <div className="mb-8">
        <Logo />
      </div>
      <EmptyState title="Something went wrong">
        <p className="mb-4">Please try again in a moment.</p>
        <Button variant="secondary" size="sm" onClick={retry}>
          Try again
        </Button>
      </EmptyState>
    </main>
  );
}
