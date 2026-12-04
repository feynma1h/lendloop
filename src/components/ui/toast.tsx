"use client";

import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from "react";

type Toast = { kind: "success" | "error"; message: string };
type ActiveToast = Toast & { id: number };

const ToastContext = createContext<(toast: Toast) => void>(() => {});

export const useToast = () => useContext(ToastContext);

const SUCCESS_MS = 4000;
const toastId = (id: number) => `toast-${id}`;

/**
 * Confirmations disappear on their own; errors stay until dismissed, since
 * they are the ones worth reading twice.
 *
 * The container is a single, always-present live region, so each toast is
 * announced as it is added. Errors raised while a modal dialog is open are
 * shown inside that dialog instead (see `useAsyncAction`), because the rest
 * of the page, this region included, is inert behind it.
 */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ActiveToast[]>([]);
  const nextId = useRef(1);
  const region = useRef<HTMLDivElement>(null);

  const remove = useCallback((id: number) => {
    setToasts((current) => current.filter((item) => item.id !== id));
  }, []);

  const push = useCallback(
    (toast: Toast) => {
      const id = nextId.current++;
      setToasts((current) => [...current, { ...toast, id }]);
      if (toast.kind === "error") return;
      // Don't pull a toast out from under the pointer or keyboard focus.
      const expire = () => {
        const element = document.getElementById(toastId(id));
        if (element?.matches(":hover, :focus-within")) setTimeout(expire, 1000);
        else remove(id);
      };
      setTimeout(expire, SUCCESS_MS);
    },
    [remove],
  );

  const dismiss = (id: number) => {
    // Keep keyboard focus in the stack if there is another toast to move to.
    const others = region.current?.querySelectorAll<HTMLButtonElement>(
      `[data-toast]:not(#${toastId(id)}) button`,
    );
    others?.[0]?.focus();
    remove(id);
  };

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div
        ref={region}
        role="region"
        aria-label="Notifications"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-50 flex flex-col items-center gap-2 px-4"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            id={toastId(toast.id)}
            data-toast
            className={`toast pointer-events-auto flex max-w-md items-start gap-3 rounded-lg py-2 pr-2 pl-4 text-sm shadow-float ${
              toast.kind === "error" ? "bg-danger text-on-danger" : "bg-ink text-canvas"
            }`}
          >
            <p className="py-1">{toast.message}</p>
            <button
              type="button"
              onClick={() => dismiss(toast.id)}
              aria-label="Dismiss notification"
              className="rounded-md p-1 opacity-70 transition-opacity hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-current"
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
        ))}
      </div>
    </ToastContext.Provider>
  );
}
