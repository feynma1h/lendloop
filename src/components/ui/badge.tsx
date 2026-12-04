import type { ReactNode } from "react";

type Tone = "neutral" | "brand" | "warn" | "danger";

const tones: Record<Tone, { text: string; dot: string }> = {
  neutral: { text: "text-muted", dot: "bg-muted/50" },
  brand: { text: "text-brand-strong", dot: "bg-brand" },
  warn: { text: "text-warn", dot: "bg-warn" },
  danger: { text: "text-danger", dot: "bg-danger" },
};

/** A status: a small dot in the tone's colour, then the label as plain text. */
export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center gap-2 text-xs font-medium whitespace-nowrap tabular-nums ${tones[tone].text}`}
    >
      <span aria-hidden="true" className={`size-1.5 rounded-full ${tones[tone].dot}`} />
      {children}
    </span>
  );
}

/** Quiet descriptive text, such as a category or a role. */
export function Meta({ children }: { children: ReactNode }) {
  return <span className="text-xs whitespace-nowrap text-muted">{children}</span>;
}

export function TrustedBadge() {
  return (
    <span
      title="Marked as a Trusted Lender by a LendLoop admin"
      className="inline-flex items-center gap-1 text-xs whitespace-nowrap text-muted"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M3.85 8.62a4 4 0 0 1 4.78-4.77 4 4 0 0 1 6.74 0 4 4 0 0 1 4.78 4.78 4 4 0 0 1 0 6.74 4 4 0 0 1-4.77 4.78 4 4 0 0 1-6.75 0 4 4 0 0 1-4.78-4.77 4 4 0 0 1 0-6.76Z" />
        <path d="m9 12 2 2 4-4" />
      </svg>
      Trusted Lender
    </span>
  );
}
