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
  remote="cd $APP_DIR && git pull origin main && nohup $COMPOSE up -d --build > /tmp/deploy.log 2>&1 & echo started"
else
  remote="cd $APP_DIR && git pull origin main && $COMPOSE pull && $COMPOSE up -d && $COMPOSE ps"
fi

gcloud compute ssh "$VM_USER@$INSTANCE" --zone "$ZONE" --quiet --command "$remote"
