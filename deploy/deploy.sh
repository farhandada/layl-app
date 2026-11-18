#!/usr/bin/env bash
# One deploy, from a laptop, without touching the VM by hand.
#
# Pulls the image GitHub Actions built for the current main and restarts into
# it. Nothing is compiled on the VM: that box is an e2-micro with a quarter of
# a vCPU at baseline, where the same build took over three hours.
#
#   ./deploy/deploy.sh              # pull latest and restart
#   ./deploy/deploy.sh --build      # build on the VM instead, for when CI
#                                   # can't (a local change, or a broken run)
set -euo pipefail

# Reclaim disk before anything downloads, because a full disk does not announce
# itself as one. Every deploy leaves the image it replaced behind untagged, and
# on 2026-09-10 eighteen of them had filled the VM's 30GB disk — which surfaced
# as `git pull` dying with "unable to write loose object file: No space left on
# device", naming git rather than Docker. Growing the disk costs money, and this
# box is on the free tier deliberately.
#
# Before the pull rather than after it, since the pull is the step that runs out
# of room. That leaves exactly one stale image behind per deploy, which the next
# run collects: the steady state is two app images, about 4GB.
#
# `-a` keeps whatever a running container references, so the image currently
# serving survives and only the retired ones go. It takes the local rollback
# targets with them; that is affordable because every commit is tagged in ghcr
# and can be re-pulled, which is what the sha tags in the build workflow are for.
#
# The build cache is aged out rather than emptied. On a `--build` run it holds
# the compiled whisper.cpp, which is over three hours of this VM's quarter-vCPU,
# so dropping it wholesale would turn a rare local rebuild into an unusable one.
# Two weeks is past the point where it would still be reused.
#
# Best-effort, hence `;` and not `&&`: a prune that fails should not abort a
# deploy, and if it failed because the disk is already full, the pull below says
# so plainly enough.
PRUNE='docker image prune -a -f; docker builder prune -f --filter until=336h; df -h / | tail -1'

INSTANCE="${INSTANCE:-instance-20260822-171848}"
ZONE="${ZONE:-us-central1-a}"
VM_USER="${VM_USER:-farhanmdada}"
APP_DIR="${APP_DIR:-quran-app}"
COMPOSE="docker compose -f deploy/docker-compose.yml --env-file .env.production"

# Homebrew installs the SDK outside the default PATH; harmless if already there.
export PATH="/opt/homebrew/share/google-cloud-sdk/bin:$PATH"

if [[ "${1:-}" == "--build" ]]; then
  # Detached deliberately: a build on this hardware outlives any ssh session
  # that started it, and losing the connection has killed one before.
  remote="$PRUNE; cd $APP_DIR && git pull origin main && nohup $COMPOSE up -d --build > /tmp/deploy.log 2>&1 & echo started"
else
  # Caddy is reloaded, not restarted: its Caddyfile is a bind mount, so a
  # changed one is on disk after the pull but `up -d` leaves an unchanged
  # container running the old config. A reload swaps it without dropping a
  # connection. Best-effort — the app is already up either way.
  remote="$PRUNE; cd $APP_DIR && git pull origin main && $COMPOSE pull && $COMPOSE up -d && ($COMPOSE exec -T caddy caddy reload --config /etc/caddy/Caddyfile || true) && $COMPOSE ps"
fi

# Port 22 is refused by some networks (a work guest wifi in Nov 2026, and
# again the morning after): ssh exits 255 before reaching the VM. IAP's tunnel
# goes over HTTPS and gets through, so a 255 is retried that way rather than
# leaving a pushed fix undeployed until someone is home. Only 255: any other
# exit is the remote command's own, and running that twice is not safe.
set +e
gcloud compute ssh "$VM_USER@$INSTANCE" --zone "$ZONE" --quiet --command "$remote"
status=$?
if [[ $status -eq 255 ]]; then
  echo "ssh could not connect; retrying through IAP" >&2
  gcloud compute ssh "$VM_USER@$INSTANCE" --zone "$ZONE" --quiet --tunnel-through-iap --command "$remote"
  status=$?
fi
exit $status
