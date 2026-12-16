import { useEffect, useState } from "react";
import { Wallet } from "lucide-react";
import { api, fmtDate } from "../lib/api";
import { Badge, Button, Card, Empty, ErrorText, Input, PageHeader, Select } from "../components/ui";
import { useI18n } from "../lib/i18n";

/**
 * 7D.13-C: the owner's view of the business's own money (what customers owe it). Not our subscription
 * (that is the Plan page). The owner sees each request's exact state and every action on it.
 * Texts are local to this page (he / it), so it adds no keys to the shared dictionaries.
 */
type Req = {
  id: string;
  customer_name: string;
  customer_contact: string;
  currency: string;
  amount_minor: number;
  description: string;
  status: string;
  claim: string;
  checkout_state: string;
  checkout_url: string;
  paid: number;
  refunded: number;
  credited: number;
  written_off: number;
  balance: number;
  created_at: number;
};
type ImportRes = { imported: number; existing: number; skipped_paid: number; invalid: number; changed_in_app: string[]; paid_in_app_open_here: string[] };
type Hist = { action: string; state: string; detail: string; at: number };
type Sum = { by_currency: Record<string, { collected: number; refunded: number; credited: number; written_off: number; outstanding: number; overdue: number; open_requests: number }>; sources: string[]; missing: string[] };

const T = {
  he: {
    title: "תשלומים מלקוחות",
    subtitle: "דרישות תשלום, תשלומים חלקיים, יתרות, החזרים וזיכויים. הכסף של העסק, לא המנוי שלכם אצלנו.",
    new: "דרישת תשלום חדשה",
    customer: "לקוח",
    contact: "טלפון או מייל",
    amount: "סכום",
    what: "עבור",
    create: "יצירה",
    collected: "נגבה החודש",
    outstanding: "פתוח לגבייה",
    credited: "זיכויים",
    refunded: "הוחזר",
    empty: "אין עדיין דרישות תשלום",
    emptyText: "צרו דרישה כאן או בקשו מהצוות. תשלום נרשם רק על ידכם או מאישור של ספק התשלומים.",
    balance: "יתרה",
    of: "מתוך",
    paid: "שולם",
    claim: "הלקוח אומר ששילם (לא אומת)",
    history: "מה קרה",
    importTitle: (n: number) => `${n} שורות שלא שולמו בטבלת הגבייה של האפליקציה עדיין לא כאן`,
    importText: "ייבוא חד-כיווני: כל שורה שלא סומנה 'שולם' נפתחת כדרישת תשלום, פעם אחת בלבד. השורות באפליקציה לא משתנות ולא נמחקות.",
    importDo: "ייבוא",
    importDone: (r: ImportRes) => `יובאו ${r.imported}. כבר כאן: ${r.existing}. שולמו (לא יובאו): ${r.skipped_paid}. חסרים פרטים: ${r.invalid}.${r.changed_in_app.length ? ` השתנו באפליקציה אחרי הייבוא (לבדיקה): ${r.changed_in_app.length}.` : ""}${r.paid_in_app_open_here.length ? ` סומנו 'שולם' באפליקציה ופתוחים כאן (לרשום תשלום אם התקבל): ${r.paid_in_app_open_here.length}.` : ""}`,
    method: "אמצעי",
    actions: { payment: "רישום תשלום", refund: "החזר", credit: "זיכוי", "write-off": "מחיקת יתרה", cancel: "ביטול", remind: "הכנת תזכורת", link: "קישור לתשלום", "dismiss-claim": "התשלום לא הגיע" },
    status: {
      requested: "נדרש",
      sent: "נשלח",
      partially_paid: "שולם חלקית",
      paid: "שולם",
      overpaid: "שולם ביתר",
      credited: "זוכה",
      refunded: "הוחזר",
      written_off: "נמחק",
      cancelled: "בוטל",
      disputed: "במחלוקת",
      failed: "נכשל",
    } as Record<string, string>,
    missing: "לא כלול בחישוב",
  },
  it: {
    title: "Pagamenti dei clienti",
    subtitle: "Richieste di pagamento, acconti, saldi, rimborsi e note di credito. I soldi della tua attività, non il tuo abbonamento con noi.",
    new: "Nuova richiesta di pagamento",
    customer: "Cliente",
    contact: "Telefono o e-mail",
    amount: "Importo",
    what: "Per",
    create: "Crea",
    collected: "Incassato questo mese",
    outstanding: "Da incassare",
    credited: "Note di credito",
    refunded: "Rimborsato",
    empty: "Ancora nessuna richiesta di pagamento",
    emptyText: "Creala qui o chiedila al team. Un pagamento viene registrato solo da te o dalla conferma del fornitore di pagamento.",
    balance: "Saldo",
    of: "su",
    paid: "Pagato",
    claim: "Il cliente dice di aver pagato (non verificato)",
    history: "Cosa è successo",
    method: "Metodo",
    actions: { payment: "Registra pagamento", refund: "Rimborso", credit: "Nota di credito", "write-off": "Stralcio", cancel: "Annulla", remind: "Prepara promemoria", link: "Link di pagamento", "dismiss-claim": "Pagamento non arrivato" },
    status: {
      requested: "Richiesto",
      sent: "Inviato",
      partially_paid: "Pagato in parte",
      paid: "Pagato",
      overpaid: "Pagato in eccesso",
      credited: "Accreditato",
      refunded: "Rimborsato",
      written_off: "Stralciato",
      cancelled: "Annullato",
      disputed: "Contestato",
      failed: "Non riuscito",
    } as Record<string, string>,
    missing: "Non incluso nel calcolo",
    importTitle: (n: number) => `${n} righe non pagate della tabella Pagamenti dell'app non sono ancora qui`,
    importText: "Importazione in un solo senso: ogni riga non segnata come pagata diventa una richiesta di pagamento, una volta sola. Le righe dell'app non vengono modificate né cancellate.",
    importDo: "Importa",
    importDone: (r: ImportRes) => `Importate ${r.imported}. Già presenti: ${r.existing}. Pagate (non importate): ${r.skipped_paid}. Dati mancanti: ${r.invalid}.${r.changed_in_app.length ? ` Modificate nell'app dopo l'importazione (da controllare): ${r.changed_in_app.length}.` : ""}${r.paid_in_app_open_here.length ? ` Pagate nell'app ma aperte qui (registra il pagamento se è arrivato): ${r.paid_in_app_open_here.length}.` : ""}`,
  },
};

const COLOR: Record<string, "slate" | "green" | "amber" | "brand" | "red"> = { paid: "green", credited: "green", partially_paid: "amber", sent: "brand", overpaid: "amber", disputed: "red", failed: "red", cancelled: "slate", refunded: "slate", written_off: "slate", requested: "slate" };
const AMOUNT_ACTIONS = new Set(["payment", "refund", "credit", "write-off"]);

export default function Payments() {
  const { locale } = useI18n();
  const L = locale === "it" ? T.it : T.he;
  const money = (minor: number, c: string) => new Intl.NumberFormat(locale === "it" ? "it-IT" : "he-IL", { style: "currency", currency: c }).format(minor / 100);
  const [data, setData] = useState<{ requests: Req[]; summary: Sum; provider: boolean; currency: string; app_payments?: number } | null>(null);
  const [imported, setImported] = useState<ImportRes | null>(null);
  const [open, setOpen] = useState<{ request: Req; history: Hist[] } | null>(null);
  const [form, setForm] = useState({ customer_name: "", customer_contact: "", amount: "", description: "" });
  const [entry, setEntry] = useState({ action: "payment", amount: "", method: "" });
  const [error, setError] = useState<string | null>(null);
  const load = () => api("/api/payments").then(setData).catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);
  const show = (id: string) => api(`/api/payments/${id}`).then(setOpen).catch((e) => setError(e.message));
  const create = async () => {
    setError(null);
    try {
      const r = await api<{ request: Req }>("/api/payments", { method: "POST", body: form });
      setForm({ customer_name: "", customer_contact: "", amount: "", description: "" });
      await load();
      show(r.request.id);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const importApps = async () => {
    setError(null);
    try {
      setImported(await api<ImportRes>("/api/payments/import-apps", { method: "POST", body: {} }));
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const act = async (action: string) => {
    if (!open) return;
    setError(null);
    try {
      const body = AMOUNT_ACTIONS.has(action) ? { amount: entry.amount, method: entry.method || undefined } : {};
      setOpen(await api(`/api/payments/${open.request.id}/${action}`, { method: "POST", body }));
      setEntry({ ...entry, amount: "" });
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  if (!data) return <div className="p-6"><ErrorText error={error} /></div>;
  return (
    <div className="mx-auto max-w-5xl p-6">
      <PageHeader title={L.title} subtitle={L.subtitle} />
      <ErrorText error={error} />
      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        {Object.entries(data.summary.by_currency).map(([c, s]) => (
          <Card key={c} className="p-4 sm:col-span-3">
            <div className="flex flex-wrap gap-6 text-sm">
              <span>{L.collected}: <b>{money(s.collected, c)}</b></span>
              <span>{L.outstanding}: <b>{money(s.outstanding, c)}</b></span>
              <span>{L.credited}: <b>{money(s.credited, c)}</b></span>
              <span>{L.refunded}: <b>{money(s.refunded, c)}</b></span>
            </div>
          </Card>
        ))}
        {data.summary.missing.length > 0 && (
          <Card className="p-4 text-xs text-slate-600 sm:col-span-3">
            <b>{L.missing}:</b> <span dir="ltr">{data.summary.missing.join(" · ")}</span>
          </Card>
        )}
      </div>
      {(Boolean(data.app_payments) || imported) && (
        <Card className="mb-4 p-4 text-sm">
          {Boolean(data.app_payments) && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-semibold">{L.importTitle(data.app_payments!)}</div>
                <div className="text-slate-600">{L.importText}</div>
              </div>
              <Button variant="secondary" onClick={importApps}>{L.importDo}</Button>
            </div>
          )}
          {imported && <div role="status" className="mt-2 text-slate-700">{L.importDone(imported)}</div>}
        </Card>
      )}
      <Card className="mb-4 p-4">
        <div className="mb-2 font-semibold">{L.new}</div>
        <div className="grid gap-2 sm:grid-cols-5">
          <Input placeholder={L.customer} value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} />
          <Input placeholder={L.contact} dir="ltr" value={form.customer_contact} onChange={(e) => setForm({ ...form, customer_contact: e.target.value })} />
          <Input placeholder={`${L.amount} (${data.currency})`} inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          <Input placeholder={L.what} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <Button onClick={create} disabled={!form.customer_name || !form.amount}>{L.create}</Button>
        </div>
      </Card>
      {!data.requests.length ? (
        <Empty icon={<Wallet />} title={L.empty} text={L.emptyText} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            {data.requests.map((r) => (
              <button key={r.id} onClick={() => show(r.id)} className={`block w-full rounded-xl border p-3 text-start ${open?.request.id === r.id ? "border-brand-500" : "border-slate-200"} bg-white`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{r.customer_name}</span>
                  <Badge color={COLOR[r.status] ?? "slate"}>{L.status[r.status] ?? r.status}</Badge>
                </div>
                <div className="text-sm text-slate-600">
                  {L.balance} {money(Math.max(r.balance, 0), r.currency)} {L.of} {money(r.amount_minor, r.currency)}
                  {r.description ? ` · ${r.description}` : ""}
                </div>
                {r.claim && <div className="text-xs text-amber-700">{L.claim}: {r.claim}</div>}
              </button>
            ))}
          </div>
          {open && (
            <Card className="p-4">
              <div className="mb-1 flex items-center justify-between">
                <b>{open.request.customer_name}</b>
                <Badge color={COLOR[open.request.status] ?? "slate"}>{L.status[open.request.status] ?? open.request.status}</Badge>
              </div>
              <div className="mb-3 text-sm">
                {L.paid} {money(open.request.paid, open.request.currency)} · {L.refunded} {money(open.request.refunded, open.request.currency)} · {L.credited} {money(open.request.credited, open.request.currency)} · <b>{L.balance} {money(Math.max(open.request.balance, 0), open.request.currency)}</b>
              </div>
              {open.request.checkout_url && <div className="mb-2 text-xs" dir="ltr">{open.request.checkout_url}</div>}
              <div className="mb-2 flex flex-wrap gap-2">
                <Select value={entry.action} onChange={(e) => setEntry({ ...entry, action: e.target.value })} className="w-auto">
                  {[...AMOUNT_ACTIONS].map((a) => (
                    <option key={a} value={a}>{L.actions[a as keyof typeof L.actions]}</option>
                  ))}
                </Select>
                <Input className="w-28" inputMode="decimal" placeholder={L.amount} value={entry.amount} onChange={(e) => setEntry({ ...entry, amount: e.target.value })} />
                <Input className="w-28" placeholder={L.method} value={entry.method} onChange={(e) => setEntry({ ...entry, method: e.target.value })} />
                <Button onClick={() => act(entry.action)} disabled={!entry.amount}>{L.actions[entry.action as keyof typeof L.actions]}</Button>
              </div>
              <div className="mb-3 flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => act("remind")}>{L.actions.remind}</Button>
                {data.provider && <Button variant="secondary" onClick={() => act("link")}>{L.actions.link}</Button>}
                {open.request.claim && <Button variant="secondary" onClick={() => act("dismiss-claim")}>{L.actions["dismiss-claim"]}</Button>}
                <Button variant="secondary" onClick={() => act("cancel")}>{L.actions.cancel}</Button>
              </div>
              <div className="mb-1 text-sm font-semibold">{L.history}</div>
              <ul className="space-y-1 text-xs text-slate-700">
                {open.history.map((h, i) => (
                  <li key={i}>
                    {fmtDate(h.at)} · <b>{h.action}</b> · {h.state}
                    {h.detail ? <span dir="auto"> · {h.detail}</span> : null}
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
