import { afterAll, beforeAll, expect, it } from 'vitest';
import { startApp } from './helpers';
import { startMockModel } from './mock-model';

let model: Awaited<ReturnType<typeof startMockModel>>;
let app: Awaited<ReturnType<typeof startApp>>;

beforeAll(async () => {
  model = await startMockModel();
  app = await startApp({
    DEMO_PLAIN_TABLE: 'true',
    STAGEHAND: 'true',
    LLM_API_KEY: 'e2e',
    LLM_MODEL: 'e2e',
    LLM_BASE_URL: model.baseUrl,
  });
});

afterAll(async () => {
  await app.stop();
  await model.stop();
});

it('reads a changed table with the model but proposes no changes', async () => {
  const output = await app.scan();
  expect(output).toContain('Selectors failed on page 1');
  expect(output).toContain('Records: 20, findings: 9, proposed actions: 0');

  const run = await app.lastRun();
  expect(run.proposals).toHaveLength(0);
  expect(run.warning).toContain('read by the model');
});
