import { useEffect, useState } from "react";
import { safeLink } from "../../../shared/profile";
import { confirmDialog } from "../lib/dialogs";
import { ExternalLink, Receipt } from "lucide-react";
import { fmtDay, type MessageKey } from "@shared/i18n";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, Input, Label, Select } from "./ui";

type Kind = "invrec" | "receipt" | "invoice";
type Pay = "cash" | "card" | "transfer" | "bit" | "cheque";
type Doc = { id: string; kind: Kind; number: string; url: string; client: string; total: number; payment: Pay; created_at: number };
type Status = { available: boolean; owner: boolean; active: boolean; connected: boolean; provider?: "morning" | "icount"; kind?: Kind; label?: string; error?: string; docs: Doc[] };

const KINDS: Kind[] = ["invrec", "receipt", "invoice"];
const PAYS: Pay[] = ["cash", "card", "transfer", "bit", "cheque"];

/**
 * Receipts and invoices for the business's own customers, in the owner's own accounting system
 * (Morning or iCount). Connect once; then issue here, or just ask the team on WhatsApp.
 */
export function InvoicingCard() {
  const { t } = useI18n();
  const [s, setS] = useState<Status | null>(null);
  const [provider, setProvider] = useState<"morning" | "icount">("morning");
  const [keys, setKeys] = useState({ id: "", secret: "", token: "" });
  const [kind, setKind] = useState<Kind>("invrec");
  const [doc, setDoc] = useState({ name: "", email: "", what: "", amount: "", payment: "cash" as Pay });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<Status>("/api/invoicing").then(setS).catch(() => setS(null));
  useEffect(() => {
    load();
  }, []);
  if (!s || !s.available || !s.owner) return null;

  const run = async (f: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await f();
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const connect = () =>
    run(async () => {
      await api("/api/invoicing/connect", { body: provider === "morning" ? { provider, id: keys.id, secret: keys.secret, kind } : { provider, token: keys.token, kind } });
      setKeys({ id: "", secret: "", token: "" });
    });
  const amount = Number(doc.amount.replace(/[^\d.]/g, ""));
  const issue = async () => {
    const k = s.kind ?? "invrec";
    if (!(await confirmDialog(t("invoicing.issueConfirm", { kind: t(`invoicing.kind.${k}` as MessageKey), client: doc.name, total: amount })))) return;
    return run(async () => {
      const d = await api<Doc>("/api/invoicing/issue", {
        body: { client: { name: doc.name, email: doc.email }, items: [{ description: doc.what, quantity: 1, price: amount }], payment: doc.payment },
      });
      setDone(t("invoicing.issued", { number: d.number || "—" }));
      setDoc({ name: "", email: "", what: "", amount: "", payment: doc.payment });
    });
  };
  const date = (ms: number) => fmtDay("he", ms); // invoicing is the Israeli market's (Morning, iCount); its zone (7D.17 N3)

  return (
    <Card className="space-y-4 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Receipt className="size-4 text-brand-600" /> {t("invoicing.title")}</h2>
      <p className="text-sm text-slate-600">{t("invoicing.intro")}</p>

      {!s.active && !s.connected && (
        <p className="text-sm text-slate-600">
          {t("invoicing.needAddon")} <a href="/plan" className="text-brand-600 underline">{t("plan.title")}</a>
        </p>
      )}

      {s.active && !s.connected && (
        <div className="space-y-3">
          <div>
            <Label>{t("invoicing.provider")}</Label>
            <div className="flex flex-wrap gap-2">
              {(["morning", "icount"] as const).map((p) => (
                <button key={p} type="button" onClick={() => setProvider(p)} aria-pressed={provider === p}
                  className={provider === p ? "rounded-full bg-brand-600 px-3 py-1 text-sm text-white" : "rounded-full bg-slate-100 px-3 py-1 text-sm hover:bg-slate-200"}>
                  {t(`invoicing.${p}` as MessageKey)}
                </button>
              ))}
            </div>
          </div>
          <p className="text-sm text-slate-500">{t(provider === "morning" ? "invoicing.morningHow" : "invoicing.icountHow")}</p>
          {provider === "morning" ? (
            <div className="grid gap-3 md:grid-cols-2">
              <div><Label>{t("invoicing.keyId")}</Label><Input dir="ltr" autoComplete="off" value={keys.id} onChange={(e) => setKeys({ ...keys, id: e.target.value })} /></div>
              <div><Label>{t("invoicing.keySecret")}</Label><Input dir="ltr" type="password" autoComplete="off" value={keys.secret} onChange={(e) => setKeys({ ...keys, secret: e.target.value })} /></div>
            </div>
          ) : (
            <div><Label>{t("invoicing.token")}</Label><Input dir="ltr" type="password" autoComplete="off" value={keys.token} onChange={(e) => setKeys({ ...keys, token: e.target.value })} /></div>
          )}
          <div className="max-w-xs">
            <Label>{t("invoicing.defaultKind")}</Label>
            <Select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
              {KINDS.map((k) => <option key={k} value={k}>{t(`invoicing.kind.${k}` as MessageKey)}</option>)}
            </Select>
          </div>
          <p className="text-xs text-slate-500">{t("invoicing.safe")}</p>
          <Button onClick={connect} disabled={busy || (provider === "morning" ? !keys.id || !keys.secret : !keys.token)}>{t("invoicing.connect")}</Button>
        </div>
      )}

      {s.connected && (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <p className="text-sm">
              {t("invoicing.connected", { provider: t(`invoicing.${s.provider}` as MessageKey) })}
              {s.label && ` · ${s.label}`}
            </p>
            <div className="flex items-end gap-2">
              <div>
                <Label>{t("invoicing.defaultKind")}</Label>
                <Select value={s.kind} onChange={(e) => run(() => api("/api/invoicing", { method: "PUT", body: { kind: e.target.value } }))}>
                  {KINDS.map((k) => <option key={k} value={k}>{t(`invoicing.kind.${k}` as MessageKey)}</option>)}
                </Select>
              </div>
              <Button variant="secondary" disabled={busy} onClick={() => run(() => api("/api/invoicing", { method: "DELETE" }))}>{t("invoicing.disconnect")}</Button>
            </div>
          </div>
          {s.error && <p className="text-sm text-amber-800">{s.error}</p>}

          {s.active && (
            <div className="space-y-3 rounded-xl bg-slate-50 p-4">
              <h3 className="font-medium">{t("invoicing.new")}</h3>
              <div className="grid gap-3 md:grid-cols-2">
                <div><Label>{t("invoicing.clientName")}</Label><Input value={doc.name} onChange={(e) => setDoc({ ...doc, name: e.target.value })} /></div>
                <div><Label>{t("invoicing.clientEmail")}</Label><Input dir="ltr" type="email" value={doc.email} onChange={(e) => setDoc({ ...doc, email: e.target.value })} /></div>
                <div><Label>{t("invoicing.what")}</Label><Input value={doc.what} onChange={(e) => setDoc({ ...doc, what: e.target.value })} /></div>
                <div><Label>{t("invoicing.amount")}</Label><Input inputMode="decimal" dir="ltr" value={doc.amount} onChange={(e) => setDoc({ ...doc, amount: e.target.value })} /></div>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                <div>
                  <Label>{t("invoicing.payment")}</Label>
                  <Select value={doc.payment} onChange={(e) => setDoc({ ...doc, payment: e.target.value as Pay })}>
                    {PAYS.map((p) => <option key={p} value={p}>{t(`invoicing.pay.${p}` as MessageKey)}</option>)}
                  </Select>
                </div>
                <Button onClick={issue} disabled={busy || !doc.name.trim() || !doc.what.trim() || !(amount > 0)}>{t("invoicing.issue")}</Button>
              </div>
              {done && <p className="text-sm text-emerald-700">{done}</p>}
            </div>
          )}

          {s.docs.length > 0 && (
            <div>
              <h3 className="mb-2 font-medium">{t("invoicing.recent")}</h3>
              <ul className="divide-y divide-slate-100 text-sm">
                {s.docs.map((d) => (
                  <li key={d.id} className="flex items-center justify-between gap-3 py-2">
                    <span>{t(`invoicing.kind.${d.kind}` as MessageKey)} {d.number} · {d.client} · ₪{d.total} · {t(`invoicing.pay.${d.payment}` as MessageKey)} · {date(d.created_at)}</span>
                    {d.url && <a href={safeLink(d.url)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-700 hover:underline"><ExternalLink className="size-4" />{t("invoicing.open")}</a>}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      <ErrorText error={error} />
    </Card>
  );
}
