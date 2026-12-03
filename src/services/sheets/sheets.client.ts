// src/services/sheets/sheets.client.ts
// SHEETS: the only file that talks to Google. Everything else uses the SheetApi interface, so the
// logic can be tested without Google. The tab is found from its gid (it never changes when a tab is
// renamed). Text is written RAW so a value like "=SUM(..)" from Xero can never run as a formula.
import 'dotenv/config';
import { google, type sheets_v4 } from 'googleapis';
import {
  EXPIRY_DATE_PATTERN,
  FIRST_DATA_ROW,
  ID_LABEL,
  SHEET_FONT,
  SHEET_FONT_SIZE,
} from '../../helper/sheets/sheets.config';
import { colLetter } from '../../helper/sheets/sheets.labels';
import type { CellWrite } from '../../helper/sheets/sheets.plan';
import type { CellValue } from '../../helper/sheets/sheets.values';

export interface TabInfo {
  title: string;
  sheetId: number;
  columnCount: number;
  rowCount?: number;
}

export interface SheetApi {
  tab(): Promise<TabInfo>;
  readGrid(tab: TabInfo): Promise<CellValue[][]>;
  readRow(tab: TabInfo, rowNumber: number): Promise<CellValue[]>;
  /** The sheet's dropdown list for a column, or null when it has none. */
  dropdown(tab: TabInfo, col: number): Promise<string[] | null>;
  write(tab: TabInfo, writes: CellWrite[]): Promise<void>;
  /** Arial 10 on the filled columns, and the long date format on the expiry column. Safe to repeat. */
  ensureFormat?(tab: TabInfo, cols: number[], dateCol: number | undefined): Promise<void>;
  /**
   * Inserts a new row at insertAt (1-based). When sourceRow is given (its number BEFORE the insert), that row is
   * copied into the new one: values, formulas, formats, drop-downs and checkboxes.
   */
  insertRowCopy(tab: TabInfo, insertAt: number, sourceRow: number | null): Promise<void>;
  /** Adds the hidden Xero ID column at the end and returns its index. */
  addIdColumn(tab: TabInfo): Promise<number>;
}

const q = (title: string) => `'${title.replace(/'/g, "''")}'`;
const TTL = 10 * 60_000;

export function createSheetApi(env: NodeJS.ProcessEnv = process.env): SheetApi {
  const spreadsheetId = env.GOOGLE_SHEET_ID!;
  const gid = Number(env.GOOGLE_SHEET_GID);
  const credentials = JSON.parse(
    Buffer.from(env.GOOGLE_SERVICE_ACCOUNT_B64!, 'base64').toString('utf8')
  );
  const auth = new google.auth.GoogleAuth({
    credentials,
    scopes: ['https://www.googleapis.com/auth/spreadsheets'],
  });
  const sheets = google.sheets({ version: 'v4', auth });

  let tabCache: { at: number; tab: TabInfo } | null = null;
  const dropdowns = new Map<string, { at: number; values: string[] | null }>();
  const formatted = new Set<string>(); // formatting is applied once per server start

  return {
    async tab() {
      if (tabCache && Date.now() - tabCache.at < TTL) return tabCache.tab;
      const res = await sheets.spreadsheets.get({
        spreadsheetId,
        fields: 'sheets(properties(sheetId,title,gridProperties(columnCount,rowCount)))',
      });
      const p = res.data.sheets?.map((s) => s.properties).find((x) => x?.sheetId === gid);
      if (!p || p.title == null) throw new Error(`No tab with gid ${gid} in the Google Sheet`);
      const tab = {
        title: p.title,
        sheetId: gid,
        columnCount: p.gridProperties?.columnCount ?? 0,
        rowCount: p.gridProperties?.rowCount ?? 1000,
      };
      tabCache = { at: Date.now(), tab };
      return tab;
    },

    async readGrid(tab) {
      const res = await sheets.spreadsheets.values.get({
        spreadsheetId,
        range: q(tab.title),
        valueRenderOption: 'UNFORMATTED_VALUE',
      });
      return (res.data.values ?? []) as CellValue[][];
    },

    async readRow(tab, rowNumber) {
      const res = await sheets.spreadsheets.values.get({
        spreadsheetId,
        range: `${q(tab.title)}!${rowNumber}:${rowNumber}`,
        valueRenderOption: 'UNFORMATTED_VALUE',
      });
      return ((res.data.values ?? [[]])[0] ?? []) as CellValue[];
    },

    async dropdown(tab, col) {
      const key = `${tab.title}:${col}`;
      const hit = dropdowns.get(key);
      if (hit && Date.now() - hit.at < TTL) return hit.values;
      const res = await sheets.spreadsheets.get({
        spreadsheetId,
        ranges: [`${q(tab.title)}!${colLetter(col)}${FIRST_DATA_ROW}`],
        fields: 'sheets(data(rowData(values(dataValidation))))',
      });
      const dv = res.data.sheets?.[0]?.data?.[0]?.rowData?.[0]?.values?.[0]?.dataValidation;
      const values =
        dv?.condition?.type === 'ONE_OF_LIST'
          ? (dv.condition.values ?? [])
              .map((v) => String(v.userEnteredValue ?? '').trim())
              .filter(Boolean)
          : null;
      dropdowns.set(key, { at: Date.now(), values });
      return values;
    },

    async write(tab, writes) {
      const send = async (valueInputOption: 'RAW' | 'USER_ENTERED', items: CellWrite[]) => {
        if (items.length === 0) return;
        await sheets.spreadsheets.values.batchUpdate({
          spreadsheetId,
          requestBody: {
            valueInputOption,
            data: items.map((w) => ({
              range: `${q(tab.title)}!${colLetter(w.col)}${w.row}`,
              values: [[w.value]],
            })),
          },
        });
      };
      await send(
        'RAW',
        writes.filter((w) => w.kind === 'text')
      );
      await send(
        'USER_ENTERED',
        writes.filter((w) => w.kind !== 'text')
      ); // dates and numbers keep the cell's format
    },

    async ensureFormat(tab, cols, dateCol) {
      const key = `${tab.title}:${[...cols].sort((a, b) => a - b).join(',')}:${dateCol ?? ''}`;
      if (formatted.has(key)) return;
      const range = (c: number) => ({
        sheetId: tab.sheetId,
        startRowIndex: FIRST_DATA_ROW - 1,
        endRowIndex: tab.rowCount ?? 1000,
        startColumnIndex: c,
        endColumnIndex: c + 1,
      });
      const requests = cols.map((c) =>
        c === dateCol
          ? {
              repeatCell: {
                range: range(c),
                cell: {
                  userEnteredFormat: {
                    textFormat: { fontFamily: SHEET_FONT, fontSize: SHEET_FONT_SIZE },
                    numberFormat: { type: 'DATE', pattern: EXPIRY_DATE_PATTERN },
                    horizontalAlignment: 'LEFT',
                  },
                },
                fields:
                  'userEnteredFormat.textFormat.fontFamily,userEnteredFormat.textFormat.fontSize,userEnteredFormat.numberFormat,userEnteredFormat.horizontalAlignment',
              },
            }
          : {
              repeatCell: {
                range: range(c),
                cell: {
                  userEnteredFormat: {
                    textFormat: { fontFamily: SHEET_FONT, fontSize: SHEET_FONT_SIZE },
                  },
                },
                fields:
                  'userEnteredFormat.textFormat.fontFamily,userEnteredFormat.textFormat.fontSize',
              },
            }
      );
      await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
      formatted.add(key);
    },

    async insertRowCopy(tab, insertAt, sourceRow) {
      const requests: sheets_v4.Schema$Request[] = [
        {
          insertDimension: {
            range: {
              sheetId: tab.sheetId,
              dimension: 'ROWS',
              startIndex: insertAt - 1,
              endIndex: insertAt,
            },
            inheritFromBefore: false,
          },
        },
      ];
      if (sourceRow !== null) {
        const src = (sourceRow >= insertAt ? sourceRow + 1 : sourceRow) - 1; // rows at or below the insert point move down one
        const width = Math.max(tab.columnCount, 1);
        requests.push({
          copyPaste: {
            source: {
              sheetId: tab.sheetId,
              startRowIndex: src,
              endRowIndex: src + 1,
              startColumnIndex: 0,
              endColumnIndex: width,
            },
            destination: {
              sheetId: tab.sheetId,
              startRowIndex: insertAt - 1,
              endRowIndex: insertAt,
              startColumnIndex: 0,
              endColumnIndex: width,
            },
            pasteType: 'PASTE_NORMAL',
            pasteOrientation: 'NORMAL',
          },
        });
      }
      await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
    },

    async addIdColumn(tab) {
      const col = tab.columnCount;
      await sheets.spreadsheets.batchUpdate({
        spreadsheetId,
        requestBody: {
          requests: [
            { appendDimension: { sheetId: tab.sheetId, dimension: 'COLUMNS', length: 1 } },
            {
              updateDimensionProperties: {
                range: {
                  sheetId: tab.sheetId,
                  dimension: 'COLUMNS',
                  startIndex: col,
                  endIndex: col + 1,
                },
                properties: { hiddenByUser: true },
                fields: 'hiddenByUser',
              },
            },
          ],
        },
      });
      await sheets.spreadsheets.values.update({
        spreadsheetId,
        range: `${q(tab.title)}!${colLetter(col)}1`,
        valueInputOption: 'RAW',
        requestBody: { values: [[ID_LABEL]] },
      });
      tabCache = null;
      return col;
    },
  };
}
