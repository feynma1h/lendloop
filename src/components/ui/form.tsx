"use client";

import {
  createContext,
  useContext,
  useId,
  useState,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from "react";

const control =
  "field-control w-full rounded-[10px] border border-line bg-surface px-3 py-2 text-sm text-ink shadow-card placeholder:text-muted/70 transition-colors hover:border-muted/40 focus:border-brand";

type FieldContextValue = {
  id: string;
  describedBy: string | undefined;
  invalid: boolean;
  setError: (message: string | null) => void;
};

const FieldContext = createContext<FieldContextValue | null>(null);

/**
 * A label, an optional hint, a control and its validation message.
 *
 * The hint and the message are tied to the control with `aria-describedby`
 * rather than sitting inside the label, so they are read after the field's
 * name instead of becoming part of it.
 *
 * Pass `validates` for fields the user can get wrong: it reserves the line
 * the message appears on, so the buttons below don't move as it comes and
 * goes (a button that moves between mousedown and mouseup loses the click).
 */
export function Field({
  label,
  hint,
  validates = false,
  children,
}: {
  label: string;
  hint?: string;
  validates?: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const [error, setError] = useState<string | null>(null);

  // The message is only referenced while it is shown.
  const describedBy =
    [hint && hintId, error && errorId].filter(Boolean).join(" ") || undefined;

  return (
    <div>
      <div className="mb-1 flex items-baseline justify-between gap-4 text-sm font-medium">
        <label htmlFor={id}>{label}</label>
        {hint && (
          <span id={hintId} className="text-xs font-normal text-muted tabular-nums">
            {hint}
          </span>
        )}
      </div>
      <FieldContext.Provider
        value={{ id, describedBy, invalid: error !== null, setError }}
      >
        {children}
      </FieldContext.Provider>
      {(validates || error) && (
        <p
          id={errorId}
          className="mt-1 flex min-h-4 items-start gap-1 text-xs text-danger"
        >
          {error && (
            <>
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                role="img"
                aria-label="Error"
                className="mt-px shrink-0"
              >
                <circle cx="12" cy="12" r="9" />
                <path d="M12 8v5M12 16.5v.01" />
              </svg>
              {error}
            </>
          )}
        </p>
      )}
    </div>
  );
}

type Validatable = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/**
 * Wires a control to its <Field>: the label's `for`, the description, and
 * `aria-invalid` kept in step with the CSS `:user-invalid` state. The text
 * shown is the browser's own validation message, which is already localised
 * and says what to fix.
 */
function useFieldControl() {
  const field = useContext(FieldContext);
  const sync = (element: Validatable) =>
    field?.setError(element.matches(":user-invalid") ? element.validationMessage : null);
  return {
    id: field?.id,
    "aria-describedby": field?.describedBy,
    "aria-invalid": field?.invalid ?? false,
    // Show the message once the user leaves the field, clear it as they fix it.
    onBlur: (event: { currentTarget: Validatable }) => sync(event.currentTarget),
    onInput: (event: { currentTarget: Validatable }) => {
      if (field?.invalid) sync(event.currentTarget);
    },
    // A failed submit flags every invalid field, touched or not.
    onInvalid: (event: { currentTarget: Validatable }) =>
      field?.setError(event.currentTarget.validationMessage),
  };
}

export function Input(props: InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} {...useFieldControl()} className={`${control} h-10`} />;
}

export function Textarea(props: TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      rows={3}
      {...props}
      {...useFieldControl()}
      // Grows with its content between three and ten lines; browsers without
      // `field-sizing` keep the three rows and the resize handle.
      className={`${control} field-sizing-content max-h-[calc(10lh+1rem+2px)] min-h-[calc(3lh+1rem+2px)] resize-y`}
    />
  );
}

export function Select(props: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select {...props} {...useFieldControl()} className={`${control} h-10`} />;
}
