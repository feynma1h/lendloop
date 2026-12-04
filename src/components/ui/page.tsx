import type { ReactNode } from "react";

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="font-display text-3xl font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-1.5 text-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="pegboard rounded-2xl px-6 py-14 text-center">
      {/* An empty hook: the outline a tool leaves on the board. */}
      <span
        aria-hidden="true"
        className="mx-auto mb-4 block size-10 rounded-full border-2 border-dashed border-muted/40"
      />
      <p className="font-display text-lg font-semibold">
        <span className="pegboard-label">{title}</span>
      </p>
      {children && (
        <div className="pegboard-label mx-auto mt-1 w-fit max-w-sm text-sm text-muted">
          {children}
        </div>
      )}
    </div>
  );
}

export function ListSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div role="status" className="space-y-3">
      <span className="sr-only">Loading…</span>
      {Array.from({ length: rows }, (_, index) => (
        <div
          key={index}
          aria-hidden="true"
          className="skeleton h-[5.5rem] rounded-2xl border border-line"
        />
      ))}
    </div>
  );
}

export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-line bg-surface p-5 shadow-card ${className}`}
    >
      {children}
    </div>
  );
}
