import type { AgentConfig } from '../config';
import { FatalError } from '../core/errors';

type Llm = AgentConfig['llm'];

export interface Message {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export const llmEnabled = (llm: Llm) => Boolean(llm.apiKey && llm.model && llm.baseUrl);

export async function complete(
  llm: Llm,
  messages: Message[],
  schema?: { name: string; schema: object },
): Promise<string> {
  const res = await fetch(`${llm.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${llm.apiKey}` },
    body: JSON.stringify({
      model: llm.model,
      temperature: 0,
      messages,
      response_format: schema && { type: 'json_schema', json_schema: schema },
    }),
  });
  if (!res.ok) {
    const error = `Model request failed: ${res.status} ${(await res.text()).slice(0, 200)}`;
    throw res.status === 429 || res.status >= 500 ? new Error(error) : new FatalError(error);
  }
  const body = (await res.json()) as { choices?: { message?: { content?: string } }[] };
  return body.choices?.[0]?.message?.content ?? '';
}
