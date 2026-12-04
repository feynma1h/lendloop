import { Badge, TrustedBadge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";

/**
 * Illustration for the landing hero: one loan at three points of its life,
 * drawn with the app's own card, status and button styles. The content is
 * sample data, so the whole block is hidden from assistive technology and
 * nothing in it is interactive.
 */
export function HeroPreview() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none mx-auto w-full max-w-md select-none"
    >
      <div className="mx-6 rounded-t-2xl border border-b-0 border-line bg-surface/70 px-5 pt-4 pb-7">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium text-ink/70">Extension ladder</p>
          <Badge>Returned</Badge>
        </div>
        <p className="mt-1 text-sm text-muted tabular-nums">
          Nov 14 – Nov 16 · borrowed by Tomás
        </p>
      </div>

      <div className="relative -mt-3 rounded-2xl border border-line bg-surface p-5 shadow-float">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium">Cordless drill</p>
          <Badge tone="warn">Pending</Badge>
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted tabular-nums">
          Dec 6 – Dec 8 · requested by Daniel
          <TrustedBadge />
        </p>
        <p className="mt-2 text-sm text-ink/80">
          “Putting up shelves on Saturday, can collect after 10”
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <span className={buttonClass("secondary", "sm")}>Decline</span>
          <span className={buttonClass("primary", "sm")}>Approve</span>
        </div>
      </div>

      <div className="mx-6 -mt-3 rounded-b-2xl border border-t-0 border-line bg-surface/70 px-5 pt-7 pb-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium text-ink/70">Stand mixer</p>
          <Badge tone="danger">Overdue</Badge>
        </div>
        <p className="mt-1 flex items-center gap-2 text-xs text-muted">
          <span className="size-1.5 rounded-full bg-brand" />
          Overdue reminder sent yesterday
        </p>
      </div>
    </div>
  );
}
