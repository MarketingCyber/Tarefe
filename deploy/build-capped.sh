#!/bin/bash
# Build the website image WITHOUT risking the live server (owner, 2026-12-05: "do not overload it ever again").
#
# Why: the server (7.6 GB, no swap) froze twice on 2026-12-04 during `docker compose build web` — next build runs
# several worker processes plus native code, NODE_OPTIONS caps only one V8 heap, and without swap the host stalls
# instead of killing the build. The site, the old CRM and MySQL all went down with it; only a hard reboot helped.
#
# How: the build runs in its own BuildKit container capped at 3 GB RAM (no swap) and 2 CPU cores, at low priority.
# If it needs more, the BUILD fails — the live containers keep their memory. A watchdog also stops the builder if the
# host's available memory drops under 1 GB for any reason. Only after a successful build is the web container swapped.
#
# Use (on the server):  bash /opt/tarefe.de/build-capped.sh            → build + restart web
#                       bash /opt/tarefe.de/build-capped.sh --no-up    → build only
# Log: /root/deploy.log (ends with DEPLOY_OK / DEPLOY_FAIL / WATCHDOG).
set -u
cd /opt/tarefe.de
LOG=/root/deploy.log
B=tarefe-capped
: > "$LOG"

if ! docker buildx inspect "$B" >/dev/null 2>&1; then
  docker buildx create --name "$B" --driver docker-container \
    --driver-opt memory=3g --driver-opt memory-swap=3g \
    --driver-opt cpu-period=100000 --driver-opt cpu-quota=200000 >>"$LOG" 2>&1 || { echo DEPLOY_FAIL builder >>"$LOG"; exit 1; }
fi

( while sleep 3; do
    a=$(awk '/MemAvailable/{print int($2/1024)}' /proc/meminfo)
    if [ "$a" -lt 1000 ]; then
      echo "WATCHDOG: host MemAvailable ${a} MB — stopping the build" >>"$LOG"
      docker ps -q --filter "name=buildx_buildkit_${B}" | xargs -r docker stop >/dev/null
      break
    fi
  done ) &
WATCH=$!

nice -n 15 docker buildx build --builder "$B" --load -t tarefe-next-web:latest -f Dockerfile app >>"$LOG" 2>&1
rc=$?
kill "$WATCH" 2>/dev/null
# Stop the builder between deploys so it holds no memory (its cache stays on disk).
docker ps -q --filter "name=buildx_buildkit_${B}" | xargs -r docker stop >/dev/null

if [ $rc -ne 0 ]; then echo "DEPLOY_FAIL build rc=$rc" >>"$LOG"; exit $rc; fi
if [ "${1:-}" != "--no-up" ]; then
  docker compose up -d --no-build web >>"$LOG" 2>&1 || { echo DEPLOY_FAIL up >>"$LOG"; exit 1; }
fi
echo DEPLOY_OK >>"$LOG"
