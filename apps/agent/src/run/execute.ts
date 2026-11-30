import type { RunMeta, RunStore } from '../domain';
import type { AgentConfig } from '../config';
import { recordPath } from '../browser/demo-site';
import { StaleRecordError, errorMessage } from '../core/errors';
import { openBrowser } from './open-browser';

export async function executeRun(
  cfg: AgentConfig,
  store: RunStore,
  runId: string,
): Promise<RunMeta['status']> {
  const run = await store.getRun(runId);
  const proposals = await store.getProposals(runId);
  const todo = proposals.filter((p) => p.status === 'approved');
  if (todo.length === 0) {
    console.log('Nothing approved to execute.');
    return run.status;
  }

  await store.saveRun({ ...run, status: 'executing', mode: 'write' });
  const { session, site, steps, login } = await openBrowser(cfg, store, runId, 'write');

  try {
    await login();

    for (const action of todo) {
      const { recordId, field, from, to } = action;
      const label = `#${recordId} ${field}`;
      try {
        await steps.step(`apply ${label}`, async () => {
          const current = await site.readField(recordId, field);
          if (current === to) return;
          if (current !== from)
            throw new StaleRecordError(`Expected "${from}", found "${current}"`);
          await session.gate.withWriteAccess(recordPath(recordId), () =>
            site.updateField(recordId, field, to),
          );
        });
        await steps.step(`verify ${label}`, async () => {
          const current = await site.readField(recordId, field);
          if (current !== to) throw new Error(`Value is "${current}", expected "${to}"`);
        });
        action.status = 'executed';
        delete action.error;
      } catch (err) {
        action.status = 'failed';
        action.error = errorMessage(err);
      }
      await store.saveProposals(runId, proposals);
    }

    const failed = todo.filter((p) => p.status === 'failed').length;
    const status = failed > 0 ? 'failed' : 'completed';
    await store.saveRun({
      ...run,
      status,
      mode: 'write',
      finishedAt: new Date().toISOString(),
      error: failed > 0 ? `${failed} action(s) failed` : undefined,
    });
    console.log(`Executed: ${todo.length - failed}, failed: ${failed}`);
    return status;
  } catch (err) {
    await store.saveRun({ ...run, status: 'failed', mode: 'write', error: errorMessage(err) });
    throw err;
  } finally {
    await session.close();
  }
}
