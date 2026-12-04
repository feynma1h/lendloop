import type { ReactNode } from "react";
import type { ToolCategory } from "@convex/lib/constants";

/**
 * Line drawings of tools on a 24-unit grid. They are the hooks of the
 * pegboard on the landing page and the category marks on tool cards, so one
 * drawing style runs through the whole product.
 */
const GLYPHS = {
  hammer: (
    <>
      <path d="m15 12-8.373 8.373a1 1 0 1 1-3-3L12 9" />
      <path d="m18 15 4-4" />
      <path d="m21.5 11.5-1.914-1.914A2 2 0 0 1 19 8.172V7l-2.26-2.26a6 6 0 0 0-4.202-1.756L9 2.96l.92.82A6.18 6.18 0 0 1 12 8.4V10l2 2h1.172a2 2 0 0 1 1.414.586L18.5 14.5" />
    </>
  ),
  wrench: (
    <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />
  ),
  drill: (
    <>
      <path d="M3 6.5a1.5 1.5 0 0 1 1.5-1.5H14v7H4.5A1.5 1.5 0 0 1 3 10.5z" />
      <path d="M14 6.5h3v4h-3" />
      <path d="M17 8.5h5" />
      <path d="M6.5 12 5.5 17.5h5L10 12" />
      <path d="M4.5 17.5h7V21h-7z" />
    </>
  ),
  ladder: (
    <>
      <path d="M8 3v18M16 3v18" />
      <path d="M8 7h8M8 11h8M8 15h8M8 19h8" />
    </>
  ),
  shovel: (
    <>
      <path d="M2 22v-5l5-5 5 5-5 5z" />
      <path d="M9.5 14.5 16 8" />
      <path d="m17 2 5 5-.5.5a3.53 3.53 0 0 1-5 0 3.53 3.53 0 0 1 0-5L17 2" />
    </>
  ),
  ruler: (
    <>
      <path d="M21.3 15.3a2.4 2.4 0 0 1 0 3.4l-2.6 2.6a2.4 2.4 0 0 1-3.4 0L2.7 8.7a2.41 2.41 0 0 1 0-3.4l2.6-2.6a2.41 2.41 0 0 1 3.4 0Z" />
      <path d="m14.5 12.5 2-2M11.5 9.5l2-2M8.5 6.5l2-2M17.5 15.5l2-2" />
    </>
  ),
  utensils: (
    <>
      <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
      <path d="M7 2v20" />
      <path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
    </>
  ),
  tent: (
    <>
      <path d="M3.5 21 14 3M20.5 21 10 3" />
      <path d="M15.5 21 12 15l-3.5 6" />
      <path d="M2 21h20" />
    </>
  ),
  bucket: (
    <>
      <path d="M5 9h14l-1.5 12h-11z" />
      <path d="M5 9a7 6 0 0 1 14 0" />
    </>
  ),
  box: (
    <>
      <path d="m21 8-9-5-9 5v8l9 5 9-5z" />
      <path d="m3 8 9 5 9-5M12 13v8" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type GlyphName = keyof typeof GLYPHS;

const CATEGORY_GLYPH: Record<ToolCategory, GlyphName> = {
  power_tools: "drill",
  hand_tools: "hammer",
  garden: "shovel",
  kitchen: "utensils",
  camping: "tent",
  cleaning: "bucket",
  other: "box",
};

/** Always decorative: the name or category is written next to it. */
export function ToolGlyph({
  name,
  size = 20,
  strokeWidth = 1.5,
  className,
}: {
  name: GlyphName;
  size?: number;
  strokeWidth?: number;
  className?: string;
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {GLYPHS[name]}
    </svg>
  );
}

/** A category's glyph on a tinted tile, for the start of a card or row. */
export function CategoryMark({ category }: { category: ToolCategory }) {
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-brand-soft text-brand-strong">
      <ToolGlyph name={CATEGORY_GLYPH[category]} size={18} />
    </span>
  );
}
