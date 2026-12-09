import { PgBoss } from 'pg-boss';
import { JOBS, handleNoop, type NoopPayload } from './jobs';

const url = process.env['WORKER_DATABASE_URL'];
if (!url) {
  console.error('WORKER_DATABASE_URL is not set');
  process.exit(1);
}

const boss = new PgBoss(url);
boss.on('error', (err: unknown) =>
  console.error('queue error', err instanceof Error ? err.message : 'unknown'),
);

await boss.start();
await boss.createQueue(JOBS.noop);
await boss.work<NoopPayload>(JOBS.noop, async (jobs) => {
  for (const job of jobs) await handleNoop(job.data);
});
console.info('worker started');
