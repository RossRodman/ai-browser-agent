import type { RunStore } from '../domain';
import type { AgentConfig } from '../config';
import { scanRun } from '../run/scan';
import { executeRun } from '../run/execute';

export function createActivities(cfg: AgentConfig, store: RunStore) {
  return {
    scan: (runId: string) => scanRun(cfg, store, runId),
    execute: (runId: string) => executeRun(cfg, store, runId),
  };
}
