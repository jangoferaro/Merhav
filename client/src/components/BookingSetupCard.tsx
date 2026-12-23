/**
 * 7D.13-B: the owner's set-up of the professional calendar: staff, services (length, buffer, price,
 * seats, who performs them, a room), rooms, time off; and lodging units with their stays. Minimal on
 * purpose: every list is add / retire, and the agents read the same data through their tools.
 */
import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useAuth } from "../lib/auth";
import { confirmDialog } from "../lib/dialogs";
import { stayRange } from "../lib/dates";
import { priceLabel } from "../lib/money";
import { Badge, Button, Card, ErrorText, Input, Label, Select } from "./ui";
import type { MessageKey } from "@shared/i18n";

type Range = { start: string; end: string };
export type Staff = { id: string; name: string; active: boolean; weekly: Range[][] | null; breaks: { day: number; start: string; end: string }[]; owner_calendar: boolean };
type Service = { id: string; name: string; minutes: number; buffer_minutes: number; price: string; capacity: number; staff_ids: string[]; room_ids: string[]; active: boolean };
type Room = { id: string; name: string; active: boolean };
type TimeOff = { id: string; staff_id: string; room_id: string; starts_at: number; ends_at: number; reason: string };
type Unit = { id: string; name: string; max_adults: number; max_children: number; max_guests: number; pets: boolean; notes: string; active: boolean };
type Stay = { id: string; unit_id: string; guest_name: string; phone: string; adults: number; children: number; check_in: string; check_out: string; status: string };
export type Setup = { staff: Staff[]; services: Service[]; rooms: Room[]; timeoff: TimeOff[]; units: Unit[]; stays: Stay[]; pro: boolean };

export function useSetup() {
  const [setup, setSetup] = useState<Setup | null>(null);
  const load = () => api<Setup>("/api/calendar/setup").then(setSetup).catch(() => setSetup(null));
  useEffect(() => {
    load();
  }, []);
  return { setup, reload: load };
}

const nightsBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 864e5);

export function BookingSetupCard({ setup, reload, businessWeekly }: { setup: Setup; reload: () => void; businessWeekly: Range[][] }) {
  const { t, info } = useI18n();
  // 7D.13-H: the set-up is the owner's (the server refuses the team); the team sees it and adds time off.
  const { me } = useAuth();
  const owner = me?.isOwner !== false;
  const [hoursFor, setHoursFor] = useState("");
  const [error, setError] = useState<string | null>(null);
  // 7D.13-R2: true when it worked, so a form is cleared (or the hours editor closed) only then, never
  // after a refusal (the owner's typing was lost with the error).
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      reload();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };
  const staff = setup.staff.filter((s) => s.active);
  const rooms = setup.rooms.filter((r) => r.active);
  const [staffName, setStaffName] = useState("");
  const [roomName, setRoomName] = useState("");
  const [svc, setSvc] = useState({ name: "", minutes: "45", buffer_minutes: "0", price: "", capacity: "1", staff_ids: [] as string[], room: "" });
  const [off, setOff] = useState({ staff_id: "", from_date: "", to_date: "", reason: "" });
  const day = (ms: number) => new Date(ms).toLocaleDateString(info.intl, { day: "numeric", month: "short", timeZone: info.timeZone });
  const nameOf = (id: string) => setup.staff.find((s) => s.id === id)?.name ?? setup.rooms.find((r) => r.id === id)?.name ?? "";
  const retire = (path: string) => run(() => api(path, { method: "DELETE" }));

  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="font-semibold">{t("setup.title")}</h2>
        <p className="text-xs text-slate-500">{t("setup.hint")}</p>
      </div>
      <ErrorText error={error} />
      {!owner && <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">{t("setup.ownerOnly")}</p>}

      <section>
        <Label>{t("setup.staff")}</Label>
        <ul className="mb-2 space-y-1">
          {staff.map((s) => (
            <li key={s.id} className="rounded-lg bg-slate-50 px-3 py-1.5 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="flex-1 font-medium">{s.name}</span>
                <label className="flex items-center gap-1 text-xs text-slate-500">
                  <input type="checkbox" disabled={!owner} className="size-3.5 accent-brand-600" checked={s.owner_calendar} onChange={(e) => run(() => api(`/api/calendar/staff/${s.id}`, { method: "PUT", body: { name: s.name, owner_calendar: e.target.checked } }))} />
                  {t("setup.ownerCalendar")}
                </label>
                {owner && <button className="text-xs text-brand-600" onClick={() => setHoursFor(hoursFor === s.id ? "" : s.id)}>{t("setup.hours")}</button>}
                {owner && <button aria-label={`${t("setup.retire")} ${s.name}`} className="text-slate-400 hover:text-red-600" onClick={() => retire(`/api/calendar/staff/${s.id}`)}><Trash2 className="size-3.5" /></button>}
              </div>
              {hoursFor === s.id && <StaffHours staff={s} businessWeekly={businessWeekly} onSave={(body) => run(() => api(`/api/calendar/staff/${s.id}`, { method: "PUT", body: { name: s.name, ...body } })).then((ok) => ok && setHoursFor(""))} />}
            </li>
          ))}
        </ul>
        {owner && <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (staffName.trim()) run(() => api("/api/calendar/staff", { body: { name: staffName } })).then((ok) => ok && setStaffName("")); }}>
          <Input aria-label={t("setup.staffName")} placeholder={t("setup.staffName")} value={staffName} onChange={(e) => setStaffName(e.target.value)} required />
          <Button type="submit" variant="secondary">{t("setup.add")}</Button>
        </form>}
      </section>

      <section>
        <Label>{t("setup.rooms")}</Label>
        <ul className="mb-2 flex flex-wrap gap-2">
          {rooms.map((r) => (
            <li key={r.id} className="flex items-center gap-1 rounded-full bg-slate-100 px-3 py-1 text-sm">
              {r.name}
              {owner && <button aria-label={`${t("setup.retire")} ${r.name}`} className="text-slate-400 hover:text-red-600" onClick={() => retire(`/api/calendar/rooms/${r.id}`)}><Trash2 className="size-3.5" /></button>}
            </li>
          ))}
        </ul>
        {owner && <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (roomName.trim()) run(() => api("/api/calendar/rooms", { body: { name: roomName } })).then((ok) => ok && setRoomName("")); }}>
          <Input aria-label={t("setup.roomName")} placeholder={t("setup.roomName")} value={roomName} onChange={(e) => setRoomName(e.target.value)} required />
          <Button type="submit" variant="secondary">{t("setup.add")}</Button>
        </form>}
      </section>

      <section>
        <Label>{t("setup.services")}</Label>
        <ul className="mb-2 divide-y divide-slate-100 rounded-lg border border-slate-100 text-sm">
          {setup.services.filter((s) => s.active).map((s) => (
            <li key={s.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
              <span className="min-w-[8rem] flex-1 font-medium">{s.name}</span>
              <span className="text-slate-500">{s.minutes} {t("setup.minutesShort")}{s.price && ` · ${priceLabel(info.intl, info.currency, s.price)}`}{s.capacity > 1 && ` · ${t("setup.seats", { n: s.capacity })}`}</span>
              {s.staff_ids.length > 0 && <span className="text-xs text-slate-400">{s.staff_ids.map(nameOf).join(", ")}</span>}
              {s.room_ids.length > 0 && <Badge>{s.room_ids.map(nameOf).join(", ")}</Badge>}
              {owner && <button aria-label={`${t("setup.retire")} ${s.name}`} className="text-slate-400 hover:text-red-600" onClick={() => retire(`/api/calendar/services/${s.id}`)}><Trash2 className="size-3.5" /></button>}
            </li>
          ))}
        </ul>
        {owner && (<form
          className="grid grid-cols-2 items-end gap-2 sm:grid-cols-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (!svc.name.trim()) return;
            run(() =>
              api("/api/calendar/services", {
                body: { name: svc.name, minutes: Number(svc.minutes), buffer_minutes: Number(svc.buffer_minutes), price: svc.price, capacity: Number(svc.capacity), staff_ids: svc.staff_ids, room_ids: svc.room ? [svc.room] : [] },
              })
            ).then((ok) => ok && setSvc({ ...svc, name: "", price: "" }));
          }}
        >
          <div className="col-span-2 sm:col-span-3"><Input aria-label={t("setup.serviceName")} placeholder={t("setup.serviceName")} value={svc.name} onChange={(e) => setSvc({ ...svc, name: e.target.value })} required /></div>
          <div><Label>{t("setup.minutes")}</Label><Input type="number" dir="ltr" min={5} value={svc.minutes} onChange={(e) => setSvc({ ...svc, minutes: e.target.value })} /></div>
          <div><Label>{t("setup.buffer")}</Label><Input type="number" dir="ltr" min={0} value={svc.buffer_minutes} onChange={(e) => setSvc({ ...svc, buffer_minutes: e.target.value })} /></div>
          <div><Label>{t("setup.capacity")}</Label><Input type="number" dir="ltr" min={1} value={svc.capacity} onChange={(e) => setSvc({ ...svc, capacity: e.target.value })} /></div>
          <div><Label>{t("setup.price")}</Label><Input value={svc.price} onChange={(e) => setSvc({ ...svc, price: e.target.value })} /></div>
          {rooms.length > 0 && (
            <div>
              <Label>{t("setup.needsRoom")}</Label>
              <Select value={svc.room} onChange={(e) => setSvc({ ...svc, room: e.target.value })}>
                <option value="">—</option>
                {rooms.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </Select>
            </div>
          )}
          {staff.length > 0 && (
            <fieldset className="col-span-2 sm:col-span-3">
              <legend className="text-xs text-slate-500">{t("setup.whoCan")}</legend>
              <div className="flex flex-wrap gap-3">
                {staff.map((s) => (
                  <label key={s.id} className="flex items-center gap-1 text-sm">
                    <input type="checkbox" className="size-4 accent-brand-600" checked={svc.staff_ids.includes(s.id)} onChange={(e) => setSvc({ ...svc, staff_ids: e.target.checked ? [...svc.staff_ids, s.id] : svc.staff_ids.filter((x) => x !== s.id) })} />
                    {s.name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <div className="col-span-2 sm:col-span-3"><Button type="submit" variant="secondary">{t("setup.add")}</Button></div>
        </form>)}
      </section>

      <section>
        <Label>{t("setup.timeoff")}</Label>
        <ul className="mb-2 space-y-1 text-sm">
          {setup.timeoff.map((o) => (
            <li key={o.id} className="flex items-center gap-2">
              <span className="flex-1">{o.staff_id ? nameOf(o.staff_id) : o.room_id ? nameOf(o.room_id) : t("setup.wholeBusiness")} · {day(o.starts_at)} – {day(o.ends_at - 1)}{o.reason && ` · ${o.reason}`}</span>
              <button aria-label={t("setup.retire")} className="text-slate-400 hover:text-red-600" onClick={() => retire(`/api/calendar/timeoff/${o.id}`)}><Trash2 className="size-3.5" /></button>
            </li>
          ))}
        </ul>
        <form
          className="grid grid-cols-2 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!off.from_date) return;
            run(() => api("/api/calendar/timeoff", { body: { ...off, staff_id: off.staff_id || undefined, to_date: off.to_date || undefined } })).then((ok) => ok && setOff({ staff_id: "", from_date: "", to_date: "", reason: "" }));
          }}
        >
          <div className="col-span-2">
            <Select aria-label={t("setup.staffSelect")} value={off.staff_id} onChange={(e) => setOff({ ...off, staff_id: e.target.value })}>
              <option value="">{t("setup.wholeBusiness")}</option>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </div>
          <div><Label>{t("setup.from")}</Label><Input type="date" dir="ltr" value={off.from_date} onChange={(e) => setOff({ ...off, from_date: e.target.value })} required /></div>
          <div><Label>{t("setup.to")}</Label><Input type="date" dir="ltr" value={off.to_date} onChange={(e) => setOff({ ...off, to_date: e.target.value })} /></div>
          <div className="col-span-2"><Input aria-label={t("setup.reason")} placeholder={t("setup.reason")} value={off.reason} onChange={(e) => setOff({ ...off, reason: e.target.value })} /></div>
          <div className="col-span-2"><Button type="submit" variant="secondary">{t("setup.add")}</Button></div>
        </form>
      </section>
    </Card>
  );
}

/** Lodging: units (who they sleep, pets, rules) and the stays booked on them. */
export function LodgingCard({ setup, reload }: { setup: Setup; reload: () => void }) {
  const { t, info } = useI18n();
  const { me } = useAuth();
  const owner = me?.isOwner !== false;
  // 7D.14-T5: confirming a stay request needs the owner or a "bookings" grant: the button only for them.
  const [mayApprove, setMayApprove] = useState(owner);
  useEffect(() => {
    api<{ kinds: string[] }>("/api/team/my-approvals").then((r) => setMayApprove(r.kinds.includes("bookings"))).catch(() => {});
  }, []);
  const [error, setError] = useState<string | null>(null);
  const [u, setU] = useState({ name: "", max_adults: "2", max_children: "0", pets: false, notes: "" });
  const units = setup.units.filter((x) => x.active);
  const [s, setS] = useState({ unit: "", guest_name: "", phone: "", adults: "2", children: "0", check_in: "", check_out: "" });
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
      reload();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    }
  };
  const unitName = (id: string) => setup.units.find((x) => x.id === id)?.name ?? "";
  // Most businesses don't host anyone: one line, until they open it or have a unit.
  const [open, setOpen] = useState(false);
  if (!units.length && !open)
    return owner ? (
      <Card className="flex flex-wrap items-center gap-x-4 gap-y-2 p-5 text-sm text-slate-600">
        <span>{t("setup.unitsClosed")}</span>
        <button type="button" className="font-medium text-brand-600 underline" onClick={() => setOpen(true)}>{t("setup.units")}</button>
      </Card>
    ) : null;
  return (
    <Card className="space-y-4 p-5">
      <h2 className="font-semibold">{t("setup.units")}</h2>
      <ErrorText error={error} />
      <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100 text-sm">
        {units.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
            <span className="flex-1 font-medium">{x.name}</span>
            <span className="text-slate-500">{x.max_adults} {t("setup.adults")}{x.max_children > 0 && ` · ${x.max_children} ${t("setup.children")}`}{x.pets && ` · ${t("setup.pets")}`}</span>
            {owner && <button aria-label={`${t("setup.retire")} ${x.name}`} className="text-slate-400 hover:text-red-600" onClick={() => run(() => api(`/api/calendar/units/${x.id}`, { method: "DELETE" }))}><Trash2 className="size-3.5" /></button>}
          </li>
        ))}
      </ul>
      {owner && (<form
        className="grid grid-cols-2 gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (u.name.trim() && (await run(() => api("/api/calendar/units", { body: { name: u.name, max_adults: Number(u.max_adults), max_children: Number(u.max_children), pets: u.pets, notes: u.notes } })))) setU({ ...u, name: "", notes: "" });
        }}
      >
        <div className="col-span-2"><Input aria-label={t("setup.unitName")} placeholder={t("setup.unitName")} value={u.name} onChange={(e) => setU({ ...u, name: e.target.value })} required /></div>
        <div><Label>{t("setup.adults")}</Label><Input type="number" dir="ltr" min={1} value={u.max_adults} onChange={(e) => setU({ ...u, max_adults: e.target.value })} /></div>
        <div><Label>{t("setup.children")}</Label><Input type="number" dir="ltr" min={0} value={u.max_children} onChange={(e) => setU({ ...u, max_children: e.target.value })} /></div>
        <label className="col-span-2 flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-brand-600" checked={u.pets} onChange={(e) => setU({ ...u, pets: e.target.checked })} />{t("setup.pets")}</label>
        <div className="col-span-2"><Input aria-label={t("setup.notes")} placeholder={t("setup.notes")} value={u.notes} onChange={(e) => setU({ ...u, notes: e.target.value })} /></div>
        <div className="col-span-2"><Button type="submit" variant="secondary">{t("setup.add")}</Button></div>
      </form>)}

      {units.length > 0 && (
        <>
          <h3 className="font-medium">{t("setup.stays")}</h3>
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100 text-sm">
            {setup.stays.filter((x) => x.status !== "cancelled").map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-2 px-3 py-1.5">
                <span className="flex-1"><span className="font-medium">{x.guest_name}</span> · {unitName(x.unit_id)}</span>
                <span className="text-slate-500">{stayRange(info.intl, x.check_in, x.check_out)}</span>
                <span className="text-xs text-slate-400">{t("setup.nights", { n: nightsBetween(x.check_in, x.check_out) })} · {x.adults} {t("setup.adults")}{x.children > 0 && ` · ${x.children} ${t("setup.children")}`}</span>
                {x.status === "pending" && <Badge color="amber">{t("calendar.status.pending")}</Badge>}
                {x.status === "pending" && mayApprove && <Button className="px-2 py-1 text-xs" onClick={() => run(() => api(`/api/calendar/stays/${x.id}`, { method: "PATCH", body: { status: "confirmed" } }))}>{t("calendar.confirm")}</Button>}
                <Button
                  variant="ghost"
                  className="px-2 py-1 text-xs text-red-600"
                  onClick={async () => {
                    if (await confirmDialog(t("setup.cancelStayConfirm", { name: x.guest_name }), { danger: true })) run(() => api(`/api/calendar/stays/${x.id}`, { method: "PATCH", body: { status: "cancelled" } }));
                  }}
                >
                  {t("setup.cancelStay")}
                </Button>
              </li>
            ))}
          </ul>
          <form
            className="grid grid-cols-2 gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const ok = await run(() => api("/api/calendar/stays", { body: { ...s, unit: s.unit || units[0].id, adults: Number(s.adults), children: Number(s.children) } }));
              if (ok) setS({ ...s, guest_name: "", phone: "" });
            }}
          >
            <div className="col-span-2">
              <Select aria-label={t("setup.unit")} value={s.unit || units[0].id} onChange={(e) => setS({ ...s, unit: e.target.value })}>
                {units.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </Select>
            </div>
            <div className="col-span-2"><Input aria-label={t("setup.guest")} placeholder={t("setup.guest")} value={s.guest_name} onChange={(e) => setS({ ...s, guest_name: e.target.value })} required /></div>
            <div className="col-span-2"><Input aria-label={t("calendar.form.phone")} placeholder={t("calendar.form.phone")} dir="ltr" type="tel" value={s.phone} onChange={(e) => setS({ ...s, phone: e.target.value })} /></div>
            <div><Label>{t("setup.checkIn")}</Label><Input type="date" dir="ltr" value={s.check_in} onChange={(e) => setS({ ...s, check_in: e.target.value })} required /></div>
            <div><Label>{t("setup.checkOut")}</Label><Input type="date" dir="ltr" value={s.check_out} onChange={(e) => setS({ ...s, check_out: e.target.value })} required /></div>
            <div><Label>{t("setup.adults")}</Label><Input type="number" dir="ltr" min={1} value={s.adults} onChange={(e) => setS({ ...s, adults: e.target.value })} /></div>
            <div><Label>{t("setup.children")}</Label><Input type="number" dir="ltr" min={0} value={s.children} onChange={(e) => setS({ ...s, children: e.target.value })} /></div>
            <div className="col-span-2"><Button type="submit">{t("setup.add")}</Button></div>
          </form>
        </>
      )}
    </Card>
  );
}

/** A staff member's own week: one range a day (or a day off) and an optional daily break. */
function StaffHours({ staff, businessWeekly, onSave }: { staff: Staff; businessWeekly: Range[][]; onSave: (b: { weekly: Range[][] | null; breaks: Staff["breaks"] }) => void }) {
  const { t } = useI18n();
  const base = staff.weekly ?? businessWeekly;
  const [rows, setRows] = useState(
    [0, 1, 2, 3, 4, 5, 6].map((d) => {
      const r = base[d] ?? [];
      const br = staff.breaks.find((b) => b.day === d);
      return { on: r.length > 0, start: r[0]?.start ?? "09:00", end: r[r.length - 1]?.end ?? "17:00", bStart: br?.start ?? "", bEnd: br?.end ?? "" };
    })
  );
  const set = (d: number, k: keyof (typeof rows)[number], v: string | boolean) => setRows(rows.map((r, i) => (i === d ? { ...r, [k]: v } : r)));
  return (
    <div className="mt-2 space-y-1">
      {rows.map((r, d) => (
        <div key={d} className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
          <label className="flex w-20 items-center gap-1"><input type="checkbox" className="size-3.5" checked={r.on} onChange={(e) => set(d, "on", e.target.checked)} />{t(`calendar.day.${d}` as MessageKey)}</label>
          {r.on && (
            <>
              {/* Each from–to pair wraps as one piece; times read left to right in every language. */}
              <span dir="ltr" className="flex items-center gap-1 whitespace-nowrap">
                <input type="time" aria-label={`${t(`calendar.day.${d}` as MessageKey)} ${t("calendar.from")}`} value={r.start} onChange={(e) => set(d, "start", e.target.value)} className="rounded border border-slate-200 px-1" />–
                <input type="time" aria-label={`${t(`calendar.day.${d}` as MessageKey)} ${t("calendar.to")}`} value={r.end} onChange={(e) => set(d, "end", e.target.value)} className="rounded border border-slate-200 px-1" />
              </span>
              <span className="flex items-center gap-1 whitespace-nowrap">
                <span className="text-slate-400">{t("setup.break")}</span>
                <span dir="ltr" className="flex items-center gap-1">
                  <input type="time" aria-label={`${t(`calendar.day.${d}` as MessageKey)} ${t("setup.break")} ${t("calendar.from")}`} value={r.bStart} onChange={(e) => set(d, "bStart", e.target.value)} className="rounded border border-slate-200 px-1" />–
                  <input type="time" aria-label={`${t(`calendar.day.${d}` as MessageKey)} ${t("setup.break")} ${t("calendar.to")}`} value={r.bEnd} onChange={(e) => set(d, "bEnd", e.target.value)} className="rounded border border-slate-200 px-1" />
                </span>
              </span>
            </>
          )}
        </div>
      ))}
      <div className="flex gap-2">
        <Button variant="secondary" className="px-2 py-1 text-xs" onClick={() => onSave({ weekly: rows.map((r) => (r.on ? [{ start: r.start, end: r.end }] : [])), breaks: rows.flatMap((r, day) => (r.on && r.bStart && r.bEnd ? [{ day, start: r.bStart, end: r.bEnd }] : [])) })}>{t("calendar.save")}</Button>
        <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => onSave({ weekly: null, breaks: [] })}>{t("setup.businessHours")}</Button>
      </div>
    </div>
  );
}
