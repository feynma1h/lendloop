"use client";

import { UserButton } from "@clerk/nextjs";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ViewTransition, type ReactNode } from "react";
import { Logo } from "@/components/logo";
import { Meta, TrustedBadge } from "@/components/ui/badge";
import { EmptyState, ListSkeleton } from "@/components/ui/page";
import { CurrentUserGate, useCurrentUser } from "@/hooks/use-current-user";

const NAV = [
  { href: "/tools", label: "Browse" },
  { href: "/listings", label: "My listings" },
  { href: "/requests", label: "My requests" },
  { href: "/incoming", label: "Incoming" },
] as const;

function Nav() {
  const pathname = usePathname();
  const user = useCurrentUser();
  // Hiding the link is cosmetic; admin functions check the role in Convex.
  const items =
    user.role === "admin" ? [...NAV, { href: "/admin", label: "Admin" }] : NAV;

  return (
    <nav aria-label="Main" className="flex gap-1 overflow-x-auto">
      {items.map((item) => {
        const active = pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={active ? "page" : undefined}
            className={`relative flex h-11 items-center px-3 text-sm whitespace-nowrap transition-colors ${
              active ? "font-medium text-ink" : "text-muted hover:text-ink"
            }`}
          >
            {item.label}
            {active && (
              // One named boundary shared by every tab, so on navigation the
              // marker slides from the old tab to the new one.
              <ViewTransition name="nav-marker" share="nav-marker">
                <span
                  aria-hidden="true"
                  className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-brand"
                />
              </ViewTransition>
            )}
          </Link>
        );
      })}
    </nav>
  );
}

function UserSummary() {
  const user = useCurrentUser();
  return (
    <div className="hidden items-center gap-4 text-sm text-muted sm:flex">
      {user.role === "admin" && <Meta>Admin</Meta>}
      {user.isTrustedLender && <TrustedBadge />}
      <span className="text-ink">{user.name}</span>
    </div>
  );
}

/**
 * Notifications are emailed to the address in the Clerk session token. If
 * the token carries none, say so rather than silently sending nothing.
 */
function MissingEmailNotice() {
  const user = useCurrentUser();
  if (user.hasEmail) return null;
  return (
    <p
      role="status"
      className="mb-6 rounded-xl border border-warn/30 bg-warn-soft px-4 py-3 text-sm text-warn"
    >
      We don&apos;t have a verified email address for you, so you won&apos;t receive
      request notifications or reminders. Everything else works as normal.
    </p>
  );
}

function Frame({
  nav,
  summary,
  children,
}: {
  nav: ReactNode;
  summary: ReactNode;
  children: ReactNode;
}) {
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-lg focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:shadow-float"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-40 border-b border-line bg-surface/85 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-4">
          <Logo href="/tools" />
          <div className="flex items-center gap-3">
            {summary}
            <UserButton />
          </div>
        </div>
        <div className="mx-auto max-w-5xl px-1">{nav}</div>
      </header>
      <main id="main" className="mx-auto w-full max-w-5xl flex-1 px-4 py-10">
        <ViewTransition default="page-fade">{children}</ViewTransition>
      </main>
    </>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <CurrentUserGate
      fallback={(problem) => (
        <Frame nav={<div className="h-11" />} summary={null}>
          {problem ? (
            <EmptyState title="We couldn't finish signing you in">{problem}</EmptyState>
          ) : (
            <ListSkeleton />
          )}
        </Frame>
      )}
    >
      <Frame nav={<Nav />} summary={<UserSummary />}>
        <MissingEmailNotice />
        {children}
      </Frame>
    </CurrentUserGate>
  );
}
