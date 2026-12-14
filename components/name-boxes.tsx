import { GLASS } from "@/components/first-open-sky";
import JoinSubmit from "@/components/join-submit";

const BOX =
  "h-14 w-full rounded-2xl border-[1.5px] border-white/12 bg-white/[0.07] text-center text-xl font-semibold text-text outline-none placeholder:text-[#5d6a78] focus:border-accent";

/**
 * First name and last initial (the owner's pick, Dec 9 2026), on an open
 * invite link and on a circle's. A plain form, so it works before any script
 * has loaded. No word "name" on a box: iOS offers Contact AutoFill for it
 * (CLAUDE.md).
 */
export default function NameBoxes({ action, error, button }: { action: string; error: boolean; button: string }) {
  return (
    <form method="post" action={action} className={`${GLASS} p-4`}>
      <div className="flex gap-2.5">
        <label className="min-w-0 flex-1 text-left">
          <span className="mb-2 block pl-1 text-[13px] font-semibold text-muted">First</span>
          <input
            name="f"
            required
            maxLength={24}
            autoComplete="off"
            autoCapitalize="words"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            className={BOX}
          />
        </label>
        <label className="w-[84px] shrink-0 text-left">
          <span className="mb-2 block pl-1 text-[13px] font-semibold text-muted">Initial</span>
          <input
            name="l"
            required
            maxLength={1}
            autoComplete="off"
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="go"
            className={BOX}
          />
        </label>
      </div>
      {error && <p className="mt-3 text-[14px] font-medium text-red-400">Letters only</p>}
      <JoinSubmit className="mt-4 h-14 w-full rounded-full bg-accent text-lg font-bold text-black transition active:scale-[0.98]">
        {button}
      </JoinSubmit>
    </form>
  );
}
