#!/bin/sh
set -e
echo "Applying database migrations..."
npx prisma migrate deploy
if [ "$SEED_DEMO_DATA" = "true" ]; then
  echo "Seeding demo data (idempotent)..."
  npx ts-node --transpile-only prisma/seed.ts
fi
exec node dist/server.js
