import { parseArgs } from 'node:util';
import { executeRun } from '../run/execute';
import { runCli } from './start-run';

runCli(async ({ cfg, store }) => {
  const runId = parseArgs({ options: { run: { type: 'string' } } }).values.run;
  if (!runId) throw new Error('Usage: execute --run <runId>');
  await executeRun(cfg, store, runId);
});
