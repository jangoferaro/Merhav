/**
 * 7D.13-B: lodging (B&B, zimmer, agriturismo). Units let by the night, each with how many adults and
 * children it sleeps and its own rules (pets, notes). A stay holds a unit from check-in (inclusive) to
 * check-out (exclusive) in the business's local dates. Every night a stay holds is a row in stay_nights,
 * whose primary key (business, unit, night) is the database's own guard: one night can never be sold
 * twice, even by two processes at once. Extending or moving a stay re-takes every night in one
 * transaction: if one night is taken, nothing changes.
 */
import { z } from "zod";
import { db, newId, now, logActivity, tx } from "../db";
import { UserError } from "../errors";
import { workspaceLocale } from "../locale";
import { localeInfo } from "../../shared/locale";
import { normalizePhone } from "../../shared/phone";
import { noLinks } from "../../shared/noLinks";
import { addDays, utcToZoned } from "../../shared/booking";
import { getApprovals, queueMessageDetailed, withdrawMessages } from "../approvals";
import { wsText } from "../locale";
import type { ToolImpl } from "../llm";

const DATE = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const UnitInput = z.object({
  name: z.string().trim().min(1).max(60),
  max_adults: z.number().int().min(1).max(30),
  max_children: z.number().int().min(0).max(30).optional(),
  max_guests: z.number().int().min(1).max(40).optional(),
  pets: z.boolean().optional(),
  price_night: z.string().max(40).optional(),
  notes: z.string().max(600).optional(),
  active: z.boolean().optional(),
});
export const StayInput = z.object({
  unit: z.string().min(1).max(80),
  guest_name: z.string().trim().min(1).max(120),
  phone: z.string().max(40).optional(),
  email: z.string().max(120).optional(),
  adults: z.number().int().min(1).max(40),
  children: z.number().int().min(0).max(40).optional(),
  check_in: DATE,
  check_out: DATE,
  notes: z.string().max(1000).optional(),
});

export type Unit = { id: string; name: string; max_adults: number; max_children: number; max_guests: number; pets: boolean; price_night: string; notes: string; active: boolean };
export type Stay = { id: string; unit_id: string; guest_name: string; phone: string; email: string; adults: number; children: number; check_in: string; check_out: string; status: "pending" | "confirmed" | "cancelled" | "completed"; source: string; notes: string; created_at: number };

export const MAX_NIGHTS = 60;
const today = (ws: string) => utcToZoned(now(), localeInfo(workspaceLocale(ws)).timeZone).date;
export const stayRef = (s: { id: string }) => `stay:${s.id}@`;

type UnitRow = Omit<Unit, "pets" | "active"> & { pets: number; active: number };
const toUnit = (r: UnitRow): Unit => ({ ...r, pets: !!r.pets, active: !!r.active });

export function listUnits(ws: string, all = false): Unit[] {
  return (db().prepare(`SELECT id, name, max_adults, max_children, max_guests, pets, price_night, notes, active FROM lodging_units WHERE workspace_id = ? ${all ? "" : "AND active = 1"} ORDER BY sort, created_at`).all(ws) as UnitRow[]).map(toUnit);
}
export const hasLodging = (ws: string) => !!db().prepare("SELECT 1 FROM lodging_units WHERE workspace_id = ? AND active = 1 LIMIT 1").get(ws);

export function saveUnit(ws: string, input: z.infer<typeof UnitInput>, id?: string): Unit {
  const i = UnitInput.parse(input);
  const children = i.max_children ?? 0;
  const guests = Math.min(i.max_guests ?? i.max_adults + children, i.max_adults + children);
  const v = [i.name, i.max_adults, children, guests, i.pets ? 1 : 0, i.price_night ?? "", i.notes ?? "", i.active === false ? 0 : 1] as const;
  if (id) {
    if (!db().prepare("UPDATE lodging_units SET name=?, max_adults=?, max_children=?, max_guests=?, pets=?, price_night=?, notes=?, active=? WHERE id=? AND workspace_id=?").run(...v, id, ws).changes) throw new UserError("err.notFound", undefined, 404);
  } else {
    id = newId();
    db().prepare("INSERT INTO lodging_units (name, max_adults, max_children, max_guests, pets, price_night, notes, active, id, workspace_id, sort, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(...v, id, ws, listUnits(ws, true).length, now());
  }
  return listUnits(ws, true).find((u) => u.id === id)!;
}

const findUnit = (ws: string, nameOrId: string) => {
  const key = nameOrId.trim().toLowerCase();
  return listUnits(ws).find((u) => u.id === nameOrId || u.name.trim().toLowerCase() === key) ?? null;
};

/** A date that is on the calendar (not "2027-06-31", which date arithmetic would read as July 1). */
export const realDate = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && addDays(d, 0) === d;

/** The nights from check-in to the night before check-out (none when a date is not on the calendar). */
export function nightsOf(checkIn: string, checkOut: string): string[] {
  // 7D.13-R: "2027-06-31" -> 07-02 would skip the night of July 1, which could then be sold twice.
  if (!realDate(checkIn) || !realDate(checkOut)) return [];
  const out: string[] = [];
  for (let d = checkIn; d < checkOut; d = addDays(d, 1)) out.push(d);
  return out;
}

/** Why a party does not fit a unit ('' = it fits). */
export function partyProblem(u: Unit, adults: number, children: number): string {
  if (adults > u.max_adults) return `${u.name} sleeps at most ${u.max_adults} adults`;
  if (children > u.max_children) return u.max_children ? `${u.name} takes at most ${u.max_children} children` : `${u.name} takes no children`;
  if (adults + children > u.max_guests) return `${u.name} sleeps at most ${u.max_guests} guests`;
  return "";
}

function validDates(ws: string, checkIn: string, checkOut: string, allowPast = false) {
  const n = nightsOf(checkIn, checkOut).length;
  if (n < 1 || n > MAX_NIGHTS) throw new UserError("err.invalidInput", undefined, 400);
  if (!allowPast && checkIn < today(ws)) throw new UserError("err.invalidInput", undefined, 400);
}

/** Nights of the unit already held (by another stay than `excludeStay`, or by a stay kept as an app record). */
function takenNights(ws: string, unitId: string, nights: string[], excludeStay = "", withRecords = true) {
  if (!nights.length) return [];
  const held = (db().prepare(`SELECT night FROM stay_nights WHERE workspace_id = ? AND unit_id = ? AND stay_id != ? AND night IN (${nights.map(() => "?").join(",")})`).all(ws, unitId, excludeStay, ...nights) as { night: string }[]).map((r) => r.night);
  if (!withRecords) return held;
  const fromRecords = recordNights(ws, unitId, nights);
  return [...new Set([...held, ...fromRecords])].sort();
}

/**
 * 7D.13-D2: the other direction of recordStayConflict. A stay written as an app record (the hospitality
 * templates' "stays", by the owner or by an agent following its older instructions) whose room is named
 * exactly like a unit holds that unit's nights too: book_stay, the public page and changes never sell them.
 * A room TYPE that is not a unit ("double room") holds nothing (unknown how many there are).
 */
function recordNights(ws: string, unitId: string, nights: string[]) {
  const unit = listUnits(ws, true).find((u) => u.id === unitId);
  if (!unit) return [];
  const rows = db()
    .prepare(
      `SELECT entity, json_extract(data, '$.check_in') AS ci, json_extract(data, '$.check_out') AS co, json_extract(data, '$.status') AS st FROM records
       WHERE workspace_id = ? AND lower(trim(coalesce(json_extract(data, '$.room'), json_extract(data, '$.unit'), ''))) = lower(trim(?)) AND json_extract(data, '$.check_in') IS NOT NULL`
    )
    .all(ws, unit.name) as { entity: string; ci: unknown; co: unknown; st: unknown }[];
  const out: string[] = [];
  for (const r of rows) {
    if (/request|richiest|בקש/i.test(r.entity) || INACTIVE.test(String(r.st ?? ""))) continue;
    const ci = String(r.ci ?? ""), co = String(r.co ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ci) || !/^\d{4}-\d{2}-\d{2}$/.test(co)) continue;
    out.push(...nights.filter((n) => n >= ci && n < co));
  }
  return out;
}

export type UnitOption = { unit: Unit; fits: string; taken: string[]; earlyCheckIn: boolean };

/** Every active unit for these dates and this party: whether it fits, which nights are taken. */
export function stayOptions(ws: string, q: { check_in: string; check_out: string; adults: number; children?: number; excludeStay?: string }): UnitOption[] {
  const nights = nightsOf(q.check_in, q.check_out);
  return listUnits(ws).map((unit) => ({
    unit,
    fits: partyProblem(unit, q.adults, q.children ?? 0),
    taken: takenNights(ws, unit.id, nights, q.excludeStay),
    // Nobody sleeps there the night before: an early check-in is possible (still the owner's to confirm).
    earlyCheckIn: !takenNights(ws, unit.id, [addDays(q.check_in, -1)], q.excludeStay).length,
  }));
}

export function getStay(ws: string, id: string) {
  return (db().prepare("SELECT * FROM stays WHERE id = ? AND workspace_id = ?").get(id, ws) as Stay | undefined) ?? null;
}
export function listStays(ws: string, fromDate = "0000-00-00") {
  return db().prepare("SELECT * FROM stays WHERE workspace_id = ? AND check_out > ? ORDER BY check_in").all(ws, fromDate) as Stay[];
}

const holdNights = (ws: string, unitId: string, stayId: string, nights: string[]) => {
  const ins = db().prepare("INSERT INTO stay_nights (workspace_id, unit_id, night, stay_id) VALUES (?,?,?,?)");
  try {
    for (const n of nights) ins.run(ws, unitId, n, stayId);
  } catch (e) {
    if (/UNIQUE|PRIMARY KEY/.test((e as Error).message)) throw new UserError("err.nightsTaken", undefined, 409);
    throw e;
  }
};

/** Books a stay if the party fits the unit and every night is free (one transaction). */
export function createStay(ws: string, input: z.infer<typeof StayInput> & { source: "agent" | "public" | "manual"; conversationId?: string | null }, opts: { needsConfirm?: boolean } = {}): Stay {
  const i = StayInput.parse(input);
  validDates(ws, i.check_in, i.check_out, input.source === "manual");
  const unit = findUnit(ws, i.unit);
  if (!unit) throw new UserError("err.notFound", undefined, 404);
  if (partyProblem(unit, i.adults, i.children ?? 0)) throw new UserError("err.partyTooBig", undefined, 400);
  const name = noLinks(i.guest_name, 60);
  if (!name) throw new UserError("err.invalidInput", undefined, 400);
  const phone = i.phone ? normalizePhone(i.phone, workspaceLocale(ws)) : "";
  const email = (i.email ?? "").trim();
  const status = input.source !== "manual" && (opts.needsConfirm || getApprovals(ws).bookings === "approve") ? "pending" : "confirmed";
  const id = newId();
  let same: string | undefined;
  tx(db(), () => {
    // The same guest asking again for the same unit and dates (a retried call): the stay they already have.
    if (phone || email) {
      same = (db().prepare("SELECT id FROM stays WHERE workspace_id = ? AND unit_id = ? AND check_in = ? AND check_out = ? AND status IN ('pending','confirmed') AND ((? != '' AND phone = ?) OR (? != '' AND lower(email) = lower(?)))").get(ws, unit.id, i.check_in, i.check_out, phone, phone, email, email) as { id: string } | undefined)?.id;
      if (same) return;
    }
    db()
      .prepare("INSERT INTO stays (id, workspace_id, unit_id, guest_name, phone, email, adults, children, check_in, check_out, status, source, conversation_id, notes, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
      .run(id, ws, unit.id, name, phone, email, i.adults, i.children ?? 0, i.check_in, i.check_out, status, input.source, input.conversationId ?? null, (i.notes ?? "").trim(), now(), now());
    if (recordNights(ws, unit.id, nightsOf(i.check_in, i.check_out)).length) throw new UserError("err.slotTaken", undefined, 409);
    holdNights(ws, unit.id, id, nightsOf(i.check_in, i.check_out));
  }, "IMMEDIATE");
  if (same) return getStay(ws, same)!;
  logActivity(ws, "booking", `Stay: ${name}, ${unit.name}, ${i.check_in} → ${i.check_out}`, { stay: id, source: input.source });
  return getStay(ws, id)!;
}

/**
 * Changes a stay's dates (extend, shorten, move) and/or unit and party, in one transaction: every night of
 * the new range must be free for the unit (its own nights excepted) and the party must fit, else nothing
 * changes. Messages waiting about the old dates are withdrawn.
 */
export function changeStay(ws: string, id: string, change: { check_in?: string; check_out?: string; unit?: string; adults?: number; children?: number }, opts: { allowPast?: boolean } = {}): Stay {
  const s = getStay(ws, id);
  if (!s || !["pending", "confirmed"].includes(s.status)) throw new UserError("err.notFound", undefined, 404);
  const checkIn = change.check_in ?? s.check_in;
  const checkOut = change.check_out ?? s.check_out;
  validDates(ws, checkIn, checkOut, opts.allowPast || checkIn === s.check_in);
  const unit = change.unit ? findUnit(ws, change.unit) : listUnits(ws, true).find((u) => u.id === s.unit_id) ?? null;
  if (!unit) throw new UserError("err.notFound", undefined, 404);
  const adults = change.adults ?? s.adults;
  const children = change.children ?? s.children;
  if (partyProblem(unit, adults, children)) throw new UserError("err.partyTooBig", undefined, 400);
  tx(db(), () => {
    db().prepare("DELETE FROM stay_nights WHERE stay_id = ? AND workspace_id = ?").run(id, ws);
    if (recordNights(ws, unit.id, nightsOf(checkIn, checkOut)).length) throw new UserError("err.slotTaken", undefined, 409);
    holdNights(ws, unit.id, id, nightsOf(checkIn, checkOut)); // a taken night throws: the whole change rolls back
    db().prepare("UPDATE stays SET check_in = ?, check_out = ?, unit_id = ?, adults = ?, children = ?, updated_at = ? WHERE id = ? AND workspace_id = ?").run(checkIn, checkOut, unit.id, adults, children, now(), id, ws);
  }, "IMMEDIATE");
  if (checkIn !== s.check_in || checkOut !== s.check_out || unit.id !== s.unit_id) withdrawMessages(ws, stayRef(s), "the stay was changed");
  logActivity(ws, "booking", `Stay changed: ${s.guest_name}, ${unit.name}, ${checkIn} → ${checkOut}`, { stay: id });
  return getStay(ws, id)!;
}

/**
 * The owner confirmed a stay request: the guest is told (through the message rule, bound to the stay so a
 * later change or cancellation withdraws it). Idempotent like the status itself.
 */
export async function confirmStay(ws: string, id: string): Promise<Stay & { guestNotice?: { state: string; reason?: string } }> {
  const before = getStay(ws, id);
  if (!before) throw new UserError("err.notFound", undefined, 404);
  const s = setStayStatus(ws, id, "confirmed");
  if (before.status !== "pending" || !(s.phone || s.email)) return s;
  const business = (db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string }).name;
  const unit = listUnits(ws, true).find((u) => u.id === s.unit_id)?.name ?? "";
  const r = await queueMessageDetailed(ws, "messages", {
    channel: s.phone ? "whatsapp" : "email",
    recipient: s.phone || s.email,
    subject: s.phone ? "" : wsText(ws, "stay.confirmedSubject", { business }),
    body: wsText(ws, "stay.confirmedText", { name: s.guest_name, business, unit, check_in: s.check_in, check_out: s.check_out, nights: String(nightsOf(s.check_in, s.check_out).length) }),
    purpose: "service",
    ref: `${stayRef(s)}${s.check_in}`,
  });
  return { ...s, guestNotice: { state: r.state, ...(r.reason ? { reason: r.reason } : {}) } };
}

/** Status changes are idempotent; a cancelled stay frees its nights and withdraws what waits about it. */
export function setStayStatus(ws: string, id: string, status: Stay["status"]): Stay {
  const s = getStay(ws, id);
  if (!s) throw new UserError("err.notFound", undefined, 404);
  if (s.status === status) return s;
  if (s.status === "cancelled") throw new UserError("err.invalidInput", undefined, 400); // re-book instead
  tx(db(), () => {
    db().prepare("UPDATE stays SET status = ?, updated_at = ? WHERE id = ? AND workspace_id = ?").run(status, now(), id, ws);
    if (status === "cancelled") db().prepare("DELETE FROM stay_nights WHERE stay_id = ? AND workspace_id = ?").run(id, ws);
  }, "IMMEDIATE");
  if (status === "cancelled") {
    withdrawMessages(ws, stayRef(s), "the stay was cancelled");
    logActivity(ws, "booking", `Stay cancelled: ${s.guest_name}, ${s.check_in}`, { stay: id });
  }
  return getStay(ws, id)!;
}

/** A guest's upcoming stays, by phone or e-mail. */
export function findGuestStays(ws: string, contact: string) {
  const phone = normalizePhone(contact, workspaceLocale(ws));
  return db().prepare("SELECT * FROM stays WHERE workspace_id = ? AND status IN ('pending','confirmed') AND check_out > ? AND (phone = ? OR lower(email) = lower(?)) ORDER BY check_in").all(ws, today(ws), phone, contact.trim()) as Stay[];
}

// ---- Agent tools ------------------------------------------------------------------------------------

const unitLine = (u: Unit) => `${u.name}: up to ${u.max_adults} adults${u.max_children ? `, ${u.max_children} children` : ", no children"}, ${u.max_guests} guests in all; pets ${u.pets ? "allowed" : "not allowed"}${u.price_night ? `; ${u.price_night} a night` : ""}${u.notes ? `; ${u.notes}` : ""}`;

/**
 * Stay tools for the concierge / reservations roles. `customer`: the guest may only see and change their
 * own stays (made in this conversation, or under the verified number), as with appointments.
 */
export function stayTools(ws: string, conversationId?: string, customer?: { verifiedContact?: string }): ToolImpl[] {
  if (!hasLodging(ws)) return [];
  const own = (contact: string) => {
    if (!customer) return findGuestStays(ws, contact);
    const mine = conversationId ? (db().prepare("SELECT * FROM stays WHERE workspace_id = ? AND conversation_id = ? AND status IN ('pending','confirmed') AND check_out > ?").all(ws, conversationId, today(ws)) as Stay[]) : [];
    const verified = customer.verifiedContact ? findGuestStays(ws, customer.verifiedContact) : [];
    const seen = new Set<string>();
    return [...mine, ...verified].filter((s) => !seen.has(s.id) && seen.add(s.id));
  };
  const unitName = (id: string) => listUnits(ws, true).find((u) => u.id === id)?.name ?? "?";
  const check = z.object({ check_in: DATE, check_out: DATE, adults: z.number().int().min(1).max(40), children: z.number().int().min(0).max(40).optional(), unit: z.string().optional() });
  const book = StayInput;
  const find = z.object({ contact: z.string().min(3) });
  const change = z.object({ stay_id: z.string(), contact: z.string().min(3), check_in: DATE.optional(), check_out: DATE.optional(), unit: z.string().optional(), adults: z.number().int().min(1).max(40).optional(), children: z.number().int().min(0).max(40).optional() });
  const cancel = z.object({ stay_id: z.string(), contact: z.string().min(3) });
  const optionsText = (q: z.infer<typeof check>, excludeStay?: string) => {
    const nights = nightsOf(q.check_in, q.check_out).length;
    const all = stayOptions(ws, { ...q, excludeStay });
    const ok = all.filter((o) => !o.fits && !o.taken.length);
    const asked = q.unit ? all.find((o) => o.unit.name.trim().toLowerCase() === q.unit!.trim().toLowerCase() || o.unit.id === q.unit) : undefined;
    const lines: string[] = [];
    if (q.unit && !asked) lines.push(`No unit "${q.unit}". Units: ${all.map((o) => o.unit.name).join(", ")}.`);
    if (asked) {
      if (asked.fits) lines.push(`${asked.unit.name} does not fit this party: ${asked.fits}.`);
      else if (asked.taken.length) lines.push(`${asked.unit.name} is taken on ${asked.taken.join(", ")}.`);
      else lines.push(`${asked.unit.name} is free for all ${nights} nights.${asked.earlyCheckIn ? " Nobody stays the night before: an early check-in may be possible (a request the owner confirms, never a promise)." : " Someone checks out that morning: no early check-in beyond the usual time."}`);
    }
    const alt = ok.filter((o) => o.unit.id !== asked?.unit.id);
    if (alt.length) lines.push(`${asked ? "Other units" : "Units"} free for all ${nights} nights that fit ${q.adults} adults${q.children ? ` and ${q.children} children` : ""}:\n${alt.map((o) => "- " + unitLine(o.unit)).join("\n")}`);
    else if (!asked || asked.fits || asked.taken.length) lines.push("No other unit is free for all those nights and fits this party. Offer other dates; never a unit that is too small.");
    return lines.join("\n");
  };
  return [
    {
      name: "check_stay_availability",
      description:
        "Lodging: which units are free for every night from check_in to check_out (check-out day not counted) and fit the party (adults, children). Each unit's capacity, pet rule and notes are listed: answer questions like pets or early check-in from them. Call it before offering or changing a stay.",
      schema: check,
      inputSchema: {
        type: "object",
        properties: {
          check_in: { type: "string", description: "YYYY-MM-DD, local" },
          check_out: { type: "string", description: "YYYY-MM-DD, local; the morning they leave" },
          adults: { type: "integer" },
          children: { type: "integer", description: "ask their ages if the unit's notes set an age rule" },
          unit: { type: "string", description: "a unit the guest asked for (name)" },
        },
        required: ["check_in", "check_out", "adults"],
      },
      run: async (i: z.infer<typeof check>) => {
        if (!realDate(i.check_in) || !realDate(i.check_out)) return "Those dates are not on the calendar (check the day of the month): ask the guest again.";
        if (i.check_out <= i.check_in) return "check_out must be after check_in.";
        if (nightsOf(i.check_in, i.check_out).length > MAX_NIGHTS) return `At most ${MAX_NIGHTS} nights in one stay.`;
        if (i.check_in < today(ws)) return "Those dates are in the past.";
        return optionsText(i);
      },
    },
    {
      name: "book_stay",
      description: "Book a unit for a guest, only after check_stay_availability showed it free for every night and fitting the party, and the guest agreed and gave a name and phone (or e-mail). Repeat the details back.",
      schema: book,
      inputSchema: {
        type: "object",
        properties: {
          unit: { type: "string" },
          guest_name: { type: "string" },
          phone: { type: "string" },
          email: { type: "string" },
          adults: { type: "integer" },
          children: { type: "integer" },
          check_in: { type: "string", description: "YYYY-MM-DD" },
          check_out: { type: "string", description: "YYYY-MM-DD" },
          notes: { type: "string", description: "e.g. arrival time, a request for early check-in (a request, not a promise)" },
        },
        required: ["unit", "guest_name", "adults", "check_in", "check_out"],
      },
      run: async (i: z.infer<typeof book>) => {
        if (!i.phone && !i.email) throw new Error("Ask for a phone number or e-mail before booking.");
        if (customer && conversationId && (db().prepare("SELECT count(*) AS n FROM stays WHERE workspace_id = ? AND conversation_id = ? AND status IN ('pending','confirmed')").get(ws, conversationId) as { n: number }).n >= 2)
          return "Not booked: this conversation already has two stays. Offer to change one instead.";
        const unit = findUnit(ws, i.unit);
        const q = { check_in: i.check_in, check_out: i.check_out, adults: i.adults, children: i.children, unit: i.unit };
        const n = nightsOf(i.check_in, i.check_out).length;
        if (n < 1 || i.check_in < today(ws) || n > MAX_NIGHTS) return "Not booked: check the dates (real calendar dates, check-out after check-in, not in the past, at most 60 nights).";
        if (!unit || partyProblem(unit, i.adults, i.children ?? 0)) return `Not booked. ${optionsText(q)}`;
        let s: Stay;
        try {
          s = createStay(ws, { ...i, notes: i.notes ? noLinks(i.notes, 300) : i.notes, source: "agent", conversationId });
        } catch (e) {
          if ((e as { status?: number }).status === 409) return `Not booked: a night was just taken. ${optionsText(q)}`;
          throw e;
        }
        return s.status === "pending"
          ? `Request recorded (id ${s.id}): ${unit.name}, ${s.check_in} → ${s.check_out} (${n} nights), ${s.adults} adults${s.children ? ` + ${s.children} children` : ""}. The nights are held; the owner confirms it: tell the guest they will get a confirmation.`
          : `Booked: id ${s.id}, ${unit.name}, ${s.check_in} → ${s.check_out} (${n} nights), ${s.adults} adults${s.children ? ` + ${s.children} children` : ""}, ${s.guest_name}.`;
      },
    },
    {
      name: "find_stay",
      description: "Find a guest's upcoming stays by the phone number or e-mail they booked with.",
      schema: find,
      inputSchema: { type: "object", properties: { contact: { type: "string" } }, required: ["contact"] },
      run: async (i: z.infer<typeof find>) => {
        const list = own(i.contact);
        return list.length ? list.map((s) => `id ${s.id}: ${unitName(s.unit_id)} ${s.check_in} → ${s.check_out}, ${s.adults} adults${s.children ? ` + ${s.children} children` : ""} (${s.guest_name}, ${s.status})`).join("\n") : "No upcoming stays for that contact.";
      },
    },
    {
      name: "change_stay",
      description: "Change a guest's stay, only when they ask: add or remove nights, move the dates, another unit, or a different party. Every night of the new dates is checked; if one is taken nothing changes. Needs the stay id (find_stay) and the contact it was booked with.",
      schema: change,
      inputSchema: {
        type: "object",
        properties: {
          stay_id: { type: "string" },
          contact: { type: "string" },
          check_in: { type: "string" },
          check_out: { type: "string" },
          unit: { type: "string" },
          adults: { type: "integer" },
          children: { type: "integer" },
        },
        required: ["stay_id", "contact"],
      },
      run: async (i: z.infer<typeof change>) => {
        const s = own(i.contact).find((x) => x.id === i.stay_id);
        if (!s) throw new Error("No upcoming stay with that id for this contact.");
        const q = { check_in: i.check_in ?? s.check_in, check_out: i.check_out ?? s.check_out, adults: i.adults ?? s.adults, children: i.children ?? s.children, unit: i.unit ?? unitName(s.unit_id) };
        if (q.check_out <= q.check_in) return "check_out must be after check_in.";
        try {
          const after = changeStay(ws, s.id, i);
          return `Changed: id ${after.id}, ${unitName(after.unit_id)}, ${after.check_in} → ${after.check_out} (${nightsOf(after.check_in, after.check_out).length} nights), ${after.adults} adults${after.children ? ` + ${after.children} children` : ""}.`;
        } catch (e) {
          const st = (e as { status?: number }).status;
          if (st === 409 || st === 400) return `Not changed (the stay stays as it was). ${optionsText(q, s.id)}`;
          throw e;
        }
      },
    },
    {
      name: "cancel_stay",
      description: "Cancel a guest's stay, only when they ask. Needs the stay id (find_stay) and the contact it was booked with. Tell them the cancellation terms from the business's policy; never promise a refund the policy doesn't give.",
      schema: cancel,
      inputSchema: { type: "object", properties: { stay_id: { type: "string" }, contact: { type: "string" } }, required: ["stay_id", "contact"] },
      run: async (i: z.infer<typeof cancel>) => {
        if (!own(i.contact).some((x) => x.id === i.stay_id)) throw new Error("No upcoming stay with that id for this contact.");
        setStayStatus(ws, i.stay_id, "cancelled");
        return "Cancelled; the nights are free again. Tell the guest.";
      },
    },
  ] as unknown as ToolImpl[];
}

// ---- Stays kept as app records (the hospitality templates' "stays" table) -----------------------------

const INACTIVE = /בוטל|לא הגיע|annullat|non arrivat|cancel|no.?show/i;

/**
 * 7D.13-B: a stay written as an app record (create_record / update_record on an entity with check_in,
 * check_out and room) whose room is one of the business's lodging units: refused when any of its nights
 * is already held, by a stay (stay_nights) or by another active record for the same unit. Returns the
 * reason, or '' when it may be written. A room TYPE that is not a unit ("double room") is not checked:
 * the business has not said how many there are.
 */
export function recordStayConflict(ws: string, appId: string, entity: { key: string; fields: { key: string }[] }, data: Record<string, unknown>, excludeRecordId = ""): string {
  const keys = new Set(entity.fields.map((f) => f.key));
  if (!keys.has("check_in") || !keys.has("check_out") || !(keys.has("room") || keys.has("unit"))) return "";
  if (/request|richiest|בקש/i.test(entity.key)) return ""; // a request, not a stay
  const room = String(data.room ?? data.unit ?? "").trim();
  const checkIn = String(data.check_in ?? "");
  const checkOut = String(data.check_out ?? "");
  if (!room || !/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !/^\d{4}-\d{2}-\d{2}$/.test(checkOut) || checkOut <= checkIn) return "";
  if (INACTIVE.test(String(data.status ?? ""))) return "";
  const unit = findUnit(ws, room);
  if (!unit) return "";
  const nights = nightsOf(checkIn, checkOut).slice(0, MAX_NIGHTS * 2);
  const held = takenNights(ws, unit.id, nights, "", false); // other records are checked below, this one excluded
  if (held.length) return `${unit.name} is already booked on ${held.join(", ")}.`;
  const others = db().prepare("SELECT id, data FROM records WHERE workspace_id = ? AND app_id = ? AND entity = ? AND id != ?").all(ws, appId, entity.key, excludeRecordId) as { id: string; data: string }[];
  for (const r of others) {
    const d = JSON.parse(r.data) as Record<string, unknown>;
    if (INACTIVE.test(String(d.status ?? ""))) continue;
    if (String(d.room ?? d.unit ?? "").trim().toLowerCase() !== room.toLowerCase()) continue;
    if (String(d.check_in ?? "") < checkOut && checkIn < String(d.check_out ?? "")) return `${unit.name} is already booked from ${d.check_in} to ${d.check_out} (record ${r.id}).`;
  }
  return "";
}

// ---- The back office: arrivals, pre-arrival reminders and review requests (7D.13-D2) -----------------

/** The outbox ref of a message about one stay at its current dates: withdrawn when the stay changes or is cancelled. */
export const stayMessageRef = (s: Pick<Stay, "id" | "check_in">, kind: "reminder" | "review") => `${stayRef(s)}${s.check_in}#${kind}`;
const prepared = (ws: string, ref: string) => !!db().prepare("SELECT 1 FROM outbox WHERE workspace_id = ? AND ref = ? AND status != 'discarded' LIMIT 1").get(ws, ref);

/**
 * 7D.13-D2: the stays, read only, for the team (never customers). The reservations and reviews roles of the
 * hospitality templates promise pre-arrival reminders and review requests, and worked only from records:
 * a stay booked with book_stay or on the public page was invisible to them. reminder_prepared /
 * review_asked say what was already prepared for the stay at its current dates.
 */
export function listStaysForTeam(ws: string, opts: { from_date: string; to_date?: string; by?: "check_in" | "check_out"; status?: "active" | "all" }) {
  const to = opts.to_date && opts.to_date >= opts.from_date ? opts.to_date : opts.from_date;
  if (nightsOf(opts.from_date, to).length > 92) throw new Error("Give from_date and to_date as YYYY-MM-DD, at most 92 days apart.");
  const col = opts.by === "check_out" ? "check_out" : "check_in";
  const rows = db().prepare(`SELECT * FROM stays WHERE workspace_id = ? AND ${col} >= ? AND ${col} <= ? ORDER BY ${col} LIMIT 300`).all(ws, opts.from_date, to) as Stay[];
  const unitName = (id: string) => listUnits(ws, true).find((u) => u.id === id)?.name ?? "?";
  return rows
    .filter((s) => opts.status !== "active" || ["pending", "confirmed", "completed"].includes(s.status))
    .map((s) => ({
      id: s.id,
      unit: unitName(s.unit_id),
      guest: s.guest_name,
      phone: s.phone,
      email: s.email,
      adults: s.adults,
      children: s.children,
      check_in: s.check_in,
      check_out: s.check_out,
      nights: nightsOf(s.check_in, s.check_out).length,
      status: s.status,
      reminder_prepared: prepared(ws, stayMessageRef(s, "reminder")),
      review_asked: prepared(ws, stayMessageRef(s, "review")),
    }));
}

/**
 * A pre-arrival reminder or a review request for one stay, to the contact the stay was booked with. It
 * always waits for the owner in the outbox (the roles promise "everything passes through the owner"), is
 * bound to the stay at its dates (a change or a cancellation withdraws it), and is prepared once.
 */
export async function prepareStayMessage(ws: string, input: { stay_id: string; kind: "reminder" | "review"; details?: string }, agentId: string | null = null): Promise<string> {
  const s = getStay(ws, input.stay_id);
  if (!s) return "No stay with that id (list_stays).";
  if (!s.phone && !s.email) return "Not prepared: the stay has no phone or e-mail. Tell the owner.";
  const day = today(ws);
  if (input.kind === "reminder") {
    if (s.status !== "confirmed") return `Not prepared: the stay is ${s.status}; a reminder only goes for a confirmed stay.`;
    if (s.check_in < day) return "Not prepared: the guest already arrived.";
  } else {
    if (!["confirmed", "completed"].includes(s.status)) return `Not prepared: the stay is ${s.status}; a review request only goes after a stay that took place.`;
    if (s.check_out > day) return `Not prepared: the guest leaves on ${s.check_out}; ask for a review only after check-out.`;
    if (nightsOf(s.check_out, day).length > 30) return "Not prepared: the stay ended more than 30 days ago.";
    // 7D.13-S: as every review request (reviews.ts): never while the guest has an open complaint.
    const { listServiceCases } = await import("./serviceCases");
    if ([s.phone, s.email].some((c) => c && listServiceCases(ws, { state: "open", contact: c }).length))
      return "Not prepared: this guest has an open service case (a complaint with a person, or their message unanswered). Ask for a review only once it is over; tell the owner.";
  }
  const ref = stayMessageRef(s, input.kind);
  if (prepared(ws, ref)) return `Already prepared for this stay (${input.kind}): nothing new. It waits in the outbox or was sent.`;
  const business = (db().prepare("SELECT name FROM workspaces WHERE id = ?").get(ws) as { name: string }).name;
  const unit = listUnits(ws, true).find((u) => u.id === s.unit_id)?.name ?? "";
  const vars = { name: s.guest_name.split(" ")[0], business, unit, check_in: s.check_in, check_out: s.check_out };
  let body: string;
  if (input.kind === "review") {
    const { reviewLink } = await import("./reviews");
    const link = await reviewLink(ws);
    if (!link) return "Not prepared: the business has no review link yet (business profile). Tell the owner.";
    body = wsText(ws, "stay.reviewText", { ...vars, link });
  } else body = wsText(ws, "stay.reminderText", vars);
  const details = input.details ? noLinks(input.details, 600) : "";
  if (details) body = `${body}\n${details}`;
  const channel = s.phone ? "whatsapp" : "email";
  const r = await queueMessageDetailed(ws, "reminders", {
    agentId,
    channel,
    recipient: s.phone || s.email,
    subject: channel === "email" ? wsText(ws, input.kind === "review" ? "stay.reviewSubject" : "stay.reminderSubject", vars) : "",
    body,
    // 7D.13-S: a review request is an invitation (marketing, as in reviews.ts): never to a guest who opted out.
    // The pre-arrival reminder is about their booking (service).
    purpose: input.kind === "review" ? "marketing" : "service",
    ref,
    // 7D.13-R: once per stay and dates even when asked twice at the same moment (the check above runs
    // before the awaits of a review request): the database keeps one.
    dedupeKey: ref,
    hold: true,
  });
  if (r.state === "duplicate") return `Already prepared for this stay (${input.kind}): nothing new. It waits in the outbox or was sent.`;
  if (r.optedOut) return "Not prepared: this guest asked not to receive marketing messages (a review request is one). Leave them out and tell the owner.";
  if (r.state === "failed") return `Not prepared: ${r.reason ?? "the message could not be queued"}.`;
  return `Prepared (outbox ${r.id}, waits for the owner's approval): ${input.kind === "review" ? "review request" : "pre-arrival reminder"} for ${s.guest_name}, ${unit}, ${s.check_in} → ${s.check_out}, by ${channel}. If the stay changes or is cancelled it is withdrawn.`;
}

/** The team's stay tools (owner side only): reading the stays (read_data) and the stay messages (messaging). */
export function stayTeamTools(ws: string, can: { read: boolean; message: boolean }, agentId: string | null = null): ToolImpl[] {
  if (!hasLodging(ws)) return [];
  const out: ToolImpl[] = [];
  const list = z.object({ from_date: DATE, to_date: DATE.optional(), by: z.enum(["check_in", "check_out"]).optional(), status: z.enum(["active", "all"]).optional() });
  const msg = z.object({ stay_id: z.string().min(1), kind: z.enum(["reminder", "review"]), details: z.string().max(600).optional() });
  if (can.read)
    out.push({
      name: "list_stays",
      description:
        "Read the business's stays (lodging units) by check-in date (default) or check-out date, local YYYY-MM-DD, at most 92 days: unit, guest and contact, party, nights, status (pending = waits for the owner, confirmed, completed, cancelled), reminder_prepared and review_asked (already prepared for these dates: do not prepare another). status 'active' leaves out cancelled ones. Read only: to book or change a stay use the stay tools.",
      schema: list,
      inputSchema: {
        type: "object",
        properties: {
          from_date: { type: "string" },
          to_date: { type: "string", description: "default: from_date" },
          by: { type: "string", enum: ["check_in", "check_out"], description: "default check_in (arrivals); check_out for departures" },
          status: { type: "string", enum: ["active", "all"], description: "default all" },
        },
        required: ["from_date"],
      },
      run: async (i: z.infer<typeof list>) => {
        const stays = listStaysForTeam(ws, i);
        return JSON.stringify({ count: stays.length, stays });
      },
    } as unknown as ToolImpl);
  if (can.message)
    out.push({
      name: "prepare_stay_message",
      description:
        "Prepare the pre-arrival reminder (kind reminder: confirmed stays not yet arrived) or the review request (kind review: after check-out, within 30 days) for one stay, to the contact it was booked with. It always waits for the owner's approval, is prepared once per stay and dates, and is withdrawn if the stay changes or is cancelled. details: optional lines copied from the business documents (check-in time, how to get there, parking); never invented.",
      schema: msg,
      inputSchema: {
        type: "object",
        properties: { stay_id: { type: "string" }, kind: { type: "string", enum: ["reminder", "review"] }, details: { type: "string", description: "only facts found in the business documents" } },
        required: ["stay_id", "kind"],
      },
      run: async (i: z.infer<typeof msg>) => prepareStayMessage(ws, i, agentId),
    } as unknown as ToolImpl);
  return out;
}
