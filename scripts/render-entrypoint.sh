#!/bin/sh
# Render start: root-only data dir, migrations, demo seed, then Next on $PORT.
# The filesystem is ephemeral on the free plan: the DB (and the budget counter in it) resets on every restart,
# so TOTAL_BUDGET_USD is kept small (see Dockerfile.render).
set -e
umask 077
mkdir -p data && chmod 700 data
if [ -z "$SESSION_SECRET" ]; then
  [ -s data/.session-secret ] || node -e "process.stdout.write(require('crypto').randomBytes(32).toString('hex'))" > data/.session-secret
  SESSION_SECRET=$(cat data/.session-secret)
  export SESSION_SECRET
fi
[ "$(id -u)" = 0 ] || echo "WARNING: RUNNER_SANDBOX=setpriv needs root to drop student code to another uid; runner will report down."
pnpm -s db:migrate
pnpm -s db:seed --demo-team
echo "Daleel: DEMO_REPLAY=$DEMO_REPLAY RUNNER_PROVIDER=$RUNNER_PROVIDER RUNNER_SANDBOX=$RUNNER_SANDBOX port=${PORT:-10000}"
exec node_modules/.bin/next start -p "${PORT:-10000}" -H 0.0.0.0
