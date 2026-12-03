// src/helper/sheets/sheets.rows.ts
// SHEETS: which row belongs to a quote.
//   1. A row whose hidden ID cell equals the quote's Xero ID (every quote created after go-live).
//   2. Otherwise a row with NO ID yet whose quote number matches, ignoring _Rev (rows that were
//      already in the sheet). Its ID gets stamped on the first update.
//   3. Otherwise the quote is new: it goes in the next free row.
// Two possible rows is never guessed: it is reported and skipped.
import { FIRST_DATA_ROW, TEMPLATE_MARKER } from './sheets.config';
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

/** The row (1-based) whose Quote Nr cell says TEMPLATE, or null. */
export function findTemplateRow(
  rows: readonly (readonly CellValue[])[],
  map: Pick<ColumnMap, 'cols'>
): number | null {
  const nr = map.cols['Quote Nr'];
  if (nr === undefined) return null;
  for (let i = FIRST_DATA_ROW - 1; i < rows.length; i++)
    if (cellText(rows[i]?.[nr]).toUpperCase() === TEMPLATE_MARKER) return i + 1;
  return null;
}

/**
 * Where a NEW quote goes: always at the top.
 *  - template: a blank TEMPLATE row exists. The new row is inserted directly below it and copies it, so the
 *    checkboxes, formulas, drop-downs and the monthly timing value start right and the template is never used.
 *  - top: no template. The new row is inserted at the first data row and copies the current top row as it is.
 *  - empty: the first data row is empty, so the quote simply goes there.
 */
export type NewRowPlan =
  | { mode: 'template'; insertAt: number; sourceRow: number }
  | { mode: 'top'; insertAt: number; sourceRow: number }
  | { mode: 'empty'; insertAt: number };

export function planNewRow(
  rows: readonly (readonly CellValue[])[],
  map: Pick<ColumnMap, 'cols'>
): NewRowPlan {
  const template = findTemplateRow(rows, map);
  if (template !== null) return { mode: 'template', insertAt: template + 1, sourceRow: template };
  const top = rows[FIRST_DATA_ROW - 1] ?? [];
  if (top.some((c) => cellText(c) !== ''))
    return { mode: 'top', insertAt: FIRST_DATA_ROW, sourceRow: FIRST_DATA_ROW };
  return { mode: 'empty', insertAt: FIRST_DATA_ROW };
}
