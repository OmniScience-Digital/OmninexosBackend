// src/queues/sheetSync.queue.ts
// SHEETS: one queue for "write this quote to the sheet" jobs plus ONE reconcile run when the server starts. One worker,
// one job at a time, so two jobs can never pick the same new row.
import { createQueue } from '../bull/bull.redis';

export const sheetSyncQueue = createQueue('sheet-sync');

const keep = { removeOnComplete: { count: 50 }, removeOnFail: { count: 200 } };

/** Duplicates are harmless: every job re-reads the latest quote and writes nothing when nothing changed. */
export async function enqueueSheetSync(quoteId: string) {
  await sheetSyncQueue.add(
    'sync-quote',
    { quoteId },
    { attempts: 6, backoff: { type: 'exponential', delay: 30_000 }, ...keep }
  );
}

/**
 * Runs once, shortly after the server starts: fills the rows that were already in the sheet (a quote
 * number but no data and no hidden ID yet) and stamps their ID. After that they follow Xero like any
 * other row. New quotes never need this: the Xero sync adds their row first.
 */
export async function scheduleSheetReconcile() {
  for (const job of await sheetSyncQueue.getRepeatableJobs())
    await sheetSyncQueue.removeRepeatableByKey(job.key); // clears any old 10-minute schedule
  await sheetSyncQueue.add('reconcile', {}, { delay: 30_000, attempts: 1, ...keep });
}
