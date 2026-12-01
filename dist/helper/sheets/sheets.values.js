// src/helper/sheets/sheets.values.ts 
// SHEETS: turns a stored quote into the values for the labelled columns. Only values that exist are
// returned: the system never writes a blank over a cell.
import { DateTime } from "luxon";
import { SHEET_ZONE } from "./sheets.config.js";
/** "QU-302279_Rev1" -> "QU-302279". Same rule the quote sync uses; case and spaces ignored. */
export const baseQuoteNumber = (raw) => String(raw ?? "").trim().replace(/_Rev\d+$/i, "").trim().toUpperCase();
/** Unique, non-empty item codes from the quote lines, in order: "PMDD, TSS - Black, Train-MS". */
export function itemCodes(lines) {
    if (!Array.isArray(lines))
        return "";
    const out = [];
    for (const l of lines) {
        const code = String(l?.ItemCode ?? "").trim();
        if (code && !out.includes(code))
            out.push(code);
    }
    return out.join(", ");
}
/** The expiry as a calendar date "2026-02-24". Read in Johannesburg time so a server in another zone cannot shift the day. */
export function expiryYmd(iso) {
    if (typeof iso !== "string" || !iso)
        return null;
    const dt = DateTime.fromISO(iso, { zone: "utc" }).setZone(SHEET_ZONE);
    return dt.isValid ? dt.toFormat("yyyy-MM-dd") : null;
}
/** The number Google Sheets keeps for a date (days since 30 Dec 1899). */
export function dateSerial(ymd) {
    const [y, m, d] = ymd.split("-").map(Number);
    return Math.round((Date.UTC(y, m - 1, d) - Date.UTC(1899, 11, 30)) / 86400000);
}
const str = (v) => (v === null || v === undefined ? "" : String(v).trim());
export function desiredValues(q) {
    const out = {};
    const set = (tag, v) => {
        if (v !== null && v !== "")
            out[tag] = v;
    };
    set("Quote Nr", str(q.quoteRevisionLabel) || str(q.quoteNumber));
    set("Customer", str(q.customerName));
    set("Quote Expirey", expiryYmd(q.quoteExpireyDate));
    set("Quote Title", str(q.title));
    set("Quote Total", typeof q.quTotal === "number" && Number.isFinite(q.quTotal) ? q.quTotal : null);
    set("PO Number", str(q.PoNumber));
    set("Business Unit", str(q.businessUnitvalue));
    set("ItemCode", itemCodes(q.lineItems));
    return out;
}
