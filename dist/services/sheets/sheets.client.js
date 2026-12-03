// src/services/sheets/sheets.client.ts
// SHEETS: the only file that talks to Google. Everything else uses the SheetApi interface, so the
// logic can be tested without Google. The tab is found from its gid (it never changes when a tab is
// renamed). Text is written RAW so a value like "=SUM(..)" from Xero can never run as a formula.
import "dotenv/config";
import { google } from "googleapis";
import { EXPIRY_DATE_PATTERN, FIRST_DATA_ROW, ID_LABEL, SHEET_FONT, SHEET_FONT_SIZE, } from "../../helper/sheets/sheets.config.js";
import { colLetter } from "../../helper/sheets/sheets.labels.js";
const q = (title) => `'${title.replace(/'/g, "''")}'`;
const TTL = 10 * 60000;
export function createSheetApi(env = process.env) {
    const spreadsheetId = env.GOOGLE_SHEET_ID;
    const gid = Number(env.GOOGLE_SHEET_GID);
    const credentials = JSON.parse(Buffer.from(env.GOOGLE_SERVICE_ACCOUNT_B64, "base64").toString("utf8"));
    const auth = new google.auth.GoogleAuth({
        credentials,
        scopes: ["https://www.googleapis.com/auth/spreadsheets"],
    });
    const sheets = google.sheets({ version: "v4", auth });
    let tabCache = null;
    const dropdowns = new Map();
    const formatted = new Set(); // formatting is applied once per server start
    return {
        async tab() {
            if (tabCache && Date.now() - tabCache.at < TTL)
                return tabCache.tab;
            const res = await sheets.spreadsheets.get({
                spreadsheetId,
                fields: "sheets(properties(sheetId,title,gridProperties(columnCount,rowCount)))",
            });
            const p = res.data.sheets?.map((s) => s.properties).find((x) => x?.sheetId === gid);
            if (!p || p.title == null)
                throw new Error(`No tab with gid ${gid} in the Google Sheet`);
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
                valueRenderOption: "UNFORMATTED_VALUE",
            });
            return (res.data.values ?? []);
        },
        async readRow(tab, rowNumber) {
            const res = await sheets.spreadsheets.values.get({
                spreadsheetId,
                range: `${q(tab.title)}!${rowNumber}:${rowNumber}`,
                valueRenderOption: "UNFORMATTED_VALUE",
            });
            return ((res.data.values ?? [[]])[0] ?? []);
        },
        async dropdown(tab, col) {
            const key = `${tab.title}:${col}`;
            const hit = dropdowns.get(key);
            if (hit && Date.now() - hit.at < TTL)
                return hit.values;
            const res = await sheets.spreadsheets.get({
                spreadsheetId,
                ranges: [`${q(tab.title)}!${colLetter(col)}${FIRST_DATA_ROW}`],
                fields: "sheets(data(rowData(values(dataValidation))))",
            });
            const dv = res.data.sheets?.[0]?.data?.[0]?.rowData?.[0]?.values?.[0]?.dataValidation;
            const values = dv?.condition?.type === "ONE_OF_LIST"
                ? (dv.condition.values ?? [])
                    .map((v) => String(v.userEnteredValue ?? "").trim())
                    .filter(Boolean)
                : null;
            dropdowns.set(key, { at: Date.now(), values });
            return values;
        },
        async write(tab, writes) {
            const send = async (valueInputOption, items) => {
                if (items.length === 0)
                    return;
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
            await send("RAW", writes.filter((w) => w.kind === "text"));
            await send("USER_ENTERED", writes.filter((w) => w.kind !== "text")); // dates and numbers keep the cell's format
        },
        async ensureFormat(tab, cols, dateCol) {
            const key = `${tab.title}:${[...cols].sort((a, b) => a - b).join(",")}:${dateCol ?? ""}`;
            if (formatted.has(key))
                return;
            const range = (c) => ({
                sheetId: tab.sheetId,
                startRowIndex: FIRST_DATA_ROW - 1,
                endRowIndex: tab.rowCount ?? 1000,
                startColumnIndex: c,
                endColumnIndex: c + 1,
            });
            const requests = cols.map((c) => c === dateCol
                ? {
                    repeatCell: {
                        range: range(c),
                        cell: {
                            userEnteredFormat: {
                                textFormat: { fontFamily: SHEET_FONT, fontSize: SHEET_FONT_SIZE },
                                numberFormat: { type: "DATE", pattern: EXPIRY_DATE_PATTERN },
                                horizontalAlignment: "LEFT",
                            },
                        },
                        fields: "userEnteredFormat.textFormat.fontFamily,userEnteredFormat.textFormat.fontSize,userEnteredFormat.numberFormat,userEnteredFormat.horizontalAlignment",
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
                        fields: "userEnteredFormat.textFormat.fontFamily,userEnteredFormat.textFormat.fontSize",
                    },
                });
            await sheets.spreadsheets.batchUpdate({ spreadsheetId, requestBody: { requests } });
            formatted.add(key);
        },
        async insertRowCopy(tab, insertAt, sourceRow) {
            const requests = [
                {
                    insertDimension: {
                        range: {
                            sheetId: tab.sheetId,
                            dimension: "ROWS",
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
                        pasteType: "PASTE_NORMAL",
                        pasteOrientation: "NORMAL",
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
                        { appendDimension: { sheetId: tab.sheetId, dimension: "COLUMNS", length: 1 } },
                        {
                            updateDimensionProperties: {
                                range: {
                                    sheetId: tab.sheetId,
                                    dimension: "COLUMNS",
                                    startIndex: col,
                                    endIndex: col + 1,
                                },
                                properties: { hiddenByUser: true },
                                fields: "hiddenByUser",
                            },
                        },
                    ],
                },
            });
            await sheets.spreadsheets.values.update({
                spreadsheetId,
                range: `${q(tab.title)}!${colLetter(col)}1`,
                valueInputOption: "RAW",
                requestBody: { values: [[ID_LABEL]] },
            });
            tabCache = null;
            return col;
        },
    };
}
