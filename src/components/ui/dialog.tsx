"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

type Content = { title: string; children: ReactNode };

/**
 * Modal built on the native <dialog> element, which gives us the inert page,
 * focus containment, Escape-to-close, the backdrop and focus return for free.
 * `closedby="any"` adds click-outside-to-close; the entry and exit
 * transitions live in globals.css.
 *
 * Children are unmounted once the dialog has finished closing, so a form
 * inside it starts fresh the next time it opens.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  // Callers usually clear their state as they close, which would empty the
  // dialog while it fades out. Keep the last open content until it is gone.
  const [last, setLast] = useState<Content | null>(null);
  if (open && (last?.title !== title || last?.children !== children)) {
    setLast({ title, children });
  }
  const content = open ? { title, children } : last;

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      dialog.showModal();
      dialog.querySelector<HTMLElement>("[data-autofocus]")?.focus();
    }
    if (!open && dialog.open) dialog.close();
  }, [open]);

  // Click-outside for browsers without `closedby`. Compares pointer
  // positions rather than event targets, and needs both the press and the
  // release outside so a text selection that ends on the backdrop is safe.
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog || "closedBy" in HTMLDialogElement.prototype) return;
    const outside = (event: PointerEvent) => {
      const box = dialog.getBoundingClientRect();
      return (
        event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom
      );
    };
    let pressedOutside = false;
    const down = (event: PointerEvent) => {
      pressedOutside = outside(event);
    };
    const up = (event: PointerEvent) => {
      if (pressedOutside && outside(event)) dialog.close();
    };
    dialog.addEventListener("pointerdown", down);
    dialog.addEventListener("pointerup", up);
    return () => {
      dialog.removeEventListener("pointerdown", down);
      dialog.removeEventListener("pointerup", up);
    };
  }, []);

  const handleClose = () => {
    onClose();
    const dialog = ref.current;
    if (!dialog) return;
    // Drop the content once the exit transition (if any) has finished.
    void Promise.allSettled(
      dialog.getAnimations().map((animation) => animation.finished),
    ).then(() => {
      if (!dialog.open) setLast(null);
    });
  };

  return (
    <dialog
      ref={ref}
      onClose={handleClose}
      aria-labelledby={titleId}
      className="m-auto max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-line bg-surface p-0 text-ink shadow-float"
      // Not in React's DOM types yet.
      {...({ closedby: "any" } as object)}
    >
      {content && (
        <div className="p-6">
          <div className="mb-5 flex items-start justify-between gap-4">
            <h1
              id={titleId}
              className="font-display text-xl font-semibold tracking-tight"
            >
              {content.title}
            </h1>
            <button
              type="button"
              onClick={() => ref.current?.close()}
              aria-label="Close"
              className="-m-1 rounded-lg p-1 text-muted transition-colors hover:bg-line/50 hover:text-ink"
            >
              <svg
                width="18"
                height="18"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M18 6 6 18M6 6l12 12" />
              </svg>
            </button>
          </div>
          {content.children}
        </div>
      )}
    </dialog>
  );
}

/**
 * Confirmation for a destructive action. Focus starts on Cancel, so a stray
 * Enter keeps things as they are.
 */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  confirmLabel,
  children,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  confirmLabel: string;
  children?: ReactNode;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={title}>
      {children && <div className="text-sm text-muted">{children}</div>}
      <div className="mt-6 flex justify-end gap-2">
        <Button variant="ghost" data-autofocus onClick={onClose}>
          Cancel
        </Button>
        <Button variant="danger" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </Dialog>
  );
}
