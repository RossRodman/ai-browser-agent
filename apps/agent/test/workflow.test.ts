import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TestWorkflowEnvironment } from '@temporalio/testing';
import { Worker } from '@temporalio/worker';
import { reviewRun, reviewed } from '../src/workflow/workflows';

const workflowsPath = fileURLToPath(new URL('../src/workflow/workflows.ts', import.meta.url));
let env: TestWorkflowEnvironment;

beforeAll(async () => {
  env = await TestWorkflowEnvironment.createTimeSkipping();
}, 120_000);

afterAll(() => env?.teardown());

async function run(proposals: number, review: boolean) {
  const calls: string[] = [];
  const worker = await Worker.create({
    connection: env.nativeConnection,
    taskQueue: 'test',
    workflowsPath,
    activities: {
      scan: async (id: string) => {
        calls.push(`scan ${id}`);
        return { runId: id, proposals };
      },
      execute: async (id: string) => {
        calls.push(`execute ${id}`);
        return 'completed';
      },
    },
  });
  const result = await worker.runUntil(async () => {
    const handle = await env.client.workflow.start(reviewRun, {
      taskQueue: 'test',
      workflowId: `wf-${proposals}-${review}`,
      args: ['r1', 1],
    });
    if (review) await handle.signal(reviewed);
    return handle.result();
  });
  return { result, calls };
}

describe('reviewRun workflow', () => {
  it('finishes after scan when nothing is proposed', async () => {
    expect(await run(0, false)).toEqual({ result: 'completed', calls: ['scan r1'] });
  });

  it('executes after the reviewed signal', async () => {
    expect(await run(2, true)).toEqual({
      result: 'completed',
      calls: ['scan r1', 'execute r1'],
    });
  });

  it('executes approved actions when approval times out', async () => {
    expect(await run(2, false)).toEqual({
      result: 'completed (approval timed out)',
      calls: ['scan r1', 'execute r1'],
    });
  });
});
