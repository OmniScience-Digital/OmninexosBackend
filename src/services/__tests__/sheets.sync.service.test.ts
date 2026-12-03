// src/services/__tests__/sheets.sync.service.test.ts  (run with: npx tsx --test "src/**/*.test.ts")
// Runs the real sync against a fake in-memory Google Sheet shaped like the tracker.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { reconcileSheet, syncQuoteToSheet, type SheetSyncDeps } from '../sheets.sync.service';
import type { SheetApi } from '../sheets.client';
import type { CellWrite } from '../../helper/sheets/sheets.plan';
import {
  baseQuoteNumber,
  dateSerial,
  type CellValue,
  type QuoteRecord,
} from '../../helper/sheets/sheets.values';

const L = (t: string) => `Inserted by Omni-Nexos [${t}]`;
const col = { nr: 0, bu: 1, cust: 3, exp: 6, title: 7, total: 8, po: 9, items: 10 };

function fakeSheet(
  opts: { offset?: number; dropLabels?: number[]; dropdown?: string[] | null } = {}
) {
  const off = opts.offset ?? 0;
  const grid: CellValue[][] = [];
  const set = (r: number, c: number, v: CellValue) => {
    while (grid.length < r) grid.push([]);
    const row = grid[r - 1];
    while (row.length <= c) row.push('');
    row[c] = v;
  };
  const labels: Record<number, string> = {
    [col.nr]: L('Quote Nr'),
    [col.bu]: L('Business Unit'),
    [col.cust]: L('Customer'),
    [col.exp]: L('Quote Expirey'),
    [col.title]: L('Quote Title'),
    [col.total]: L('Quote Total'),
    [col.po]: L('PO Number'),
    [col.items]: L('ItemCode'),
  };
  for (const [c, v] of Object.entries(labels))
    if (!(opts.dropLabels ?? []).includes(Number(c))) set(1, Number(c) + off, v);
  set(2, col.items + off, 'Payment terms'); // the human header; the label wins
  let columnCount = 29 + off;
  const calls = {
    writes: [] as CellWrite[][],
    addIdColumn: 0,
    readRow: 0,
    formats: [] as { cols: number[]; dateCol: number | undefined }[],
    inserts: [] as { insertAt: number; sourceRow: number | null }[],
  };
  const api: SheetApi = {
    tab: async () => ({ title: 'Overview', sheetId: 1, columnCount }),
    readGrid: async () => structuredClone(grid),
    readRow: async (_t, n) => {
      calls.readRow++;
      return structuredClone(grid[n - 1] ?? []);
    },
    dropdown: async (_t, c) =>
      c === col.bu + off
        ? opts.dropdown === undefined
          ? ['Services', 'Global']
          : opts.dropdown
        : null,
    write: async (_t, writes) => {
      calls.writes.push(writes);
      for (const w of writes)
        set(w.row, w.col, w.kind === 'date' ? dateSerial(String(w.value)) : w.value);
    },
    ensureFormat: async (_t, cols, dateCol) =>
      void calls.formats.push({ cols: [...cols].sort((a, b) => a - b), dateCol }),
    insertRowCopy: async (_t, insertAt, sourceRow) => {
      calls.inserts.push({ insertAt, sourceRow });
      while (grid.length < insertAt - 1) grid.push([]);
      grid.splice(
        insertAt - 1,
        0,
        sourceRow === null ? [] : structuredClone(grid[sourceRow - 1] ?? [])
      );
    },
    addIdColumn: async () => {
      calls.addIdColumn++;
      const c = columnCount++;
      set(1, c, 'Omni-Nexos [Xero ID]');
      return c;
    },
  };
  return { grid, set, api, calls, off };
}

const quote = (over: Partial<QuoteRecord> = {}): QuoteRecord => ({
  quoteId: 'id-1',
  quoteNumber: 'QU-302315',
  quoteRevisionLabel: 'QU-302315',
  quoteStatus: 'SENT',
  customerName: '24 Locks',
  quoteExpireyDate: '2026-02-24T00:00:00.000Z',
  title: 'Fix gate',
  quTotal: 1834.84,
  PoNumber: 'PO-77',
  businessUnitvalue: 'Services',
  lineItems: [
    { ItemCode: 'PMDD', Description: 'Project management' },
    { ItemCode: 'TSS - Black' },
    { ItemCode: '00-001-0001_rev0', Description: '50% upfront, 50% on completion' },
  ],
  ...over,
});

function setup(sheet = fakeSheet(), mode: 'dry' | 'live' = 'live') {
  const quotes = new Map<string, QuoteRecord>();
  const problems: string[] = [];
  const queued: string[] = [];
  const deps: SheetSyncDeps = {
    api: sheet.api,
    mode,
    paymentTermsItemCode: '00-001-0001_Rev_0',
    getQuoteById: async (id) => quotes.get(id) ?? null,
    getQuoteByNumber: async (n) =>
      [...quotes.values()].find((q) => baseQuoteNumber(q.quoteNumber) === n) ?? null,
    enqueue: async (id) => void queued.push(id),
    onProblem: async (k) => void problems.push(k),
    onResolved: () => undefined,
  };
  const add = (q: QuoteRecord) => quotes.set(q.quoteId, q);
  return { ...sheet, deps, quotes, add, problems, queued };
}
const idCol = (s: { off: number }) => 29 + s.off;
const seedExisting = (s: ReturnType<typeof fakeSheet>) => {
  s.set(8, col.nr + s.off, 'QU-302279');
  s.set(8, 4 + s.off, 'typed by hand'); // a column staff own
  s.set(8, 2 + s.off, 'Projects (Group)');
  s.set(12, col.nr + s.off, 'QU-302280_Rev1');
};

test('a new quote goes into the empty first row with every labelled column (payment terms in K) and its hidden ID', async () => {
  const t = setup();
  seedExisting(t);
  t.add(quote());
  const r = await syncQuoteToSheet(t.deps, 'id-1');
  assert.equal(r.action, 'created');
  assert.equal((r as { row: number }).row, 3); // the first data row was empty, so no row is inserted
  assert.equal(t.calls.inserts.length, 0);
  const row = t.grid[2];
  assert.deepEqual(
    [
      row[col.nr],
      row[col.bu],
      row[col.cust],
      row[col.exp],
      row[col.title],
      row[col.total],
      row[col.po],
      row[col.items],
      row[idCol(t)],
    ],
    [
      'QU-302315',
      'Services',
      '24 Locks',
      46077,
      'Fix gate',
      1834.84,
      'PO-77',
      '50% upfront, 50% on completion',
      'id-1',
    ]
  );
  assert.equal(t.calls.addIdColumn, 1);
});

test('a revised quote updates the SAME row: the number is replaced, no second row, nothing else touched', async () => {
  const t = setup();
  seedExisting(t);
  t.add(quote());
  await syncQuoteToSheet(t.deps, 'id-1');
  const rowsBefore = t.grid.length;
  t.set(3, 5, 'staff note'); // a column staff own
  t.add(quote({ quoteRevisionLabel: 'QU-302315_Rev1', quTotal: 2100 }));
  const r = await syncQuoteToSheet(t.deps, 'id-1');
  assert.equal(r.action, 'updated');
  assert.equal(t.grid.length, rowsBefore);
  assert.equal(t.grid[2][col.nr], 'QU-302315_Rev1');
  assert.equal(t.grid[2][col.total], 2100);
  assert.equal(t.grid[2][5], 'staff note');
  assert.deepEqual(t.calls.writes[1].map((w) => w.field).sort(), ['Quote Nr', 'Quote Total']); // only what changed
  t.add(quote({ quoteRevisionLabel: 'QU-302315_Rev2' }));
  await syncQuoteToSheet(t.deps, 'id-1');
  assert.equal(t.grid[2][col.nr], 'QU-302315_Rev2');
});

test('an old row is matched by quote number (with or without _Rev), filled, stamped with its ID, staff columns untouched', async () => {
  const t = setup();
  seedExisting(t);
  t.add(quote({ quoteId: 'id-9', quoteNumber: 'QU-302279', quoteRevisionLabel: 'QU-302279_Rev1' }));
  const r = await syncQuoteToSheet(t.deps, 'id-9');
  assert.equal(r.action, 'updated');
  assert.equal((r as { row: number }).row, 8);
  assert.equal(t.grid[7][col.nr], 'QU-302279_Rev1');
  assert.equal(t.grid[7][4], 'typed by hand');
  assert.equal(t.grid[7][2], 'Projects (Group)');
  assert.equal(t.grid[7][idCol(t)], 'id-9');
  // a row that already says _Rev1 is still found from the base number
  t.add(
    quote({ quoteId: 'id-10', quoteNumber: 'QU-302280', quoteRevisionLabel: 'QU-302280_Rev2' })
  );
  const r2 = await syncQuoteToSheet(t.deps, 'id-10');
  assert.equal((r2 as { row: number }).row, 12);
  // after stamping, staff editing the number cell cannot lose the row
  t.set(8, col.nr, 'something else');
  t.add(
    quote({
      quoteId: 'id-9',
      quoteNumber: 'QU-302279',
      quoteRevisionLabel: 'QU-302279_Rev2',
      title: 'New title',
    })
  );
  const r3 = await syncQuoteToSheet(t.deps, 'id-9');
  assert.equal((r3 as { row: number }).row, 8);
});

test('two rows for one quote number: skipped, reported, nothing written', async () => {
  const t = setup();
  t.set(3, col.nr, 'QU-300000');
  t.set(4, col.nr, 'QU-300000_Rev1');
  t.add(quote({ quoteId: 'id-d', quoteNumber: 'QU-300000' }));
  const r = await syncQuoteToSheet(t.deps, 'id-d');
  assert.equal(r.action, 'skipped');
  assert.equal(t.calls.writes.length, 0);
  assert.ok(t.problems.some((k) => k.startsWith('sheet:ambiguous')));
});

test('a missing label skips only that column; a missing Quote Nr label stops with a report', async () => {
  const noPo = setup(fakeSheet({ dropLabels: [col.po] }));
  noPo.add(quote());
  await syncQuoteToSheet(noPo.deps, 'id-1');
  assert.ok(!noPo.grid[2][col.po]); // PO column untouched
  assert.equal(noPo.grid[2][col.cust], '24 Locks');

  const noNr = setup(fakeSheet({ dropLabels: [col.nr] }));
  noNr.add(quote());
  await assert.rejects(() => syncQuoteToSheet(noNr.deps, 'id-1'), /labels are not usable/);
  assert.ok(noNr.problems.includes('sheet:labels'));
  assert.equal(noNr.calls.writes.length, 0);
});

test('columns inserted in front of the labels: values still land under the right label', async () => {
  const t = setup(fakeSheet({ offset: 2 }));
  t.add(quote());
  await syncQuoteToSheet(t.deps, 'id-1');
  assert.equal(t.grid[2][col.cust + 2], '24 Locks');
  assert.equal(t.grid[2][col.total + 2], 1834.84);
  assert.ok(!t.grid[2][0]); // nothing leaked into the unshifted columns
});

test('dry mode writes nothing and creates no column, but reports what it would do', async () => {
  const t = setup(fakeSheet(), 'dry');
  t.add(quote());
  const r = await syncQuoteToSheet(t.deps, 'id-1');
  assert.equal(r.action, 'dry-run');
  assert.ok((r as { writes: unknown[] }).writes.length >= 8);
  assert.equal(t.calls.writes.length, 0);
  assert.equal(t.calls.addIdColumn, 0);
});

test('a value that is missing in the quote never blanks what staff typed', async () => {
  const t = setup();
  t.set(3, col.nr, 'QU-302315');
  t.set(3, col.po, 'PO typed by staff');
  t.add(quote({ PoNumber: '', businessUnitvalue: '' }));
  await syncQuoteToSheet(t.deps, 'id-1');
  assert.equal(t.grid[2][col.po], 'PO typed by staff');
});

test('a business unit that is not in the sheet dropdown is left alone', async () => {
  const t = setup();
  t.add(quote({ businessUnitvalue: 'Mystery' }));
  await syncQuoteToSheet(t.deps, 'id-1');
  assert.ok(!t.grid[2][col.bu]);
  assert.equal(t.grid[2][col.cust], '24 Locks'); // the rest still written
});

test('if the row changed since it was read, nothing is written and the job retries', async () => {
  const t = setup();
  t.add(quote());
  await syncQuoteToSheet(t.deps, 'id-1'); // row 3 now belongs to id-1
  t.add(quote({ title: 'changed' }));
  const real = t.api.readRow;
  t.api.readRow = async (tab, n) => {
    const r = await real(tab, n);
    r[idCol(t)] = 'someone-else';
    return r;
  };
  const writesBefore = t.calls.writes.length;
  await assert.rejects(() => syncQuoteToSheet(t.deps, 'id-1'), /changed while syncing/);
  assert.equal(t.calls.writes.length, writesBefore);
});

test('syncing an unchanged quote again writes nothing', async () => {
  const t = setup();
  t.add(quote());
  await syncQuoteToSheet(t.deps, 'id-1');
  const r = await syncQuoteToSheet(t.deps, 'id-1');
  assert.equal(r.action, 'unchanged');
  assert.equal(t.calls.writes.length, 1);
});

test('text from Xero is written as text, dates and numbers as real dates and numbers', async () => {
  const t = setup();
  t.add(quote({ title: '=HYPERLINK("http://x")' }));
  await syncQuoteToSheet(t.deps, 'id-1');
  const w = t.calls.writes[0];
  assert.equal(w.find((x) => x.field === 'Quote Title')!.kind, 'text');
  assert.equal(w.find((x) => x.field === 'Quote Expirey')!.kind, 'date');
  assert.equal(w.find((x) => x.field === 'Quote Total')!.kind, 'number');
});

test('deleted or unknown quotes are skipped and never get a row', async () => {
  const t = setup();
  t.add(quote({ quoteStatus: 'DELETED' }));
  assert.equal((await syncQuoteToSheet(t.deps, 'id-1')).action, 'skipped');
  assert.equal((await syncQuoteToSheet(t.deps, 'nope')).action, 'skipped');
  assert.equal(t.calls.writes.length, 0);
});

test('reconcile queues rows that have a number but no ID, and reports unknown or duplicated numbers', async () => {
  const t = setup();
  seedExisting(t); // QU-302279, QU-302280_Rev1
  t.set(1, idCol(t), 'Omni-Nexos [Xero ID]'); // the hidden ID column already exists
  t.set(5, col.nr, 'TEMPLATE'); // the template row is never looked up as a quote
  t.set(14, col.nr, 'QU-999999'); // not a stored quote
  t.set(15, col.nr, 'QU-302279'); // typed twice
  t.set(16, col.nr, 'QU-302315');
  t.set(16, idCol(t), 'id-1'); // already linked: skipped
  t.add(quote({ quoteId: 'id-9', quoteNumber: 'QU-302279' }));
  t.add(quote({ quoteId: 'id-10', quoteNumber: 'QU-302280' }));
  t.add(quote());
  const r = await reconcileSheet(t.deps);
  assert.deepEqual(t.queued.sort(), ['id-10', 'id-9']);
  assert.equal(r.queued, 2);
  assert.equal(r.notFound.length, 1);
  assert.equal(r.duplicates.length, 1);
});

test('the look (Arial 10, long expiry date) is applied to the filled columns only, in live mode only', async () => {
  const live = setup();
  live.add(quote());
  await syncQuoteToSheet(live.deps, 'id-1');
  assert.deepEqual(live.calls.formats, [{ cols: [0, 1, 3, 6, 7, 8, 9, 10], dateCol: col.exp }]); // not the staff columns, not the ID column
  const dry = setup(fakeSheet(), 'dry');
  dry.add(quote());
  await syncQuoteToSheet(dry.deps, 'id-1');
  assert.equal(dry.calls.formats.length, 0);
});

test('with a TEMPLATE row a new quote is inserted directly below it as a copy; the template stays blank and unused', async () => {
  const t = setup();
  t.set(3, col.nr, 'TEMPLATE');
  t.set(3, 11, false); // a checkbox default
  t.set(3, 12, 'this month timing'); // a value staff keep up to date in the template
  seedExisting(t);
  t.add(quote());
  const r = await syncQuoteToSheet(t.deps, 'id-1');
  assert.equal((r as { row: number }).row, 4);
  assert.deepEqual(t.calls.inserts, [{ insertAt: 4, sourceRow: 3 }]);
  assert.equal(t.grid[3][col.nr], 'QU-302315');
  assert.equal(t.grid[3][11], false); // copied from the template
  assert.equal(t.grid[3][12], 'this month timing');
  assert.equal(t.grid[3][idCol(t)], 'id-1');
  assert.equal(t.grid[2][col.nr], 'TEMPLATE'); // the template is untouched
  assert.equal(t.grid[8][col.nr], 'QU-302279'); // existing quotes moved down one row
  // the next quote goes in directly below the template again, above the previous one
  t.add(quote({ quoteId: 'id-2', quoteNumber: 'QU-302316', quoteRevisionLabel: 'QU-302316' }));
  const r2 = await syncQuoteToSheet(t.deps, 'id-2');
  assert.equal((r2 as { row: number }).row, 4);
  assert.equal(t.grid[4][col.nr], 'QU-302315');
});

test('with no TEMPLATE row the new row copies the current top row as it is, but its labelled cells hold only the new quote', async () => {
  const t = setup();
  t.set(3, col.nr, 'QU-OLD');
  t.set(3, 4, 'old site'); // a staff column: copied as it is
  t.set(3, col.po, 'PO-OLD'); // a labelled column: must not stay
  t.add(quote({ PoNumber: '' }));
  const r = await syncQuoteToSheet(t.deps, 'id-1');
  assert.equal((r as { row: number }).row, 3);
  assert.deepEqual(t.calls.inserts, [{ insertAt: 3, sourceRow: 3 }]);
  assert.equal(t.grid[2][4], 'old site');
  assert.equal(t.grid[2][col.po], '');
  assert.equal(t.grid[2][col.nr], 'QU-302315');
  assert.equal(t.grid[3][col.nr], 'QU-OLD'); // the old top row moved down
});

test('payment terms: a quote without the payment terms line, or no code configured, leaves column K alone', async () => {
  const t = setup();
  t.set(3, col.nr, 'QU-302315');
  t.set(3, col.items, 'old terms text');
  t.add(quote({ lineItems: [{ ItemCode: 'PMDD', Description: 'x' }] }));
  await syncQuoteToSheet(t.deps, 'id-1');
  assert.equal(t.grid[2][col.items], 'old terms text');
  t.deps.paymentTermsItemCode = null;
  t.add(quote({ lineItems: [{ ItemCode: '00-001-0001_rev0', Description: 'New terms' }] }));
  await syncQuoteToSheet(t.deps, 'id-1');
  assert.equal(t.grid[2][col.items], 'old terms text');
  t.deps.paymentTermsItemCode = '00-001-0001_Rev_0';
  await syncQuoteToSheet(t.deps, 'id-1');
  assert.equal(t.grid[2][col.items], 'New terms'); // changed in Xero: the sheet follows
});
