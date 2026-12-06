#!/usr/bin/env bash
# Push disk and RAM health to Uptime Kuma (status.alanshalem.com).
#
# One push monitor per VPS. This script runs from cron every 5 minutes and pushes
# status=up while the root filesystem is below 85% used AND at least 10% of RAM is
# available; otherwise it pushes status=down with a message. When no push reaches Kuma
# (the network is down, cron is stopped, or this script errors), Kuma marks the monitor
# down after the heartbeat interval: that is the heartbeat.
#
# The push URL is a secret-ish value (anyone with it can forge a status) and lives in a
# root-only file, /root/course-secrets/kuma-push.url (mode 600). Generate it from Kuma's
# dashboard (the push monitor's "Push URL") and write it there, one per VPS.
set -euo pipefail

URL_FILE=${KUMA_PUSH_URL_FILE:-/root/course-secrets/kuma-push.url}
DISK_MAX_PCT=85   # root filesystem "down" threshold, in % used
RAM_MIN_PCT=10    # minimum available RAM, in % of total, below which the VPS is "down"
LOG=/var/log/resource-push.log

log() { printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >>"$LOG"; }

url=$(tr -d '[:space:]' <"$URL_FILE" 2>/dev/null || true)
if [ -z "$url" ]; then
	log "error: push URL not found in $URL_FILE"
	exit 1
fi

# Root filesystem usage, as an integer percentage ("85", not "85%").
disk_pct=$(df -P / | awk 'NR == 2 { gsub(/%/, "", $5); print $5 }')
# Available RAM as an integer percentage of total (MemAvailable / MemTotal).
avail_pct=$(awk '/^MemTotal:/ { total = $2 } /^MemAvailable:/ { avail = $2 } END {
	if (total > 0) printf "%.0f", avail * 100 / total; else print 0
}' /proc/meminfo)

status=up
if [ "${disk_pct:-100}" -ge "$DISK_MAX_PCT" ] || [ "${avail_pct:-0}" -le "$RAM_MIN_PCT" ]; then
	status=down
fi

msg="disk ${disk_pct}% used (limit ${DISK_MAX_PCT}%), RAM ${avail_pct}% available (limit ${RAM_MIN_PCT}%)"

# curl -G --data-urlencode encodes status and msg and appends them as query parameters.
if curl -fsS -G -m 20 --retry 2 --data-urlencode "status=$status" --data-urlencode "msg=$msg" "$url" >/dev/null 2>&1; then
	log "ok status=$status $msg"
else
	log "error: push failed (status=$status)"
	exit 1
fi
