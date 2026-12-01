# Quotes -> Google Sheet tracker

When a quote is created or changed in Xero (or its PO number / business unit arrives from ClickUp), the
server writes it into the tracker, in the columns whose row 1 label says "Inserted by Omni-Nexos [...]":
Quote Nr, Business Unit, Customer, Quote Expirey, Quote Title, Quote Total, PO Number, ItemCode.

## .env
    GOOGLE_SHEET_ID=...               (the long text between /d/ and /edit)
    GOOGLE_SHEET_GID=...              (the number after gid= in the address)
    GOOGLE_SERVICE_ACCOUNT_B64=...    (the service account key as one base64 line)
    GOOGLE_SHEET_MODE=dry             (dry = only log what WOULD be written; live = really write)

Without the first three, nothing runs. Without GOOGLE_SHEET_MODE=live it only logs.

## Rollout
1. Start with `GOOGLE_SHEET_MODE=dry` on a COPY of the sheet. Watch the log: lines like
   `[sheets][dry] would update row 8 for QU-302279: Quote Nr: "QU-302279" -> "QU-302279_Rev1" | ...`
   Check them against rows you know (rows 26 and 27).
2. Point the .env at the real sheet, still dry, and check again.
3. Set `GOOGLE_SHEET_MODE=live` in ONE environment only. Two servers writing would add duplicate rows.
   The first live write creates a hidden last column "Omni-Nexos [Xero ID]".
4. About 30 seconds after each server start, a one-time check fills the rows that were already in the sheet (a quote
   number but no data yet) and stamps their ID. New quotes never need it: the Xero sync adds their row first.

## Rules
* Columns are found by the label text in row 1, never by letter. A missing or duplicated label means that
  column is not written (and is logged). If "[Quote Nr]" is missing, nothing is written and you get a ClickUp task.
* Rows: by Xero ID first. Rows that were already in the sheet are found by quote number with `_Rev` ignored,
  then stamped with the ID. A new quote goes in the next free row. Two possible rows = skipped and reported.
* Only labelled cells are written, one at a time, only when the value changed, and never a blank.
  Business Unit is only written if it is in the sheet's dropdown.
* Text is written as text (a title like "=1+1" is never a formula). Dates and totals are real dates and numbers.
* Quotes deleted in Xero are never added.
* A failed sheet write is retried 6 times, then a tagged ClickUp escalation is raised. It never affects Xero or ClickUp.