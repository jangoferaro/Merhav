import { useEffect, useState } from "react";
import { Globe } from "lucide-react";
import { api } from "../lib/api";
import { publicBase, useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, Input, Label } from "./ui";

type Site = { slug: string; enabled: boolean; customDomain: string };

/** Settings of the business's public page: on/off, its address, and an own domain. */
export function SiteCard() {
  const { t } = useI18n();
  const { me } = useAuth();
  const [s, setS] = useState<Site | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    api<Site>("/api/site").then(setS);
  }, []);
  if (!s) return null;
  const base = publicBase(me);
  const host = base.replace(/^https?:\/\//, "");
  const save = async (next: Site) => {
    setS(next); // show the change right away; the server's answer replaces it
    setError(null);
    try {
      setS(await api<Site>("/api/site", { method: "PUT", body: next }));
      setMsg(t("calendar.saved"));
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
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" className="size-4 accent-brand-600" checked={s.enabled} onChange={(e) => save({ ...s, enabled: e.target.checked })} />
        {t("site.enabled")}
      </label>
      <div>
        <Label>{t("site.address")}</Label>
        <div className="flex items-center gap-2" dir="ltr">
          <span className="text-sm text-slate-400">{base}/p/</span>
          <Input value={s.slug} onChange={(e) => setS({ ...s, slug: e.target.value })} onBlur={() => save(s)} />
        </div>
        {s.enabled && <a href={`/p/${s.slug}`} target="_blank" rel="noreferrer" className="mt-1 inline-block text-sm text-brand-600 underline">{t("site.open")}</a>}
      </div>
      <div>
        <Label hint={t("site.domainHint")}>{t("site.domain")}</Label>
        <div className="flex gap-2">
          <Input dir="ltr" placeholder="studio-gal.co.il" value={s.customDomain} onChange={(e) => setS({ ...s, customDomain: e.target.value })} />
          <Button variant="secondary" onClick={() => save(s)}>{t("common.save")}</Button>
        </div>
        {s.customDomain && <p className="mt-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">{t("site.dnsSteps", { domain: s.customDomain, target: host })}</p>}
      </div>
      <SiteLanguages />
      <ErrorText error={error} />
      {msg && <p className="text-sm text-emerald-700">{msg}</p>}
    </Card>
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
