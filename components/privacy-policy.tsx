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
 * ListenDay, ReciterListenDay, TrackListenMonth, TrackState, ClipTaste, ClipThemeTaste,
 * PushSubscription,
 * Feedback, LinkRequest, CircleMember, CircleJuz, JuzHeard; a Circle's own row holds its name and who made
 * it), plus RightsRequest, which has no account but keeps a sender's email
 * ("Is this yours?", app/claim); "Storage on your phone" is the session and tz cookies plus
 * lib/downloads.ts and localStorage; "Services" is where the app, database,
 * audio and pushes actually go; "How long" is DELETE in
 * app/api/account/delete plus the 14 encrypted backups in
 * .github/workflows/backup-db.yml; "no access logs" is deploy/Caddyfile;
 * "daily totals for everyone together" is UsageCount (lib/usage-events.ts),
 * and what an error said is PageError (lib/page-error.ts). A
 * new per-person table, tracker or service means a line here first.
 */
export const POLICY_UPDATED = "1 January 2027";
export const POLICY_CONTACT = "farhanmdada@gmail.com";

const SUMMARY = [
  "What we keep: what you listen to, your lists and your settings.",
  "What we never ask for: your phone number, location or contacts, or your email unless you tell us a recitation is yours.",
  "You can delete your account, and everything in it, from the app at any time.",
]

const SERVICES: [string, string][] = [
  ["Google Cloud", "Runs Layl’s server"],
  ["Neon", "Stores the database"],
  ["Cloudflare", "Stores and delivers audio and images; keeps encrypted backups"],
  ["mp3quran.net", "Streams many recitations straight to your phone"],
  ["archive.org", "Streams some full recitations straight to your phone"],
  ["Apple", "Delivers notifications, if you turn them on"],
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
    // Set like a published legal page, not an app screen: type and rules,
    // no badges, ticks or cards. The first version had all three (a shield
    // in a green tile, a boxed summary with green ticks, a small-caps label)
    // and the owner said it looked like AI made it.
    <article className="text-[15.5px] leading-[1.7] text-text/80">
      <h1 className="text-[32px] leading-tight font-semibold tracking-[-0.02em] text-text">Privacy Policy</h1>
      <p className="mt-2 text-sm text-muted">Effective {POLICY_UPDATED}</p>

      <p className="mt-7 text-[17px] leading-relaxed text-text">
        Layl is for listening to the Quran. It keeps only what it needs to do that for you, and nothing about you
        is sold, shared for advertising, or tracked.
      </p>
      <ul className="mt-4 list-disc space-y-1.5 pl-5 marker:text-muted">
        {SUMMARY.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>

      <Section n={1}>
        <p>
          Layl is a Quran recitation app made and run by an independent developer (“we”, “us”). This policy
          explains what Layl stores about you, why, and what you can do about it. It covers the Layl app and the
          website it runs on.
        </p>
      </Section>

      <Section n={2}>
        <Item title="Your account.">
          The name your invite was made with, or the first name and initial you type when you join, the picture you
          choose (an emblem or an Arabic letter and a colour), and your sign-in code.
        </Item>
        <Item title="Your listening.">
          What you play and where you left off, how many times you played each recitation in each month (for On repeat), how many minutes you listen each day, and, for each reciter in Discover, how
          long you stay on their passages, how often you swipe past them and when that was last counted, so it
          can offer more of the reciters you listen to. Discover also counts, for you alone, how often you hear through, skip or like
          passages on each of ten broad subjects of the Qur’an, so it can offer more of what you stay on; no
          subject is ever removed from what you are offered.
        </Item>
        <Item title="Your lists.">Favorites, playlists and the reciters you follow.</Item>
        <Item title="Circles.">
          The circles you make or join, and their names. In Ramadan, if you take a juz in a circle: which
          one, when you took it, whether it is done and when, and, until it is done or Ramadan is over, which of its
          ayat you have heard in Layl.
        </Item>
        <Item title="Friends.">
          Who you became friends with through a friend link, your own friend link if you asked for one, whether
          your profile is switched on, and when you were first told what friends see.
        </Item>
        <Item title="Your settings.">
          Your daily goal, which notifications you switched on and your reminder time, your phone’s time
          zone, and the time zone or city your streak’s day goes by, so a reminder set for 9 PM arrives at 9 PM there.
        </Item>
        <Item title="Notifications.">
          If you turn notifications on, the delivery address your phone’s push service gives us. It identifies the
          app on your phone, not you. A Circles notification tells you when others in your circle have listened today and you
          have not; it shows what the circle’s board already shows its members.
        </Item>
        <Item title="Feedback.">
          Anything you choose to send us from the app, with where the developer says it stands and any reply, which
          you see under Your feedback, and a notification when it is done if you have them on.
        </Item>
        <Item title="Links you send.">
          The address of any video you send from Add and the reciter you name for it, kept with your account so we
          can add the recitation and tell you when it is in, with a notification if you have them on. Our own
          computer opens the link as you send it, checks that it is Qur’an recitation and which passage it is,
          and adds it when every check passes; otherwise it waits for the developer.
        </Item>
        <Item title="Files you send.">
          A recording you choose to send from Add, with its file name and the reciter you name, kept with
          your account for the same purpose and checked the same way. It is stored on Cloudflare until it is
          added or the developer decides not to, and is deleted if it is not added. A recording that is added becomes part of the library
          everyone hears, without your name on it.
        </Item>
        <Item title="A recitation that is yours.">
          If you recited a recitation on Layl, or it was posted on your channel, you can ask us to change its
          credit or take it down, from Credits in the app or from a page anyone can open. We keep what you send:
          the link, whether you are the reciter or the channel, what you asked for, your channel or account so we
          can check it is yours, and your email so we can reply. It is not tied to a Layl account, and we keep it
          as the record of what was asked and what we did.
        </Item>
      </Section>

      <Section n={3}>
        <p>
          Your email address, phone number, password, location, contacts, photos, camera, microphone, health data or
          payment details. The exceptions are a file you pick yourself to send from Add, and the email you give
          if you tell us a recitation is yours. No advertising identifiers, and no third-party analytics, tracking or advertising code of
          any kind.
        </p>
      </Section>

      <Section n={4}>
        <p className="mb-2.5">
          Only to run Layl for you: to keep your place, count your streak, send the notifications you asked for, suggest
          passages you may like, read your feedback, and add the recitations you send links to.
        </p>
        <p className="mb-2.5">
          We do not sell your information, rent it, use it for advertising, or share it with anyone for their own
          purposes.
        </p>
        <p>
          The developer can see each account’s name, the feedback it sent and the links it sent from Add, and not when it last opened Layl, which is not recorded.
          The app shows the developer nothing about anyone’s listening: not what you played, not how long, and
          not who listened most. The developer may look at totals for everyone together, such as how many hours
          have been listened to on Layl, but never anything about one person, and never a total over so few
          people that it could point to someone. The one exception is streaks: the developer may see how long
          each current streak is, as a list of numbers with no name or account attached. How often each recitation is played is counted
          as a total with no account attached, to decide what Layl puts first; it is not shown as a figure. What
          you stay on or swipe past in Discover, reciters and subjects alike, shapes only your own Discover and
          is never totalled across people at all.
        </p>
        <p className="mt-2.5">
          To see what to improve, Layl counts how often each screen and button is used, how far people get
          through setting up, and when something fails or loads slowly. These are daily totals for everyone
          together, with no account attached, so they cannot show anything about you. They never include what
          you play, when you listen, or anything you type. When something fails, Layl also keeps the error’s own
          text and the kind of screen it happened on, with web addresses, codes and quoted words taken out
          and no account attached, for 30 days.
        </p>
        <p className="mt-2.5">
          If you join a circle, its other members see your name, your picture, how many minutes you have
          listened today and this week (Sunday to Saturday, as a total), how many minutes you listened each day
          since you joined it, and a tick once you have met your own goal for the day (not how long that goal
          is). So that everyone in a circle shares one day wherever they are, a circle’s day is counted on US
          Central time, and Layl keeps your minutes a second time under that day. The board shows nothing else:
          not what you listened to, not when in the day, no minutes from before you joined. If you take a juz to
          finish the Qur’an together, everyone in the circle sees that you have it and whether it is done, and,
          once all 30 are, the day the last one was. They do not see how far through it you are, or whether you
          listened or ticked it yourself. If you leave, a juz you have not finished opens up again, and a finished
          one stays done without your name. The people in your
          circles are also your friends, and what a friend sees is in the next paragraph.
          Only someone with a circle’s invite link can
          join it, including someone new to Layl. Anyone who opens that link sees the circle’s name and the names
          of those in it, not their minutes. Leaving takes you off its board at once. Whoever started a circle can
          remove someone from it.
        </p>
        <p className="mt-2.5">
          Your friends are the people in your circles and anyone you joined through a friend link, yours or
          theirs. A friend can open your profile: your name and picture, your current streak and your best
          one, the reciters you listened to most this month in order, and the three recitations you played
          most this month and last in order. Not how many minutes or plays, not your goal, not which days or when. Nobody
          sees it until you have been shown this, and Settings has a switch, Show my profile, that turns it off;
          with it off a friend sees your name and picture only. Anyone who opens a friend link sees the name
          of whose it is. Removing a friend who came by link ends it for both of you, and leaving a circle ends
          it with the people in it.
        </p>
      </Section>

      <Section n={5}>
        <p className="mb-4">These companies process data only to provide their service to us:</p>
        <dl className="text-[15px]">
          {SERVICES.map(([who, what]) => (
            <div key={who} className="flex gap-4 border-t border-border/60 py-2.5 first:border-t-0 first:pt-0">
              <dt className="w-28 shrink-0 font-medium text-text">{who}</dt>
              <dd>{what}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4">
          When your phone loads audio from Cloudflare, mp3quran.net or archive.org, those services see your device’s network
          (IP) address, as any website you visit does. Each is covered by its own privacy policy.
        </p>
        <p className="mt-2.5">
          Credits links each recitation to where it was first posted, such as YouTube or Instagram. Opening one
          takes you to that site, under its own privacy policy.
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
          Settings → Privacy → Delete my data removes your account and everything in it at once. A juz
          you finished with a circle stays marked done there, with nothing saying it was you.
        </Item>
        <Item title="Turn things off.">
          Each kind of notification can be switched off in Settings → Notifications, or all of them in your phone’s
          notification settings. The ones that answer a link or feedback you sent have no switch of their own.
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
        <p>Questions, requests or anything else about your data:</p>
        <a
          href={`mailto:${POLICY_CONTACT}`}
          className="inline-flex min-h-11 items-center font-medium text-text underline decoration-muted underline-offset-4"
        >
          {POLICY_CONTACT}
        </a>
      </Section>

      <p className="mt-12 text-xs text-muted">© 2026 Layl</p>
    </article>
  );
}

function Section({ n, children }: { n: number; children: React.ReactNode }) {
  return (
    <section id={`s${n}`} className="mt-9 border-t border-border/60 pt-6">
      <h2 className="mb-3 flex gap-3 text-[17px] font-semibold text-text">
        <span className="w-5 shrink-0 text-muted tabular-nums">{n}</span>
        {SECTIONS[n - 1]}
      </h2>
      <div className="pl-8">{children}</div>
    </section>
  );
}

function Item({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mb-4 last:mb-0">
      <p className="font-medium text-text">{title.replace(/\.$/, "")}</p>
      <p>{children}</p>
    </div>
  );
}
