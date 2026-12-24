import { useState } from "react";
import { Check, Loader2, RefreshCw } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { Button, ErrorText, Input } from "./ui";

type Level = "stop" | "fix" | "note";
type Found = { key: string; level: Level; what: string; at?: "phone" | "desktop"; ours: boolean };
export type DeliveryCheckState = {
  designed: boolean;
  status: "none" | "making" | "running" | "done";
  result: "stop" | "fix" | "ok" | null;
  report: { found: Found[]; controls: number; messages: number; browser: boolean } | null;
  publishing: boolean;
  by: string;
};

/**
 * The delivery check of the business page (server/modules/siteInspect.ts), as the owner sees it: what was tried, what
 * was found and whose it is to put right, and the button that puts the page online.
 */
export function DeliveryCheck({ check, live, slug, onCheck, onPublish }: { check: DeliveryCheckState; live: boolean; slug: string; onCheck: (c: DeliveryCheckState) => void; onPublish: (anyway: boolean) => Promise<void> }) {
  const { t } = useI18n();
  const { me } = useAuth();
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState<"" | "phone" | "again" | "publish">("");
  const [error, setError] = useState<string | null>(null);
  const act = async (what: typeof busy, fn: () => Promise<unknown>) => {
    setBusy(what);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const r = check.report;
  const running = check.status === "running" || check.status === "making";
  // The same thing found on the phone and on the computer is one line.
  const lines = (level: Level) => {
    const out: (Found & { places: string[] })[] = [];
    for (const f of r?.found ?? []) {
      if (f.level !== level) continue;
      const same = out.find((o) => o.key === f.key && o.what === f.what);
      if (same) f.at && same.places.push(f.at);
      else out.push({ ...f, places: f.at ? [f.at] : [] });
    }
    return out;
  };
  // Something in the words that the owner can put right in the editor below.
  const words = !!r?.found.some((f) => !f.ours && f.level !== "note" && !["noContact", "noName"].includes(f.key));

  return (
    <section className="space-y-3 rounded-lg border border-slate-200 p-4" aria-live="polite">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h3 className="font-semibold">{t("inspect.title")}</h3>
        {check.by && <span className="text-sm text-slate-500">{t("inspect.by", { name: check.by })}</span>}
      </div>
      {running ? (
        <p className="flex items-center gap-2 text-sm text-slate-700"><Loader2 className="size-4 shrink-0 animate-spin" aria-hidden /> {t(check.status === "making" ? "inspect.making" : check.publishing ? "inspect.runningPublish" : "inspect.running")}</p>
      ) : !r ? (
        <p className="text-sm text-slate-600">{t("inspect.hint")}</p>
      ) : (
        <>
          {check.result === "ok" && <p className="flex items-center gap-2 font-medium text-emerald-700"><Check className="size-4 shrink-0" aria-hidden /> {t("inspect.ok")}</p>}
          {r.browser && <p className="text-sm text-slate-600">{t("inspect.did", { n: r.controls, m: r.messages })}</p>}
          {(["stop", "fix", "note"] as const).map((level) => {
            const list = lines(level);
            if (!list.length) return null;
            return (
              <div key={level}>
                <p className="text-sm font-medium text-slate-900">{t(`inspect.level.${level}`)}</p>
                <ul className="mt-1 list-disc space-y-1 ps-5 text-sm text-slate-700">
                  {list.map((f) => (
                    <li key={f.key + f.what}>
                      {t(`inspect.${f.key}` as MessageKey, { what: f.what })}
                      {f.places.length === 1 && ` (${t(`inspect.at.${f.places[0]}` as MessageKey)})`}
                    </li>
                  ))}
                </ul>
                {level !== "note" && list.some((f) => f.ours && f.key !== "noBrowser") && <p className="mt-1 text-sm text-slate-500">{t("inspect.ours")}</p>}
              </div>
            );
          })}
          {r.found.some((f) => f.key === "noContact" || f.key === "noWhatsapp") && (
            <form
              className="max-w-md"
              onSubmit={(e) => {
                e.preventDefault();
                act("phone", async () => onCheck(await api<DeliveryCheckState>("/api/site/contact", { body: { phone } })));
              }}
            >
              <label htmlFor="site-contact" className="mb-1 block text-sm font-medium">{t("inspect.contact")}</label>
              <div className="flex gap-2">
                <Input id="site-contact" type="tel" dir="ltr" inputMode="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={me?.workspace?.locale === "it" ? "333 123 4567" : "050-123-4567"} />
                <Button type="submit" className="shrink-0 whitespace-nowrap" loading={busy === "phone"} disabled={!phone.trim() || !!busy}>{t("inspect.contactSave")}</Button>
              </div>
              <p className="mt-1 text-sm text-slate-500">{t("inspect.contactHint")}</p>
            </form>
          )}
        </>
      )}
      {!running && (
        <div className="flex flex-wrap items-center gap-2">
          {!live && (!r || check.result === "ok") && <Button loading={busy === "publish"} disabled={!!busy} onClick={() => act("publish", () => onPublish(false))}>{t("inspect.publish")}</Button>}
          {words && <a href="#site-editor" className="inline-flex items-center rounded-lg border border-slate-200 px-4 py-2 text-sm font-medium hover:bg-slate-50">{t("inspect.edit")}</a>}
          {!live && check.result === "fix" && <Button variant="secondary" loading={busy === "publish"} disabled={!!busy} onClick={() => act("publish", () => onPublish(true))}>{t("inspect.anyway")}</Button>}
          {r && (
            <Button variant="ghost" loading={busy === "again"} disabled={!!busy} onClick={() => act("again", async () => onCheck(await api<DeliveryCheckState>("/api/site/check", { method: "POST" })))}>
              <RefreshCw className="size-4" aria-hidden /> {t("inspect.again")}
            </Button>
          )}
          {!live && <a href={`/p/${slug}`} target="_blank" rel="noreferrer" className="px-2 py-2 text-sm text-brand-700 underline">{t("siteEditor.preview")}</a>}
        </div>
      )}
      <ErrorText error={error} />
    </section>
  );
}
