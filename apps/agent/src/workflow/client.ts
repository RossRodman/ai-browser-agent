import { Client, Connection, WorkflowNotFoundError } from '@temporalio/client';
import type { AgentConfig } from '../config';
import { reviewed } from './workflows';

export const workflowId = (runId: string) => `run-${runId}`;

export async function connectClient(cfg: AgentConfig): Promise<Client> {
  const connection = await Connection.connect({ address: cfg.temporal.address });
  return new Client({ connection, namespace: cfg.temporal.namespace });
}

export function createNotifier(cfg: AgentConfig) {
  if (!cfg.temporal.address) return async () => {};
  let client: Promise<Client> | undefined;
  return async (runId: string) => {
    client ??= connectClient(cfg);
    try {
      await (await client).workflow.getHandle(workflowId(runId)).signal(reviewed);
    } catch (err) {
      if (!(err instanceof WorkflowNotFoundError)) throw err;
    }
  };
}
