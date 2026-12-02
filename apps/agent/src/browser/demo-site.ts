import type { Page } from 'playwright';
import { RawRecord, type EditableField } from '../domain';
import { AuthError, errorMessage } from '../core/errors';
import type { ExtractRows } from './stagehand';

export const recordPath = (recordId: string) => `/records/${recordId}`;

export interface PageRead {
  rows: RawRecord[];
  pages: number;
  reader: 'selectors' | 'model';
  mismatches?: number;
}

const normalize = (r: RawRecord) => JSON.stringify(Object.values(r).map((v) => v.trim()));

export function countMismatches(expected: RawRecord[], actual: RawRecord[]): number {
  const seen = new Set(actual.map(normalize));
  return (
    expected.filter((r) => !seen.has(normalize(r))).length +
    Math.max(0, actual.length - expected.length)
  );
}

export class DemoSite {
  constructor(
    private readonly page: Page,
    private readonly baseUrl: string,
    private readonly extractRows?: ExtractRows,
  ) {}

  private async open(path: string): Promise<void> {
    const res = await this.page.goto(this.baseUrl + path);
    if (!res?.ok()) throw new Error(`${path} returned ${res?.status()}`);
  }

  async login(username: string, password: string): Promise<void> {
    await this.page.goto(`${this.baseUrl}/login`);
    await this.page.getByTestId('username').fill(username);
    await this.page.getByTestId('password').fill(password);
    await this.page.getByTestId('login-submit').click();
    await this.page.waitForLoadState('domcontentloaded');
    if (new URL(this.page.url()).pathname === '/login') throw new AuthError('Invalid credentials');
  }

  async readPage(n: number): Promise<PageRead> {
    await this.open(`/records?page=${n}`);
    const pages = Number(await this.page.getByTestId('pager').getAttribute('data-pages'));
    const rows = await this.readRows().catch((err: unknown) => {
      if (!this.extractRows) throw err;
      console.warn(`Selectors failed on page ${n}, reading with the model: ${errorMessage(err)}`);
    });
    if (!this.extractRows) return { rows: rows ?? [], pages, reader: 'selectors' };
    if (!rows) return { rows: await this.extractRows(this.page), pages, reader: 'model' };

    const extracted = await this.extractRows(this.page).catch((err: unknown) => {
      console.warn(`Model extraction failed on page ${n}: ${errorMessage(err)}`);
    });
    const mismatches = extracted ? countMismatches(rows, extracted) : undefined;
    if (mismatches) console.warn(`Model and selectors differ on page ${n}: ${mismatches} row(s)`);
    return { rows, pages, reader: 'selectors', mismatches };
  }

  private async readRows(): Promise<RawRecord[]> {
    const cells = await this.page
      .getByTestId('record-row')
      .evaluateAll((rows) =>
        rows.map((row) =>
          Array.from(row.querySelectorAll('[data-col]')).map((td) => [
            td.getAttribute('data-col') ?? '',
            td.textContent ?? '',
          ]),
        ),
      );
    if (cells.length === 0) throw new Error('No table rows found');
    return cells.map((c) => RawRecord.parse(Object.fromEntries(c)));
  }

  async readField(recordId: string, field: EditableField): Promise<string> {
    await this.open(`${recordPath(recordId)}/edit`);
    return this.page.getByTestId(`field-${field}`).inputValue();
  }

  async updateField(recordId: string, field: EditableField, value: string): Promise<void> {
    await this.open(`${recordPath(recordId)}/edit`);
    await this.page.getByTestId(`field-${field}`).fill(value);
    await Promise.all([
      this.page.waitForURL(/\/records(\?.*)?$/),
      this.page.getByTestId('save').click(),
    ]);
  }
}
