import { useCallback, useEffect, useState, type ReactNode } from "react";
import { Check, Copy, ExternalLink, Loader2 } from "lucide-react";
import { api } from "../lib/api";
import { useCopy } from "../lib/copy";
import { confirmDialog } from "../lib/dialogs";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, buttonCls, cn } from "./ui";

export const MUSE = "https://muse.ai";
export type MuseLink = { on: boolean; state: "none" | "waiting" | "connected"; seen: number; address: string; owner: boolean };

/** The mark of Muse as Meta drew it, small, to say which product is meant. */
export const MuseMark = ({ className }: { className?: string }) => <img src="/brand/beesness/muse.svg" alt="" aria-hidden className={cn("size-5 shrink-0", className)} />;

/** Whether Muse is open to this business, and whether it has come. */
export function useMuse(every = 0) {
  const [muse, setMuse] = useState<MuseLink | null>(null);
  const load = useCallback(() => api<MuseLink>("/api/muse/connection").then(setMuse, () => {}), []);
  useEffect(() => {
    load();
    if (!every) return;
    const timer = setInterval(load, every);
    return () => clearInterval(timer);
  }, [load, every]);
  return { muse, setMuse, load };
}

/** The button people look for, by the name they look for. */
export const connectCls = "inline-flex min-h-11 items-center justify-center gap-2.5 rounded-lg bg-white px-5 py-2.5 text-base font-semibold text-slate-900 shadow-sm ring-1 ring-slate-300 transition duration-200 hover:ring-slate-500 disabled:opacity-60";
export const ConnectLabel = () => {
  const { t } = useI18n();
  return <><MuseMark /><span lang="en" dir="ltr">{t("muse.connect")}</span></>;
};

function Step({ n, text, children }: { n: number; text: string; children: ReactNode }) {
  return (
    <li className="flex gap-3">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-brand-50 text-sm font-bold text-brand-700" aria-hidden>{n}</span>
      <div className="min-w-0 space-y-2.5 pt-0.5"><p className="text-slate-800">{text}</p>{children}</div>
    </li>
  );
}

/** Two presses and Muse is in. The key is seen once, here; "connected" is said only after Muse really came with it. */
export function MuseCard() {
  const { t, when, brand } = useI18n();
  const [key, setKey] = useState("");
  const { muse, setMuse } = useMuse(key ? 4000 : 0);
  const { copied, copy } = useCopy();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!muse?.on) return null;
  const connect = async () => {
    setBusy(true);
    setError(null);
    await api<MuseLink & { key: string }>("/api/muse/connection", { body: {} }).then(({ key, ...m }) => (setKey(key), setMuse(m)), (e: Error) => setError(e.message));
    setBusy(false);
  };
  const disconnect = async () => {
    if (!(await confirmDialog(t("muse.disconnectConfirm"), { confirmLabel: t("muse.disconnect") }))) return;
    await api<MuseLink>("/api/muse/connection", { method: "DELETE" }).then((m) => (setKey(""), setMuse(m)), (e: Error) => setError(e.message));
  };
  const message = t("muse.message", { brand: brand.name, address: muse.address });
  return (
    <Card className="space-y-4 p-5">
      <h2 className="flex items-center gap-2 text-lg font-semibold"><MuseMark /> <span lang="en">Muse</span></h2>
      {muse.state === "connected" ? (
        <>
          <p className="flex items-start gap-2 font-medium text-slate-900"><Check className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-hidden /> {t("muse.connected", { when: when(muse.seen) })}</p>
          <p className="text-slate-600">{t("muse.next")}</p>
          {muse.owner && <Button variant="secondary" onClick={disconnect}>{t("muse.disconnect")}</Button>}
        </>
      ) : key ? (
        <>
          <ol className="space-y-5">
            <Step n={1} text={t("muse.step1")}>
              <a href={MUSE} target="_blank" rel="noopener noreferrer" onClick={() => copy(message, "message")} className={buttonCls("primary", "max-sm:w-full")}>
                {copied === "message" ? <Check className="size-4" aria-hidden /> : <ExternalLink className="size-4" aria-hidden />} {t(copied === "message" ? "common.copied" : "muse.step1Do")}
              </a>
              <p className="whitespace-pre-line rounded-lg bg-slate-50 p-3 text-sm leading-relaxed text-slate-600 [overflow-wrap:anywhere]">{message}</p>
            </Step>
            <Step n={2} text={t("muse.step2")}>
              <Button variant="secondary" className="max-sm:w-full" onClick={() => copy(key, "key")}>{copied === "key" ? <Check className="size-4" aria-hidden /> : <Copy className="size-4" aria-hidden />} {t(copied === "key" ? "common.copied" : "muse.step2Do")}</Button>
            </Step>
          </ol>
          <div className="flex items-center gap-2 border-t border-slate-100 pt-4 text-slate-600" role="status"><Loader2 className="size-5 animate-spin" aria-hidden /> {t("muse.waiting")}</div>
        </>
      ) : (
        <>
          <p className="text-slate-600">{t(muse.state === "waiting" ? "muse.unfinished" : "muse.text")}</p>
          {muse.owner ? <button type="button" disabled={busy} onClick={connect} className={cn(connectCls, "max-sm:w-full")}><ConnectLabel /></button> : <p className="font-medium">{t("muse.ownerOnly")}</p>}
        </>
      )}
      <ErrorText error={error} />
      <p className="text-sm text-slate-500">{t("muse.note")}</p>
    </Card>
  );
}
