"use client";

import { Component, lazy, Suspense, useState, type ComponentType, type LazyExoticComponent, type ReactNode } from "react";
import { useToast } from "@/components/toast-provider";
import { countPageError } from "@/lib/usage-client";

type Closes = { onClose: (changed: boolean) => void };
type Load<P> = () => Promise<{ default: ComponentType<P> }>;

/** Whether an error is a part's file that didn't come, not a fault in the part. */
export function isMissingFile(error: unknown): boolean {
  return error instanceof Error && error.name === "ChunkLoadError";
}

/**
 * A sheet whose code is fetched only when it is wanted, and which closes
 * with a word when that code can't be had.
 *
 * Dec 21 2026: with its file refused, a tap on the mini player replaced the
 * whole app with Next's "This page couldn't load" and stopped the
 * recitation; a row of a recitation's ⋮ took its screen the same way. The
 * file goes missing whenever the signal drops, and after a deploy, whose
 * image no longer holds the old build's files while phones still run it.
 * React has nowhere to put that failure but the nearest boundary, and the
 * player is drawn in the layout, above error.tsx, so there was none.
 *
 * `lazy` keeps a failure for good, so a boundary alone would close the sheet
 * on every later tap as well: the next opening gets a new `lazy`, which asks
 * for the file again (the bundler forgets a file that failed).
 *
 * Anything but a missing file is thrown on, to be seen and counted as it was.
 */
export function latePart<P extends Closes>(load: Load<P>) {
  let current = lazy(load);

  function LatePart(props: P) {
    const toast = useToast();
    // The one this opening began with: swapping it under an open sheet would
    // build the sheet again from nothing.
    const [Part] = useState<LazyExoticComponent<ComponentType<P>>>(() => current);
    return (
      <MissingFile
        onMissing={() => {
          current = lazy(load);
          toast("Couldn’t open. Try again.", { failed: true });
          props.onClose(false);
        }}
      >
        <Suspense fallback={null}>
          <Part {...props} />
        </Suspense>
      </MissingFile>
    );
  }

  /** Fetches the code ahead of the tap. A failure is nothing yet: the tap asks again. */
  LatePart.warm = () => {
    load().catch(() => {});
  };
  return LatePart;
}

class MissingFile extends Component<{ onMissing: () => void; children: ReactNode }, { error: unknown }> {
  state: { error: unknown } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  componentDidCatch(error: unknown) {
    if (!isMissingFile(error)) return;
    // Caught here, so `window` never hears of it.
    countPageError(error);
    this.props.onMissing();
  }

  render() {
    if (this.state.error === null) return this.props.children;
    if (isMissingFile(this.state.error)) return null;
    throw this.state.error;
  }
}
