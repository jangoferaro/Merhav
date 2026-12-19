import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { isLocale } from "@shared/locale";
import { addDays } from "@shared/booking";
import { api } from "../lib/api";
import { stayRange, todayIn } from "../lib/dates";
import { priceLabel } from "../lib/money";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, Input, Label, Spinner, cn } from "../components/ui";

type Info = {
  business: string;
  locale: string;
  enabled: boolean;
  services: { name: string; price: string; minutes: number }[];
  /** 7D.13-B: the staff a customer may choose (names only); absent or empty = one calendar. */
  staff?: { id: string; name: string }[];
  maxDaysAhead: number;
  privacy: { controller: string; url: string };
  branding?: boolean;
  waitlist?: boolean;
  /** 7D.13-H2: false = no hourly times (a B&B with units only). */
  hourly?: boolean;
  /** 7D.13-H2: the lodging units the business lets by the night; empty = no stays. */
  units?: Unit[];
  maxStayNights?: number;
  stayDaysAhead?: number;
};
type Unit = { id: string; name: string; max_adults: number; max_children: number; max_guests: number; pets: boolean; price_night: string; notes: string; earlyCheckIn?: boolean };

/**
 * Public booking page (/b/:token): service → day → time → details. Same rules as the agents.
 * 7D.13-H2: a business with lodging units offers a stay (dates, party, a unit that fits) instead; one with
 * units and calendar services (an agriturismo with dinners or tours) offers both, one at a time.
 */
export default function BookingPage({ token }: { token: string }) {
  const { t, setLocale, info: loc, brand } = useI18n();
  const [info, setInfo] = useState<Info | null>(null);
  const [missing, setMissing] = useState(false);
  const [service, setService] = useState("");
  const today = todayIn(loc.timeZone);
  // A link from a waiting-list message opens on the day that was freed, for the service asked.
  const query = new URLSearchParams(window.location.search);
  const asked = query.get("date") ?? "";
  const [date, setDate] = useState(/^\d{4}-\d{2}-\d{2}$/.test(asked) && asked >= today ? asked : today);
  const [slots, setSlots] = useState<string[] | null>(null);
  const [time, setTime] = useState("");
  const [staff, setStaff] = useState("");
  const [form, setForm] = useState({ customer_name: "", phone: "", email: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<false | "confirmed" | "pending">(false);
  const [mode, setMode] = useState<"stay" | "time">("stay");

  useEffect(() => {
    api<Info>(`/api/public/booking/${token}`)
      .then((d) => {
        if (isLocale(d.locale)) setLocale(d.locale);
        setInfo(d);
        const want = query.get("service");
        setService(d.services.find((x) => x.name === want)?.name ?? d.services[0]?.name ?? "");
        document.title = `${t("booking.title")} · ${d.business}`;
      })
      .catch(() => setMissing(true));
  }, [token]);
  const units = info?.units ?? [];
  const hourly = info?.hourly !== false;
  const showTime = hourly && (units.length === 0 || mode === "time");
  useEffect(() => {
    if (!info?.enabled || !showTime) return;
    setSlots(null);
    setTime("");
    api<{ slots: string[] }>(`/api/public/booking/${token}/slots?date=${date}&service=${encodeURIComponent(service)}${staff ? `&staff=${encodeURIComponent(staff)}` : ""}`).then((r) => setSlots(r.slots)).catch(() => setSlots([]));
  }, [info, date, service, staff, showTime]);

  if (missing) return <div className="p-10 text-center text-slate-500">{t("booking.unavailable")}</div>;
  if (!info) return <Spinner />;
  const days = Array.from({ length: Math.min(14, info.maxDaysAhead) }, (_, i) => addDays(today, i));
  if (!days.includes(date)) days.push(date);
  const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(loc.intl, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <main className="min-h-full bg-gradient-to-b from-brand-50 to-transparent">
      <div className="mx-auto max-w-xl px-5 py-10">
        <h1 className="text-2xl font-extrabold">{units.length ? t(hourly ? "booking.titleBoth" : "booking.stayTitle") : t("booking.title")}</h1>
        <p className="text-slate-600">{info.business}</p>
        {!info.enabled ? (
          <Card className="mt-6 p-6 text-slate-500">{t("booking.unavailable")}</Card>
        ) : units.length > 0 && !showTime ? (
          <>
            {hourly && <ModeSwitch mode={mode} setMode={setMode} />}
            <StayForm token={token} info={info} today={today} />
          </>
        ) : done ? (
          <Card className="mt-6 p-8 text-center">
            <CheckCircle2 className="mx-auto size-12 text-emerald-600" />
            <h2 className="mt-3 text-xl font-bold">{done === "pending" ? t("booking.pending") : t("booking.done")}</h2>
            <p className="mt-1 text-slate-600">{t(done === "pending" ? "booking.pendingText" : "booking.doneText", { service, date: dayLabel(date), time })}</p>
          </Card>
        ) : (
          <>
          {units.length > 0 && <ModeSwitch mode={mode} setMode={setMode} />}
          <Card className="mt-6 space-y-5 p-6">
            {info.services.length > 0 && (
              <div>
                <Label>{t("booking.chooseService")}</Label>
                <div className="flex flex-wrap gap-2">
                  {info.services.map((s) => (
                    <button key={s.name} aria-pressed={s.name === service} onClick={() => setService(s.name)} className={cn("rounded-lg border px-3 py-2 text-sm", s.name === service ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200")}>
                      {s.name} {s.price && <span className="text-slate-500">· {priceLabel(loc.intl, loc.currency, s.price)}</span>}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {(info.staff?.length ?? 0) > 1 && (
              <div>
                <Label>{t("booking.chooseStaff")}</Label>
                <div className="flex flex-wrap gap-2">
                  {[{ id: "", name: t("setup.anyStaff") }, ...info.staff!].map((s) => (
                    <button key={s.id} aria-pressed={s.id === staff} onClick={() => setStaff(s.id)} className={cn("rounded-lg border px-3 py-2 text-sm", s.id === staff ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200")}>
                      {s.name}
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div>
              <Label>{t("booking.chooseDay")}</Label>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {days.map((d) => (
                  <button key={d} onClick={() => setDate(d)} className={cn("shrink-0 rounded-lg border px-3 py-2 text-sm", d === date ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200")}>
                    {dayLabel(d)}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <Label>{t("booking.chooseTime")}</Label>
              {!slots ? <Spinner /> : slots.length === 0 ? (
                <>
                  <p className="text-sm text-slate-500">{t("calendar.noSlots")}</p>
                  {info.waitlist && <WaitForm token={token} service={service} date={date} privacy={info.privacy} />}
                </>
              ) : (
                // The grid follows the page (in Hebrew the earliest time is on the right); each time reads as a number.
                <div className="grid grid-cols-4 gap-2" data-slots>
                  {slots.map((s) => (
                    <button key={s} dir="ltr" aria-pressed={s === time} onClick={() => setTime(s)} className={cn("rounded-lg border py-2 text-sm tabular-nums", s === time ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200")}>{s}</button>
                  ))}
                </div>
              )}
            </div>
            {time && (
              <form
                className="space-y-3 border-t border-slate-100 pt-4"
                onSubmit={async (e) => {
                  e.preventDefault();
                  setBusy(true);
                  setError(null);
                  try {
                    const r = await api<{ pending?: boolean }>(`/api/public/booking/${token}`, { body: { service, date, time, ...form, ...(staff ? { staff } : {}) } });
                    setDone(r.pending ? "pending" : "confirmed");
                  } catch (err) {
                    setError((err as Error).message);
                    setBusy(false);
                  }
                }}
              >
                <h2 className="font-semibold">{t("booking.details")}</h2>
                <div><Label>{t("calendar.form.name")}</Label><Input value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} required /></div>
                <div className="grid grid-cols-2 gap-3">
                  <div><Label>{t("calendar.form.phone")}</Label><Input dir="ltr" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required={!form.email} /></div>
                  <div><Label>{t("calendar.form.email")}</Label><Input dir="ltr" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
                </div>
                <p className="text-xs text-slate-500">
                  {t("privacy.formNotice", { business: info.privacy.controller })}{" "}
                  <a href={info.privacy.url} target="_blank" rel="noopener" className="underline">{t("privacy.link")}</a>
                </p>
                <ErrorText error={error} />
                <Button type="submit" loading={busy} className="w-full">{t("booking.submit")} · {dayLabel(date)} <span dir="ltr">{time}</span></Button>
              </form>
            )}
          </Card>
          </>
        )}
        {info.branding !== false && <p className="mt-8 text-center text-xs text-slate-400">{t("common.poweredBy", { brand: brand.name })}</p>}
      </div>
    </main>
  );
}

/** Stays or timed services, for a business that has both. */
function ModeSwitch({ mode, setMode }: { mode: "stay" | "time"; setMode: (m: "stay" | "time") => void }) {
  const { t } = useI18n();
  return (
    <div role="tablist" className="mt-6 grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1">
      {(["stay", "time"] as const).map((m) => (
        <button key={m} role="tab" aria-selected={mode === m} data-mode={m} onClick={() => setMode(m)} className={cn("rounded-lg px-3 py-2 text-sm font-medium", mode === m ? "bg-white text-brand-700 shadow-sm" : "text-slate-600")}>
          {t(m === "stay" ? "booking.modeStay" : "booking.modeTime")}
        </button>
      ))}
    </div>
  );
}

/**
 * A stay: dates and party → the units free for every night that fit → details → a request. The nights are
 * held at once; the business confirms it (the visitor never does).
 */
function StayForm({ token, info, today }: { token: string; info: Info; today: string }) {
  const { t, info: loc } = useI18n();
  const all = info.units ?? [];
  const [q, setQ] = useState({ check_in: today, check_out: addDays(today, 1), adults: 2, children: 0 });
  const [found, setFound] = useState<{ nights: number; units: Unit[]; for: string } | null>(null);
  const [unit, setUnit] = useState<Unit | null>(null);
  const [form, setForm] = useState({ guest_name: "", phone: "", email: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ unit: string; dates: string; nights: number } | null>(null);
  const takesChildren = all.some((u) => u.max_children > 0);
  const last = addDays(today, info.stayDaysAhead ?? 365);
  const nightsLabel = (n: number) => (n === 1 ? t("booking.oneNight") : t("booking.nights", { n: String(n) }));
  const key = JSON.stringify(q);
  const search = async () => {
    setBusy(true);
    setError(null);
    setUnit(null);
    try {
      const r = await api<{ nights: number; units: Unit[] }>(`/api/public/booking/${token}/stays?check_in=${q.check_in}&check_out=${q.check_out}&adults=${q.adults}&children=${q.children}`);
      setFound({ ...r, for: key });
    } catch (err) {
      setError((err as Error).message);
      setFound(null);
    } finally {
      setBusy(false);
    }
  };
  if (done)
    return (
      <Card className="mt-6 p-8 text-center">
        <CheckCircle2 className="mx-auto size-12 text-emerald-600" />
        <h2 className="mt-3 text-xl font-bold">{t("booking.pending")}</h2>
        <p className="mt-1 text-slate-600">{t("booking.stayPendingText", { unit: done.unit, dates: done.dates, nights: nightsLabel(done.nights) })}</p>
      </Card>
    );
  const fresh = found && found.for === key;
  const capacity = (u: Unit) =>
    [t("booking.upToAdults", { n: String(u.max_adults) }), u.max_children ? t("booking.upToChildren", { n: String(u.max_children) }) : t("booking.noChildren"), u.pets ? t("booking.petsOk") : t("booking.noPets")].join(" · ");
  return (
    <Card className="mt-6 space-y-5 p-6">
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void search();
        }}
      >
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>{t("booking.checkIn")}</Label>
            <Input type="date" data-stay-in min={today} max={last} value={q.check_in} required onChange={(e) => setQ({ ...q, check_in: e.target.value, check_out: e.target.value && e.target.value >= q.check_out ? addDays(e.target.value, 1) : q.check_out })} />
          </div>
          <div>
            <Label>{t("booking.checkOut")}</Label>
            <Input type="date" data-stay-out min={q.check_in ? addDays(q.check_in, 1) : today} value={q.check_out} required onChange={(e) => setQ({ ...q, check_out: e.target.value })} />
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <Label>{t("booking.adults")}</Label>
            <Input type="number" inputMode="numeric" min={1} max={40} value={q.adults} required onChange={(e) => setQ({ ...q, adults: Math.max(1, Number(e.target.value) || 1) })} />
          </div>
          {takesChildren && (
            <div>
              <Label>{t("booking.children")}</Label>
              <Input type="number" inputMode="numeric" min={0} max={40} value={q.children} onChange={(e) => setQ({ ...q, children: Math.max(0, Number(e.target.value) || 0) })} />
            </div>
          )}
        </div>
        <Button type="submit" variant={fresh ? "secondary" : undefined} loading={busy && !unit} className="w-full" data-stay-search>
          {t("booking.searchStay")}
        </Button>
      </form>
      {fresh && (
        <div className="space-y-3 border-t border-slate-100 pt-4">
          <p className="text-sm text-slate-600">
            {stayRange(loc.intl, q.check_in, q.check_out)} · {nightsLabel(found.nights)}
          </p>
          {found.units.length === 0 ? (
            <p className="text-sm text-slate-500">{t("booking.noUnits")}</p>
          ) : (
            <>
              <p className="text-sm font-medium">{t("booking.unitsFree")}</p>
              {found.units.map((u) => (
                <div key={u.id} data-unit={u.name} className={cn("flex items-start justify-between gap-3 rounded-lg border p-3", unit?.id === u.id ? "border-brand-600 bg-brand-50" : "border-slate-200")}>
                  <div className="min-w-0">
                    <p className="font-semibold">{u.name}</p>
                    <p className="text-xs text-slate-500">{capacity(u)}</p>
                    {u.price_night && <p className="text-sm text-slate-700">{t("booking.perNight", { price: priceLabel(loc.intl, loc.currency, u.price_night) })}</p>}
                    {u.notes && <p className="text-xs text-slate-500">{u.notes}</p>}
                    {u.earlyCheckIn && <p className="text-xs text-emerald-700">{t("booking.earlyCheckIn")}</p>}
                  </div>
                  <Button type="button" variant={unit?.id === u.id ? undefined : "secondary"} className="shrink-0" onClick={() => setUnit(u)} aria-pressed={unit?.id === u.id}>
                    {unit?.id === u.id ? t("booking.chosenUnit") : t("booking.chooseUnit")}
                  </Button>
                </div>
              ))}
            </>
          )}
        </div>
      )}
      {fresh && unit && (
        <form
          className="space-y-3 border-t border-slate-100 pt-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              const r = await api<{ nights: number }>(`/api/public/booking/${token}/stay`, { body: { unit: unit.id, ...q, ...form } });
              setDone({ unit: unit.name, dates: stayRange(loc.intl, q.check_in, q.check_out), nights: r.nights });
            } catch (err) {
              setError((err as Error).message);
              setBusy(false);
            }
          }}
        >
          <h2 className="font-semibold">{t("booking.details")}</h2>
          <div><Label>{t("calendar.form.name")}</Label><Input data-guest-name value={form.guest_name} onChange={(e) => setForm({ ...form, guest_name: e.target.value })} required /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><Label>{t("calendar.form.phone")}</Label><Input data-guest-phone dir="ltr" type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} required={!form.email} /></div>
            <div><Label>{t("calendar.form.email")}</Label><Input dir="ltr" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></div>
          </div>
          <div><Label>{t("booking.stayNotes")}</Label><Input value={form.notes} maxLength={300} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></div>
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">{t("booking.stayRequestNote")}</p>
          <p className="text-xs text-slate-500">
            {t("privacy.formNotice", { business: info.privacy.controller })}{" "}
            <a href={info.privacy.url} target="_blank" rel="noopener" className="underline">{t("privacy.link")}</a>
          </p>
          <Button type="submit" loading={busy} className="w-full" data-stay-submit>
            {t("booking.staySubmit")} · {unit.name}
          </Button>
        </form>
      )}
      <ErrorText error={error} />
    </Card>
  );
}

/** No free time that day: leave a name and number, and get a message if a time opens that week. */
function WaitForm({ token, service, date, privacy }: { token: string; service: string; date: string; privacy: Info["privacy"] }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ customer_name: "", phone: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  if (done) return <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{t("booking.waitDone")}</p>;
  if (!open)
    return (
      <Button variant="secondary" className="mt-3" onClick={() => setOpen(true)}>
        {t("booking.waitOffer")}
      </Button>
    );
  return (
    <form
      className="mt-3 space-y-3 rounded-lg border border-slate-200 p-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          await api(`/api/public/booking/${token}/waitlist`, { body: { ...f, service, from_date: date, to_date: addDays(date, 6) } });
          setDone(true);
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <p className="text-sm text-slate-600">{t("booking.waitExplain")}</p>
      <div><Label>{t("calendar.form.name")}</Label><Input value={f.customer_name} onChange={(e) => setF({ ...f, customer_name: e.target.value })} required /></div>
      <div><Label>{t("calendar.form.phone")}</Label><Input dir="ltr" type="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} required /></div>
      <p className="text-xs text-slate-500">
        {t("privacy.formNotice", { business: privacy.controller })}{" "}
        <a href={privacy.url} target="_blank" rel="noopener" className="underline">{t("privacy.link")}</a>
      </p>
      <ErrorText error={error} />
      <Button type="submit" loading={busy} className="w-full">{t("booking.waitSubmit")}</Button>
    </form>
  );
}
