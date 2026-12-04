import Link from "next/link";

export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="flex items-center gap-2 font-semibold tracking-tight">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
        <path
          d="M12 4a8 8 0 1 0 8 8"
          stroke="var(--color-brand)"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <path
          d="M15 3.5 20 5l-1.5 5"
          stroke="var(--color-brand)"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      LendLoop
    </Link>
  );
}
