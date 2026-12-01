// src/helper/sheets/sheets.rows.ts 
// SHEETS: which row belongs to a quote.
//   1. A row whose hidden ID cell equals the quote's Xero ID (every quote created after go-live).
//   2. Otherwise a row with NO ID yet whose quote number matches, ignoring _Rev (rows that were
//      already in the sheet). Its ID gets stamped on the first update.
//   3. Otherwise the quote is new: it goes in the next free row.
// Two possible rows is never guessed: it is reported and skipped.
import { FIRST_DATA_ROW } from "./sheets.config.js";
import { baseQuoteNumber } from "./sheets.values.js";
export const cellText = (v) => (v === null || v === undefined ? "" : String(v).trim());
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
        return { kind: "ambiguous", rowNumbers: byNumber, reason: `quote number ${want} is on several rows` };
    return { kind: "append" };
}
/** The row after the last one that holds a quote number or ID (never above the first data row). */
export function nextFreeRow(rows, map) {
    const nrCol = map.cols["Quote Nr"];
    let last = FIRST_DATA_ROW - 1;
    for (let i = FIRST_DATA_ROW - 1; i < rows.length; i++) {
        const row = rows[i] ?? [];
        if (cellText(row[nrCol]) !== "" || (map.idCol !== null && cellText(row[map.idCol]) !== ""))
            last = i + 1;
    }
    return last + 1;
}
