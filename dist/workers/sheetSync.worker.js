// src/workers/sheetSync.worker.ts
// SHEETS: runs the sheet sync jobs. Nothing happens unless GOOGLE_SHEET_ID, GOOGLE_SHEET_GID and
// GOOGLE_SERVICE_ACCOUNT_B64 are set. Without GOOGLE_SHEET_MODE=live it only logs what it would write.
import "dotenv/config";
import logger from "../utils/logger.js";
import { createWorker } from "../bull/bull.redis.js";
import { enqueueSheetSync, scheduleSheetReconcile } from "../queues/sheetSync.queue.js";
import { createSheetApi } from "../services/sheets/sheets.client.js";
import { reconcileSheet, syncQuoteToSheet, } from "../services/sheets/sheets.sync.service.js";
import { getQuoteById, getQuoteByNumber } from "../repositories/dynamo.quote.repository.js";
import { clearXeroApiEscalation, raiseXeroApiEscalation } from "../helper/tokens/token.helper.js";
import { registerQuoteChangedHandler } from "../helper/sheets/sheet.trigger.js";
import { WRITE_GAP_MS, missingSheetVars, paymentTermsItemCode, sheetMode, } from "../helper/sheets/sheets.config.js";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let api = null;
const deps = (mode) => ({
    api: (api ?? (api = createSheetApi())),
    mode,
    paymentTermsItemCode: paymentTermsItemCode(),
    getQuoteById: (id) => getQuoteById(id),
    getQuoteByNumber: (n) => getQuoteByNumber(n),
    enqueue: enqueueSheetSync,
    onProblem: (key, title, details) => raiseXeroApiEscalation(key, title, details),
    onResolved: clearXeroApiEscalation,
});
if (sheetMode() === "off") {
    logger.info(`[sheets] off. Missing in .env: ${missingSheetVars().join(", ")}`);
}
else {
    logger.info(`[sheets] mode: ${sheetMode()}${sheetMode() === "dry" ? " (only logs what it would write; set GOOGLE_SHEET_MODE=live to write)" : ""}`);
    registerQuoteChangedHandler((id) => void enqueueSheetSync(id).catch((e) => logger.warn("[sheets] could not queue a sync", e)));
    void scheduleSheetReconcile().catch((e) => logger.error("[sheets] could not schedule the reconcile job", e));
}
export const sheetSyncWorker = createWorker("sheet-sync", async (job) => {
    const mode = sheetMode();
    if (mode === "off")
        return;
    if (job.name === "reconcile") {
        const r = await reconcileSheet(deps(mode));
        logger.info(`[sheets] reconcile: ${r.queued} quote(s) queued`);
    }
    else {
        await syncQuoteToSheet(deps(mode), job.data.quoteId);
    }
    await sleep(WRITE_GAP_MS); // stay under Google's per-minute limit
});
sheetSyncWorker.on("failed", (job, err) => {
    if (!job || job.attemptsMade < (job.opts.attempts ?? 1))
        return; // still retrying
    logger.error(`[sheets] job ${job.name} failed for good: ${err.message}`);
    void raiseXeroApiEscalation("sheet-sync", "Quote tracker (Google Sheet) is failing to update", `The sheet could not be updated after ${job.attemptsMade} tries.\n\nLast error: ${err.message}`);
});
