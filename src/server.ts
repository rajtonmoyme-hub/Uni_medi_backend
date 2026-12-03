import { execFileSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import type { Server } from 'http';
import { app } from './app';
import { env } from './config/env';
import { prisma } from './config/prisma';
import {
  ensureLocalPostgres,
  stopLocalPostgres,
} from './scripts/ensure-postgres';
import { seedDatabase } from '../prisma/seed';
import { seedDummyLogins } from './scripts/seed-dummy-logins';

async function ensureSchemaAndSeedIfEmpty(): Promise<void> {
  const rows = await prisma.$queryRaw<Array<{ tbl: string | null }>>`
    SELECT to_regclass('public."PatientUser"')::text AS tbl
  `;
  if (rows?.[0]?.tbl) {
    // Idempotent lightweight migration: allow Child/Dependent accounts without personal email/phone
    await prisma
      .$executeRawUnsafe(
        'ALTER TABLE "PatientUser" ALTER COLUMN "email" DROP NOT NULL, ALTER COLUMN "phone" DROP NOT NULL;'
      )
      .catch(() => {});

    // Ensure the universal 12345678 dummy accounts exist in upgraded demo/packaged DBs
    if (env.DEMO_MODE) {
      const dummyMarker = await prisma.patientUser
        .findUnique({ where: { uniqueId: 'PAT-2026-810001' }, select: { id: true } })
        .catch(() => null);
      if (!dummyMarker) {
        await seedDummyLogins(prisma);
      }
    }
    return;
  }

  console.log(
    '[Bootstrap] Empty database detected — pushing Prisma schema and seeding initial data...'
  );
  const backendRoot = path.resolve(__dirname, '..');
  const prismaCli = path.join(
    backendRoot,
    'node_modules',
    'prisma',
    'build',
    'index.js'
  );
  if (!fs.existsSync(prismaCli)) {
    throw new Error(`Prisma CLI not found at ${prismaCli}`);
  }

  execFileSync(process.execPath, [prismaCli, 'db', 'push', '--skip-generate'], {
    cwd: backendRoot,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: '1',
    },
    stdio: 'inherit',
  });

  await seedDatabase();
  console.log('[Bootstrap] Initial database schema & seed complete.');
}

async function bootstrap() {
  await ensureLocalPostgres();
  await ensureSchemaAndSeedIfEmpty();

  const server: Server = app.listen(env.PORT, '0.0.0.0', () => {
    console.log(
      `\n==================================================================`
    );
    console.log(
      ` Centralized Health Platform API running on http://localhost:${env.PORT}`
    );
    console.log(
      ` Central Registry (DGHS): ${env.CENTRAL_REGISTRY.EMAIL} (via .env)`
    );
    console.log(
      `==================================================================\n`
    );
  });

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n[Server] Received ${signal}. Shutting down gracefully...`);
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      setTimeout(resolve, 2000);
    });
    await prisma.$disconnect().catch(() => {});
    await stopLocalPostgres();
    process.exit(0);
  };

  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
}

bootstrap().catch(async (err) => {
  console.error('Failed to bootstrap backend server:', err);
  await stopLocalPostgres().catch(() => {});
  process.exit(1);
});
