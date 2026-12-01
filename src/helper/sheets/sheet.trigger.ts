// src/helper/sheets/sheet.trigger.ts
// SHEETS: "this quote changed". The quote repository calls notifyQuoteChanged after every create or
// update. It does nothing until the server's sheet worker registers a handler, so scripts that only
// import the repository never open a Redis connection, and a sheet problem can never break a quote save.
let handler: ((quoteId: string) => void) | null = null;

export function registerQuoteChangedHandler(fn: (quoteId: string) => void): void {
  handler = fn;
}

export function notifyQuoteChanged(quoteId: unknown): void {
  if (typeof quoteId !== 'string' || quoteId === '' || !handler) return;
  try {
    handler(quoteId);
  } catch {
    // never let a sheet problem touch the quote save
  }
}
