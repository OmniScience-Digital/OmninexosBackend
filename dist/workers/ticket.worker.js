// src/workers/ticket.worker.ts  (NEW FILE)
// TICKETING: runs the intake and sync services on their schedules.
import { createWorker } from "../bull/bull.redis.js";
import logger from "../utils/logger.js";
import { clickUpTicketApi } from "../services/clickup/ticket.clickup.service.js";
import { createEscalationTask } from "../services/clickup/clickUpfetch.service.js";
import * as repo from "../repositories/dynamo.ticket.repository.js";
import { processSubmittedTickets, } from "../services/tickets/ticket.intake.service.js";
import { syncOpenTickets } from "../services/tickets/ticket.sync.service.js";
import { ticketCommonDeps, ticketSyncDeps } from "../services/tickets/ticket.deps.js";
import { refreshRoster } from "../services/tickets/ticket.roster.service.js";
import { syncWindowOpen } from "../helper/ticket/cronHours.js";
import { assigneeOverrides, getBusinessCalendar, missingFlowVars, missingRosterVars, notifyOnCreate, numberPad, rosterEnabled, ticketFlowEnabled, } from "../helper/ticket/ticket.config.js";
const intakeDeps = () => ({
    ...ticketCommonDeps(),
    numberPad: numberPad(),
    overrides: assigneeOverrides(),
    notifyOnCreate: notifyOnCreate(),
    raiseEscalation: createEscalationTask,
});
let warnedFlow = false;
const enabled = () => {
    if (ticketFlowEnabled())
        return true;
    if (!warnedFlow) {
        warnedFlow = true;
        logger.warn(`[ticket] flow is off. Missing in .env: ${missingFlowVars().join(", ")}`);
    }
    return false;
};
let warnedRoster = false;
const rosterOn = () => {
    if (rosterEnabled())
        return true;
    if (!warnedRoster) {
        warnedRoster = true;
        logger.warn(`[ticket] people list refresh is off. Missing in .env: ${missingRosterVars().join(", ")}`);
    }
    return false;
};
export const ticketIntakeWorker = createWorker("ticket-intake", async () => {
    if (!enabled())
        return;
    try {
        await processSubmittedTickets(intakeDeps());
    }
    catch (err) {
        logger.error("\u274C Ticket intake run failed:", err);
    }
});
export const ticketSyncWorker = createWorker("ticket-sync", async () => {
    // Keep the form's people list in step with ClickUp (runs even before Telegram is configured).
    if (rosterOn()) {
        try {
            const changed = await refreshRoster({ repo, clickup: clickUpTicketApi });
            if (changed > 0)
                logger.info(`[ticket] people list updated from ClickUp (${changed} change(s))`);
        }
        catch (err) {
            logger.error("\u274C Ticket people refresh failed:", err);
        }
    }
    if (!enabled())
        return;
    // Reminders, follow-ups and forwarding replies only run 06:00 to 17:00. Replies posted overnight are
    // forwarded on the first run of the morning (they are read from ClickUp by time, so none are lost).
    if (!syncWindowOpen(new Date(), getBusinessCalendar()))
        return;
    try {
        await syncOpenTickets(ticketSyncDeps());
    }
    catch (err) {
        logger.error("\u274C Ticket sync run failed:", err);
    }
});
