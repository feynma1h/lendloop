import { Badge, TrustedBadge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { ToolGlyph, type GlyphName } from "@/components/tool-glyph";

const HOOKS: { glyph: GlyphName; name: string; out?: string }[] = [
  { glyph: "hammer", name: "Claw hammer" },
  { glyph: "ladder", name: "Extension ladder" },
  { glyph: "wrench", name: "Adjustable wrench" },
  { glyph: "shovel", name: "Garden spade" },
  { glyph: "drill", name: "Cordless drill", out: "With Daniel until Dec 8" },
  { glyph: "ruler", name: "Tape measure" },
];

/**
 * Illustration for the landing hero: a workshop pegboard. Tools that are in
 * hang on their hooks; the one on loan leaves its outline and a tag saying
 * who has it, and a request for the ladder waits for an answer. The cards and
 * buttons are the app's own styles.
 *
 * The content is sample data, so the whole block is hidden from assistive
 * technology and nothing in it is interactive.
 */
export function HeroPreview() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none relative mx-auto w-full max-w-md pb-24 select-none sm:pb-20 lg:max-w-none"
    >
      <div className="pegboard rounded-3xl p-5 shadow-[inset_0_1px_3px_var(--shadow-tint-strong)] sm:p-6">
        <ul className="grid grid-cols-3 gap-x-3 gap-y-6 pb-24 sm:pb-28">
          {HOOKS.map((hook) => (
            <li key={hook.name} className="flex flex-col items-center text-center">
              <span className="size-2 rounded-full bg-muted/60 shadow-[0_1px_0_var(--surface)]" />
              <ToolGlyph
                name={hook.glyph}
                size={60}
                strokeWidth={1.1}
                className={
                  hook.out
                    ? "mt-2 text-muted/70 [stroke-dasharray:1.6_1.8]"
                    : "mt-2 text-ink"
                }
              />
              <span className={`mt-2 text-xs ${hook.out ? "text-muted" : "font-medium"}`}>
                {hook.name}
              </span>
              {hook.out && (
                <span className="mt-1.5 -rotate-2 rounded-md bg-warn-soft px-2 py-1 text-[0.6875rem] leading-none font-medium whitespace-nowrap text-warn shadow-card tabular-nums">
                  {hook.out}
                </span>
              )}
            </li>
          ))}
        </ul>
      </div>

      <div className="absolute inset-x-4 bottom-0 rounded-2xl border border-line bg-surface p-5 shadow-float motion-safe:animate-rise sm:right-auto sm:-left-6 sm:w-[22rem]">
        <div className="flex flex-wrap items-center gap-2">
          <p className="font-medium">Extension ladder</p>
          <Badge tone="warn">Pending</Badge>
        </div>
        <p className="mt-1 flex flex-wrap items-center gap-x-2 text-sm text-muted tabular-nums">
          Dec 12 – Dec 14, requested by Priya
          <TrustedBadge />
        </p>
        <p className="mt-2 text-sm text-ink/80">
          “Clearing the gutters on Saturday, can collect after 10”
        </p>
        <div className="mt-4 flex justify-end gap-2">
          <span className={buttonClass("secondary", "sm")}>Decline</span>
          <span className={buttonClass("primary", "sm")}>Approve</span>
        </div>
      </div>
    </div>
  );
}
