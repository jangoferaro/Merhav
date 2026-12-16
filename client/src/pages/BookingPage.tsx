import { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { isLocale } from "@shared/locale";
import { addDays } from "@shared/booking";
import { api } from "../lib/api";
import { todayIn } from "../lib/dates";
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
};

/** Public booking page (/b/:token): service → day → time → details. Same rules as the agents. */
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
  useEffect(() => {
    if (!info?.enabled) return;
    setSlots(null);
    setTime("");
    api<{ slots: string[] }>(`/api/public/booking/${token}/slots?date=${date}&service=${encodeURIComponent(service)}${staff ? `&staff=${encodeURIComponent(staff)}` : ""}`).then((r) => setSlots(r.slots)).catch(() => setSlots([]));
  }, [info, date, service, staff]);

  if (missing) return <div className="p-10 text-center text-slate-500">{t("booking.unavailable")}</div>;
  if (!info) return <Spinner />;
  const days = Array.from({ length: Math.min(14, info.maxDaysAhead) }, (_, i) => addDays(today, i));
  if (!days.includes(date)) days.push(date);
  const dayLabel = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString(loc.intl, { weekday: "short", day: "numeric", month: "short" });

  return (
    <main className="min-h-full bg-gradient-to-b from-brand-50 to-transparent">
      <div className="mx-auto max-w-xl px-5 py-10">
        <h1 className="text-2xl font-extrabold">{t("booking.title")}</h1>
        <p className="text-slate-600">{info.business}</p>
        {!info.enabled ? (
          <Card className="mt-6 p-6 text-slate-500">{t("booking.unavailable")}</Card>
        ) : done ? (
          <Card className="mt-6 p-8 text-center">
            <CheckCircle2 className="mx-auto size-12 text-emerald-600" />
            <h2 className="mt-3 text-xl font-bold">{done === "pending" ? t("booking.pending") : t("booking.done")}</h2>
            <p className="mt-1 text-slate-600">{t(done === "pending" ? "booking.pendingText" : "booking.doneText", { service, date: dayLabel(date), time })}</p>
          </Card>
        ) : (
          <Card className="mt-6 space-y-5 p-6">
            {info.services.length > 0 && (
              <div>
                <Label>{t("booking.chooseService")}</Label>
                <div className="flex flex-wrap gap-2">
                  {info.services.map((s) => (
                    <button key={s.name} onClick={() => setService(s.name)} className={cn("rounded-lg border px-3 py-2 text-sm", s.name === service ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200")}>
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
                    <button key={s.id} onClick={() => setStaff(s.id)} className={cn("rounded-lg border px-3 py-2 text-sm", s.id === staff ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200")}>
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
                <div className="grid grid-cols-4 gap-2" dir="ltr">
                  {slots.map((s) => (
                    <button key={s} onClick={() => setTime(s)} className={cn("rounded-lg border py-2 text-sm tabular-nums", s === time ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200")}>{s}</button>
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
                <Button type="submit" loading={busy} className="w-full">{t("booking.submit")} · {dayLabel(date)} {time}</Button>
              </form>
            )}
          </Card>
        )}
        {info.branding !== false && <p className="mt-8 text-center text-xs text-slate-400">{t("common.poweredBy", { brand: brand.name })}</p>}
      </div>
    </main>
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
