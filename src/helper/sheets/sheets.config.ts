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

export const FIRST_DATA_ROW = 3; // row 1 = labels, row 2 = headers
export const SHEET_ZONE = 'Africa/Johannesburg';

export const WRITE_GAP_MS = 5_000; // pause between jobs: Google allows about 60 requests a minute
