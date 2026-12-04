import type { ButtonHTMLAttributes } from "react";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

const base =
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-[10px] font-medium whitespace-nowrap transition-[color,background-color,border-color,box-shadow,scale] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100";

const variants: Record<Variant, string> = {
  primary: "bg-brand text-on-brand shadow-raised hover:bg-brand-strong",
  secondary:
    "border border-line bg-surface text-ink shadow-card hover:border-muted/40 hover:bg-canvas",
  ghost: "text-muted hover:bg-line/50 hover:text-ink",
  danger:
    "border border-danger/30 bg-surface text-danger shadow-card hover:bg-danger-soft",
};

const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-sm",
  md: "h-10 px-4 text-sm",
};

/** A toggle in a row of filters or sections; pair it with `aria-pressed`. */
export function chipClass(active: boolean) {
  return `h-8 rounded-full border px-3.5 text-sm whitespace-nowrap transition-colors ${
    active
      ? "border-ink bg-ink font-medium text-canvas"
      : "border-line bg-surface text-muted hover:border-muted/40 hover:text-ink"
  }`;
}

export function buttonClass(variant: Variant = "primary", size: Size = "md") {
  return `${base} ${variants[variant]} ${sizes[size]}`;
}

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  pending?: boolean;
};

export function Button({
  variant = "primary",
  size = "md",
  pending = false,
  disabled,
  className = "",
  type = "button",
  children,
  ...props
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || pending}
      aria-busy={pending || undefined}
      className={`${buttonClass(variant, size)} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}
