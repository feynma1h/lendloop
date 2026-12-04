import { preloadQuery } from "convex/nextjs";
import { connection } from "next/server";
import { Suspense } from "react";
import { api } from "@convex/_generated/api";
import { Logo } from "@/components/logo";
import { AuthCta } from "./_components/auth-cta";
import { HeroPreview } from "./_components/hero-preview";
import { AvailableTools, AvailableToolsSkeleton } from "./_components/available-tools";

/**
 * The list is fetched on the server at request time and then kept live by
 * the client subscription. It sits behind <Suspense> so the rest of the page
 * is a static shell that paints immediately.
 */
async function AvailableToolsSection() {
  await connection();
  // The board is a nice-to-have here: if Convex is unreachable, the page and
  // the sign-in button must still work.
  const preloaded = await preloadQuery(api.tools.listPublic, {}).catch(
    (error: unknown) => {
      console.error("Could not load the public tool list:", error);
      return null;
    },
  );
  if (preloaded === null) {
    return (
      <p className="pegboard rounded-2xl px-6 py-12 text-center text-sm text-muted">
        <span className="pegboard-label">
          The board is taking a break. Please try again in a moment.
        </span>
      </p>
    );
  }
  return <AvailableTools preloaded={preloaded} />;
}

const STEPS = [
  ["List", "Add the tools you rarely use"],
  ["Request", "Ask to borrow for the dates you need"],
  ["Return", "Hand it back. Borrowers get a reminder when something is overdue"],
];

export default function HomePage() {
  return (
    <>
      <header className="mx-auto flex h-16 w-full max-w-6xl items-center justify-between px-4 sm:px-6">
        <Logo />
        <AuthCta size="sm" />
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6">
        <section className="grid items-center gap-x-16 gap-y-12 py-12 sm:py-20 lg:grid-cols-[1.05fr_1fr]">
          <div>
            <h1 className="font-display text-[2.75rem] leading-[1.02] font-semibold tracking-[-0.03em] text-balance sm:text-6xl lg:text-[4.25rem]">
              Borrow what you need. Lend what you don&apos;t.
            </h1>
            <p className="mt-6 max-w-lg text-lg text-pretty text-muted">
              LendLoop is the tool-lending board for your street. A drill is used for
              about 13&nbsp;minutes in its lifetime, so share the ones nearby instead of
              buying another.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-3">
              <AuthCta />
              <a
                href="#available-heading"
                className="text-sm font-medium text-ink underline decoration-line decoration-2 underline-offset-4 transition-colors hover:decoration-brand"
              >
                See what&apos;s available
              </a>
            </div>
          </div>
          <HeroPreview />
        </section>

        <section aria-labelledby="available-heading" className="pb-20">
          <div className="mb-5 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <h2
              id="available-heading"
              className="font-display text-2xl font-semibold tracking-tight"
            >
              Available right now
            </h2>
            <p className="text-sm text-muted">Sign in to see details and borrow</p>
          </div>
          <Suspense fallback={<AvailableToolsSkeleton />}>
            <AvailableToolsSection />
          </Suspense>
        </section>

        <section aria-labelledby="how-heading" className="border-t border-line py-16">
          <h2
            id="how-heading"
            className="font-display text-2xl font-semibold tracking-tight"
          >
            How a loan goes
          </h2>
          <ol className="mt-8 grid gap-x-10 gap-y-8 sm:grid-cols-3">
            {STEPS.map(([title, text], index) => (
              <li key={title} className="flex gap-4">
                <span className="flex size-9 shrink-0 items-center justify-center rounded-full border border-line bg-surface font-display font-semibold tabular-nums shadow-card">
                  {index + 1}
                </span>
                <div>
                  <h3 className="font-medium">{title}</h3>
                  <p className="mt-1 text-sm text-muted">{text}</p>
                </div>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className="border-t border-line py-6 text-center text-xs text-muted">
        LendLoop is a fictional company built for a take-home exercise.
      </footer>
    </>
  );
}
