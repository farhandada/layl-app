"use client";

import { useCallback } from "react";
import { useToast } from "@/components/toast-provider";
import { askWhyNot, loadNewBuild } from "@/lib/build-check";

/**
 * The word for a tap that opened nothing: an update where the server says it
 * is one (`askWhyNot`, lib/build-check.ts), otherwise what it always said.
 * `url` is the screen that was tapped, for Reload to open.
 */
export function useSayWhyNot(): (url?: string) => Promise<void> {
  const toast = useToast();
  return useCallback(async (url?: string) => {
    const why = await askWhyNot();
    if (why === "updating") toast("Layl is updating. Try again in a minute.", { failed: true });
    else if (why === "updated") toast("Layl was updated", { failed: true, action: { label: "Reload", run: () => void loadNewBuild(url) } });
    else toast("Couldn’t open. Try again.", { failed: true });
  }, [toast]);
}
