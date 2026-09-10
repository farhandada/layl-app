import { notFound } from "next/navigation";
import { Lightbulb } from "lucide-react";
import { SuggestionForm } from "@/components/suggestion-sheet";
import { SUGGESTIONS_ENABLED } from "@/lib/suggestions";

/**
 * The public counterpart to the "Suggest a feature" row on the home page.
 *
 * That row lives behind the password gate along with the rest of the
 * library, so nobody who isn't the admin could ever reach it — see
 * proxy.ts. This route is carved out as public precisely so someone the
 * link is shared with can leave a note without ever needing the library
 * itself, which the "single admin" app is not meant to open up.
 *
 * While SUGGESTIONS_ENABLED is off the carve-out is closed, so an outstanding
 * shared link reaches the password gate rather than this file — which is the
 * cost of not leaving a public exception standing for a feature that is gone.
 * The 404 below is therefore only ever seen by the admin. It stays anyway:
 * it's what makes the flag the single switch, so turning the page back on
 * can't be done without turning the route that feeds it back on too.
 */
export const metadata = {
  title: "Suggest a feature — Layl",
};

export default function SuggestPage() {
  if (!SUGGESTIONS_ENABLED) notFound();

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center px-5 py-10">
      <div className="mb-6 flex items-center gap-2">
        <span className="flex size-10 items-center justify-center rounded-full bg-accent-soft text-accent">
          <Lightbulb size={18} />
        </span>
        <div>
          <h1 className="text-lg font-semibold">Suggest a feature</h1>
          <p className="text-sm text-muted">
            A feature you want, something that broke, a recitation worth
            adding.
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-border bg-surface-2/40">
        <SuggestionForm standalone />
      </div>
    </div>
  );
}
