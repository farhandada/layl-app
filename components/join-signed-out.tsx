import CopyInvite from "@/components/copy-invite";
import { SkyBackdrop, Stars } from "@/components/first-open-sky";
import InAppGate from "@/components/in-app-gate";
import NameBoxes from "@/components/name-boxes";

const QUIET = "flex min-h-12 items-center justify-center rounded-full bg-white/[0.07] text-[14px] font-semibold text-text";

/**
 * A circle's link or a friend's, seen signed out (app/c/[code],
 * app/f/[code]): first name and last initial make an account, with a way in
 * for someone already on Layl. On the open link's sky and boxes rather than
 * sign-in's scene: under the ayah and the moon the boxes and button would
 * start below Safari's bar.
 */
export default function JoinSignedOut(props: {
  /** The button under the name boxes, and the line saying what joining shows. */
  button: string;
  note: string;
  heading: string;
  who: string | null;
  full: string | null;
  action: string | null;
  error: boolean;
  signIn: string;
  link: string | null;
  inSafari: string | null;
}) {
  return (
    <main className="relative flex min-h-dvh flex-col overflow-hidden bg-bg">
      <SkyBackdrop />
      <Stars className="absolute inset-x-0 top-0 h-[55%] w-full" />
      <div className="relative mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-7 pt-[calc(env(safe-area-inset-top)+2rem)] pb-[calc(2rem+env(safe-area-inset-bottom))] text-center">
        <p className="text-[15px] font-bold tracking-[0.25em] text-accent">LAYL</p>
        {props.who && <p className="mt-6 text-[12px] font-bold tracking-[0.16em] text-muted uppercase">You&apos;re invited</p>}
        <h1 className="mt-2 text-[40px] leading-[1.05] font-black tracking-[-0.04em] break-words">{props.heading}</h1>
        {props.who && <p className="mt-2 text-[15px] text-[#c0c9d3]">{props.who}</p>}
        {props.full && <p className="mt-5 text-[15px] font-semibold text-red-400">{props.full}</p>}
        {props.action && (
          <div className="mt-6">
            <NameBoxes action={props.action} error={props.error} button={props.button} />
            <p className="mt-3 text-[13px] text-muted">{props.note}</p>
          </div>
        )}
        {props.link ? (
          <div className="mt-6">
            <p className="mb-2 text-[13px] font-semibold text-muted">Already on Layl?</p>
            <div className="grid grid-cols-2 gap-2.5">
              <a href={props.signIn} className={QUIET}>
                Sign in
              </a>
              <CopyInvite link={props.link} className={QUIET} />
            </div>
          </div>
        ) : (
          <a href={props.signIn} className="mt-6 flex h-12 items-center justify-center text-sm font-semibold text-muted">
            Have a code? Sign in
          </a>
        )}
      </div>
      {props.inSafari && <InAppGate safariHref={props.inSafari} />}
    </main>
  );
}
