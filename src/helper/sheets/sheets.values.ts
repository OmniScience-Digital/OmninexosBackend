// src/helper/sheets/sheets.values.ts
// SHEETS: turns a stored quote into the values for the labelled columns. Only values that exist are
// returned: the system never writes a blank over a cell.
import { DateTime } from 'luxon';
import { SHEET_ZONE, type FieldTag } from './sheets.config';

export type CellValue = string | number | boolean | null | undefined;

/** The part of the stored quote record the sheet uses (see dynamo.quote.repository). */
export interface QuoteRecord {
  quoteId: string;
  quoteNumber: string; // base number, e.g. QU-302279
  quoteRevisionLabel?: string; // latest label, e.g. QU-302279_Rev2
  quoteStatus?: string;
  customerName?: string;
  quoteExpireyDate?: string; // ISO
  title?: string;
  quTotal?: number;
  PoNumber?: string;
  businessUnitvalue?: string;
  lineItems?: unknown;
}

/** "QU-302279_Rev1" -> "QU-302279". Same rule the quote sync uses; case and spaces ignored. */
export const baseQuoteNumber = (raw: unknown): string =>
  String(raw ?? '')
    .trim()
    .replace(/_Rev\d+$/i, '')
    .trim()
    .toUpperCase();

/** Unique, non-empty item codes from the quote lines, in order: "PMDD, TSS - Black, Train-MS". */
export function itemCodes(lines: unknown): string {
  if (!Array.isArray(lines)) return '';
  const out: string[] = [];
  for (const l of lines) {
    const code = String((l as { ItemCode?: unknown })?.ItemCode ?? '').trim();
    if (code && !out.includes(code)) out.push(code);
  }
  return out.join(', ');
}

/** The expiry as a calendar date "2026-02-24". Read in Johannesburg time so a server in another zone cannot shift the day. */
export function expiryYmd(iso: unknown): string | null {
  if (typeof iso !== 'string' || !iso) return null;
  const dt = DateTime.fromISO(iso, { zone: 'utc' }).setZone(SHEET_ZONE);
  return dt.isValid ? dt.toFormat('yyyy-MM-dd') : null;
}

/** The number Google Sheets keeps for a date (days since 30 Dec 1899). */
export function dateSerial(ymd: string): number {
  const [y, m, d] = ymd.split('-').map(Number);
  return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86_400_000);
}

const str = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());

export function desiredValues(q: QuoteRecord): Partial<Record<FieldTag, string | number>> {
  const out: Partial<Record<FieldTag, string | number>> = {};
  const set = (tag: FieldTag, v: string | number | null) => {
    if (v !== null && v !== '') out[tag] = v;
  };
  set('Quote Nr', str(q.quoteRevisionLabel) || str(q.quoteNumber));
  set('Customer', str(q.customerName));
  set('Quote Expirey', expiryYmd(q.quoteExpireyDate));
  set('Quote Title', str(q.title));
  set(
    'Quote Total',
    typeof q.quTotal === 'number' && Number.isFinite(q.quTotal) ? q.quTotal : null
  );
  set('PO Number', str(q.PoNumber));
  set('Business Unit', str(q.businessUnitvalue));
  set('ItemCode', itemCodes(q.lineItems));
  return out;
}
