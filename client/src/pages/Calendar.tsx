import { useEffect, useMemo, useState } from "react";
import { confirmDialog, notify } from "../lib/dialogs";
import { Link, useLocation } from "wouter";
import { CalendarDays, Check, Copy, Plus, Trash2 } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import type { BookingSettings } from "@shared/booking";
import { api } from "../lib/api";
import { useCopy } from "../lib/copy";
import { publicBase, useAuth } from "../lib/auth";
import { todayIn } from "../lib/dates";
import { useI18n } from "../lib/i18n";
import { useHash } from "../lib/place";
import { Badge, Button, Card, ErrorText, Input, Label, Modal, PageHeader, Segments, Select, Spinner, Textarea, buttonCls, cn } from "../components/ui";
import { BookingSetupCard, LodgingCard, useSetup, type Staff } from "../components/BookingSetupCard";

type Booking = {
  id: string;
  service: string;
  customer_name: string;
  phone: string;
  email: string;
  notes: string;
  starts_at: number;
  ends_at: number;
  status: "pending" | "confirmed" | "cancelled" | "completed" | "no_show";
  source: "agent" | "public" | "manual";
  staff_id?: string;
};
type Waiting = { id: string; customer_name: string; phone: string; email: string; service: string; from_date: string; to_date: string; notes: string; status: "waiting" | "offered" };
type Data = { settings: BookingSettings; publicToken: string; services: { name: string; price: string; minutes: number }[]; bookings: Booking[]; waitlist: Waiting[] };

export default function CalendarPage() {
  const { t, info } = useI18n();
  const { me } = useAuth();
  const [data, setData] = useState<Data | null>(null);
  const [newOpen, setNewOpen] = useState(false);
  const [, nav] = useLocation();
  const view = useHash() === "hours" ? "hours" : "booked";
  // 7D.14-T5: move a booking (the API existed, the page had no way to do it: the owner cancelled and re-booked).
  const [moving, setMoving] = useState<Booking | null>(null);
  // 7D.14-T5: approving a booking request is the owner's, or a staff member's with an explicit grant: the
  // button is shown only to them (it was shown to everyone, and a refused click did nothing visible).
  const [mayApprove, setMayApprove] = useState(me?.isOwner !== false);
  const { setup, reload: reloadSetup } = useSetup();
  const { copied, copy } = useCopy();
  const load = () => api<Data>("/api/calendar").then(setData);
  useEffect(() => {
    load();
    api<{ kinds: string[] }>("/api/team/my-approvals").then((r) => setMayApprove(r.kinds.includes("bookings"))).catch(() => {});
  }, []);
  const byDay = useMemo(() => {
    const m = new Map<string, Booking[]>();
    for (const b of data?.bookings ?? []) {
      const key = new Date(b.starts_at).toLocaleDateString(info.intl, { weekday: "long", day: "numeric", month: "long", timeZone: info.timeZone });
      m.set(key, [...(m.get(key) ?? []), b]);
    }
    return [...m.entries()];
  }, [data, info]);
  if (!data) return <Spinner />;
  const link = `${publicBase(me)}/b/${data.publicToken}`;
  const time = (ms: number) => new Date(ms).toLocaleTimeString(info.intl, { hour: "2-digit", minute: "2-digit", timeZone: info.timeZone });
  const setStatus = async (b: Booking, status: Booking["status"]) => {
    if (status === "cancelled" && !(await confirmDialog(t("calendar.cancelConfirm"), { danger: true }))) return;
    // 7D.14-T5: a refusal (no permission, a lost connection) is shown; it used to be swallowed.
    try {
      const r = await api<{ customerNotice?: { state: string; reason?: string } }>(`/api/calendar/bookings/${b.id}`, { method: "PATCH", body: { status } });
      // 7B F14: the customer's confirmation did not go: say so, never only "confirmed".
      if (r?.customerNotice?.state === "failed") notify(t("calendar.confirmNotSent", { reason: r.customerNotice.reason ?? "" }));
    } catch (e) {
      notify((e as Error).message);
    }
    load();
  };

  return (
    <div className="mx-auto max-w-4xl p-4 md:p-6">
      <PageHeader title={t("calendar.title")} subtitle={t("calendar.subtitle")} actions={<Button onClick={() => setNewOpen(true)}><Plus className="size-4" /> {t("calendar.new")}</Button>} />
      <div className="mb-4 flex">
        <Segments label={t("calendar.title")} value={view} onChange={(v) => nav(v === "hours" ? "/calendar#hours" : "/calendar")} options={[{ key: "booked", label: t("calendar.view.booked") }, { key: "hours", label: t("calendar.view.hours") }]} />
      </div>
      {view === "booked" ? (
        <div className="space-y-4">
          {/* Off: what it gives, and the one way to switch it on. */}
          {!data.settings.enabled && (
            <Card className="flex flex-wrap items-center gap-x-6 gap-y-3 p-5">
              <div className="min-w-0 flex-1 basis-64">
                <h2 className="font-semibold">{t("calendar.offTitle")}</h2>
                <p className="mt-0.5 text-slate-600">{t("calendar.offText")}</p>
              </div>
              <Link href="/calendar#hours" className={buttonCls("primary", "max-sm:w-full")}>{t("calendar.offCta")}</Link>
            </Card>
          )}
          <Card className="p-5">
            <h2 className="mb-3 flex items-center gap-2 font-semibold"><CalendarDays className="size-4 text-brand-600" /> {t("calendar.upcoming")}</h2>
            {byDay.length === 0 ? (
              <p className="text-sm text-slate-500">{t("calendar.empty")}</p>
            ) : (
              byDay.map(([day, list]) => (
                <div key={day} className="mb-4">
                  <h3 className="mb-1 text-sm font-medium text-slate-500">{day}</h3>
                  <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100">
                    {list.map((b) => (
                      <li key={b.id} className={cn("flex flex-wrap items-center gap-3 px-3 py-2 text-sm", b.status === "cancelled" && "opacity-50")}>
                        <span className="w-24 shrink-0 font-semibold tabular-nums">{time(b.starts_at)}–{time(b.ends_at)}</span>
                        {/* 7D.14-T5: at least ~9rem for the name on a phone (it was squeezed to a word per line); badges wrap below. */}
                        <span className="min-w-[9rem] flex-1">
                          <span className="font-medium">{b.customer_name}</span>
                          {b.service && <span className="text-slate-500"> · {b.service}</span>}
                          {b.staff_id && setup && <span className="text-slate-500"> · {setup.staff.find((s) => s.id === b.staff_id)?.name}</span>}
                          {b.phone && <span className="ms-2 text-xs text-slate-400"><bdi dir="ltr">{b.phone}</bdi></span>}
                        </span>
                        <Badge color={b.status === "pending" ? "amber" : b.status === "confirmed" ? "brand" : b.status === "completed" ? "green" : b.status === "no_show" ? "red" : "slate"}>
                          {t(`calendar.status.${b.status}` as MessageKey)}
                        </Badge>
                        <span className="text-xs text-slate-400">{t(`calendar.source.${b.source}` as MessageKey)}</span>
                        {b.status === "pending" && (
                          <span className="flex gap-1">
                            {mayApprove && <Button className="px-2 py-1 text-xs" onClick={() => setStatus(b, "confirmed")}>{t("calendar.confirm")}</Button>}
                            <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setMoving(b)}>{t("calendar.move")}</Button>
                            <Button variant="ghost" className="px-2 py-1 text-xs text-red-600" onClick={() => setStatus(b, "cancelled")}>{t("calendar.cancel")}</Button>
                          </span>
                        )}
                        {b.status === "confirmed" && (
                          <span className="flex flex-wrap gap-1">
                            <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setMoving(b)}>{t("calendar.move")}</Button>
                            <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setStatus(b, "completed")}>{t("calendar.markCompleted")}</Button>
                            <Button variant="ghost" className="px-2 py-1 text-xs" onClick={() => setStatus(b, "no_show")}>{t("calendar.markNoShow")}</Button>
                            <Button variant="ghost" className="px-2 py-1 text-xs text-red-600" onClick={() => setStatus(b, "cancelled")}>{t("calendar.cancel")}</Button>
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))
            )}
          </Card>
          {data.settings.waitlist !== false && (data.settings.enabled || data.waitlist.length > 0) && <WaitlistCard list={data.waitlist} onChange={load} />}
        </div>
      ) : (
        <div className="space-y-4">
          <SettingsCard settings={data.settings} onSaved={load} servicesCount={data.services.length} />
          <Card className="space-y-2 p-5">
            <h2 className="font-semibold">{t("calendar.publicLink")}</h2>
            {/* The link of a booking page that is switched off opens a page that takes no bookings: it is not something to send. */}
            {data.settings.enabled ? (
              <>
                <p className="text-xs text-slate-500">{t("calendar.publicLinkHint")}</p>
                <div className="flex gap-2">
                  <code dir="ltr" className="min-w-0 flex-1 truncate rounded-lg bg-slate-100 px-2 py-1.5 text-xs">{link}</code>
                  <Button variant="secondary" className="px-2" onClick={() => copy(link)} aria-label={copied !== null ? t("common.copied") : t("calendar.copyLink")} title={t("calendar.copyLink")}>
                    {copied !== null ? <Check className="size-4 text-emerald-600" /> : <Copy className="size-4" />}
                  </Button>
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-600">{t("calendar.publicLinkOff")}</p>
            )}
          </Card>
          {setup && <BookingSetupCard setup={setup} businessWeekly={data.settings.weekly} reload={() => { reloadSetup(); load(); }} />}
          {setup && <LodgingCard setup={setup} reload={reloadSetup} />}
        </div>
      )}
      {moving && <MoveBooking booking={moving} staff={(setup?.staff ?? []).filter((s) => s.active)} onClose={() => setMoving(null)} onDone={() => { setMoving(null); load(); }} />}
      {newOpen && <NewBooking services={data.services} staff={(setup?.staff ?? []).filter((s) => s.active)} onClose={() => setNewOpen(false)} onDone={() => { setNewOpen(false); load(); }} />}
    </div>
  );
}

/** Customers waiting for a time: a cancelled time is offered to them on its own. */
function WaitlistCard({ list, onChange }: { list: Waiting[]; onChange: () => void }) {
  const { t, info } = useI18n();
  const day = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(info.intl, { day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <Card className="p-5">
      <h2 className="font-semibold">{t("calendar.waitlistTitle", { n: list.length })}</h2>
      <p className="mt-1 text-xs text-slate-500">{t("calendar.waitlistExplain")}</p>
      {list.length === 0 ? (
        <p className="mt-3 text-sm text-slate-500">{t("calendar.waitlistEmpty")}</p>
      ) : (
        <ul className="mt-3 divide-y divide-slate-100 rounded-lg border border-slate-100">
          {list.map((w) => (
            <li key={w.id} className="flex flex-wrap items-center gap-3 px-3 py-2 text-sm">
              <span className="min-w-0 flex-1">
                <span className="font-medium">{w.customer_name}</span>
                {w.service && <span className="text-slate-500"> · {w.service}</span>}
                <span className="block text-xs text-slate-500">
                  {day(w.from_date)} – {day(w.to_date)}
                  {w.notes && <> · {w.notes}</>}
                  {(w.phone || w.email) && <> · <span dir="ltr" className="text-slate-400">{w.phone || w.email}</span></>}
                </span>
              </span>
              {w.status === "offered" && <Badge color="amber">{t("calendar.waitlistOffered")}</Badge>}
              <Button
                variant="ghost"
                className="px-2 py-1 text-xs text-red-600"
                onClick={async () => {
                  if (!(await confirmDialog(t("calendar.waitlistRemoveConfirm", { name: w.customer_name }), { danger: true }))) return;
                  await api(`/api/calendar/waitlist/${w.id}`, { method: "DELETE" });
                  onChange();
                }}
              >
                {t("profile.remove")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function SettingsCard({ settings, onSaved, servicesCount }: { settings: BookingSettings; onSaved: () => void; servicesCount: number }) {
  const { t } = useI18n();
  const [s, setS] = useState(settings);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const num = (k: keyof BookingSettings, label: MessageKey) => (
    <div>
      <Label>{t(label)}</Label>
      <Input type="number" dir="ltr" value={String(s[k])} onChange={(e) => setS({ ...s, [k]: Number(e.target.value) })} />
    </div>
  );
  const setRange = (day: number, i: number, key: "start" | "end", v: string) =>
    setS({ ...s, weekly: s.weekly.map((ranges, d) => (d === day ? ranges.map((r, j) => (j === i ? { ...r, [key]: v } : r)) : ranges)) });
  return (
    <Card className="space-y-4 p-5">
      <h2 className="font-semibold">{t("calendar.settings")}</h2>
      <label className="flex items-start gap-3">
        <input type="checkbox" className="mt-1 size-4 accent-brand-600" checked={s.enabled} onChange={(e) => setS({ ...s, enabled: e.target.checked })} />
        <span><span className="font-medium">{t("calendar.enabled")}</span><span className="block text-xs text-slate-500">{t("calendar.enabledHint")}</span></span>
      </label>
      <div>
        <Label>{t("calendar.weekly")}</Label>
        <div className="space-y-1.5">
          {s.weekly.map((ranges, day) => (
            <div key={day} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="w-16 shrink-0">{t(`calendar.day.${day}` as MessageKey)}</span>
              {ranges.length === 0 && <span className="text-slate-400">{t("calendar.closed")}</span>}
              {ranges.map((r, i) => (
                <span key={i} className="flex items-center gap-1" dir="ltr">
                  <input type="time" aria-label={`${t(`calendar.day.${day}` as MessageKey)} ${i + 1}: ${t("calendar.from")}`} value={r.start} onChange={(e) => setRange(day, i, "start", e.target.value)} className="rounded border border-slate-200 px-1 py-0.5" />
                  –
                  <input type="time" aria-label={`${t(`calendar.day.${day}` as MessageKey)} ${i + 1}: ${t("calendar.to")}`} value={r.end} onChange={(e) => setRange(day, i, "end", e.target.value)} className="rounded border border-slate-200 px-1 py-0.5" />
                  <button aria-label={t("profile.remove")} className="text-slate-400 hover:text-red-600" onClick={() => setS({ ...s, weekly: s.weekly.map((x, d) => (d === day ? x.filter((_, j) => j !== i) : x)) })}><Trash2 className="size-3.5" /></button>
                </span>
              ))}
              {ranges.length < 3 && (
                <button className="text-xs text-brand-600" onClick={() => setS({ ...s, weekly: s.weekly.map((x, d) => (d === day ? [...x, { start: "09:00", end: "17:00" }] : x)) })}>
                  + {t("calendar.addRange")}
                </button>
              )}
            </div>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {num("slotMinutes", "calendar.slotMinutes")}
        {num("stepMinutes", "calendar.stepMinutes")}
        {num("bufferMinutes", "calendar.bufferMinutes")}
        {num("minNoticeHours", "calendar.minNoticeHours")}
        {num("maxDaysAhead", "calendar.maxDaysAhead")}
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-brand-600" checked={s.reminders} onChange={(e) => setS({ ...s, reminders: e.target.checked })} />
        {t("calendar.reminders")}
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={s.waitlist !== false} onChange={(e) => setS({ ...s, waitlist: e.target.checked })} />
        <span>{t("calendar.waitlist")}<span className="block text-xs text-slate-500">{t("calendar.waitlistHint")}</span></span>
      </label>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={!!s.recall} onChange={(e) => setS({ ...s, recall: e.target.checked })} />
        <span>{t("calendar.recall")}<span className="block text-xs text-slate-500">{t("calendar.recallHint")}</span></span>
      </label>
      {s.recall && (
        <div className="max-w-[12rem]">
          <Label>{t("calendar.recallWeeks")}</Label>
          <Input type="number" dir="ltr" min={1} max={52} value={String(s.recallWeeks ?? 6)} onChange={(e) => setS({ ...s, recallWeeks: Number(e.target.value) })} />
        </div>
      )}
      <p className="text-xs text-slate-500">{t("calendar.servicesHint")} ({servicesCount})</p>
      <ErrorText error={error} />
      {msg && <p className="text-sm text-emerald-700">{msg}</p>}
      <Button
        onClick={async () => {
          setError(null);
          try {
            await api("/api/calendar/settings", { method: "PUT", body: s });
            setMsg(t("calendar.saved"));
            onSaved();
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        {t("calendar.save")}
      </Button>
    </Card>
  );
}

/** 7D.14-T5: the same booking at another day/time (and staff member); a taken time is refused in the form. */
function MoveBooking({ booking, staff, onClose, onDone }: { booking: Booking; staff: Staff[]; onClose: () => void; onDone: () => void }) {
  const { t, info } = useI18n();
  const at = new Date(booking.starts_at);
  const [f, setF] = useState({
    date: todayIn(info.timeZone, booking.starts_at),
    time: at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: info.timeZone }),
    staff: booking.staff_id ?? "",
  });
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title={t("calendar.moveTitle", { name: booking.customer_name })}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          setBusy(true);
          setError(null);
          try {
            await api(`/api/calendar/bookings/${booking.id}/move`, { body: { date: f.date, time: f.time, staff: f.staff || undefined } });
            onDone();
          } catch (err) {
            setError((err as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <div><Label>{t("calendar.form.date")}</Label><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} required /></div>
          <div><Label>{t("calendar.form.time")}</Label><Input type="time" value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })} required /></div>
        </div>
        {staff.length > 0 && booking.staff_id && (
          <div>
            <Label>{t("setup.staffSelect")}</Label>
            <Select value={f.staff} onChange={(e) => setF({ ...f, staff: e.target.value })}>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </div>
        )}
        <ErrorText error={error} />
        <Button type="submit" loading={busy}>{t("calendar.moveSave")}</Button>
      </form>
    </Modal>
  );
}

function NewBooking({ services, staff, onClose, onDone }: { services: Data["services"]; staff: Staff[]; onClose: () => void; onDone: () => void }) {
  const { t, info } = useI18n();
  const today = todayIn(info.timeZone);
  const [f, setF] = useState({ service: services[0]?.name ?? "", date: today, time: "10:00", customer_name: "", phone: "", email: "", notes: "", staff: "" });
  const [error, setError] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <Modal open onClose={onClose} title={t("calendar.new")}>
      <form
        className="space-y-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setError(null);
          try {
            await api("/api/calendar/bookings", { body: { ...f, staff: f.staff || undefined } });
            onDone();
          } catch (err) {
            setError((err as Error).message);
          }
        }}
      >
        {services.length > 0 && (
          <div><Label>{t("calendar.form.service")}</Label><Select value={f.service} onChange={set("service")}>{services.map((s) => <option key={s.name}>{s.name}</option>)}</Select></div>
        )}
        {staff.length > 0 && (
          <div>
            <Label>{t("setup.staffSelect")}</Label>
            <Select value={f.staff} onChange={set("staff")}>
              <option value="">{t("setup.anyStaff")}</option>
              {staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </div>
        )}
        <div className="grid grid-cols-2 gap-3">
          <div><Label>{t("calendar.form.date")}</Label><Input type="date" value={f.date} onChange={set("date")} required /></div>
          <div><Label>{t("calendar.form.time")}</Label><Input type="time" value={f.time} onChange={set("time")} required /></div>
        </div>
        <div><Label>{t("calendar.form.name")}</Label><Input value={f.customer_name} onChange={set("customer_name")} required /></div>
        <div className="grid grid-cols-2 gap-3">
          <div><Label>{t("calendar.form.phone")}</Label><Input dir="ltr" type="tel" value={f.phone} onChange={set("phone")} /></div>
          <div><Label>{t("calendar.form.email")}</Label><Input dir="ltr" type="email" value={f.email} onChange={set("email")} /></div>
        </div>
        <div><Label>{t("calendar.form.notes")}</Label><Textarea rows={2} value={f.notes} onChange={set("notes")} /></div>
        <ErrorText error={error} />
        <Button type="submit">{t("common.save")}</Button>
      </form>
    </Modal>
  );
}
