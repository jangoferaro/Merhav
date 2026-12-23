import { useEffect, useState } from "react";
import { Check, Copy, Globe, Mail, MessageCircle, RefreshCw } from "lucide-react";
import { confirmDialog } from "../lib/dialogs";
import { api } from "../lib/api";
import { publicBase, useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { DeliveryCheck, type DeliveryCheckState } from "./DeliveryCheck";
import { Button, Card, ErrorText, Input, Label } from "./ui";

type Site = { slug: string; enabled: boolean; customDomain: string };

/**
 * Settings of the business's public page: on/off, its address, and an own domain. `edits`: how many times the page was
 * saved below; `onMaking`: told while the page is still being written, when there is nothing to edit yet.
 */
export function SiteCard({ edits = 0, onMaking }: { edits?: number; onMaking?: (making: boolean) => void }) {
  const { t } = useI18n();
  const { me } = useAuth();
  const [s, setS] = useState<Site | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [check, setCheck] = useState<DeliveryCheckState | null>(null);
  const look = () => api<DeliveryCheckState>("/api/site/check").then(setCheck).catch(() => setCheck((c) => c && { ...c }));
  useEffect(() => {
    api<Site>("/api/site").then(setS);
    look();
  }, [edits]);
  // While the page is being checked, ask again; when it ends the page may be online.
  useEffect(() => {
    onMaking?.(check?.status === "making");
    if (check?.status !== "running" && check?.status !== "making") return;
    const id = setTimeout(() => look().then(() => api<Site>("/api/site")).then(setS).catch(() => {}), 2000);
    return () => clearTimeout(id);
  }, [check]);
  if (!s) return null;
  const base = publicBase(me);
  // A page our designer laid out goes online through its check: it is not shown as on before it is.
  const checked = !!check?.designed;
  const save = async (next: Site, anyway = false) => {
    setS(checked && !s.enabled ? { ...next, enabled: false } : next); // show the change right away; the server's answer replaces it
    setError(null);
    setMsg(null);
    try {
      const now = await api<Site>("/api/site", { method: "PUT", body: { enabled: next.enabled, slug: next.slug, ...(anyway ? { anyway } : {}) } });
      setS(now);
      if (checked) await look();
      if (now.enabled === next.enabled) setMsg(t("calendar.saved"));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="flex items-center gap-2 font-semibold"><Globe className="size-4 text-brand-600" /> {t("site.settings")}</h2>
        <p className="mt-1 text-sm text-slate-500">{t("site.settingsHint")}</p>
      </div>
      {check?.designed && <DeliveryCheck check={check} live={s.enabled} slug={s.slug} onCheck={setCheck} onPublish={(anyway) => save({ ...s, enabled: true }, anyway)} />}
      {(!checked || s.enabled) && (
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" className="size-4 accent-brand-600" checked={s.enabled} onChange={(e) => save({ ...s, enabled: e.target.checked })} />
          {t("site.enabled")}
        </label>
      )}
      <div>
        <Label>{t("site.address")}</Label>
        <div className="flex items-center gap-2" dir="ltr">
          <span className="text-sm text-slate-400">{base}/p/</span>
          <Input value={s.slug} onChange={(e) => setS({ ...s, slug: e.target.value })} onBlur={() => save(s)} />
        </div>
        {s.enabled && <a href={`/p/${s.slug}`} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm text-brand-600 underline">{t("site.open")}</a>}
      </div>
      <VatNumber />
      <DomainSection />
      <SiteLanguages />
      <ErrorText error={error} />
      {msg && <p className="text-sm text-emerald-700">{msg}</p>}
    </Card>
  );
}

/** In Italy only, and only while it is missing: the number the law wants on the site's first page. */
function VatNumber() {
  const { t } = useI18n();
  const { me, refresh } = useAuth();
  const w = me?.workspace;
  const [value, setValue] = useState(w?.vat_id ?? "");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!w || w.locale !== "it" || /\d{11}/.test((w.vat_id ?? "").replace(/[\s.]/g, ""))) return null;
  return (
    <div>
      <Label hint={t("site.vatWhy")}>{t("site.vatAsk")}</Label>
      <div className="flex items-center gap-2">
        <Input dir="ltr" inputMode="numeric" maxLength={40} value={value} onChange={(e) => setValue(e.target.value)} />
        <Button
          loading={busy}
          disabled={!value.trim()}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await api("/api/workspace", { method: "PATCH", body: { name: w.name, business_description: w.business_description, vat_id: value } });
              await refresh();
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          {t("common.save")}
        </Button>
      </div>
      <ErrorText error={error} />
    </div>
  );
}

type DomainRecord = { type: string; name: string; value: string; ok: boolean };
type Domain = {
  host: string;
  base: string;
  mode: "www" | "sub" | "keep";
  provider: string;
  providerKey: string;
  records: DomainRecord[];
  forwardBare: boolean;
  bareOk: boolean;
  status: "pending" | "live" | "waiting";
  message: string;
};

/**
 * The business's own domain: they type its name, we connect it. What is left for them is one
 * ready message to forward to whoever sold them the domain; we watch and tell them when it works.
 */
function DomainSection() {
  const { t } = useI18n();
  const [d, setD] = useState<Domain | null | undefined>(undefined);
  const [buy, setBuy] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<"" | "connect" | "check">("");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ domain: Domain | null; buy: string }>("/api/site/domain").then((r) => {
      setD(r.domain);
      setBuy(r.buy);
    });
  }, []);
  // While connecting, look again every half minute.
  useEffect(() => {
    if (d?.status !== "pending") return;
    const id = setInterval(() => api<{ domain: Domain | null }>("/api/site/domain/check", { method: "POST" }).then((r) => setD(r.domain)).catch(() => {}), 30_000);
    return () => clearInterval(id);
  }, [d?.status]);
  if (d === undefined) return null;
  const act = async (what: "connect" | "check", fn: () => Promise<{ domain: Domain | null }>) => {
    setBusy(what);
    setError(null);
    try {
      setD((await fn()).domain);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const connect = () => act("connect", () => api("/api/site/domain", { method: "POST", body: { domain: name } }));
  // A website was found on the domain; the owner wants the page in its place.
  const replaceOld = async () => {
    if (!d || !(await confirmDialog(t("domain.replaceConfirm", { domain: d.base })))) return;
    await act("connect", () => api("/api/site/domain", { method: "POST", body: { domain: d.base, keepSite: false } }));
  };
  const check = () => act("check", () => api("/api/site/domain/check", { method: "POST" }));
  const remove = async () => {
    if (!(await confirmDialog(t("domain.removeConfirm"), { danger: true }))) return;
    await api("/api/site/domain", { method: "DELETE" });
    setD(null);
  };
  const copy = () => {
    navigator.clipboard.writeText(d?.message ?? "");
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  if (!d)
    return (
      <div>
        <Label hint={t("domain.hint")}>{t("domain.title")}</Label>
        <div className="flex gap-2">
          <Input dir="ltr" placeholder="studio-gal.co.il" value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && name.trim() && connect()} />
          <Button onClick={connect} loading={busy === "connect"} disabled={!name.trim() || !!busy}>{t("domain.connect")}</Button>
        </div>
        <p className="mt-1 text-xs text-slate-500">
          {t("domain.noDomain")}{" "}
          {buy && <a href={buy} target="_blank" rel="noreferrer" className="font-medium text-brand-700 underline">{t("domain.buy")}</a>}
        </p>
        <ErrorText error={error} />
      </div>
    );

  const pill = d.status === "live" ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700";
  return (
    <div className="space-y-3 rounded-lg border border-slate-100 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs text-slate-500">{t("domain.address")}</p>
          <a href={`https://${d.host}`} target="_blank" rel="noreferrer" dir="ltr" className="font-medium text-brand-700 underline">{d.host}</a>
        </div>
        <span className={`rounded-full px-2.5 py-1 text-xs font-medium ${pill}`}>{t(`domain.status.${d.status}`)}</span>
      </div>
      {d.status === "live" ? (
        <>
          <p className="flex items-center gap-1.5 text-sm text-emerald-700"><Check className="size-4" aria-hidden /> {t("domain.liveNote", { host: d.host })}</p>
          {!d.bareOk && <p className="text-xs text-slate-600">{t("domain.bareMissing", { host: d.host, domain: d.base })}</p>}
          {d.mode === "keep" && (
            <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={replaceOld} disabled={!!busy}>{t("domain.replaceOld")}</Button>
          )}
        </>
      ) : (
        <>
          {d.mode !== "sub" && <p className="text-sm text-slate-600">{t(d.mode === "keep" ? "domain.whySub" : "domain.whyWww")}</p>}
          {d.mode === "keep" && (
            <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={replaceOld} disabled={!!busy}>{t("domain.replaceOld")}</Button>
          )}
          <p className="text-sm font-medium">{t("domain.oneStep", { provider: d.provider ? ` (${d.provider})` : "" })}</p>
          <pre className="whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{d.message}</pre>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" className="px-3 py-1.5 text-xs" onClick={copy}>
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? t("common.copied") : t("domain.copyMessage")}
            </Button>
            <a className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50" href={`https://wa.me/?text=${encodeURIComponent(d.message)}`} target="_blank" rel="noreferrer">
              <MessageCircle className="size-3.5" /> {t("domain.sendWhatsapp")}
            </a>
            <a className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium hover:bg-slate-50" href={`mailto:?subject=${encodeURIComponent(t("domain.emailSubject", { domain: d.base }))}&body=${encodeURIComponent(d.message)}`}>
              <Mail className="size-3.5" /> {t("domain.sendEmail")}
            </a>
          </div>
          <details className="text-xs text-slate-600">
            <summary className="cursor-pointer">{t("domain.selfSteps")}</summary>
            <table className="mt-2 w-full text-start" dir="ltr">
              <tbody>
                {d.records.map((r, i) => (
                  <tr key={i} className="border-t border-slate-100">
                    <td className="py-1 pe-2 font-mono">{r.type}</td>
                    <td className="py-1 pe-2 font-mono">{r.name}</td>
                    <td className="break-all py-1 pe-2 font-mono">{r.value}</td>
                    <td className={r.ok ? "py-1 text-emerald-700" : "py-1 text-amber-700"}>{r.ok ? t("domain.recordOk") : t("domain.recordMissing")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
      <div className="flex gap-2">
        {d.status !== "live" && (
          <Button variant="ghost" className="px-2 py-1 text-xs" onClick={check} loading={busy === "check"} disabled={!!busy}>
            <RefreshCw className="size-3.5" /> {t("domain.check")}
          </Button>
        )}
        <Button variant="ghost" className="px-2 py-1 text-xs text-red-600" onClick={remove}>{t("domain.remove")}</Button>
      </div>
      <ErrorText error={error} />
    </div>
  );
}

type Langs = { allowance: number; base: string; options: { code: string; label: string }[]; langs: { lang: string; label: string; current: boolean }[] };

/** The page's other languages (the "languages" add-on): pick up to the allowance; translating happens on its own. */
function SiteLanguages() {
  const { t } = useI18n();
  const [l, setL] = useState<Langs | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<Langs>("/api/site/languages").then(setL);
  useEffect(() => {
    load();
  }, []);
  // While some language is still being translated, look again in a few seconds.
  useEffect(() => {
    if (!l?.langs.some((x) => !x.current)) return;
    const id = setTimeout(load, 5000);
    return () => clearTimeout(id);
  }, [l]);
  if (!l) return null;
  const chosen = l.langs.map((x) => x.lang);
  const toggle = async (code: string) => {
    const next = chosen.includes(code) ? chosen.filter((c) => c !== code) : [...chosen, code];
    setError(null);
    try {
      const r = await api<{ langs: Langs["langs"] }>("/api/site/languages", { method: "PUT", body: { langs: next } });
      setL({ ...l, langs: r.langs });
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div className="border-t pt-4">
      <Label hint={l.allowance ? t("siteLangs.hint") : undefined}>{t("siteLangs.title")}</Label>
      {!l.allowance ? (
        <p className="text-sm text-slate-500">
          {t("siteLangs.locked")}{" "}
          <a href="/plan" className="text-brand-600 underline">{t("plan.title")}</a>
        </p>
      ) : (
        <>
          <p className="mb-2 text-xs text-slate-500">{t("siteLangs.pick", { n: l.allowance })}</p>
          <div className="flex flex-wrap gap-2">
            {l.options
              .filter((o) => o.code !== l.base)
              .map((o) => {
                const on = l.langs.find((x) => x.lang === o.code);
                return (
                  <button
                    key={o.code}
                    type="button"
                    onClick={() => toggle(o.code)}
                    disabled={!on && chosen.length >= l.allowance}
                    className={`rounded-full border px-3 py-1 text-sm disabled:opacity-40 ${on ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200"}`}
                  >
                    {o.label}
                    {on && <span className="ms-1 text-xs opacity-70">· {on.current ? t("siteLangs.ready") : t("siteLangs.translating")}</span>}
                  </button>
                );
              })}
          </div>
        </>
      )}
      <ErrorText error={error} />
    </div>
  );
}
