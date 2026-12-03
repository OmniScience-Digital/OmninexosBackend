// src/helper/sheets/sheets.config.ts
// SHEETS: settings for writing Xero quotes into the Google Sheet tracker. See SHEETS.md.
//
// Needs three env values (GOOGLE_SHEET_ID, GOOGLE_SHEET_GID, GOOGLE_SERVICE_ACCOUNT_B64).
// GOOGLE_SHEET_MODE chooses what happens: unset or "dry" = only log what WOULD be written, "live" =
// really write. Turn "live" on in ONE environment only (two servers writing would duplicate rows).

export type SheetMode = 'off' | 'dry' | 'live';

const REQUIRED = ['GOOGLE_SHEET_ID', 'GOOGLE_SHEET_GID', 'GOOGLE_SERVICE_ACCOUNT_B64'];

export const missingSheetVars = (env: NodeJS.ProcessEnv = process.env): string[] =>
  REQUIRED.filter((n) => !env[n]);

export const sheetMode = (env: NodeJS.ProcessEnv = process.env): SheetMode =>
  missingSheetVars(env).length > 0 ? 'off' : env.GOOGLE_SHEET_MODE === 'live' ? 'live' : 'dry';

/** Row 1 holds the labels, e.g. "Inserted by Omni-Nexos [Quote Nr]". The text in [] is the key. */
export const FIELD_TAGS = [
  'Quote Nr',
  'Business Unit',
  'Customer',
  'Quote Expirey', // spelled as in the sheet
  'Quote Title',
  'Quote Total',
  'PO Number',
  'ItemCode',
] as const;
export type FieldTag = (typeof FIELD_TAGS)[number];

/** The hidden column holding each new quote's Xero ID. Created automatically in live mode if missing. */
export const ID_TAG = 'Xero ID';
export const ID_LABEL = 'Omni-Nexos [Xero ID]';

/** How the columns the system fills look. Applied once per server start, only to those columns. */
export const SHEET_FONT = 'Arial';
export const SHEET_FONT_SIZE = 10;
export const EXPIRY_DATE_PATTERN = 'd mmmm yyyy'; // shows 2026-12-14 as "14 December 2026" (the cell stays a real date)

/**
 * Payment terms: every quote carries one dedicated line in Xero; column K gets that line's DESCRIPTION.
 * The line is found by its item code, set in .env as PAYMENT_TERMS_ITEM_CODE (case, spaces and underscores
 * are ignored when comparing, so "00-001-0001_Rev_0" matches "00-001-0001_rev0").
 */
export const paymentTermsItemCode = (env: NodeJS.ProcessEnv = process.env): string | null =>
  env.PAYMENT_TERMS_ITEM_CODE?.trim() || null;

/** A row with this word in its Quote Nr cell is the blank template new quotes are copied from. Never used for a quote. */
export const TEMPLATE_MARKER = 'TEMPLATE';

export const FIRST_DATA_ROW = 3; // row 1 = labels, row 2 = headers
export const SHEET_ZONE = 'Africa/Johannesburg';

export const WRITE_GAP_MS = 5_000; // pause between jobs: Google allows about 60 requests a minute
