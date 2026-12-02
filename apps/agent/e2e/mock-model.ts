import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

const COLUMNS = ['id', 'name', 'email', 'phone', 'status', 'amount', 'createdAt'];

function readTable(dom: string) {
  return dom
    .split(/\n\s*\[[^\]]+\] row\n/)
    .slice(2)
    .map((row) => {
      const cells = [...row.matchAll(/\] cell(?:: (.*))?/g)].map((m) => m[1] ?? '');
      return Object.fromEntries(COLUMNS.map((c, i) => [c, cells[i] ?? '']));
    });
}

function answer(body: {
  messages: { content: string }[];
  response_format?: { json_schema?: { schema?: { properties?: object } } };
}) {
  const fields = Object.keys(body.response_format?.json_schema?.schema?.properties ?? {});
  if (fields.includes('records'))
    return { records: readTable(body.messages.at(-1)?.content ?? '') };
  if (fields.includes('completed')) return { progress: 'done', completed: true };
  return { findings: [] };
}

export async function startMockModel() {
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => (raw += chunk));
    req.on('end', () => {
      const content = JSON.stringify(answer(JSON.parse(raw)));
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content } }] }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    stop: () => new Promise((resolve) => server.close(resolve)),
  };
}
