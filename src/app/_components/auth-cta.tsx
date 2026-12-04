"use client";

import { SignInButton, useAuth } from "@clerk/nextjs";
import Link from "next/link";
import { buttonClass } from "@/components/ui/button";

const SIGN_IN_LABEL = "Sign in to lend or borrow";

/**
 * The landing page's call to action.
 *
 * - Signed in: a link into the app.
 * - Signed out: Clerk's sign-in modal, returning to the board afterwards.
 * - Before Clerk's script has loaded: a plain link to a protected page, which
 *   the proxy turns into a redirect to sign-in. Same label, so the button is
 *   there from the first paint and works without waiting for JavaScript.
 */
export function AuthCta({ size = "md" }: { size?: "sm" | "md" }) {
  const { isLoaded, isSignedIn } = useAuth();
  const className = buttonClass("primary", size);

  if (!isLoaded) {
    return (
      <Link href="/tools" prefetch={false} className={className}>
        {SIGN_IN_LABEL}
      </Link>
    );
  }
  if (isSignedIn) {
    return (
      <Link href="/tools" className={className}>
        Open the board
      </Link>
    );
  }
  return (
    <SignInButton mode="modal" forceRedirectUrl="/tools">
      <button type="button" className={className}>
        {SIGN_IN_LABEL}
      </button>
    </SignInButton>
  );
}
