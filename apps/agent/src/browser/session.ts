import { createServer } from 'node:net';
import { chromium, type Page } from 'playwright';
import type { RunMode } from '../domain';
import { WriteGate } from './write-gate';

interface Session {
  page: Page;
  gate: WriteGate;
  cdpUrl?: string;
  close(): Promise<void>;
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const address = server.address();
      server.close(() =>
        typeof address === 'object' && address ? resolve(address.port) : reject(),
      );
    });
  });
}

async function debuggerUrl(port: number): Promise<string> {
  const res = await fetch(`http://127.0.0.1:${port}/json/version`);
  return ((await res.json()) as { webSocketDebuggerUrl: string }).webSocketDebuggerUrl;
}

export async function openSession(opts: {
  headless: boolean;
  mode: RunMode;
  executablePath?: string;
  debug?: boolean;
}): Promise<Session> {
  const port = opts.debug ? await freePort() : undefined;
  const browser = await chromium.launch({
    headless: opts.headless,
    executablePath: opts.executablePath,
    args: port ? [`--remote-debugging-port=${port}`] : [],
  });
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const gate = new WriteGate(opts.mode);
  await gate.attach(context);
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const cdpUrl = port ? await debuggerUrl(port) : undefined;
  return { page, gate, cdpUrl, close: () => browser.close() };
}
