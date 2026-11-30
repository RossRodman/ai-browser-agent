import { loadConfig } from '../config';
import { newRunId } from '../run/scan';
import { connectClient, workflowId } from '../workflow/client';
import { reviewRun } from '../workflow/workflows';

const cfg = loadConfig();
if (!cfg.temporal.address) {
  console.error('Set TEMPORAL_ADDRESS in .env, for example localhost:7233');
  process.exit(1);
}

const runId = newRunId();
const client = await connectClient(cfg);
await client.workflow.start(reviewRun, {
  taskQueue: cfg.temporal.taskQueue,
  workflowId: workflowId(runId),
  args: [runId, cfg.temporal.approvalHours],
});
console.log(`Started workflow ${workflowId(runId)} for run ${runId}`);
await client.connection.close();
