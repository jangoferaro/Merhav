import { z } from "zod";
import { db, now } from "../db";
import type { ToolImpl } from "../llm";
import { workspaceLocale } from "../locale";
import { normalizePhone } from "../../shared/phone";
import { ownerPhones } from "./ownerline";
import { wsDay } from "./localTime";

/**
 * One card per customer, built on the fly from what the business already stores, joined by phone:
 * WhatsApp conversations, phone calls, bookings, call-back requests, the customer list (consent), and
 * invoices (by name). Nothing new is
 * stored and the owner never fills anything in: the CEO reads it to answer "who stopped coming?" or
 * "who are my regulars?" with real names and dates.
 */

const DAY = 864e5;

export type Customer = {
  phone: string;
  name: string;
  /** Visits that took place (confirmed or completed bookings in the past). */
  visits: number;
  noShows: number;
  firstSeen: number;
  firstVisit: number | null;
  lastVisit: number | null;
  nextVisit: number | null;
  /** The last time they wrote or booked, whichever came later. */
  lastContact: number;
  chats: number;
  calls: number;
  /** Invoices and receipts issued to them (matched by name), and their total. */
  invoices: number;
  spent: number;
  services: string[];
  /** On the customer list: true (agreed), false (asked to be removed), null (not on it). */
  onList: boolean | null;
};

export function customerCards(ws: string, at = now()): Customer[] {
  const locale = workspaceLocale(ws);
  const owners = new Set(ownerPhones(ws).map((p) => normalizePhone(p, locale)));
  const cards = new Map<string, Customer>();
  const card = (raw: string, t: number) => {
    const phone = normalizePhone(raw.replace(/^whatsapp:/, ""), locale);
    if (!/^\+\d{7,15}$/.test(phone) || owners.has(phone)) return null;
    let c = cards.get(phone);
    if (!c) {
      c = { phone, name: "", visits: 0, noShows: 0, firstSeen: t, firstVisit: null, lastVisit: null, nextVisit: null, lastContact: t, chats: 0, calls: 0, invoices: 0, spent: 0, services: [], onList: null };
      cards.set(phone, c);
    }
    c.firstSeen = Math.min(c.firstSeen, t);
    return c;
  };
  const name = (c: Customer, n: string) => {
    if (n.trim() && !c.name) c.name = n.trim().slice(0, 60);
  };

  for (const b of db()
    .prepare("SELECT customer_name, phone, service, starts_at, status, created_at FROM bookings WHERE workspace_id = ? AND phone != '' ORDER BY starts_at DESC")
    .all(ws) as { customer_name: string; phone: string; service: string; starts_at: number; status: string; created_at: number }[]) {
    const c = card(b.phone, Math.min(b.created_at, b.starts_at));
    if (!c) continue;
    name(c, b.customer_name);
    c.lastContact = Math.max(c.lastContact, Math.min(b.created_at, at));
    if (b.status === "no_show") c.noShows++;
    else if (b.status !== "cancelled") {
      if (b.starts_at <= at) {
        c.visits++;
        c.lastVisit = Math.max(c.lastVisit ?? 0, b.starts_at);
        c.firstVisit = Math.min(c.firstVisit ?? Infinity, b.starts_at);
      } else c.nextVisit = Math.min(c.nextVisit ?? Infinity, b.starts_at);
      if (b.service && !c.services.includes(b.service) && c.services.length < 5) c.services.push(b.service);
    }
  }
  for (const v of db()
    .prepare("SELECT external_id, min(created_at) AS first, max(updated_at) AS last, count(*) AS n FROM conversations WHERE workspace_id = ? AND channel = 'whatsapp' GROUP BY external_id")
    .all(ws) as { external_id: string; first: number; last: number; n: number }[]) {
    const c = card(v.external_id, v.first);
    if (!c) continue;
    c.chats += v.n;
    c.lastContact = Math.max(c.lastContact, v.last);
  }
  for (const v of db()
    .prepare("SELECT contact, min(created_at) AS first, max(updated_at) AS last, count(*) AS n FROM conversations WHERE workspace_id = ? AND channel = 'phone' AND contact != '' GROUP BY contact")
    .all(ws) as { contact: string; first: number; last: number; n: number }[]) {
    const c = card(v.contact, v.first);
    if (!c) continue;
    c.calls += v.n;
    c.lastContact = Math.max(c.lastContact, v.last);
  }
  for (const l of db().prepare("SELECT name, phone, created_at FROM lead_callbacks WHERE workspace_id = ?").all(ws) as { name: string; phone: string; created_at: number }[]) {
    const c = card(l.phone, l.created_at);
    if (!c) continue;
    name(c, l.name);
    c.lastContact = Math.max(c.lastContact, l.created_at);
  }
  for (const k of db().prepare("SELECT phone, name, consent_at, opted_out_at FROM broadcast_contacts WHERE workspace_id = ?").all(ws) as {
    phone: string;
    name: string;
    consent_at: number;
    opted_out_at: number | null;
  }[]) {
    const c = card(k.phone, k.consent_at);
    if (!c) continue;
    name(c, k.name);
    c.onList = !k.opted_out_at;
  }
  // Invoices carry a name, not a phone: they join a card only when exactly one customer has that name.
  const byName = new Map<string, Customer[]>();
  for (const c of cards.values()) if (c.name) byName.set(c.name.toLowerCase(), [...(byName.get(c.name.toLowerCase()) ?? []), c]);
  // A receipt for an invoice is the same sale: receipts count only where the business issues nothing
  // else (an exempt dealer issues receipts only).
  const docs = db().prepare("SELECT client, total, kind FROM invoice_docs WHERE workspace_id = ?").all(ws) as { client: string; total: number; kind: string }[];
  const receiptsOnly = docs.every((d) => d.kind === "receipt");
  for (const i of docs) {
    if (i.kind === "receipt" && !receiptsOnly) continue;
    const same = byName.get(i.client.trim().toLowerCase());
    if (same?.length !== 1) continue;
    same[0].invoices++;
    same[0].spent += i.total;
  }
  return [...cards.values()];
}

/** The usual time between visits, when there are at least two. */
const usualGap = (c: Customer) => (c.visits >= 2 && c.lastVisit !== null && c.firstVisit !== null ? (c.lastVisit - c.firstVisit) / (c.visits - 1) : null);

/**
 * Regulars who stopped coming: two visits or more, nothing booked, and no visit for twice their usual
 * gap (at least 45 days), but within the last year: after that they are gone, not late.
 */
export function lapsedRegulars(ws: string, at = now()) {
  return customerCards(ws, at)
    .filter((c) => {
      if (c.visits < 2 || c.nextVisit !== null || c.lastVisit === null) return false;
      const since = at - c.lastVisit;
      return since > Math.max(45 * DAY, 2 * (usualGap(c) ?? 0)) && since < 365 * DAY;
    })
    // The owner has time for a few calls: first those who were worth most to the business.
    .sort((a, b) => b.spent - a.spent || b.visits - a.visits || (b.lastVisit ?? 0) - (a.lastVisit ?? 0));
}

export const loyalCustomers = (ws: string, at = now()) =>
  customerCards(ws, at)
    .filter((c) => c.visits >= 2)
    .sort((a, b) => b.visits - a.visits || (b.lastVisit ?? 0) - (a.lastVisit ?? 0));

export const newCustomers = (ws: string, at = now(), days = 30) =>
  customerCards(ws, at)
    .filter((c) => at - c.firstSeen < days * DAY)
    .sort((a, b) => b.firstSeen - a.firstSeen);

export function findCustomers(ws: string, query: string, at = now()) {
  const q = query.trim().toLowerCase();
  const digits = q.replace(/\D/g, "");
  if (!q) return [];
  return customerCards(ws, at).filter((c) => (c.name && c.name.toLowerCase().includes(q)) || (digits.length >= 4 && c.phone.replace(/\D/g, "").includes(digits.replace(/^0/, ""))));
}

/** 7D.17 N3: the business's local calendar day (a visit at 00:30 in Israel is that day, not the UTC day before). */
const day = (t: number | null, ws: string) => (t === null ? null : wsDay(ws, t));

/** A card as the CEO sees it: dates, not timestamps; days since, so it needn't do arithmetic. */
export function cardForAgent(c: Customer, at: number, ws: string) {
  const gap = usualGap(c);
  return {
    name: c.name || null,
    phone: c.phone,
    visits: c.visits,
    noShows: c.noShows || undefined,
    lastVisit: day(c.lastVisit, ws),
    daysSinceLastVisit: c.lastVisit === null ? null : Math.floor((at - c.lastVisit) / DAY),
    usuallyEveryDays: gap === null ? undefined : Math.round(gap / DAY),
    nextVisit: day(c.nextVisit, ws),
    firstSeen: day(c.firstSeen, ws),
    whatsappChats: c.chats || undefined,
    phoneCalls: c.calls || undefined,
    invoices: c.invoices || undefined,
    spentTotal: c.invoices ? Math.round(c.spent) : undefined,
    services: c.services.length ? c.services : undefined,
    onCustomerList: c.onList,
  };
}

export function customerTools(ws: string): ToolImpl[] {
  return [
    {
      name: "customers",
      description:
        "The business's customers, from its own records (bookings, WhatsApp chats, phone calls, call-back requests, invoices, the customer list), one card per phone number. " +
        "view=lapsed: regulars who stopped coming (nothing booked, overdue for their usual visit); view=loyal: the most frequent; view=new: first seen in the last 30 days; " +
        "view=find: one customer by name or phone (query). Use it for any question about specific customers, and before suggesting to bring someone back. " +
        "Only people on the customer list (onCustomerList true) may get a message from the business; for anyone else, offer the owner a short personal text to send from their own phone.",
      schema: z.object({ view: z.enum(["lapsed", "loyal", "new", "find"]), query: z.string().max(80).optional() }),
      inputSchema: {
        type: "object",
        properties: {
          view: { type: "string", enum: ["lapsed", "loyal", "new", "find"] },
          query: { type: "string", description: "For view=find: a name or part of a phone number" },
        },
        required: ["view"],
      },
      run: async ({ view, query }: { view: "lapsed" | "loyal" | "new" | "find"; query?: string }) => {
        const at = now();
        const list =
          view === "lapsed" ? lapsedRegulars(ws, at) : view === "loyal" ? loyalCustomers(ws, at) : view === "new" ? newCustomers(ws, at) : findCustomers(ws, query ?? "", at);
        if (!list.length) return view === "find" ? "No customer matches." : "None yet.";
        return JSON.stringify({ total: list.length, customers: list.slice(0, 15).map((c) => cardForAgent(c, at, ws)) });
      },
    },
  ] as unknown as ToolImpl[];
}
