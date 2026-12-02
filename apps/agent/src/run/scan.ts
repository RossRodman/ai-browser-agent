import type { RawRecord, RunMeta, RunStore } from '../domain';
import type { AgentConfig } from '../config';
import { errorMessage } from '../core/errors';
import { analyzeWithRules } from '../analysis/rules';
import { analyzeWithModel, createChat } from '../analysis/model';
import { openBrowser } from './open-browser';

export const newRunId = () => new Date().toISOString().replace(/[:.]/g, '-');

export async function scanRun(cfg: AgentConfig, store: RunStore, runId = newRunId()) {
  const run: RunMeta = {
    id: runId,
    status: 'running',
    mode: 'read_only',
    baseUrl: cfg.baseUrl,
    startedAt: new Date().toISOString(),
  };
  const { session, site, steps, login } = await openBrowser(cfg, store, run.id, 'read_only');
  await store.saveRun(run);
  console.log(`Run ${run.id} (read-only)`);

  try {
    await login();

    const records: RawRecord[] = [];
    const modelPages: number[] = [];
    for (let p = 1, pages = 1; p <= pages; p++) {
      const result = await steps.step(
        `read page ${p}`,
        () => site.readPage(p),
        (r) => ({ rows: r.rows.length, reader: r.reader, mismatches: r.mismatches }),
      );
      pages = result.pages;
      records.push(...result.rows);
      if (result.reader === 'model') modelPages.push(p);
    }

    const { findings, proposals } = analyzeWithRules(records);

    const chat = createChat(cfg.llm);
    if (!chat) {
      console.log('Model analysis skipped: LLM_API_KEY, LLM_MODEL or LLM_BASE_URL is not set');
    } else {
      try {
        const extra = await steps.step(
          'model analysis',
          () => analyzeWithModel(records, findings, chat),
          (r) => ({ findings: r.findings.length }),
        );
        findings.push(...extra.findings);
        proposals.push(...extra.proposals);
      } catch {
        console.warn('Model analysis failed, continuing with rule results only');
      }
    }
    const warning =
      modelPages.length > 0
        ? `Page(s) ${modelPages.join(', ')} were read by the model because selectors failed. Values may be wrong, so no changes are proposed.`
        : undefined;
    const actions = warning ? [] : proposals;

    await store.saveRecords(run.id, records);
    await store.saveFindings(run.id, findings);
    await store.saveProposals(run.id, actions);
    await store.saveRun({
      ...run,
      status: actions.length > 0 ? 'awaiting_approval' : 'completed',
      finishedAt: new Date().toISOString(),
      warning,
    });

    if (warning) console.warn(warning);
    console.log(
      `Records: ${records.length}, findings: ${findings.length}, proposed actions: ${actions.length}`,
    );
    if (session.gate.blocked.length > 0) {
      console.warn(`Blocked write attempts: ${session.gate.blocked.length}`);
    }
    return { runId: run.id, proposals: actions.length };
  } catch (err) {
    await store.saveRun({
      ...run,
      status: 'failed',
      error: errorMessage(err),
      finishedAt: new Date().toISOString(),
    });
    throw err;
  } finally {
    await session.close();
  }
}
