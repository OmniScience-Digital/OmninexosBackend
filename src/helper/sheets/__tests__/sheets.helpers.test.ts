// src/helper/sheets/__tests__/sheets.helpers.test.ts  (run with: npx tsx --test "src/**/*.test.ts")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { colLetter, mapColumns, parseTag } from '../sheets.labels';
import {
  baseQuoteNumber,
  dateSerial,
  desiredValues,
  expiryYmd,
  paymentTermsDescription,
} from '../sheets.values';
import { findRow, findTemplateRow, planNewRow } from '../sheets.rows';
import { planWrites } from '../sheets.plan';
import { sheetMode } from '../sheets.config';

const env = (o: Record<string, string>) => o as unknown as NodeJS.ProcessEnv;
const LABELS: Record<number, string> = {
  0: 'Inserted by Omni-Nexos [Quote Nr]',
  1: 'Inserted by Omni-Nexos [Business Unit]',
  3: 'Inserted by Omni-Nexos [Customer]',
  6: 'Inserted by Omni-Nexos [Quote Expirey]',
  7: 'Inserted by Omni-Nexos [Quote Title]',
  8: 'Inserted by Omni-Nexos [Quote Total]',
  9: 'Inserted by Omni-Nexos [PO Number]',
  10: 'Inserted by Omni-Nexos [ItemCode]',
};
const row1 = (over: Record<number, string> = {}, drop: number[] = []) => {
  const r: string[] = Array(12).fill('');
  Object.entries({ ...LABELS, ...over }).forEach(([i, v]) => (r[Number(i)] = v));
  drop.forEach((i) => (r[i] = ''));
  return r;
};

test('mode: off without the three settings, dry by default, live only when asked', () => {
  assert.equal(sheetMode(env({})), 'off');
  const base = { GOOGLE_SHEET_ID: 'x', GOOGLE_SHEET_GID: '1', GOOGLE_SERVICE_ACCOUNT_B64: 'k' };
  assert.equal(sheetMode(env(base)), 'dry');
  assert.equal(sheetMode(env({ ...base, GOOGLE_SHEET_MODE: 'live' })), 'live');
  assert.equal(sheetMode(env({ ...base, GOOGLE_SHEET_MODE: 'yes' })), 'dry');
});

test('labels: every column is found by its label text, wherever it is', () => {
  const m = mapColumns(row1());
  assert.deepEqual(m.cols, {
    'Quote Nr': 0,
    'Business Unit': 1,
    Customer: 3,
    'Quote Expirey': 6,
    'Quote Title': 7,
    'Quote Total': 8,
    'PO Number': 9,
    ItemCode: 10,
  });
  assert.equal(m.fatal, false);
  assert.equal(m.idCol, null);
  // two columns inserted at the front: everything shifts, the mapping follows
  const shifted = mapColumns(['', '', ...row1()]);
  assert.equal(shifted.cols['Quote Nr'], 2);
  assert.equal(shifted.cols['ItemCode'], 12);
});

test('labels: a missing label skips only that column; a missing or duplicated Quote Nr is fatal', () => {
  const noPo = mapColumns(row1({}, [9]));
  assert.equal(noPo.cols['PO Number'], undefined);
  assert.equal(noPo.fatal, false);
  assert.ok(noPo.problems.some((p) => p.includes('PO Number')));
  assert.equal(mapColumns(row1({}, [0])).fatal, true);
  const dup = mapColumns(row1({ 5: 'Inserted by Omni-Nexos [Quote Total]' }));
  assert.equal(dup.cols['Quote Total'], undefined); // appears twice: never guessed
  assert.ok(dup.problems.some((p) => p.includes('appears in columns')));
});

test('labels: [Payment Terms] is accepted as a name for the same column as [ItemCode]', () => {
  assert.equal(
    mapColumns(row1({ 10: 'Inserted by Omni-Nexos [Payment Terms]' })).cols['ItemCode'],
    10
  );
});

test('labels: case and spacing do not matter, the hidden ID label is recognised, other text is ignored', () => {
  const m = mapColumns(row1({ 11: 'Omni-Nexos [Xero ID]', 4: 'plain header [Quote Title]' }));
  assert.equal(m.idCol, 11);
  assert.equal(mapColumns(['inserted BY omni-nexos  [quote   nr]']).cols['Quote Nr'], 0);
  assert.equal(parseTag('Payment terms'), null);
  assert.equal(parseTag('[Quote Nr] without the prefix'), null);
  assert.equal(colLetter(0), 'A');
  assert.equal(colLetter(25), 'Z');
  assert.equal(colLetter(26), 'AA');
  assert.equal(colLetter(29), 'AD');
});

test('quote number: _Rev is ignored on both sides', () => {
  assert.equal(baseQuoteNumber('QU-302279_Rev1'), 'QU-302279');
  assert.equal(baseQuoteNumber(' qu-302279_rev12 '), 'QU-302279');
  assert.equal(baseQuoteNumber('QU-302279'), 'QU-302279');
  assert.notEqual(baseQuoteNumber('QU-30231'), baseQuoteNumber('QU-302315'));
});

test('values: payment terms = the description of the line with the payment terms item code (case, spaces, underscores ignored)', () => {
  const lines = [
    { ItemCode: 'PMDD', Description: 'Project management' },
    { ItemCode: '00-001-0001_rev0', Description: '  50% upfront\n50% on completion ' },
  ];
  assert.equal(
    paymentTermsDescription(lines, '00-001-0001_Rev_0'),
    '50% upfront\n50% on completion'
  );
  assert.equal(
    paymentTermsDescription(lines, '00-001-0001 REV 0'),
    '50% upfront\n50% on completion'
  );
  assert.equal(paymentTermsDescription(lines, '00-001-0001_Rev_1'), ''); // a different code: no match
  assert.equal(paymentTermsDescription(lines, null), ''); // no code configured
  assert.equal(paymentTermsDescription(undefined, '00-001-0001_Rev_0'), '');
  assert.equal(
    paymentTermsDescription(
      [{ ItemCode: '00-001-0001_rev0', Description: '  ' }],
      '00-001-0001_Rev_0'
    ),
    ''
  ); // no description: nothing to write
});

test('values: expiry is the right calendar day whatever the server zone', () => {
  assert.equal(expiryYmd('2026-02-24T00:00:00.000Z'), '2026-02-24'); // server in UTC
  assert.equal(expiryYmd('2026-02-23T22:00:00.000Z'), '2026-02-24'); // server in Johannesburg
  assert.equal(expiryYmd(''), null);
  assert.equal(dateSerial('2026-02-24'), 46077);
});

test('values: only what exists is returned, so nothing is ever blanked', () => {
  const v = desiredValues({
    quoteId: 'a',
    quoteNumber: 'QU-1',
    quoteRevisionLabel: 'QU-1_Rev1',
    quTotal: 0,
    PoNumber: '  ',
    lineItems: [],
  });
  assert.deepEqual(v, { 'Quote Nr': 'QU-1_Rev1', 'Quote Total': 0 });
});

const MAP = mapColumns([...row1(), 'Omni-Nexos [Xero ID]']);
const ID = MAP.idCol as number;
/** A row with the given cells and the Xero ID in the ID column. */
const withId = (cells: string[], id: string) => {
  const r = [...cells];
  while (r.length < ID) r.push('');
  r[ID] = id;
  return r;
};
const grid = (rows: Record<number, string[]>) => {
  const g: string[][] = [row1().concat(['Omni-Nexos [Xero ID]']), []];
  Object.entries(rows).forEach(([n, r]) => (g[Number(n) - 1] = r));
  for (let i = 0; i < g.length; i++) g[i] ??= [];
  return g;
};

test('rows: found by ID first; old rows by number with _Rev ignored; never by number when another quote owns the row', () => {
  const g = grid({
    3: withId(['QU-1'], 'id-1'),
    4: ['QU-2_Rev1'],
    5: withId(['QU-9'], 'other-id'),
  });
  assert.deepEqual(findRow(g, MAP, { quoteId: 'id-1', quoteNumber: 'QU-1_Rev3' }), {
    kind: 'found',
    rowNumber: 3,
    by: 'id',
  });
  assert.deepEqual(findRow(g, MAP, { quoteId: 'new', quoteNumber: 'QU-2' }), {
    kind: 'found',
    rowNumber: 4,
    by: 'number',
  });
  assert.deepEqual(findRow(g, MAP, { quoteId: 'new', quoteNumber: 'QU-9' }), { kind: 'append' }); // row 5 belongs to a different quote
  assert.deepEqual(findRow(g, MAP, { quoteId: 'new', quoteNumber: 'QU-404' }), { kind: 'append' });
});

test('rows: two candidates are reported, never guessed', () => {
  const g = grid({ 3: ['QU-5'], 4: ['QU-5_Rev1'] });
  const m = findRow(g, MAP, { quoteId: 'x', quoteNumber: 'QU-5' });
  assert.equal(m.kind, 'ambiguous');
  const g2 = grid({ 3: withId(['A'], 'same'), 4: withId(['B'], 'same') });
  assert.equal(findRow(g2, MAP, { quoteId: 'same', quoteNumber: 'A' }).kind, 'ambiguous');
});

test('rows: new quotes go at the top: below a TEMPLATE row if there is one, else a copy of the top row, else the empty first row', () => {
  const withTemplate = grid({ 3: ['TEMPLATE'], 4: ['QU-1'] });
  assert.equal(findTemplateRow(withTemplate, MAP), 3);
  assert.deepEqual(planNewRow(withTemplate, MAP), { mode: 'template', insertAt: 4, sourceRow: 3 });
  assert.equal(findTemplateRow(grid({ 5: ['template'] }), MAP), 5); // case does not matter
  assert.deepEqual(planNewRow(grid({ 3: ['QU-1'] }), MAP), {
    mode: 'top',
    insertAt: 3,
    sourceRow: 3,
  });
  assert.deepEqual(
    planNewRow(
      grid({ 3: ['', '', '', '', '', '', '', '', '', '', '', false] as unknown as string[] }),
      MAP
    ),
    { mode: 'top', insertAt: 3, sourceRow: 3 }
  ); // a row of unticked boxes is still a row to copy
  assert.deepEqual(planNewRow(grid({ 8: ['QU-9'] }), MAP), { mode: 'empty', insertAt: 3 });
});

test('plan: writes only changed cells, never blanks, stamps the ID, text stays text', () => {
  const current = ['QU-1', '', '', 'Acme', '', '', 46077, 'Old', 100, 'PO-1', 'A'];
  const { writes } = planWrites({
    rowNumber: 5,
    current,
    map: MAP,
    quoteId: 'id-1',
    desired: {
      'Quote Nr': 'QU-1_Rev1',
      Customer: 'Acme',
      'Quote Expirey': '2026-02-24',
      'Quote Title': '=1+1',
      'Quote Total': 100.5,
      ItemCode: 'A',
    },
  });
  assert.deepEqual(writes.map((w) => w.field).sort(), [
    'Quote Nr',
    'Quote Title',
    'Quote Total',
    'Xero ID',
  ]);
  assert.equal(writes.find((w) => w.field === 'Quote Title')!.kind, 'text'); // written RAW: never a formula
  assert.equal(writes.find((w) => w.field === 'Quote Total')!.kind, 'number');
  const again = planWrites({
    rowNumber: 5,
    current: withId(current.slice(0, 11) as string[], 'id-1'),
    map: MAP,
    quoteId: 'id-1',
    desired: { Customer: 'Acme', 'Quote Expirey': '2026-02-24' },
  });
  assert.deepEqual(again.writes, []);
});

test('plan: a freshly inserted row clears copied labelled values it has nothing new for; an existing row never does', () => {
  const current = ['QU-OLD', '', '', 'Old customer', '', '', '', '', '', 'PO-OLD'];
  const base = {
    rowNumber: 3,
    current,
    map: MAP,
    quoteId: 'i',
    desired: { 'Quote Nr': 'QU-NEW', Customer: 'New customer' } as Record<string, string>,
  };
  const fresh = planWrites({ ...base, clearMissing: true });
  assert.equal(fresh.writes.find((w) => w.field === 'PO Number')!.value, '');
  const existing = planWrites(base);
  assert.equal(
    existing.writes.some((w) => w.field === 'PO Number'),
    false
  );
});

test('plan: business unit must be in the sheet dropdown (case ignored)', () => {
  const p = planWrites({
    rowNumber: 5,
    current: [],
    map: MAP,
    quoteId: 'i',
    desired: { 'Business Unit': 'services' },
    allowedBusinessUnits: ['Services', 'Global'],
  });
  assert.equal(p.writes.find((w) => w.field === 'Business Unit')!.value, 'Services');
  const bad = planWrites({
    rowNumber: 5,
    current: [],
    map: MAP,
    quoteId: 'i',
    desired: { 'Business Unit': 'Mystery' },
    allowedBusinessUnits: ['Services'],
  });
  assert.equal(
    bad.writes.some((w) => w.field === 'Business Unit'),
    false
  );
  assert.equal(bad.skipped.length, 1);
});
