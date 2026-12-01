// src/helper/sheets/sheets.rows.ts
// SHEETS: which row belongs to a quote.
//   1. A row whose hidden ID cell equals the quote's Xero ID (every quote created after go-live).
//   2. Otherwise a row with NO ID yet whose quote number matches, ignoring _Rev (rows that were
//      already in the sheet). Its ID gets stamped on the first update.
//   3. Otherwise the quote is new: it goes in the next free row.
// Two possible rows is never guessed: it is reported and skipped.
import { FIRST_DATA_ROW } from './sheets.config';
import type { ColumnMap } from './sheets.labels';
import { baseQuoteNumber, type CellValue } from './sheets.values';

export const cellText = (v: CellValue): string =>
  v === null || v === undefined ? '' : String(v).trim();

export type RowMatch =
  | { kind: 'found'; rowNumber: number; by: 'id' | 'number' }
  | { kind: 'append' }
  | { kind: 'ambiguous'; rowNumbers: number[]; reason: string };

export function findRow(
  rows: readonly (readonly CellValue[])[],
  map: Pick<ColumnMap, 'cols' | 'idCol'>,
  quote: { quoteId: string; quoteNumber: string }
): RowMatch {
  const nrCol = map.cols['Quote Nr'];
  if (nrCol === undefined) throw new Error('Quote Nr column not found');
  const want = baseQuoteNumber(quote.quoteNumber);

  const byId: number[] = [];
  const byNumber: number[] = [];
  for (let i = FIRST_DATA_ROW - 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    const id = map.idCol === null ? '' : cellText(row[map.idCol]);
    if (id !== '' && id === quote.quoteId) byId.push(i + 1);
    else if (id === '' && want !== '' && baseQuoteNumber(row[nrCol]) === want) byNumber.push(i + 1);
  }

  if (byId.length === 1) return { kind: 'found', rowNumber: byId[0], by: 'id' };
  if (byId.length > 1)
    return { kind: 'ambiguous', rowNumbers: byId, reason: 'the same Xero ID is on several rows' };
  if (byNumber.length === 1) return { kind: 'found', rowNumber: byNumber[0], by: 'number' };
  if (byNumber.length > 1)
    return {
      kind: 'ambiguous',
      rowNumbers: byNumber,
      reason: `quote number ${want} is on several rows`,
    };
  return { kind: 'append' };
}

/** The row after the last one that holds a quote number or ID (never above the first data row). */
export function nextFreeRow(
  rows: readonly (readonly CellValue[])[],
  map: Pick<ColumnMap, 'cols' | 'idCol'>
): number {
  const nrCol = map.cols['Quote Nr'] as number;
  let last = FIRST_DATA_ROW - 1;
  for (let i = FIRST_DATA_ROW - 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    if (cellText(row[nrCol]) !== '' || (map.idCol !== null && cellText(row[map.idCol]) !== ''))
      last = i + 1;
  }
  return last + 1;
}
