#!/bin/sh
set -e

# Never run with the example token secret: generate a strong one for the demo if it was left unchanged.
# (Set your own ACCESS_TOKEN_SECRET in .env to keep sessions valid across restarts.)
case "${ACCESS_TOKEN_SECRET:-}" in
  ""|change-me-to-a-long-random-string*)
    export ACCESS_TOKEN_SECRET="$(node -e "console.log(require('crypto').randomBytes(48).toString('hex'))")"
    echo "Generated a one-off ACCESS_TOKEN_SECRET (sessions reset on restart; set your own in .env to keep them)."
    ;;
esac
echo "Applying database migrations..."
npx prisma migrate deploy
if [ "$SEED_DEMO_DATA" = "true" ]; then
  echo "Seeding demo data (idempotent)..."
  npx ts-node --transpile-only prisma/seed.ts
fi
exec node dist/server.js
