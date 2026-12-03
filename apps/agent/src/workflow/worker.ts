import { fileURLToPath } from 'node:url';
import { NativeConnection, Worker } from '@temporalio/worker';
import { loadConfig } from '../config';
import { createStore } from '../domain';
import { createActivities } from './activities';

const cfg = loadConfig();
if (!cfg.temporal.address) {
  console.error('Set TEMPORAL_ADDRESS in .env, for example localhost:7233');
  process.exit(1);
}

const store = createStore(cfg);
const connection = await NativeConnection.connect({ address: cfg.temporal.address });
const worker = await Worker.create({
  connection,
  namespace: cfg.temporal.namespace,
  taskQueue: cfg.temporal.taskQueue,
  workflowsPath: fileURLToPath(new URL('./workflows.ts', import.meta.url)),
  activities: createActivities(cfg, store),
});

console.log(`Worker listening on task queue "${cfg.temporal.taskQueue}"`);
try {
  await worker.run();
} finally {
  await connection.close();
  await store.close();
}
