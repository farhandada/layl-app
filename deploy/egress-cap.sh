#!/usr/bin/env bash
# The spending cap that has no lag, because it lives on the VM.
#
# Google Cloud has no hard spending limit, and its own budget figures arrive
# hours late. On this setup one cost can grow without anyone choosing it:
# outgoing traffic, at about $0.12 per GB past the free 1GB a month. So the VM
# counts what it sends and stops serving at a monthly limit. The Google-side
# shutoff (deploy/billing-shutoff) is the backstop for everything else.
#
# Three things, re-applied every minute by cron so a reboot, a deploy or a
# Docker restart can't quietly remove them:
#
#   1. A monthly counter of bytes sent on the public interface. Past LIMIT_GB
#      every container's traffic is dropped until the month rolls over. SSH is
#      the host's own and is left alone, so the box can still be reached.
#   2. A ceiling on outgoing speed. Pages are small and audio never passes
#      through this VM (it goes R2 -> phone), so 20mbit is never felt; what it
#      does is bound how much can leave in the minute between two counts —
#      150MB, about two cents, against ~7GB at the interface's full speed.
#   3. A per-address limit on new connections, so one caller can't hold the
#      whole box.
#
# Counted on the interface rather than per container, so it over-counts
# (traffic to Google's own services is free) and never under-counts.
#
# Install on the VM, as root:
#   install -m 755 deploy/egress-cap.sh /usr/local/sbin/egress-cap
#   printf '* * * * * root /usr/local/sbin/egress-cap\n@reboot root /usr/local/sbin/egress-cap\n' > /etc/cron.d/egress-cap
# Read it:  sudo egress-cap status
# Change the limit:  /etc/egress-cap.conf  (LIMIT_GB=20  RATE=20mbit)
set -u
export PATH="/usr/sbin:/sbin:/usr/bin:/bin"

LIMIT_GB=20
RATE=20mbit
# New connections one address may open per second, and may hold at once. A
# phone opening the app makes two or three.
CONN_PER_SEC=20
CONN_BURST=100
CONN_MAX=80
[ -r /etc/egress-cap.conf ] && . /etc/egress-cap.conf

STATE_DIR=/var/lib/egress-cap
STATE="$STATE_DIR/state"
CHAIN=EGRESS-CAP
IF="$(ip -o -4 route show default | awk '{print $5; exit}')"
[ -n "$IF" ] || { logger -t egress-cap "no default interface"; exit 1; }

mkdir -p "$STATE_DIR"
month="$(date -u +%Y-%m)"
cur="$(cat "/sys/class/net/$IF/statistics/tx_bytes")"

s_month="$month"; s_last="$cur"; s_total=0
[ -r "$STATE" ] && read -r s_month s_last s_total < "$STATE"

if [ "${1:-}" = "status" ]; then
  awk -v t="$s_total" -v l="$LIMIT_GB" -v m="$s_month" 'BEGIN {
    printf "%s: sent %.3f GB of %s GB (%.1f%%)\n", m, t/2^30, l, 100*t/(l*2^30) }'
  iptables -S "$CHAIN" 2>/dev/null | grep -q -- "-j DROP" && grep -q blocked "$STATE_DIR/mode" 2>/dev/null \
    && echo "BLOCKED until the month rolls over" || echo "serving"
  tc qdisc show dev "$IF" | head -1
  exit 0
fi

# The interface's counter starts again from zero at boot, so a reading below
# the last one is a reboot and the whole reading is new traffic.
if [ "$cur" -ge "$s_last" ]; then delta=$((cur - s_last)); else delta=$cur; fi
if [ "$s_month" != "$month" ]; then s_total=0; fi
total=$((s_total + delta))
printf '%s %s %s\n' "$month" "$cur" "$total" > "$STATE.tmp" && mv "$STATE.tmp" "$STATE"

limit_bytes=$((LIMIT_GB * 1024 * 1024 * 1024))
if [ "$total" -ge "$limit_bytes" ]; then mode=blocked; else mode=serving; fi

# 2. Speed. `replace` is idempotent.
tc qdisc replace dev "$IF" root tbf rate "$RATE" burst 512kb latency 400ms

# 1 and 3. One chain of our own, rebuilt whole each run and hooked from
# DOCKER-USER, the chain Docker leaves alone for exactly this. Caddy is a
# container with published ports, so its traffic is forwarded and passes here.
iptables -N "$CHAIN" 2>/dev/null
iptables -C DOCKER-USER -j "$CHAIN" 2>/dev/null || iptables -I DOCKER-USER 1 -j "$CHAIN"
iptables -F "$CHAIN"
if [ "$mode" = blocked ]; then
  # ORIGINAL direction both ways: what callers send to Caddy, and what the
  # containers start themselves (the worker's uploads to R2 are traffic too).
  # Replies to nothing stop on their own.
  iptables -A "$CHAIN" -i "$IF" -m conntrack --ctdir ORIGINAL -j DROP
  iptables -A "$CHAIN" -o "$IF" -m conntrack --ctdir ORIGINAL -j DROP
else
  for port in 80 443; do
    iptables -A "$CHAIN" -i "$IF" -p tcp --syn -m conntrack --ctorigdstport "$port" \
      -m connlimit --connlimit-above "$CONN_MAX" --connlimit-mask 32 -j DROP
    iptables -A "$CHAIN" -i "$IF" -p tcp --syn -m conntrack --ctorigdstport "$port" \
      -m hashlimit --hashlimit-name "cap$port" --hashlimit-mode srcip \
      --hashlimit-above "$CONN_PER_SEC/second" --hashlimit-burst "$CONN_BURST" -j DROP
  done
fi
iptables -A "$CHAIN" -j RETURN

prev="$(cat "$STATE_DIR/mode" 2>/dev/null)"
if [ "$prev" != "$mode" ]; then
  logger -t egress-cap "now $mode: sent $total bytes this month, limit $limit_bytes"
  echo "$mode" > "$STATE_DIR/mode"
fi
