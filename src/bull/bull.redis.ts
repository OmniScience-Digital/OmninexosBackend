// import { Queue, Worker } from 'bullmq';
// import IORedis from 'ioredis';

// const redisUrl = process.env.redisUrl!;
// export const connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });

// export function createQueue(name: string) {
//   return new Queue(name, { connection });
// }

// export function createWorker(name: string, processor: any) {
//   return new Worker(name, processor, { connection });
// }

import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';

const redisUrl = process.env.redisUrl!;
export const connection = new IORedis(redisUrl, { maxRetriesPerRequest: null });

// BullMQ keeps every finished job forever unless told otherwise. Set once here
// so EVERY queue (jobcard, quotes, purchases, tickets) is covered.
const defaultJobOptions = {
  removeOnComplete: true,
  removeOnFail: { count: 100 },
};

export function createQueue(name: string) {
  return new Queue(name, { connection, defaultJobOptions });
}

export function createWorker(name: string, processor: any) {
  return new Worker(name, processor, { connection });
}
