import { condition, defineSignal, proxyActivities, setHandler } from '@temporalio/workflow';
import type { createActivities } from './activities';

const { scan, execute } = proxyActivities<ReturnType<typeof createActivities>>({
  startToCloseTimeout: '10 minutes',
  retry: {
    maximumAttempts: 3,
    nonRetryableErrorTypes: ['FatalError', 'AuthError', 'StaleRecordError'],
  },
});

export const reviewed = defineSignal('reviewed');

export async function reviewRun(runId: string, approvalHours: number): Promise<string> {
  let done = false;
  setHandler(reviewed, () => {
    done = true;
  });

  const { proposals } = await scan(runId);
  if (proposals === 0) return 'completed';

  const inTime = await condition(() => done, approvalHours * 3_600_000);
  const status = await execute(runId);
  return inTime ? status : `${status} (approval timed out)`;
}
