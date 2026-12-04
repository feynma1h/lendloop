import { preloadQuery } from "convex/nextjs";
import { connection } from "next/server";
import { Suspense } from "react";
import { api } from "@convex/_generated/api";
import { Logo } from "@/components/logo";
import { AuthCta } from "./_components/auth-cta";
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
      <p className="rounded-2xl border border-dashed border-line px-6 py-10 text-center text-sm text-muted">
        The board is taking a break. Please try again in a moment.
      </p>
    );
  }
  return <AvailableTools preloaded={preloaded} />;
}

const STEPS = [
  ["List", "Add the tools you rarely use — it takes a minute."],
  ["Request", "Ask to borrow for the dates you need."],
  ["Return", "Hand it back; we remind borrowers when something is overdue."],
];

export default function HomePage() {
  return (
    <>
      <header className="mx-auto flex h-16 w-full max-w-5xl items-center justify-between px-4">
        <Logo />
        <AuthCta size="sm" />
      </header>

      <main className="mx-auto w-full max-w-5xl flex-1 px-4">
        <section className="py-16 text-center sm:py-24">
          <p className="mb-4 text-sm font-medium text-brand">
            The neighborhood tool-lending board
          </p>
          <h1 className="mx-auto max-w-2xl text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
            Borrow what you need. Lend what you don&apos;t.
          </h1>
          <p className="mx-auto mt-4 max-w-xl text-muted">
            A drill is used for about thirteen minutes in its lifetime. Share the ones on
            your street instead of buying another.
          </p>
          <div className="mt-8 flex justify-center">
            <AuthCta />
          </div>
        </section>

        <section aria-labelledby="available-heading" className="pb-16">
          <div className="mb-4 flex items-baseline justify-between">
            <h2 id="available-heading" className="text-lg font-semibold">
              Available right now
            </h2>
            <p className="text-sm text-muted">Sign in to see details and borrow</p>
          </div>
          <Suspense fallback={<AvailableToolsSkeleton />}>
            <AvailableToolsSection />
          </Suspense>
        </section>

        <section className="grid gap-4 border-t border-line py-12 sm:grid-cols-3">
          {STEPS.map(([title, text], index) => (
            <div key={title}>
              <p className="text-sm font-medium text-brand">0{index + 1}</p>
              <h3 className="mt-1 font-semibold">{title}</h3>
              <p className="mt-1 text-sm text-muted">{text}</p>
            </div>
          ))}
        </section>
      </main>

      <footer className="border-t border-line py-6 text-center text-xs text-muted">
        LendLoop is a fictional company built for a take-home exercise.
      </footer>
    </>
  );
}
