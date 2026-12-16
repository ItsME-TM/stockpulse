#!/usr/bin/env bash
# Calls one job route and repeats while it reports remaining > 0.
# Usage: call-job.sh <job> [query-string]
# Needs APP_URL and CRON_SECRET in the environment.
# EXTRA_QUERY (optional) is added to every call, e.g. "force=1" for manual runs on weekends/holidays.
set -u

JOB="$1"
QUERY="${2:-}"
EXTRA_QUERY="${EXTRA_QUERY:-}"
MAX_ROUNDS=25              # jobs work in small time-boxed rounds, so big backlogs need many rounds
MAX_BAD_RESPONSES=2        # e.g. Vercel's FUNCTION_INVOCATION_TIMEOUT page (not JSON)
MAX_ROUNDS_WITHOUT_PROGRESS=2

if [ -n "$QUERY" ] && [ -n "$EXTRA_QUERY" ]; then
  FULL_QUERY="${QUERY}&${EXTRA_QUERY}"
else
  FULL_QUERY="${QUERY}${EXTRA_QUERY}"
fi

URL="${APP_URL}/api/jobs/${JOB}"
if [ -n "$FULL_QUERY" ]; then URL="${URL}?${FULL_QUERY}"; fi

bad_responses=0
rounds_without_progress=0

for round in $(seq 1 "$MAX_ROUNDS"); do
  # --max-time stays above the longest job limit (market-brief: 300 s)
  RESPONSE=$(curl -sS --max-time 330 -H "x-cron-secret: ${CRON_SECRET}" "$URL") || RESPONSE=""
  echo "${JOB} round ${round}: ${RESPONSE}"

  if ! echo "$RESPONSE" | jq -e 'type == "object"' >/dev/null 2>&1; then
    bad_responses=$((bad_responses + 1))
    if [ "$bad_responses" -ge "$MAX_BAD_RESPONSES" ]; then
      echo "::error::${JOB} failed ${bad_responses} times in a row (no JSON response, e.g. a timeout)"
      exit 1
    fi
    sleep 5
    continue
  fi
  bad_responses=0

  if echo "$RESPONSE" | jq -e '.error' >/dev/null 2>&1; then
    echo "::error::${JOB} returned an error"
    exit 1
  fi

  REMAINING=$(echo "$RESPONSE" | jq -r '.remaining // 0')
  PROCESSED=$(echo "$RESPONSE" | jq -r '.processed // 0')
  if [ "$REMAINING" = "0" ]; then exit 0; fi

  # Work left but nothing done (e.g. every model failing): stop instead of burning rounds.
  if [ "$PROCESSED" = "0" ]; then
    rounds_without_progress=$((rounds_without_progress + 1))
    if [ "$rounds_without_progress" -ge "$MAX_ROUNDS_WITHOUT_PROGRESS" ]; then
      echo "${JOB}: no progress for ${rounds_without_progress} rounds (remaining ${REMAINING}); the next scheduled run will continue"
      exit 0
    fi
    sleep 15 # nothing done (usually slow free AI): give the models a moment before the next try
    continue
  fi
  rounds_without_progress=0
  sleep 3
done
echo "${JOB}: still has remaining work after ${MAX_ROUNDS} rounds; the next run will continue"
