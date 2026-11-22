#!/usr/bin/env bash
# Calls one job route and repeats while it reports remaining > 0.
# Usage: call-job.sh <job> [query-string]
# Needs APP_URL and CRON_SECRET in the environment.
# EXTRA_QUERY (optional) is added to every call, e.g. "force=1" for manual runs on weekends/holidays.
set -u

JOB="$1"
QUERY="${2:-}"
EXTRA_QUERY="${EXTRA_QUERY:-}"
MAX_ROUNDS=8

if [ -n "$QUERY" ] && [ -n "$EXTRA_QUERY" ]; then
  FULL_QUERY="${QUERY}&${EXTRA_QUERY}"
else
  FULL_QUERY="${QUERY}${EXTRA_QUERY}"
fi

for round in $(seq 1 "$MAX_ROUNDS"); do
  URL="${APP_URL}/api/jobs/${JOB}"
  if [ -n "$FULL_QUERY" ]; then URL="${URL}?${FULL_QUERY}"; fi

  RESPONSE=$(curl -sS --max-time 90 -H "x-cron-secret: ${CRON_SECRET}" "$URL") || { echo "::error::${JOB} request failed"; exit 1; }
  echo "${JOB} round ${round}: ${RESPONSE}"

  if echo "$RESPONSE" | jq -e '.error' >/dev/null 2>&1; then
    echo "::error::${JOB} returned an error"
    exit 1
  fi

  REMAINING=$(echo "$RESPONSE" | jq -r '.remaining // 0')
  if [ "$REMAINING" = "0" ]; then exit 0; fi
  sleep 3
done
echo "${JOB}: still has remaining work after ${MAX_ROUNDS} rounds; the next run will continue"
