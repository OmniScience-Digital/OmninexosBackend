// src/helper/sheets/sheets.rows.ts
// SHEETS: which row belongs to a quote.
//   1. A row whose hidden ID cell equals the quote's Xero ID (every quote created after go-live).
//   2. Otherwise a row with NO ID yet whose quote number matches, ignoring _Rev (rows that were
//      already in the sheet). Its ID gets stamped on the first update.
//   3. Otherwise the quote is new: it goes in the next free row.
// Two possible rows is never guessed: it is reported and skipped.
import { FIRST_DATA_ROW, TEMPLATE_MARKER } from "./sheets.config.js";
import { baseQuoteNumber } from "./sheets.values.js";
export const cellText = (v) => v === null || v === undefined ? "" : String(v).trim();
export function findRow(rows, map, quote) {
    const nrCol = map.cols["Quote Nr"];
    if (nrCol === undefined)
        throw new Error("Quote Nr column not found");
    const want = baseQuoteNumber(quote.quoteNumber);
    const byId = [];
    const byNumber = [];
    for (let i = FIRST_DATA_ROW - 1; i < rows.length; i++) {
        const row = rows[i] ?? [];
        const id = map.idCol === null ? "" : cellText(row[map.idCol]);
        if (id !== "" && id === quote.quoteId)
            byId.push(i + 1);
        else if (id === "" && want !== "" && baseQuoteNumber(row[nrCol]) === want)
            byNumber.push(i + 1);
    }
    if (byId.length === 1)
        return { kind: "found", rowNumber: byId[0], by: "id" };
    if (byId.length > 1)
        return { kind: "ambiguous", rowNumbers: byId, reason: "the same Xero ID is on several rows" };
    if (byNumber.length === 1)
        return { kind: "found", rowNumber: byNumber[0], by: "number" };
    if (byNumber.length > 1)
        return {
            kind: "ambiguous",
            rowNumbers: byNumber,
            reason: `quote number ${want} is on several rows`,
        };
    return { kind: "append" };
}
/** The row (1-based) whose Quote Nr cell says TEMPLATE, or null. */
export function findTemplateRow(rows, map) {
    const nr = map.cols["Quote Nr"];
    if (nr === undefined)
        return null;
    for (let i = FIRST_DATA_ROW - 1; i < rows.length; i++)
        if (cellText(rows[i]?.[nr]).toUpperCase() === TEMPLATE_MARKER)
            return i + 1;
    return null;
}
export function planNewRow(rows, map) {
    const template = findTemplateRow(rows, map);
    if (template !== null)
        return { mode: "template", insertAt: template + 1, sourceRow: template };
    const top = rows[FIRST_DATA_ROW - 1] ?? [];
    if (top.some((c) => cellText(c) !== ""))
        return { mode: "top", insertAt: FIRST_DATA_ROW, sourceRow: FIRST_DATA_ROW };
    return { mode: "empty", insertAt: FIRST_DATA_ROW };
}
