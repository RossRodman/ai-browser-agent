import { LLMClient, Stagehand, type CreateChatCompletionOptions } from '@browserbasehq/stagehand';
import type { Page } from 'playwright';
import { z } from 'zod';
import { RawRecord } from '../domain';
import type { AgentConfig } from '../config';
import { complete } from '../analysis/llm';

const Table = z.object({ records: z.array(RawRecord) });

const INSTRUCTION =
  'Extract every customer record from the table. Copy each cell exactly as shown, including the id column.';

export class ChatClient extends LLMClient {
  override type = 'chat';
  override hasVision = false;

  constructor(private readonly llm: AgentConfig['llm']) {
    super(llm.model);
  }

  override async createChatCompletion<T>({ options }: CreateChatCompletionOptions): Promise<T> {
    const model = options.response_model;
    if (!model) throw new Error('Only structured requests are supported');
    const schema = model.schema as z.ZodType;
    const messages = options.messages.map((m) => ({
      role: m.role,
      content:
        typeof m.content === 'string' ? m.content : m.content.map((c) => c.text ?? '').join('\n'),
    }));
    const reply = await complete(this.llm, messages, {
      name: model.name,
      schema: z.toJSONSchema(schema),
    });
    const json = reply.slice(reply.indexOf('{'), reply.lastIndexOf('}') + 1);
    return { data: schema.parse(JSON.parse(json)) } as T;
  }
}

export type ExtractRows = (page: Page) => Promise<RawRecord[]>;

export async function openStagehand(cdpUrl: string, llm: AgentConfig['llm']) {
  const stagehand = new Stagehand({
    env: 'LOCAL',
    localBrowserLaunchOptions: { cdpUrl },
    llmClient: new ChatClient(llm),
    verbose: 0,
    disablePino: true,
  });
  await stagehand.init();
  const extract: ExtractRows = async (page) => {
    const result = await stagehand.extract(INSTRUCTION, Table, { page, timeout: 180_000 });
    return Table.parse(result).records;
  };
  return { extract, close: () => stagehand.close() };
}
