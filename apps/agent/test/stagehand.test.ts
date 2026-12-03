import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import type { RawRecord } from '../src/domain';
import { countMismatches } from '../src/browser/demo-site';
import { ChatClient } from '../src/browser/stagehand';

const row: RawRecord = {
  id: '1',
  name: 'Petro Ivanenko',
  email: 'petro.i@example.com',
  phone: '+380679990011',
  status: 'inactive',
  createdAt: '2025-08-01',
  amount: '1999',
};

const llm = { apiKey: 'k', model: 'm', baseUrl: 'http://model' };

function replyWith(content: string) {
  const fetch = vi.fn(async () => Response.json({ choices: [{ message: { content } }] }));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

const ask = (schema: z.ZodType) =>
  new ChatClient(llm).createChatCompletion({
    options: {
      messages: [{ role: 'user', content: 'extract' }],
      response_model: { name: 'Extraction', schema },
    },
    logger: () => undefined,
  });

afterEach(() => vi.unstubAllGlobals());

describe('countMismatches', () => {
  it('ignores surrounding spaces', () => {
    expect(countMismatches([{ ...row, name: ' Petro Ivanenko ' }], [row])).toBe(0);
  });

  it('counts changed, missing and extra rows', () => {
    expect(countMismatches([row], [{ ...row, amount: '19' }])).toBe(1);
    expect(countMismatches([row, { ...row, id: '2' }], [row])).toBe(1);
    expect(countMismatches([row], [row, { ...row, id: '2' }])).toBe(1);
  });
});

describe('ChatClient', () => {
  const schema = z.object({ records: z.array(z.object({ id: z.string() })) });

  it('asks for the schema and returns parsed data', async () => {
    const fetch = replyWith('{"records":[{"id":"1"}]}');
    expect(await ask(schema)).toEqual({ data: { records: [{ id: '1' }] } });
    const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body));
    expect(body.response_format.json_schema.name).toBe('Extraction');
  });

  it('rejects replies that do not match the schema', async () => {
    replyWith('{"records":[{"name":"x"}]}');
    await expect(ask(schema)).rejects.toThrow();
  });
});
