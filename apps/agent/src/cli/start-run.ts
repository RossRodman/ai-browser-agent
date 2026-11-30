import { createStore, type RunStore } from '../domain';
import { loadConfig, type AgentConfig } from '../config';
import { errorMessage } from '../core/errors';

export async function runCli(
  main: (ctx: { cfg: AgentConfig; store: RunStore }) => Promise<void>,
): Promise<void> {
  let store: RunStore | undefined;
  try {
    const cfg = loadConfig();
    store = createStore(cfg);
    await main({ cfg, store });
  } catch (err) {
    console.error(errorMessage(err));
    process.exitCode = 1;
  } finally {
    await store?.close();
  }
}
