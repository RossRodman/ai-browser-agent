import type { RunMode, RunStore } from '../domain';
import type { AgentConfig } from '../config';
import { openSession } from '../browser/session';
import { DemoSite } from '../browser/demo-site';
import { openStagehand } from '../browser/stagehand';
import { llmEnabled } from '../analysis/llm';
import { StepRunner } from '../core/audit';
import { errorMessage } from '../core/errors';

async function attachStagehand(cdpUrl: string | undefined, cfg: AgentConfig) {
  if (!cdpUrl) return undefined;
  try {
    return await openStagehand(cdpUrl, cfg.llm);
  } catch (err) {
    console.warn(`Stagehand is not available, using selectors only: ${errorMessage(err)}`);
  }
}

export async function openBrowser(cfg: AgentConfig, store: RunStore, runId: string, mode: RunMode) {
  await store.init(runId);
  const useStagehand = cfg.stagehand && mode === 'read_only' && llmEnabled(cfg.llm);
  if (cfg.stagehand && !useStagehand && mode === 'read_only') {
    console.log('Stagehand skipped: LLM_API_KEY, LLM_MODEL or LLM_BASE_URL is not set');
  }
  const session = await openSession({
    headless: cfg.headless,
    mode,
    executablePath: cfg.browserPath,
    debug: useStagehand,
  });
  const stagehand = await attachStagehand(session.cdpUrl, cfg);
  const site = new DemoSite(session.page, cfg.baseUrl, stagehand?.extract);
  const lastStep = Math.max(0, ...(await store.getSteps(runId)).map((s) => s.n));
  const steps = new StepRunner(runId, store, session.page, cfg.maxAttempts, lastStep);
  const login = () => steps.step('login', () => site.login(cfg.username, cfg.password));
  const close = async () => {
    await stagehand?.close().catch(() => undefined);
    await session.close();
  };
  return { session: { ...session, close }, site, steps, login };
}
