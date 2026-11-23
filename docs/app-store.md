# Getting Layl into the App Store

Checked against Apple's own pages on 22 Nov 2026 (App Review Guidelines
"Last Updated: October 16, 2026", the account-deletion and App Privacy
pages, the Developer Program pages). Guideline numbers are Apple's.

## Where it stands

Layl cannot be submitted as it is: the App Store takes only an app binary,
and Layl is a website saved to the Home Screen. A plain wrapper (a web view
pointed at the site) is the textbook 4.2 rejection: an app needs "features,
content, and UI that elevate it beyond a repackaged website."

## Done (Nov 22 2026)

- **Privacy policy** at a public link, `/privacy` (5.1.1(i)), and inside the
  app at Settings → Privacy Policy. `components/privacy-policy.tsx`.
- **Support page** at a public link, `/support`, with a contact email (1.5;
  App Store Connect's Support URL "must lead to actual contact information").
  Linked from Settings → Help & support.
- **Account deletion** findable as Settings → Account → Delete account for
  every tester (5.1.1(v)), as well as Privacy → Delete my data. It deletes
  the account and every row under it at once, and the phone's downloads.
- **Sign in with Apple** is not needed (4.8): Layl uses only its own
  sign-in.
- **Content**: an accurate corpus and no user-to-user content; the age
  rating should come out 4+.

## Decisions only the owner can make

1. **$99 a year** for the Apple Developer Program. There is no free path to
   the App Store and no fee waiver for individuals. This conflicts with the
   standing $0 recurring-cost rule in CLAUDE.md, so it is the owner's call.
2. **Who it is for.** An invite-only app on the public store will be asked
   why listening needs an account (5.1.1(v)), and Apple's own advice for an
   app shown to friends is that "the App Store isn't the best way". The
   choices: a public listing with open sign-up or a no-login listening mode;
   unlisted distribution (link only, still reviewed, no betas); or TestFlight,
   which is what 2.2 prescribes for a test round ("Demos, betas, and trial
   versions of your app don't belong on the App Store").
3. **Rights to the audio** (5.2.1, 5.2.2). Streaming mp3quran.net's
   recordings, and saving them for offline play, needs their terms to allow
   it or their written permission. Recordings imported from YouTube, TikTok
   or Instagram have no rights behind them: leave them out of what the app
   serves, or get the reciter's or channel's permission.
4. **Seller identity.** On an individual account the store shows the owner's
   legal name as the seller, and App Review needs a contact phone number.

## Code work once those are decided

- **A native app shell** (Swift, or Capacitor around the site) with native
  background audio (AVAudioSession playback, lock-screen controls), which
  also settles the Instagram overlap properly; native downloads; native
  notifications. Web push does not work inside an app's web view, so the
  daily and Al-Kahf reminders need APNs or local notifications (4.5.4: never
  required to use the app).
- **No import in the app** (5.2.3 bars "the ability to save, convert, or
  download media from third-party sources"): the owner's yt-dlp import and
  upload stay on the website, not in the binary.
- **No placeholders** (2.1: "placeholder text … should be scrubbed"): the
  tester Add tab's "Coming soon" and the "Share · Coming soon" rows go, both
  kept for now at the owner's word.
- **No hidden features** (2.5.19): owner-only screens don't ship in the
  binary, or are described in the Review Notes.
- **A reviewer account** that never expires and can't be switched off.
- **App Privacy label** in App Store Connect, all "Linked to You", purpose
  App Functionality, Tracking No: Name, User ID, Product Interaction
  (listening, resume points, minutes, streak days), Other User Content
  (playlists, favorites, follows, picture), Customer Support (feedback),
  and possibly Device ID (the push token).
- **Metadata**: 1024px icon, screenshots, description, age rating
  questionnaire, export compliance (HTTPS only).
