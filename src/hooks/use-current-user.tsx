"use client";

import { useConvexAuth, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useAuth } from "@clerk/nextjs";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "@convex/_generated/api";

export type CurrentUser = NonNullable<FunctionReturnType<typeof api.users.me>>;

const CurrentUserContext = createContext<CurrentUser | null>(null);

/** The signed-in user. Only valid below <CurrentUserGate>. */
export function useCurrentUser(): CurrentUser {
  const user = useContext(CurrentUserContext);
  if (user === null) {
    throw new Error("useCurrentUser must be used inside <CurrentUserGate>.");
  }
  return user;
}

/**
 * Renders children only once Convex has an authenticated session AND the
 * user's row exists, so pages below never fire queries that would be
 * rejected. On first sign-in it asks Convex to create the row from the JWT.
 *
 * `fallback` receives a message when sign-in cannot complete — most often a
 * setup problem where Clerk has a session but Convex does not accept its
 * token — so that case is explained instead of spinning forever.
 */
export function CurrentUserGate({
  children,
  fallback,
}: {
  children: ReactNode;
  fallback: (problem: string | null) => ReactNode;
}) {
  const { isAuthenticated, isLoading } = useConvexAuth();
  const { isSignedIn } = useAuth();
  const storeUser = useMutation(api.users.store);
  const me = useQuery(api.users.me, isAuthenticated ? {} : "skip");
  const [storeFailed, setStoreFailed] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) return;
    storeUser().catch(() => setStoreFailed(true));
  }, [isAuthenticated, storeUser]);

  if (isAuthenticated && me) {
    return (
      <CurrentUserContext.Provider value={me}>{children}</CurrentUserContext.Provider>
    );
  }
  if (isSignedIn && !isLoading && !isAuthenticated) {
    return fallback(
      "You are signed in, but the data service did not accept your session. " +
        "If you are setting this project up, check that the Clerk “Convex” " +
        "integration is enabled and CLERK_JWT_ISSUER_DOMAIN is set in Convex.",
    );
  }
  if (storeFailed) {
    return fallback("Your profile could not be loaded. Please refresh the page.");
  }
  return fallback(null);
}
