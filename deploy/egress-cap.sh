#!/usr/bin/env bash
# The spending cap that has no lag, because it lives on the VM.
#
# Google Cloud has no hard spending limit, and its own budget figures arrive
# hours late. On this setup one cost can grow without anyone choosing it:
# outgoing traffic, billed per GB past a free monthly allowance. So the VM
# counts what it sends and stops serving at a monthly limit. The Google-side
# shutoff (deploy/billing-shutoff) is the backstop for everything else.
#
# Three things, re-applied every minute so a reboot, a deploy or a Docker
# restart can't quietly remove them:
#
#   1. A monthly limit on bytes sent on the public interface, held twice.
#      The interface's own counter is read each minute and kept in a state
#      file; and what is left of the month is handed to the kernel as an
#      iptables `quota`, which counts every packet as it leaves and drops the
#      rest the instant the figure is reached. The minute's count is what
#      survives a reboot; the kernel's is what has no lag, and what goes on
#      holding if whatever runs this script dies.
#      Past the limit every container's traffic is dropped until the month
#      rolls over. SSH is the host's own and is left alone, so the box can
#      still be reached.
#   2. A ceiling on outgoing speed. Pages are small and audio never passes
#      through this VM (it goes R2 -> phone), so 20mbit is never felt; it
#      bounds how fast the allowance can be spent at all.
#   3. A per-address limit on new connections, so one caller can't hold the
#      whole box.
#
# The interface is counted whole, so it over-counts (traffic to Google's own
# services is free — 10.8GB of it in Oct 2026 against 0.3GB to the internet)
# and never under-counts. The kernel quota sees only container traffic, which
# is everything the app serves.
#
# The rules are swapped in whole by iptables-restore, never flushed and
# re-added: a flush leaves a moment with no limit at all, and a script that
# died between the two would leave it that way.
#
# Run by cron and by a systemd timer, both — two schedulers so that one of
# them stopping is not the cap stopping. `flock` keeps them from overlapping.
#
# Install on the VM, as root:
#   install -m 755 deploy/egress-cap.sh /usr/local/sbin/egress-cap
#   /usr/local/sbin/egress-cap install
# Read it:  sudo egress-cap status
# Change the limit:  /etc/egress-cap.conf  (LIMIT_GB=10  RATE=20mbit)
set -u
export PATH="/usr/sbin:/sbin:/usr/bin:/bin"

# 10GB on Premium tier is at most 9 billed GB: about $1.10 at the usual
# $0.12, $2.10 at the dearest destination's $0.23. Under the $3 the
# Google-side shutoff trips at, the two together stay inside the owner's $5.
LIMIT_GB=10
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
SELF=/usr/local/sbin/egress-cap

if [ "${1:-}" = "install" ]; then
  printf '* * * * * root %s\n@reboot root %s\n' "$SELF" "$SELF" > /etc/cron.d/egress-cap
  chmod 644 /etc/cron.d/egress-cap
  cat > /etc/systemd/system/egress-cap.service <<EOF
[Unit]
Description=Monthly outgoing-traffic cap
After=network-online.target docker.service

[Service]
Type=oneshot
ExecStart=$SELF
EOF
  cat > /etc/systemd/system/egress-cap.timer <<EOF
[Unit]
Description=Re-apply the outgoing-traffic cap every minute

[Timer]
OnBootSec=20s
OnUnitActiveSec=60s
AccuracySec=5s

[Install]
WantedBy=timers.target
EOF
  # Docker rebuilds DOCKER-USER when it starts, which drops our hook. A reboot
  # showed it: the boot-time run came first, and for the rest of that minute
  # the chain existed and nothing jumped to it. So Docker runs us itself, the
  # moment it is up. The leading `-` is load bearing: without it a failure
  # here would be Docker failing to start.
  mkdir -p /etc/systemd/system/docker.service.d
  cat > /etc/systemd/system/docker.service.d/egress-cap.conf <<EOF
[Service]
ExecStartPost=-$SELF
EOF
  systemctl daemon-reload
  systemctl enable --now egress-cap.timer
  exec "$SELF"
fi

IF="$(ip -o -4 route show default | awk '{print $5; exit}')"
[ -n "$IF" ] || { logger -t egress-cap "no default interface; rules left as they were"; exit 1; }

mkdir -p "$STATE_DIR"
exec 9> "$STATE_DIR/lock"
flock -n 9 || exit 0

month="$(date -u +%Y-%m)"
cur="$(cat "/sys/class/net/$IF/statistics/tx_bytes")"

s_month="$month"; s_last="$cur"; s_total=0
if [ -s "$STATE" ]; then
  read -r s_month s_last s_total < "$STATE"
  # A state file that doesn't parse is not a reason to start the month again
  # from zero. Leave the rules that are in place — the kernel's quota among
  # them — and say so.
  case "$s_last$s_total" in
    ''|*[!0-9]*) logger -t egress-cap "state file unreadable; rules left as they were"; exit 1 ;;
  esac
fi

limit_bytes=$((LIMIT_GB * 1024 * 1024 * 1024))

if [ "${1:-}" = "status" ]; then
  awk -v t="$s_total" -v l="$LIMIT_GB" -v m="$s_month" 'BEGIN {
    printf "%s: sent %.3f GB of %s GB (%.1f%%)\n", m, t/2^30, l, 100*t/(l*2^30) }'
  cat "$STATE_DIR/mode" 2>/dev/null || echo "not run yet"
  tc qdisc show dev "$IF" | head -1
  iptables -S "$CHAIN" 2>/dev/null | grep -c -- '-j DROP' | sed 's/$/ drop rules in place/'
  exit 0
fi

# The interface's counter starts again from zero at boot, so a reading below
# the last one is a reboot and the whole reading is new traffic.
if [ "$cur" -ge "$s_last" ]; then delta=$((cur - s_last)); else delta=$cur; fi
if [ "$s_month" != "$month" ]; then s_total=0; fi
total=$((s_total + delta))
printf '%s %s %s\n' "$month" "$cur" "$total" > "$STATE.tmp" && mv "$STATE.tmp" "$STATE"

remaining=$((limit_bytes - total))
if [ "$remaining" -le 0 ]; then mode=blocked; else mode=serving; fi

# 2. Speed. `replace` is idempotent.
tc qdisc replace dev "$IF" root tbf rate "$RATE" burst 512kb latency 400ms

# 1 and 3. One chain of our own, hooked from DOCKER-USER — the chain Docker
# leaves alone for exactly this. Caddy is a container with published ports, so
# everything it serves is forwarded and passes here.
{
  echo "*filter"
  echo ":$CHAIN - [0:0]"
  if [ "$mode" = blocked ]; then
    # ORIGINAL direction both ways: what callers send to Caddy, and what the
    # containers start themselves (the worker's uploads to R2 are traffic too).
    echo "-A $CHAIN -i $IF -m conntrack --ctdir ORIGINAL -j DROP"
    echo "-A $CHAIN -o $IF -j DROP"
  else
    for port in 80 443; do
      echo "-A $CHAIN -i $IF -p tcp --syn -m conntrack --ctorigdstport $port -m connlimit --connlimit-above $CONN_MAX --connlimit-mask 32 -j DROP"
      echo "-A $CHAIN -i $IF -p tcp --syn -m conntrack --ctorigdstport $port -m hashlimit --hashlimit-name cap$port --hashlimit-mode srcip --hashlimit-above $CONN_PER_SEC/second --hashlimit-burst $CONN_BURST -j DROP"
    done
    # The kernel's own count of what is left this month. Everything leaving a
    # container matches until the quota is spent; after that it falls through
    # to the drop, with nobody having to notice first.
    echo "-A $CHAIN -o $IF -m quota --quota $remaining -j RETURN"
    echo "-A $CHAIN -o $IF -j DROP"
  fi
  echo "-A $CHAIN -j RETURN"
  echo "COMMIT"
} | iptables-restore -n || { logger -t egress-cap "iptables-restore failed; previous rules still in place"; exit 1; }
iptables -C DOCKER-USER -j "$CHAIN" 2>/dev/null || iptables -I DOCKER-USER 1 -j "$CHAIN"

prev="$(cat "$STATE_DIR/mode" 2>/dev/null)"
if [ "$prev" != "$mode" ]; then
  logger -t egress-cap "now $mode: sent $total bytes this month, limit $limit_bytes"
  echo "$mode" > "$STATE_DIR/mode"
fi
