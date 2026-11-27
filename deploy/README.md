# Deploying to a free Google Compute Engine instance

Everything here runs on free tiers. The only thing already being paid for is the
residential proxy, which is what gets YouTube past its bot check.

| piece | service | free allowance | headroom |
| --- | --- | --- | --- |
| App + worker | GCE `e2-micro` | 1 VM, 30GB disk, no end date | 1GB RAM, tight |
| Audio storage + delivery | Cloudflare R2 | 10GB, **free egress** | quota capped at 8GB |
| Database | Neon | 0.5GB, no card required | using ~10MB |
| TLS certificate | Let's Encrypt via Caddy | free | — |
| Hostname | DuckDNS | free | — |
| App on the phone | SideStore + free Apple ID | 3 apps, 7-day cert | — |

**Why R2 serves the audio directly.** GCE's Always Free tier includes only
**1GB of egress per month**. A 30-minute recitation is roughly 28MB, so
proxying audio through the app would run out after about 36 plays. R2 charges
nothing for egress ever, so `R2_PUBLIC_BASE_URL` is what keeps this free — set
it, and audio never touches the VM.

---

## 1. Neon database (do this first — nothing else works without it)

1. Sign up at **neon.com**. No credit card.
2. Create a project. Region: pick the US one nearest whichever GCE region you
   choose in step 2 — every query crosses this link.
3. Copy the **pooled** connection string. It looks like
   `postgresql://user:pass@ep-xxx-pooler.region.aws.neon.tech/neondb?sslmode=require`.
4. Keep it for step 5.

Neon scales to zero after 5 minutes idle, so the first query after a quiet spell
takes an extra moment. That is normal and costs nothing.

## 2. The VM

In the Google Cloud console, **Compute Engine → Create instance**:

- **Region**: `us-central1`, `us-east1`, or `us-west1`. **No other region is
  free.** Picking one outside this list is the single most expensive mistake
  available here.
- **Machine type**: `e2-micro` (under "E2", shared-core). Not `e2-small`.
- **Boot disk**: Debian 12, **30GB**, type **Standard persistent disk**.
  Balanced and SSD are *not* in the free tier.
- **Firewall**: tick both **Allow HTTP traffic** and **Allow HTTPS traffic**.
- Under **Networking → Network interfaces**, set the external IP to
  **Reserve a static external IP**. Without this the address changes on every
  restart and your hostname stops resolving. A static IP is free while it is
  attached to a running instance, and billed only if you leave it unattached.

Then set a spend alarm before anything else: **Billing → Budgets & alerts →
Create budget**, amount **$1**, alert at 100%. This is your smoke detector.

### What it costs, and what stops it costing more

The free tier needs a billing account, and the 90-day trial's account closes
when the trial does — on Nov 21 2026 that stopped the VM and took the site
down. The account is a paid one since that day. What the VM really costs was
read off October's bill, a full month of it: $5.96 of usage, $4.65 of that the
free tier's, and the remaining **$1.31 all disk snapshots** (a daily schedule
Google's create-instance form attaches by default). The machine, the disk and
the static IP were free. The schedule is detached now.

Google has no hard spending cap, so there are two of our own, and both were
tested by tripping them:

- **`deploy/egress-cap.sh`, on the VM, with no lag.** Outgoing traffic is the
  one cost that can grow without anyone choosing it (~$0.12/GB past the free
  1GB; October 2026 sent 0.3GB to the internet with one person using it). The
  VM drops every container's traffic past 10GB in a month (at most about $2),
  holds outgoing speed to 20mbit, and limits new connections per address. The
  monthly figure is held twice: counted each minute into a state file, and
  handed to the kernel as an iptables quota that cuts off mid-transfer with
  nothing having to run. `sudo egress-cap status` on the VM reads it;
  `egress-cap install` sets up cron, a systemd timer and a Docker hook — the
  last because Docker drops the rule's hook whenever it starts, which a reboot
  test showed as a minute with no limit attached.
- **`deploy/billing-shutoff/`, on Google's side, as the backstop.** A $3 budget
  publishes the month's cost to Pub/Sub and a function disconnects billing from
  the project when the cost is over it — $3 and not $5 because Google's figures
  lag by hours. Tripping it stops the VM; `gcloud billing projects link
  quran-app-506120 --billing-account=<id>` puts it back. Redeploy with:
  ```bash
  gcloud functions deploy billing-shutoff --gen2 --region=us-central1 --runtime=python312 --source=deploy/billing-shutoff --entry-point=stop_billing --trigger-http --no-allow-unauthenticated --service-account=billing-shutoff@quran-app-506120.iam.gserviceaccount.com --set-env-vars=TARGET_PROJECT=quran-app-506120 --max-instances=1 --memory=256Mi
  ```
  Its service account needs `roles/billing.projectManager` **and**
  `roles/browser` on the project: without the second it cannot read the
  billing state and fails with a 403, which only the real over-budget test
  showed.

Two smaller locks, both on the project: the CPU quota is lowered from 32 to 2
(a stolen login can't start anything bigger than this VM while the shutoff's
figures catch up; raise it under IAM → Quotas before resizing), and VM
Manager is off (`enable-osconfig=FALSE`), since it was a $2.23 list-price line
riding on a free allowance nothing here uses.

**Google's agents on the VM are switched off** (Nov 27 2026), because the
egress cap counts every byte the VM sends and the Ops Agent alone sent
~400MB a day of the machine's own metrics to Google: measured per process,
`otelopscol` 563KB in two minutes with no one using the site. Since the VM
restarted on Nov 21 that was nearly all of the month's 3.1GB, and it would
have tripped the 10GB cap around the 20th of every month with no users at
all. It cost nothing (Google doesn't bill traffic to its own APIs, and
October's bill was the snapshots alone) and nothing here reads its graphs;
it also held ~90MB of the 1GB with the VM Manager agent beside it, which
was still running although VM Manager was off. After: three quiet minutes
sent 110KB, nearly all of it Caddy. Both were ticked by default when the VM
was created. They are disabled, not uninstalled; to bring them back:
```bash
sudo systemctl enable --now google-cloud-ops-agent google-osconfig-agent
```
To see what is sending before blaming users, `sudo ss -tnip` gives
`bytes_sent` per process, and `docker stats` gives each container's.

**The VM's address is on Standard network tier** (`quran-app-ip-std`,
35.208.38.188, since Nov 21 2026). Premium, the default, gives 1GB of
internet traffic a month free; Standard gives 200GB, and with testers the
first was going to be passed. A tier can't be changed on an address, so the
move was a new static IP: reserve it with `--network-tier STANDARD`, swap the
VM's access config onto it, re-point every DuckDNS name by hand at duckdns.org
(nothing on the VM holds that token; the account signs in with Google), then
delete the old address — a reserved address nothing uses is billed about a
cent an hour. Downtime was the couple of minutes between the swap and the
names following. `LIMIT_GB` in the egress cap is still the Premium figure of
10 on purpose: raise it only once a bill has shown Standard-tier traffic at
$0.00.

The site answers on three names, all in `APP_DOMAIN` on the VM:
`layl-app.duckdns.org` (the one to hand out), `laylapp.duckdns.org` and
`quran-farhan.duckdns.org` (kept so home-screen apps installed from them go
on working). A new name needs R2's CORS rule too, for direct uploads and for
reading audio bytes from the page (downloads, Discover's cuts of uploaded
recitations): `pnpm r2:cors --apply` with every origin. The R2 keys in
`.env.production` and `.env.worker` are refused for that ("Access Denied") —
they are object keys, not bucket-admin ones — so it is done from the
Cloudflare dashboard, R2 → bucket → Settings → CORS policy. All three
names are listed there as of Nov 21 2026, for PUT and GET.

A copy of the VM's `.env.production` is kept on the laptop as
`.env.production.vm-backup` (git-ignored): it was the one thing on the VM that
existed nowhere else.

## 3. Hostname

Caddy needs a real hostname — Let's Encrypt will not issue a certificate for a
bare IP address, and iOS will not trust a self-signed one.

1. Go to **duckdns.org**, sign in with Google/GitHub.
2. Create a subdomain, e.g. `your-name-recitations`.
3. Set its IP to the static external IP from step 2.
4. Your app will live at `https://your-name-recitations.duckdns.org`.

## 4. Cloudflare R2

1. In the Cloudflare dashboard: **R2 → Create bucket**.
2. **R2 → Manage API tokens → Create token**, permission **Object Read & Write**,
   scoped to that bucket. Save the access key ID and secret — the secret is shown
   once.
3. Make the bucket public: **bucket → Settings → Public access**.
   - **Free option**: enable the `r2.dev` subdomain. You get
     `https://pub-<hash>.r2.dev`. Cloudflare rate-limits `r2.dev` and says it
     isn't for production — for one listener it is fine, but if playback ever
     stutters this is the first thing to suspect.
   - **~$10/year option**: connect a custom domain. Not rate-limited.
4. Whichever you choose, that URL is `R2_PUBLIC_BASE_URL`.

## 5. Set up the box

SSH in from the console's **SSH** button, then:

```bash
sudo apt-get update && sudo apt-get install -y docker.io docker-compose-plugin git
sudo usermod -aG docker $USER && exec sg docker newgrp
```

**Add swap.** 1GB of RAM against whisper's measured 494MB peak leaves very
little, and without swap the kernel kills the app rather than paging:

```bash
sudo fallocate -l 2G /swapfile && sudo chmod 600 /swapfile && sudo mkswap /swapfile && sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab
```

Clone the repo:

```bash
git clone https://github.com/farhandada/quran-app.git && cd quran-app
```

Create `.env.production` in the repo root. Copy the annotated `.env.example`
for the full reasoning behind each; these are the values that matter here:

```bash
DATABASE_URL="<the pooled Neon string from step 1>"
ADMIN_PASSWORD="<your password>"
SESSION_SECRET="<run: node -e \"console.log(require('crypto').randomBytes(32).toString('hex'))\">"
RECITER_DELETE_PASSWORD="<another password>"
TESTERS_CODE="<the code Settings → Testers asks for>"
# Testers sign in with invite links made in Settings → Testers; no password here.
# Optional: starts the import worker the moment something is queued. See .env.example.
GITHUB_DISPATCH_TOKEN="<fine-grained token, this repo, Actions read+write>"

STORAGE_DRIVER="r2"
R2_ACCOUNT_ID="<from the R2 dashboard>"
R2_ACCESS_KEY_ID="<step 4>"
R2_SECRET_ACCESS_KEY="<step 4>"
R2_BUCKET_NAME="<your bucket>"
R2_PUBLIC_BASE_URL="<step 4 — this is what keeps egress free>"
STORAGE_QUOTA_BYTES="8589934592"

# Queue the work instead of running it inline. On a 0.25 vCPU baseline the
# pipeline takes minutes, and an inline run holds the phone's connection open
# for all of it.
PIPELINE_MODE="queue"

# The proxy you already pay for.
YTDLP_PROXY="http://user:pass@host:port"
YTDLP_PROXY_SITES="youtube"
YTDLP_PLAYER_CLIENT="web_embedded"
YOUTUBE_API_KEY="<optional, free — see .env.example>"

# Several names, comma-separated, are all served (Caddy gets a certificate
# for each). Used to move to laylapp.duckdns.org without breaking phones that
# still have the old address on their home screen.
APP_DOMAIN="laylapp.duckdns.org, quran-farhan.duckdns.org"
```

Then build and start. The first build compiles whisper.cpp and converts the
Qur'an model, which on a burst vCPU takes a while — **expect 30–60 minutes**,
and don't assume it has hung:

```bash
docker compose -f deploy/docker-compose.yml --env-file .env.production up -d --build
```

## 6. Move your data across

The database is about 10MB, so this is quick. From your Mac:

```bash
/opt/homebrew/opt/postgresql@16/bin/pg_dump "$(grep '^DATABASE_URL' .env | sed 's/^DATABASE_URL=//; s/^"//; s/"$//' | sed 's/?.*$//')" --no-owner --no-acl -Fc -f library.dump
```

```bash
/opt/homebrew/opt/postgresql@16/bin/pg_restore --no-owner --no-acl -d "<your Neon connection string>" library.dump
```

If you'd rather start clean instead, **export the measurements first** — 944 of
your tracks carry a measured loudness, and re-deriving those means decoding
every recording again, which is the slowest thing this VM does:

```bash
pnpm measurements:export --out measurements.json
```

Then after re-seeding on the new database, `pnpm measurements:apply --in measurements.json`.

Your 3 uploaded tracks and 10 reciter photos are the only genuinely manual part
of a fresh start — everything else re-seeds from mp3quran for free.

## 7. Check it worked

```bash
curl -sS -o /dev/null -w '%{http_code}\n' https://your-name-recitations.duckdns.org/login
```

Then, signed in on your phone, open `/api/admin/proxy-check`. It probes YouTube
with and without the proxy and returns one of five verdicts. **`PROXY FIXES IT`
is the one you want.** If it says `NOT CONFIGURED`, `YTDLP_PROXY` didn't reach
the container — check `.env.production` and restart.

Watch memory during the first upload, since this is the tightest part of the
whole setup:

```bash
docker stats --no-stream
```

```bash
free -h
```

Some swap use is expected and fine. The app being restarted by the kernel is
not — if that happens, the honest answer is that 1GB wasn't enough, and the fix
is a bigger instance rather than a smaller model.

## 8. Backups

Neon's free plan keeps a 6-hour history window and one manual snapshot, which is
thin for an archive. Run this from your Mac on a schedule, so the backup never
sits on the same disk as the thing it protects:

```bash
/opt/homebrew/opt/postgresql@16/bin/pg_dump "<Neon connection string>" --no-owner --no-acl -Fc -f ~/backups/quran-$(date +%F).dump
```

A backup you have never restored is not a backup. Restore one into a scratch
database once, and confirm the track count matches.

## 9. The app on your phone

Two options, and only the second costs money.

**Free — SideStore.** A free Apple ID signs apps with a 7-day certificate.
SideStore renews it on-device over a local VPN, so after first-time setup no
computer is involved. Limits: 3 sideloaded apps at once, and no push
notifications. If a renewal fails while you're away from network, the app won't
open until it succeeds.

**$99/year — Apple Developer Program.** Certificates last a year, App Store
distribution, push notifications, no weekly renewal.

Either way the app itself is the existing React UI wrapped with Capacitor —
that work isn't done yet. Until it is, the PWA already works: open the site in
Safari, **Share → Add to Home Screen**. It runs full-screen with no browser
chrome, the manifest and service worker are already in place, and lock-screen
controls work. What it cannot do is offline downloads — iOS won't let a service
worker cache the ranged responses audio seeking depends on. That is the one
real reason to build the native wrapper.
