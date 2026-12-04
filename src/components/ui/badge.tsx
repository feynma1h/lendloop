import type { ReactNode } from "react";

type Tone = "neutral" | "brand" | "warn" | "danger";

const tones: Record<Tone, string> = {
  neutral: "bg-line/60 text-muted",
  brand: "bg-brand-soft text-brand-strong",
  warn: "bg-warn-soft text-warn",
  danger: "bg-danger-soft text-danger",
};

export function Badge({
  tone = "neutral",
  children,
}: {
  tone?: Tone;
  children: ReactNode;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${tones[tone]}`}
    >
      {children}
    </span>
  );
}

export function TrustedBadge() {
  return (
    <span title="Marked as a Trusted Lender by a LendLoop admin">
      <Badge tone="brand">✓ Trusted Lender</Badge>
    </span>
  );
}
