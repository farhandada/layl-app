import { Check, Shield } from "lucide-react";

/**
 * Layl's privacy policy, written the way the App Store wants one read: who,
 * what is collected and why, who else handles it, how long, how to delete it,
 * children, and a contact (the owner's ask, Nov 22 2026: "super duper
 * official … in compliance … what if one day we want to put it on the App
 * Store"). Drawn at /privacy for anyone, since Apple asks for a link that
 * opens without signing in, and inside the app at Settings → Privacy.
 *
 * Every line is checked against the code, not written from memory, and has
 * to stay that way: "What we collect" is every table carrying an account in
 * prisma/schema.prisma (Account, Favorite, Playlist, ReciterFollow,
 * ListenDay, ReciterListenDay, TrackState, ClipTaste, PushSubscription,
 * Feedback); "Storage on your phone" is the session and tz cookies plus
 * lib/downloads.ts and localStorage; "Services" is where the app, database,
 * audio and pushes actually go; "How long" is DELETE in
 * app/api/account/delete plus the 14 encrypted backups in
 * .github/workflows/backup-db.yml; "no access logs" is deploy/Caddyfile. A
 * new per-person table, tracker or service means a line here first.
 */
export const POLICY_UPDATED = "22 November 2026";
export const POLICY_CONTACT = "farhanmdada@gmail.com";

const SUMMARY = [
  "Layl keeps only what it needs to work: your listening, your lists and your settings.",
  "No ads, no tracking, no analytics. Nothing is sold or shared for marketing.",
  "We never ask for your email, phone number, location or contacts.",
  "You can delete your account and everything in it from the app, at any time.",
];

const SERVICES: [string, string][] = [
  ["Google Cloud", "Runs Layl’s server"],
  ["Neon", "Stores the database"],
  ["Cloudflare", "Stores and delivers audio and images; keeps encrypted backups"],
  ["mp3quran.net", "Streams many recitations straight to your phone"],
  ["Apple", "Delivers reminders, if you turn them on"],
];

const SECTIONS = [
  "Who we are",
  "What we collect",
  "What we don’t collect",
  "How we use it",
  "Services that help run Layl",
  "Storage on your phone",
  "How long we keep it",
  "Your choices and rights",
  "Children",
  "Security",
  "Changes to this policy",
  "Contact",
];

export default function PrivacyPolicy() {
  return (
    <article className="text-[15px] leading-relaxed text-text/85">
      <div className="mt-2 flex items-center gap-2.5">
        <span className="flex size-[34px] items-center justify-center rounded-[9px] border border-accent/30 bg-accent-soft/40 text-accent">
          <Shield size={18} />
        </span>
        <span className="text-[13px] font-semibold tracking-[0.12em] text-muted uppercase">Layl</span>
      </div>
      <h1 className="mt-3.5 text-[34px] leading-tight font-bold tracking-tight text-text">Privacy Policy</h1>
      <p className="mt-1 text-sm text-muted">
        Effective {POLICY_UPDATED}
      </p>

      <section className="mt-6 rounded-2xl border border-border/70 bg-surface px-4.5 pt-4 pb-2">
        <h2 className="mb-2.5 text-base font-bold text-text">The short version</h2>
        <ul>
          {SUMMARY.map((line) => (
            <li key={line} className="mb-2.5 flex gap-2.5">
              <Check size={16} strokeWidth={3} className="mt-1 shrink-0 text-accent" />
              <span>{line}</span>
            </li>
          ))}
        </ul>
      </section>


      <hr className="mt-6 border-border/70" />

      <Section n={1}>
        <p>
          Layl is a Quran recitation app made and run by an independent developer (“we”, “us”). This policy
          explains what Layl stores about you, why, and what you can do about it. It covers the Layl app and the
          website it runs on.
        </p>
      </Section>

      <Section n={2}>
        <Item title="Your account.">
          The name your invite was made with, the picture you choose (an emblem or an Arabic letter and a colour),
          and your sign-in code.
        </Item>
        <Item title="Your listening.">
          What you play and where you left off, how many minutes you listen each day, and which reciters you listen
          to or skip in Discover.
        </Item>
        <Item title="Your lists.">Favorites, playlists and the reciters you follow.</Item>
        <Item title="Your settings.">
          Your daily goal, your reminder time, and your phone’s time zone, so a reminder set for 9 PM arrives at 9
          PM where you are.
        </Item>
        <Item title="Reminders.">
          If you turn reminders on, the delivery address your phone’s push service gives us. It identifies the app
          on your phone, not you.
        </Item>
        <Item title="Feedback.">Anything you choose to send us from the app.</Item>
      </Section>

      <Section n={3}>
        <p>
          Your email address, phone number, password, location, contacts, photos, camera, microphone, health data or
          payment details. No advertising identifiers, and no third-party analytics, tracking or advertising code of
          any kind.
        </p>
      </Section>

      <Section n={4}>
        <p className="mb-2.5">
          Only to run Layl for you: to keep your place, count your streak, send the reminders you asked for, suggest
          passages you may like, and read your feedback.
        </p>
        <p className="mb-2.5">
          We do not sell your information, rent it, use it for advertising, or share it with anyone for their own
          purposes.
        </p>
        <p>
          The developer can see each account’s name, when it last opened Layl, how many days and minutes it
          listened, and the feedback it sent, to understand how Layl is used and to fix problems. How often each
          recitation is played is also counted, as a total with no account attached.
        </p>
      </Section>

      <Section n={5}>
        <p className="mb-3">These companies process data only to provide their service to us:</p>
        <table className="w-full overflow-hidden rounded-xl text-left text-sm leading-snug [border-collapse:separate] [border-spacing:0] outline outline-1 outline-border/70">
          <thead className="bg-surface text-xs font-semibold tracking-[0.06em] text-muted uppercase">
            <tr>
              <th scope="col" className="px-3 py-2.5 font-semibold">Service</th>
              <th scope="col" className="px-3 py-2.5 font-semibold">What it does</th>
            </tr>
          </thead>
          <tbody>
            {SERVICES.map(([who, what]) => (
              <tr key={who}>
                <th scope="row" className="border-t border-border/70 px-3 py-2.5 align-top font-semibold text-text">
                  {who}
                </th>
                <td className="border-t border-border/70 px-3 py-2.5">{what}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-3">
          When your phone loads audio from Cloudflare or mp3quran.net, those services see your device’s network
          (IP) address, as any website you visit does. Each is covered by its own privacy policy.
        </p>
      </Section>

      <Section n={6}>
        <p>
          Layl uses two cookies, both its own: one keeps you signed in, the other tells the app your time zone.
          Downloads, saved pages and small preferences (such as text size) are stored on your phone only and never
          sent to us. There are no advertising or third-party cookies.
        </p>
      </Section>

      <Section n={7}>
        <p className="mb-2.5">
          For as long as your account exists. When you delete it, your data is removed from the database straight
          away, and from our encrypted backups within 14 days, as they roll over.
        </p>
        <p>
          Our server keeps no access logs. To stop people guessing sign-in codes, attempts are counted in memory
          for ten minutes and never written down.
        </p>
      </Section>

      <Section n={8}>
        <Item title="See it.">
          Everything we keep about you is shown in the app: your history, lists, streak and settings.
        </Item>
        <Item title="Delete it.">
          Settings → Privacy → Delete my data removes your account and everything in it at once.
        </Item>
        <Item title="Turn things off.">
          Reminders can be switched off in Settings, or in your phone’s notification settings.
        </Item>
        <Item title="Ask us.">
          For a copy of your data, a correction, or any other request, write to the address below. We answer within
          30 days. These rights apply wherever you live, including under the GDPR and California law.
        </Item>
      </Section>

      <Section n={9}>
        <p>
          Layl is not directed at children under 13, and we do not knowingly collect information from them. If you
          believe a child has an account, contact us and we will delete it.
        </p>
      </Section>

      <Section n={10}>
        <p>
          Everything between your phone and Layl is encrypted in transit (HTTPS). Backups are encrypted, and only
          the developer can reach the database.
        </p>
      </Section>

      <Section n={11}>
        <p>If this policy changes, we will update the date at the top and tell you in the app before the change takes effect.</p>
      </Section>

      <Section n={12}>
        <div className="rounded-2xl border border-border/70 bg-surface px-4 py-3.5">
          <p className="font-semibold text-text">Layl</p>
          <a
            href={`mailto:${POLICY_CONTACT}`}
            className="-my-2.5 inline-flex min-h-11 items-center text-accent underline underline-offset-2"
          >
            {POLICY_CONTACT}
          </a>
        </div>
      </Section>
    </article>
  );
}

function Section({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <section id={`s${n}`} className="scroll-mt-16">
      <h2 className="mt-7 mb-2 text-[19px] font-bold text-text">
        {n}. {SECTIONS[n - 1]}
      </h2>
      {children}
    </section>
  );
}

function Item({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <p className="mb-2.5 last:mb-0">
      <strong className="font-semibold text-text">{title}</strong> {children}
    </p>
  );
}
