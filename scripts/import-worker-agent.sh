#!/bin/bash
#
# What the launchd agent runs every 30 seconds. See README's "The import
# queue" section for the install command.
#
# A wrapper rather than pointing launchd straight at pnpm, because launchd
# starts jobs with a nearly empty PATH — no Homebrew — and this worker shells
# out to yt-dlp, ffmpeg and whisper-cli. Run directly by launchd it would fail
# on every wake-up with "yt-dlp is not installed", which is exactly the sort of
# failure that looks like YouTube blocking you.

set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$REPO" || exit 1

# Every binary this needs, by absolute location, because launchd starts jobs
# with a nearly empty PATH. They are not all in one place:
#   /opt/homebrew/bin      yt-dlp, ffmpeg, ffprobe, whisper-cli
#   /usr/local/bin         node
#   ~/Library/pnpm         pnpm  (its own installer, not Homebrew)
#
# Do not "simplify" this to Homebrew alone — pnpm isn't there, and the failure
# it produces (`pnpm: command not found`, exit 127) only shows up under launchd.
# Running this script from a terminal cannot catch it: an interactive shell
# already has these on PATH, so the test passes for the wrong reason. Verify
# with `env -i /bin/bash scripts/import-worker-agent.sh` instead.
export PATH="/opt/homebrew/bin:/usr/local/bin:$HOME/Library/pnpm:/usr/bin:/bin:/usr/sbin:/sbin"

LOG_DIR="$HOME/Library/Logs/quran-app"
mkdir -p "$LOG_DIR"
LOG="$LOG_DIR/import-worker.log"
# When we last complained, so a laptop that spends a week off the network
# doesn't produce a week of identical notifications.
ALERT_STAMP="$LOG_DIR/.last-alert"
ALERT_COOLDOWN_SECONDS=$((6 * 60 * 60))

stamp() { date '+%Y-%m-%d %H:%M:%S'; }

# Nothing to do until the production credentials exist. Silent and successful
# rather than noisy: an agent installed before .env.worker is filled in would
# otherwise alert every few minutes about a situation only you can resolve.
if [ ! -f "$REPO/.env.worker" ]; then
  echo "$(stamp) [agent] no .env.worker — skipping" >> "$LOG"
  exit 0
fi

# Ask the site before the database. Every drain opens a connection to the
# production database, and one every five minutes kept Neon's free database
# awake for as long as this Mac was, ~180 CU-hours a month against the 100
# it allows (Nov 29 2026; lib/import-queue-signal.ts). The site keeps when
# the queue last changed in memory, so asking costs nothing. Drain when that
# moved since the last good drain, when the site can't be asked (as before),
# and every six hours regardless, for what reached the queue some other way
# and for the staged uploads the worker sweeps.
SITE_URL="${LAYL_SITE_URL:-https://layl-app.duckdns.org}"
SEEN_FILE="$LOG_DIR/.queue-seen"
DRAINED_FILE="$LOG_DIR/.last-drain"
FULL_DRAIN_SECONDS=$((6 * 60 * 60))

changed="$(curl -fsS --max-time 10 "$SITE_URL/api/worker/queue" 2>/dev/null | sed -n 's/.*"changedAt":\([0-9]*\).*/\1/p')"
seen="$(cat "$SEEN_FILE" 2>/dev/null || true)"
last_drain="$(cat "$DRAINED_FILE" 2>/dev/null || echo 0)"
if [ -n "$changed" ] && [ "$changed" = "$seen" ] && [ $(( $(date +%s) - last_drain )) -lt "$FULL_DRAIN_SECONDS" ]; then
  # Nothing new. Silent: this is most runs, and the log is for drains.
  exit 0
fi

# Blind drains (the site couldn't be asked: a deploy, the VM down, no
# network) keep the old five-minute pace. Each opens the database, and one
# every 30 seconds through a long outage would keep Neon awake all the while.
BLIND_FILE="$LOG_DIR/.last-blind-drain"
if [ -z "$changed" ]; then
  last_blind="$(cat "$BLIND_FILE" 2>/dev/null || echo 0)"
  [ $(( $(date +%s) - last_blind )) -lt 300 ] && exit 0
  date +%s > "$BLIND_FILE"
fi

echo "--- $(stamp) drain start (queue changed ${changed:-?}, last seen ${seen:-none})" >> "$LOG"
# The site, so a tester's recitation the worker posts is told to its sender
# (lib/tester-post.ts: the Mac has no notification keys; the site does).
#
# Watched until it says it has started. On Dec 10 2026 a drain loaded its
# env and then sat for ~48 minutes without ever printing "starting", and
# launchd starts no second copy while one runs, so a tester's link waited 31
# minutes for pickup. A run that hasn't started within STARTUP_SECONDS is
# stopped (its own process group only: other tsx jobs on this Mac are left
# alone) and the next wake-up, 30 seconds on, tries again. Only the start is
# timed: a real drain prints nothing for many minutes inside one whisper run.
STARTUP_SECONDS=180
log_start=$(wc -c < "$LOG")
set -m
LAYL_SITE_URL="$SITE_URL" pnpm import:worker --drain >> "$LOG" 2>&1 &
pid=$!
set +m
waited=0
while kill -0 "$pid" 2>/dev/null; do
  if tail -c +$((log_start + 1)) "$LOG" | grep -q "\[import-worker\] starting"; then break; fi
  if [ "$waited" -ge "$STARTUP_SECONDS" ]; then
    echo "--- $(stamp) stalled before starting after ${STARTUP_SECONDS}s; stopped" >> "$LOG"
    kill -TERM -- "-$pid" 2>/dev/null
    sleep 5
    kill -KILL -- "-$pid" 2>/dev/null
    break
  fi
  sleep 2
  waited=$((waited + 2))
done
wait "$pid"
status=$?
echo "--- $(stamp) exit $status" >> "$LOG"
if [ "$status" -eq 0 ]; then
  # The time read *before* draining: a job queued during the drain moves it
  # again, so the next run picks that job up.
  [ -n "$changed" ] && echo "$changed" > "$SEEN_FILE"
  date +%s > "$DRAINED_FILE"
fi

# A non-zero exit is the worker failing to *run* — no network, production
# unreachable, a missing binary. An import that was refused on its merits is
# not this: the worker records that against the job and exits 0, because a
# nasheed being turned away is the gate working, not the agent breaking.
if [ "$status" -ne 0 ]; then
  now=$(date +%s)
  last=0
  [ -f "$ALERT_STAMP" ] && last=$(cat "$ALERT_STAMP" 2>/dev/null || echo 0)

  if [ $((now - last)) -ge "$ALERT_COOLDOWN_SECONDS" ]; then
    echo "$now" > "$ALERT_STAMP"
    osascript -e 'display notification "The import worker could not run. See ~/Library/Logs/quran-app/import-worker.log" with title "Quran app"' 2>/dev/null
  fi
fi

# Keep the log from growing without bound — this runs every 30 seconds
# forever. Trim to the last 2000 lines, which is a few weeks of quiet runs.
if [ "$(wc -l < "$LOG")" -gt 4000 ]; then
  tail -n 2000 "$LOG" > "$LOG.tmp" && mv "$LOG.tmp" "$LOG"
fi

# Always successful as far as launchd is concerned. Its own retry behaviour on
# a failing job is more aggressive than the schedule below, and would turn an
# offline laptop into a hot loop.
exit 0
