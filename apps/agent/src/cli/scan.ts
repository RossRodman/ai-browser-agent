import { scanRun } from '../run/scan';
import { runCli } from './start-run';

runCli(async ({ cfg, store }) => {
  await scanRun(cfg, store);
});
