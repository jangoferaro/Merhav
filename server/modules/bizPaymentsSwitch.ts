/**
 * Release 2026-12-21 (owner decision): the business payments ledger, its screen, its agent tools and the
 * provider connections are not ready for commercial use yet, so they stay hidden until BIZ_PAYMENTS=on.
 * Off: no Payments screen or API, no ledger tools for agents, and new businesses install the agent texts
 * from before the ledger. Our own subscription billing, add-on purchases and invoices are not touched.
 */
export const bizPaymentsOn = () => process.env.BIZ_PAYMENTS === "on";
