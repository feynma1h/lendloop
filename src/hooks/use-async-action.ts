"use client";

import { useCallback, useState } from "react";
import { useToast } from "@/components/ui/toast";
import { getErrorMessage } from "@/lib/errors";

/**
 * Run a mutation with a pending flag, a success toast, and an error toast.
 * Resolves to `true` on success so callers can close dialogs / reset forms.
 */
export function useAsyncAction<Args extends unknown[]>(
  action: (...args: Args) => Promise<unknown>,
  options: { success?: string } = {},
) {
  const [pending, setPending] = useState(false);
  const toast = useToast();
  const { success } = options;

  const run = useCallback(
    async (...args: Args): Promise<boolean> => {
      setPending(true);
      try {
        await action(...args);
        if (success) toast({ kind: "success", message: success });
        return true;
      } catch (error) {
        toast({ kind: "error", message: getErrorMessage(error) });
        return false;
      } finally {
        setPending(false);
      }
    },
    [action, success, toast],
  );

  return { run, pending };
}
