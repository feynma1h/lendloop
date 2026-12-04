"use client";

import { useCallback, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/errors";

/**
 * Run a mutation with a pending flag, a success toast, and an error message.
 * Resolves to `true` on success so callers can close dialogs / reset forms.
 *
 * Errors are toasted by default. Pass `inlineError` when the action is
 * submitted from a modal dialog: the page behind a modal is inert and
 * dimmed, so a toast there is neither readable nor announced. The message
 * is returned as `error` instead, for the form to show next to its buttons.
 */
export function useAsyncAction<Args extends unknown[]>(
  action: (...args: Args) => Promise<unknown>,
  options: { success?: string; inlineError?: boolean } = {},
) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();
  const { success, inlineError = false } = options;

  const run = useCallback(
    async (...args: Args): Promise<boolean> => {
      setPending(true);
      setError(null);
      try {
        await action(...args);
        if (success) toast({ kind: "success", message: success });
        return true;
      } catch (caught) {
        const message = getErrorMessage(caught);
        if (inlineError) setError(message);
        else toast({ kind: "error", message });
        return false;
      } finally {
        setPending(false);
      }
    },
    [action, success, inlineError, toast],
  );

  const clearError = useCallback(() => setError(null), []);

  return { run, pending, error, clearError };
}
