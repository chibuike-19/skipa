// Installs and upgrades pg-boss's own schema as the migration owner, during `pnpm db:migrate`.
// The runtime roles cannot create schemas, so the worker and API start pg-boss with migrate off.
import { PgBoss } from 'pg-boss';
import type pg from 'pg';

import { JOBS, PGBOSS_SCHEMA, queueOptions, type JobName } from '../platform/queue.ts';
import { RUNTIME_ROLES } from './roles.ts';

export async function installPgBoss(connectionString: string, client: pg.ClientBase) {
  const boss = new PgBoss({
    connectionString,
    schema: PGBOSS_SCHEMA,
    application_name: 'skipa-migrate',
    max: 2,
    supervise: false,
    schedule: false,
    registerInstance: false,
  });
  boss.on('error', () => undefined); // start() rejects with the same error
  await boss.start();
  try {
    // Create new queues and bring existing ones in line with JOBS (retries, timeouts).
    const existing = new Set((await boss.getQueues()).map((q) => q.name));
    for (const name of Object.keys(JOBS) as JobName[]) {
      if (existing.has(name)) await boss.updateQueue(name, queueOptions(name));
      else await boss.createQueue(name, queueOptions(name));
    }
  } finally {
    await boss.stop({ graceful: false });
  }

  // Both runtime roles enqueue (the API inside request transactions); only the worker processes.
  // Identifiers are constants.
  const roles = `${RUNTIME_ROLES.app.name}, ${RUNTIME_ROLES.platform.name}`;
  await client.query(`GRANT USAGE ON SCHEMA ${PGBOSS_SCHEMA} TO ${roles}`);
  await client.query(
    `GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA ${PGBOSS_SCHEMA} TO ${roles}`,
  );
  await client.query(`GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA ${PGBOSS_SCHEMA} TO ${roles}`);
  await client.query(`GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA ${PGBOSS_SCHEMA} TO ${roles}`);
}
