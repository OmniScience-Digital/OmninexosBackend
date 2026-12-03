// src/services/sheets/sheets.sync.service.ts
// SHEETS: writes one Xero quote into the Google Sheet tracker (and keeps old rows in step).
// Dry mode only logs what it WOULD write. Live mode writes, after re-reading the target row to make sure
// it is still the right one (staff may have sorted or inserted rows a moment ago).
import logger from '../../utils/logger';
import { FIRST_DATA_ROW, TEMPLATE_MARKER, type SheetMode } from '../../helper/sheets/sheets.config';
import { mapColumns, colLetter } from '../../helper/sheets/sheets.labels';
import { planWrites, type CellWrite } from '../../helper/sheets/sheets.plan';
import { cellText, findRow, planNewRow, type NewRowPlan } from '../../helper/sheets/sheets.rows';
import {
  baseQuoteNumber,
  desiredValues,
  type CellValue,
  type QuoteRecord,
} from '../../helper/sheets/sheets.values';
import type { SheetApi } from './sheets.client';

export interface SheetSyncDeps {
  api: SheetApi;
  mode: Exclude<SheetMode, 'off'>;
  /** The item code of the payment terms line (PAYMENT_TERMS_ITEM_CODE). Without it column K is left alone. */
  paymentTermsItemCode?: string | null;
  getQuoteById(id: string): Promise<QuoteRecord | null>;
  getQuoteByNumber(baseNumber: string): Promise<QuoteRecord | null>;
  enqueue(quoteId: string): Promise<void>;
  /** A problem a person must look at (two rows for one quote, a broken label). Once per key. */
  onProblem?(key: string, title: string, details: string): Promise<void>;
  onResolved?(key: string): void;
}

export type SyncResult =
  | { action: 'created' | 'updated' | 'dry-run'; row: number; writes: CellWrite[] }
  | { action: 'unchanged'; row: number }
  | { action: 'skipped'; reason: string };

const describe = (w: CellWrite) =>
  `${w.field}: ${JSON.stringify(w.from)} -> ${JSON.stringify(w.value)}`;

export async function syncQuoteToSheet(deps: SheetSyncDeps, quoteId: string): Promise<SyncResult> {
  const quote = await deps.getQuoteById(quoteId);
  if (!quote) return { action: 'skipped', reason: 'quote not found' };
  if (String(quote.quoteStatus ?? '').toUpperCase() === 'DELETED')
    return { action: 'skipped', reason: 'quote is deleted in Xero' };

  const tab = await deps.api.tab();
  let rows = await deps.api.readGrid(tab);
  let map = mapColumns(rows[0] ?? []);
  map.problems.forEach((p) => logger.warn(`[sheets] ${p}`));
  if (map.fatal) {
    const detail = map.problems.join('; ');
    await deps.onProblem?.(
      'sheet:labels',
      'Quote tracker: a row 1 label is missing or duplicated',
      detail
    );
    throw new Error(`Sheet labels are not usable: ${detail}`);
  }

  // The hidden ID column is created once, in live mode only.
  if (map.idCol === null) {
    if (deps.mode === 'live') {
      await deps.api.addIdColumn(tab);
      logger.warn('[sheets] created the hidden Xero ID column');
      rows = await deps.api.readGrid(tab);
      map = mapColumns(rows[0] ?? []);
    } else {
      logger.info('[sheets][dry] would create the hidden Xero ID column');
    }
  }

  const match = findRow(rows, map, quote);
  if (match.kind === 'ambiguous') {
    const where = match.rowNumbers.join(', ');
    const msg = `Quote ${quote.quoteNumber} matches more than one row (${where}): ${match.reason}. Skipped; fix the sheet.`;
    logger.warn(`[sheets] ${msg}`);
    await deps.onProblem?.(
      `sheet:ambiguous:${baseQuoteNumber(quote.quoteNumber)}`,
      `Quote tracker: duplicate rows for ${quote.quoteNumber}`,
      msg
    );
    return { action: 'skipped', reason: msg };
  }

  const nr = map.cols['Quote Nr'] as number;
  let rowNumber: number;
  let current: CellValue[];
  let insertion: NewRowPlan | null = null;

  if (match.kind === 'found') {
    rowNumber = match.rowNumber;
    current = rows[rowNumber - 1] ?? [];
    // Live: confirm the row is still the right one right before writing.
    if (deps.mode === 'live') {
      current = await deps.api.readRow(tab, rowNumber);
      const id = map.idCol === null ? '' : cellText(current[map.idCol]);
      const stillRight =
        match.by === 'id'
          ? id === quote.quoteId
          : id === '' && baseQuoteNumber(current[nr]) === baseQuoteNumber(quote.quoteNumber);
      if (!stillRight)
        throw new Error(
          `Sheet row ${rowNumber} changed while syncing ${quote.quoteNumber}; retrying`
        );
    }
  } else {
    // A new quote always goes in at the top, as a copy of the template row (or of the current top row).
    insertion = planNewRow(rows, map);
    rowNumber = insertion.insertAt;
    current = insertion.mode === 'empty' ? [] : (rows[insertion.sourceRow - 1] ?? []);
    if (insertion.mode === 'top')
      logger.info('[sheets] no TEMPLATE row: the new row copies the current top row as it is');
    if (deps.mode === 'live' && insertion.mode !== 'empty') {
      const fresh = await deps.api.readRow(tab, insertion.sourceRow);
      if (cellText(fresh[nr]) !== cellText(current[nr]))
        throw new Error(
          `Sheet row ${insertion.sourceRow} changed while syncing ${quote.quoteNumber}; retrying`
        );
    }
  }

  const desired = desiredValues(quote, deps.paymentTermsItemCode);
  const bu = map.cols['Business Unit'];
  const allowed =
    desired['Business Unit'] !== undefined && bu !== undefined
      ? await deps.api.dropdown(tab, bu)
      : null;
  const { writes, skipped } = planWrites({
    rowNumber,
    current,
    map,
    quoteId: quote.quoteId,
    desired,
    allowedBusinessUnits: allowed,
    clearMissing: insertion !== null,
  });
  skipped.forEach((s) => logger.warn(`[sheets] ${quote.quoteNumber}: ${s}`));

  if (writes.length === 0) {
    deps.onResolved?.(`sheet:ambiguous:${baseQuoteNumber(quote.quoteNumber)}`);
    return { action: 'unchanged', row: rowNumber };
  }

  const verb = match.kind === 'found' ? 'update' : 'add';
  const where =
    insertion && insertion.mode !== 'empty'
      ? ` (inserted at the top, a copy of row ${insertion.sourceRow})`
      : '';
  if (deps.mode === 'dry') {
    logger.info(
      `[sheets][dry] would ${verb} row ${rowNumber}${where} for ${quote.quoteNumber}: ${writes.map(describe).join(' | ')}`
    );
    return { action: 'dry-run', row: rowNumber, writes };
  }

  if (insertion && insertion.mode !== 'empty')
    await deps.api.insertRowCopy(tab, insertion.insertAt, insertion.sourceRow);
  await deps.api.ensureFormat?.(
    tab,
    Object.values(map.cols) as number[],
    map.cols['Quote Expirey']
  ); // look of the filled columns
  await deps.api.write(tab, writes);
  deps.onResolved?.('sheet-sync');
  deps.onResolved?.(`sheet:ambiguous:${baseQuoteNumber(quote.quoteNumber)}`);
  logger.info(
    `[sheets] ${verb}d row ${rowNumber}${where} for ${quote.quoteNumber}: ${writes.map(describe).join(' | ')}`
  );
  return { action: match.kind === 'found' ? 'updated' : 'created', row: rowNumber, writes };
}

/**
 * Finds rows that have a quote number but no Xero ID yet (rows that were already in the sheet, or that
 * staff typed by hand) and queues the matching quote, so they get filled in and stamped with their ID.
 */
export async function reconcileSheet(
  deps: SheetSyncDeps
): Promise<{ queued: number; notFound: string[]; duplicates: string[] }> {
  const tab = await deps.api.tab();
  const rows = await deps.api.readGrid(tab);
  const map = mapColumns(rows[0] ?? []);
  if (map.fatal) throw new Error(`Sheet labels are not usable: ${map.problems.join('; ')}`);
  const nr = map.cols['Quote Nr'] as number;

  const seen = new Set<string>();
  const notFound: string[] = [];
  const duplicates: string[] = [];
  let queued = 0;
  for (let i = FIRST_DATA_ROW - 1; i < rows.length; i++) {
    const row = rows[i] ?? [];
    const typed = cellText(row[nr]);
    if (!typed || typed.toUpperCase() === TEMPLATE_MARKER) continue; // blank rows and the template row
    if (map.idCol !== null && cellText(row[map.idCol]) !== '') continue; // already linked to a quote
    const base = baseQuoteNumber(typed);
    if (seen.has(base)) {
      duplicates.push(typed);
      continue;
    }
    seen.add(base);
    const quote = await deps.getQuoteByNumber(base);
    if (!quote) {
      notFound.push(`${typed} (row ${i + 1}, column ${colLetter(nr)})`);
      continue;
    }
    await deps.enqueue(quote.quoteId);
    queued++;
  }
  if (notFound.length) logger.warn(`[sheets] no stored quote for: ${notFound.join(', ')}`);
  if (duplicates.length)
    logger.warn(`[sheets] quote number typed on more than one row: ${duplicates.join(', ')}`);
  return { queued, notFound, duplicates };
}
