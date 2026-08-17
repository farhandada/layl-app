import { Lightbulb } from "lucide-react";
import { SuggestionForm } from "@/components/suggestion-sheet";

/**
 * The public counterpart to the "Suggest a feature" row on the home page.
 *
 * That row lives behind the password gate along with the rest of the
 * library, so nobody who isn't the admin could ever reach it — see
 * proxy.ts. This route is carved out as public precisely so someone the
 * link is shared with can leave a note without ever needing the library
 * itself, which the "single admin" app is not meant to open up.
 */
export const metadata = {
  title: "Suggest a feature — Recitations",
};

export default function SuggestPage() {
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
