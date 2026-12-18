import { useEffect, useRef, useState } from "react";
import { Wallet } from "lucide-react";
import { api, fmtDate } from "../lib/api";
import { Badge, Button, Card, Empty, ErrorText, Input, PageHeader, Select, Spinner } from "../components/ui";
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
type Sum = { by_currency: Record<string, { collected: number; refunded: number; credited: number; written_off: number; outstanding: number; overdue: number; open_requests: number }>; sources: string[]; missing: string[]; missing_codes?: { code: string; n: number }[] };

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
    action: "פעולה",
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
    ownerOnly: "רק בעלי העסק רואים את התשלומים מלקוחות.",
    // 7D.16-M4 ("הסבר במסך מה משמעות החזר כספי והשפעתו על היתרה"): each money action in plain words, as the
    // ledger works (server/modules/payments.ts: balance = amount − paid − credited − written off; a refund
    // lowers what was collected and closes that part, it does not reopen the balance).
    help: {
      payment: "תשלום שקיבלתם בעצמכם (מזומן, העברה). היתרה יורדת בסכום הזה.",
      refund: "החזר = כסף שכבר שולם וחוזר ללקוח. ההחזר מוריד את מה שנגבה, אבל לא משנה את היתרה: החלק שהוחזר נחשב סגור, לא נדרש שוב ולא נשלחת עליו תזכורת. אפשר להחזיר עד מה ששולם ועוד לא הוחזר. אם הלקוח עדיין צריך לשלם עליו, צרו דרישת תשלום חדשה.",
      credit: "זיכוי = מוותרים על חלק מהסכום (הנחה, תעודת זיכוי). היתרה יורדת, ולא נכנס כסף.",
      "write-off": "מחיקת יתרה = מפסיקים לגבות את הסכום הזה. היתרה יורדת, ולא נכנס כסף.",
    } as Record<string, string>,
    refundNote: (x: string) => `הוחזרו ${x} ללקוח. היתרה לא גדלה בגלל ההחזר: החלק שהוחזר סגור ולא ייגבה שוב.`,
    kept: "נשאר אצלכם",
    net: "נטו אחרי החזרים",
    missing: "לא כלול בחישוב",
    missingCodes: {
      claims: "דרישות שהלקוח אומר ששילם ועוד לא נבדקו (לא נספרו כגבייה): {n}",
      disputed: "דרישות במחלוקת (לא נספרו כפתוחות): {n}",
      parked: "אירועים מספק התשלומים שמחכים לאירוע קודם: {n}",
      link_unconfirmed: "קישורי תשלום שיצירתם לא אושרה: {n}",
      no_contact: "דרישות פתוחות בלי טלפון או מייל של הלקוח (אי אפשר לשלוח תזכורת): {n}",
      app_payments: "רשומות בטבלת \"גבייה\" של האפליקציה שלא נספרו כאן: {n}",
      empty: "אין דרישות תשלום או תשלומים בתקופה הזאת",
    } as Record<string, string>,
    hist: {
      requested: "דרישה נוצרה", payment: "תשלום", refund: "החזר", credit: "זיכוי", write_off: "מחיקת יתרה", cancel: "ביטול", dispute: "מחלוקת", dispute_closed: "מחלוקת נסגרה",
      customer_claim: "הלקוח אומר ששילם", claim_dismissed: "התשלום לא הגיע", link: "קישור לתשלום", reminder: "תזכורת",
      recorded: "נרשם על ידכם", cancelled: "בוטל", disputed: "במחלוקת", resolved: "נפתר", unverified: "לא אומת", "not received": "לא התקבל", created: "נוצר",
      "confirmed by the provider": "אושר על ידי ספק התשלומים", "failed at the provider": "נכשל אצל ספק התשלומים", "needs the owner": "צריך את אישורכם",
      "disputed at the provider": "במחלוקת אצל ספק התשלומים", "dispute closed": "המחלוקת נסגרה", refused: "נדחה", blocked: "לא הוכנה", withdrawn: "בוטלה", rewritten: "עודכנה",
      sent: "נשלחה", queued: "ממתינה לאישור", "waiting for approval": "ממתינה לאישורכם", failed: "נכשל", unknown: "לא ידוע",
    } as Record<string, string>,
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
    action: "Azione",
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
    ownerOnly: "Solo il titolare vede i pagamenti dei clienti.",
    help: {
      payment: "Un pagamento ricevuto direttamente (contanti, bonifico). Il saldo scende di questo importo.",
      refund: "Rimborso = denaro già pagato che torna al cliente. Il rimborso riduce l'incassato ma non cambia il saldo: la parte rimborsata è chiusa, non viene richiesta di nuovo e non riceve promemoria. Puoi rimborsare fino a quanto pagato e non ancora rimborsato. Se il cliente deve ancora pagarla, crea una nuova richiesta di pagamento.",
      credit: "Nota di credito = rinunci a una parte dell'importo (sconto, nota di credito). Il saldo scende e non entra denaro.",
      "write-off": "Stralcio = smetti di chiedere questo importo. Il saldo scende e non entra denaro.",
    } as Record<string, string>,
    refundNote: (x: string) => `Rimborsati ${x} al cliente. Il saldo non aumenta per il rimborso: la parte rimborsata è chiusa e non verrà richiesta di nuovo.`,
    kept: "Resta a te",
    net: "Netto dopo i rimborsi",
    missing: "Non incluso nel calcolo",
    missingCodes: {
      claims: "Richieste che il cliente dice di aver pagato, non ancora verificate (non contate come incassate): {n}",
      disputed: "Richieste contestate (non contate come da incassare): {n}",
      parked: "Eventi del servizio di pagamento in attesa di un evento precedente: {n}",
      link_unconfirmed: "Link di pagamento non confermati: {n}",
      no_contact: "Richieste aperte senza telefono o e-mail del cliente (nessun promemoria possibile): {n}",
      app_payments: "Record della tabella \"pagamenti\" dell'app non inclusi qui: {n}",
      empty: "Nessuna richiesta o pagamento registrato in questo periodo",
    } as Record<string, string>,
    hist: {
      requested: "Richiesta creata", payment: "Pagamento", refund: "Rimborso", credit: "Nota di credito", write_off: "Stralcio", cancel: "Annullamento", dispute: "Contestazione", dispute_closed: "Contestazione chiusa",
      customer_claim: "Il cliente dice di aver pagato", claim_dismissed: "Pagamento non arrivato", link: "Link di pagamento", reminder: "Promemoria",
      recorded: "registrato da te", cancelled: "annullata", disputed: "contestata", resolved: "risolta", unverified: "non verificato", "not received": "non ricevuto", created: "creato",
      "confirmed by the provider": "confermato dal servizio di pagamento", "failed at the provider": "non riuscito presso il servizio di pagamento", "needs the owner": "serve la tua verifica",
      "disputed at the provider": "contestato presso il servizio di pagamento", "dispute closed": "contestazione chiusa", refused: "rifiutato", blocked: "non preparato", withdrawn: "ritirato", rewritten: "aggiornato",
      sent: "inviato", queued: "in attesa di approvazione", "waiting for approval": "in attesa della tua approvazione", failed: "non riuscito", unknown: "sconosciuto",
    } as Record<string, string>,
    importTitle: (n: number) => `${n} righe non pagate della tabella Pagamenti dell'app non sono ancora qui`,
    importText: "Importazione in un solo senso: ogni riga non segnata come pagata diventa una richiesta di pagamento, una volta sola. Le righe dell'app non vengono modificate né cancellate.",
    importDo: "Importa",
    importDone: (r: ImportRes) => `Importate ${r.imported}. Già presenti: ${r.existing}. Pagate (non importate): ${r.skipped_paid}. Dati mancanti: ${r.invalid}.${r.changed_in_app.length ? ` Modificate nell'app dopo l'importazione (da controllare): ${r.changed_in_app.length}.` : ""}${r.paid_in_app_open_here.length ? ` Pagate nell'app ma aperte qui (registra il pagamento se è arrivato): ${r.paid_in_app_open_here.length}.` : ""}`,
  },
};

/**
 * 7D.13-R2: what of a history line's detail the owner sees. Details that are the owner's or the customer's
 * own words, amounts, contacts and links are shown; the server's own explanations (in English: why a
 * reminder was not prepared or was withdrawn, a provider's refusal) are not: the action and state,
 * translated above, already say what happened.
 */
const SERVER_WORDS = new Set(["blocked", "withdrawn", "refused", "needs the owner", "failed at the provider", "failed", "unknown"]);
export function historyDetail(h: { action: string; state: string; detail: string }): string {
  if (!h.detail || SERVER_WORDS.has(h.state)) return "";
  if (h.action === "link" && h.state !== "created") return "";
  // A reminder line: "₪300.00 → +972…", with the server's note in brackets dropped.
  if (h.action === "reminder") return h.detail.includes("→") || h.state === "rewritten" ? h.detail.replace(/\s*\([^)]*\)\s*$/, "") : "";
  return h.detail;
}

const COLOR: Record<string, "slate" | "green" | "amber" | "brand" | "red"> = { paid: "green", credited: "green", partially_paid: "amber", sent: "brand", overpaid: "amber", disputed: "red", failed: "red", cancelled: "slate", refunded: "slate", written_off: "slate", requested: "slate" };
const AMOUNT_ACTIONS = new Set(["payment", "refund", "credit", "write-off"]);

export default function Payments() {
  const { locale } = useI18n();
  const L = locale === "it" ? T.it : T.he;
  const symbol = (c: string) => new Intl.NumberFormat(locale === "it" ? "it-IT" : "he-IL", { style: "currency", currency: c }).formatToParts(0).find((p) => p.type === "currency")?.value ?? c;
  const money = (minor: number, c: string) => new Intl.NumberFormat(locale === "it" ? "it-IT" : "he-IL", { style: "currency", currency: c }).format(minor / 100);
  const [data, setData] = useState<{ requests: Req[]; summary: Sum; provider: boolean; currency: string; app_payments?: number } | null>(null);
  const [imported, setImported] = useState<ImportRes | null>(null);
  const [open, setOpen] = useState<{ request: Req; history: Hist[] } | null>(null);
  const [form, setForm] = useState({ customer_name: "", customer_contact: "", amount: "", description: "" });
  const [entry, setEntry] = useState({ action: "payment", amount: "", method: "" });
  const [error, setError] = useState<string | null>(null);
  // 7D.14-T5: one click, one record. A double click recorded a hand payment twice: the buttons wait for the
  // answer, and each money entry carries a key the server dedupes on (a retry after a lost answer is the same
  // attempt, not a second payment). New requests are already deduped by the server (same customer, amount, day).
  const [busy, setBusy] = useState(false);
  // 7D.14-T5: a refused action on a request is shown in that request's card, next to the button used (it
  // was shown only at the top of the page: off screen on a phone).
  const [actError, setActError] = useState<string | null>(null);
  const inFlight = useRef(false);
  const attempt = useRef({ entry: "" });
  // The same content again (a retry) is the same attempt; changed content is a new one.
  const key = (k: "entry", content: unknown) => {
    attempt.current[k] ||= `ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    let h = 0;
    for (const c of JSON.stringify(content)) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
    return `${attempt.current[k]}-${(h >>> 0).toString(36)}`;
  };
  const guarded = async (f: () => Promise<void>) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await f();
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  const load = () => api("/api/payments").then(setData).catch((e) => setError((e as { status?: number }).status === 403 ? L.ownerOnly : e.message));
  useEffect(() => {
    load();
  }, []);
  const show = (id: string) => {
    setActError(null);
    return api(`/api/payments/${id}`).then(setOpen).catch((e) => setError(e.message));
  };
  const create = () => guarded(async () => {
    setError(null);
    try {
      const r = await api<{ request: Req }>("/api/payments", { method: "POST", body: form });
      setForm({ customer_name: "", customer_contact: "", amount: "", description: "" });
      await load();
      show(r.request.id);
    } catch (e) {
      setError((e as Error).message);
    }
  });
  const importApps = async () => {
    setError(null);
    try {
      setImported(await api<ImportRes>("/api/payments/import-apps", { method: "POST", body: {} }));
      load();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const act = (action: string) => guarded(async () => {
    if (!open) return;
    setError(null);
    setActError(null);
    try {
      const body = AMOUNT_ACTIONS.has(action) ? { amount: entry.amount, method: entry.method || undefined, idem_key: key("entry", [open.request.id, action, entry.amount, entry.method]) } : {};
      setOpen(await api(`/api/payments/${open.request.id}/${action}`, { method: "POST", body }));
      attempt.current.entry = "";
      setEntry({ ...entry, amount: "" });
      load();
    } catch (e) {
      setActError((e as Error).message);
    }
  });
  // 7D.13-R2: a spinner while loading (was an empty page); the error when loading failed.
  if (!data) return error ? <div className="p-6"><ErrorText error={error} /></div> : <Spinner />;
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
              {s.refunded > 0 && <span>{L.net}: <b>{money(s.collected - s.refunded, c)}</b></span>}
            </div>
          </Card>
        ))}
        {data.summary.missing.length > 0 && (
          <Card className="p-4 text-xs text-slate-600 sm:col-span-3">
            <b>{L.missing}:</b>{" "}
            {data.summary.missing_codes
              ? data.summary.missing_codes.map((m) => (L.missingCodes[m.code] ?? m.code).replace("{n}", String(m.n))).join(" · ")
              : <span dir="ltr">{data.summary.missing.join(" · ")}</span>}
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
          <Input aria-label={L.customer} placeholder={L.customer} value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} />
          <Input aria-label={L.contact} placeholder={L.contact} dir="ltr" value={form.customer_contact} onChange={(e) => setForm({ ...form, customer_contact: e.target.value })} />
          <Input aria-label={`${L.amount} (${symbol(data.currency)})`} placeholder={`${L.amount} (${symbol(data.currency)})`} inputMode="decimal" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          <Input aria-label={L.what} placeholder={L.what} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
          <Button onClick={create} loading={busy} disabled={!form.customer_name || !form.amount}>{L.create}</Button>
        </div>
      </Card>
      {!data.requests.length ? (
        <Empty icon={<Wallet />} title={L.empty} text={L.emptyText} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            {data.requests.map((r) => (
              <button key={r.id} onClick={() => show(r.id)} aria-pressed={open?.request.id === r.id} className={`block w-full rounded-xl border p-3 text-start ${open?.request.id === r.id ? "border-brand-500" : "border-slate-200"} bg-white`}>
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
                {open.request.refunded > 0 && <> · {L.kept} {money(open.request.paid - open.request.refunded, open.request.currency)}</>}
              </div>
              {open.request.refunded > 0 && (
                <p className="mb-3 rounded-lg bg-slate-50 p-2 text-xs text-slate-700" data-testid="refund-note">{L.refundNote(money(open.request.refunded, open.request.currency))}</p>
              )}
              {open.request.checkout_url && <div className="mb-2 text-xs" dir="ltr">{open.request.checkout_url}</div>}
              <div className="mb-2 flex flex-wrap gap-2">
                <Select aria-label={L.action} aria-describedby="pay-action-help" value={entry.action} onChange={(e) => setEntry({ ...entry, action: e.target.value })} className="w-auto">
                  {[...AMOUNT_ACTIONS].map((a) => (
                    <option key={a} value={a}>{L.actions[a as keyof typeof L.actions]}</option>
                  ))}
                </Select>
                <Input className="w-28" inputMode="decimal" aria-label={L.amount} placeholder={L.amount} value={entry.amount} onChange={(e) => setEntry({ ...entry, amount: e.target.value })} />
                <Input className="w-28" aria-label={L.method} placeholder={L.method} value={entry.method} onChange={(e) => setEntry({ ...entry, method: e.target.value })} />
                <Button onClick={() => act(entry.action)} loading={busy} disabled={!entry.amount}>{L.actions[entry.action as keyof typeof L.actions]}</Button>
              </div>
              <p id="pay-action-help" className="mb-2 text-xs text-slate-600" data-testid="action-help">{L.help[entry.action]}</p>
              <div role="alert" aria-live="polite">{actError && <ErrorText error={actError} />}</div>
              <div className="mb-3 mt-2 flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => act("remind")}>{L.actions.remind}</Button>
                {data.provider && <Button variant="secondary" onClick={() => act("link")}>{L.actions.link}</Button>}
                {open.request.claim && <Button variant="secondary" onClick={() => act("dismiss-claim")}>{L.actions["dismiss-claim"]}</Button>}
                <Button variant="secondary" onClick={() => act("cancel")}>{L.actions.cancel}</Button>
              </div>
              <div className="mb-1 text-sm font-semibold">{L.history}</div>
              <ul className="space-y-1 text-xs text-slate-700">
                {open.history.map((h, i) => (
                  <li key={i}>
                    {fmtDate(h.at)} · <b>{L.hist[h.action] ?? L.status[h.action] ?? h.action}</b> · {L.hist[h.state] ?? L.status[h.state] ?? h.state}
                    {historyDetail(h) ? <span dir="auto"> · {historyDetail(h)}</span> : null}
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
