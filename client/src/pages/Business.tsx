import { useEffect, useState } from "react";
import { confirmDialog } from "../lib/dialogs";
import { Plus, Sparkles, Trash2, Wand2 } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import { TONES, type Profile } from "@shared/profile";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { SiteCard } from "../components/SiteCard";
import { SiteImportCard } from "../components/SiteImportCard";
import { SiteEditor } from "../components/SiteEditor";
import { Button, Card, ErrorText, Input, Label, PageHeader, Select, Spinner, Textarea, cn } from "../components/ui";

type Placeholder = { token: string; places: { kind: "doc" | "agent" | "about"; id: string; title: string }[] };
type Data = { about: string; profile: Profile; completeness: { done: number; total: number; percent: number }; placeholders: Placeholder[] };

export default function Business() {
  const { t } = useI18n();
  const [data, setData] = useState<Data | null>(null);
  const [about, setAbout] = useState("");
  const [p, setP] = useState<Profile | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [compiling, setCompiling] = useState(false);

  const apply = (d: Data) => {
    setData(d);
    setAbout(d.about);
    setP(d.profile);
  };
  useEffect(() => {
    api<Data>("/api/profile").then(apply);
  }, []);
  if (!data || !p) return <Spinner />;

  const set = <K extends keyof Profile>(k: K, v: Profile[K]) => setP({ ...p, [k]: v });
  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      apply(await api<Data>("/api/profile", { method: "PUT", body: { about, profile: p } }));
      setMsg(t("profile.saved"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  const compile = async () => {
    if (!(await confirmDialog(t("profile.compileConfirm")))) return;
    setCompiling(true);
    setError(null);
    try {
      await api("/api/profile", { method: "PUT", body: { about, profile: p } });
      const r = await api<{ updated: number }>("/api/profile/compile", { body: {} });
      setMsg(t("profile.compiled", { n: r.updated }));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCompiling(false);
    }
  };

  const field = (k: keyof Profile, label: MessageKey, opts: { long?: boolean; placeholder?: MessageKey; ltr?: boolean } = {}) => (
    <div>
      <Label>{t(label)}</Label>
      {opts.long ? (
        <Textarea rows={3} value={String(p[k] ?? "")} placeholder={opts.placeholder ? t(opts.placeholder) : undefined} onChange={(e) => set(k, e.target.value as never)} />
      ) : (
        <Input dir={opts.ltr ? "ltr" : undefined} value={String(p[k] ?? "")} placeholder={opts.placeholder ? t(opts.placeholder) : undefined} onChange={(e) => set(k, e.target.value as never)} />
      )}
    </div>
  );

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-6">
      <PageHeader title={t("profile.title")} subtitle={t("profile.subtitle")} />
      <SiteImportCard onApplied={() => api<Data>("/api/profile").then(apply)} />

      <Card className="p-5">
        <div className="mb-2 flex items-center justify-between text-sm">
          <span className="font-semibold">{t("profile.complete", { percent: data.completeness.percent })}</span>
          <span className="text-slate-400">{data.completeness.done}/{data.completeness.total}</span>
        </div>
        <div className="h-2 rounded-full bg-slate-100" role="progressbar" aria-label={t("profile.completeHint")} aria-valuenow={data.completeness.percent} aria-valuemin={0} aria-valuemax={100}>
          <div className="h-2 rounded-full bg-brand-600 transition-all" style={{ width: `${data.completeness.percent}%` }} />
        </div>
        <p className="mt-2 text-xs text-slate-500">{t("profile.completeHint")}</p>
      </Card>

      {data.placeholders.length > 0 && <Placeholders items={data.placeholders} onDone={apply} />}

      <div id="site" className="scroll-mt-20 space-y-5">
        <SiteCard />
        <SiteEditor />
      </div>

      <Card className="scroll-mt-20 space-y-3 p-5">
        <h2 id="profile" className="scroll-mt-20 font-semibold">{t("profile.section.about")}</h2>
        <Textarea rows={4} value={about} onChange={(e) => setAbout(e.target.value)} placeholder={t("profile.aboutHint")} />
      </Card>

      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">{t("profile.section.services")}</h2>
        {p.services.map((s, i) => (
          <div key={i} className="grid grid-cols-12 gap-2">
            <Input className="col-span-4" placeholder={t("profile.service.name")} value={s.name} onChange={(e) => set("services", p.services.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
            <Input className="col-span-2" placeholder={t("profile.service.price")} value={s.price} onChange={(e) => set("services", p.services.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)))} />
            <Input className="col-span-2" placeholder={t("profile.service.duration")} value={s.duration} onChange={(e) => set("services", p.services.map((x, j) => (j === i ? { ...x, duration: e.target.value } : x)))} />
            <Input className="col-span-3" placeholder={t("profile.service.notes")} value={s.notes} onChange={(e) => set("services", p.services.map((x, j) => (j === i ? { ...x, notes: e.target.value } : x)))} />
            <button className="col-span-1 text-slate-400 hover:text-red-600" aria-label={t("profile.remove")} onClick={() => set("services", p.services.filter((_, j) => j !== i))}>
              <Trash2 className="mx-auto size-4" />
            </button>
          </div>
        ))}
        <Button variant="ghost" onClick={() => set("services", [...p.services, { name: "", price: "", duration: "", notes: "" }])}>
          <Plus className="size-4" /> {t("profile.addService")}
        </Button>
      </Card>

      <Card className="grid gap-4 p-5 md:grid-cols-2">
        <h2 className="font-semibold md:col-span-2">{t("profile.section.contact")}</h2>
        <div className="md:col-span-2">{field("hours", "profile.hours", { placeholder: "profile.hoursPlaceholder" })}</div>
        {field("address", "profile.address")}
        {field("serviceArea", "profile.serviceArea")}
        {field("phone", "profile.phone", { ltr: true })}
        {field("email", "profile.email", { ltr: true })}
        <div className="md:col-span-2">{field("website", "profile.website", { ltr: true })}</div>
      </Card>

      <Card className="grid gap-4 p-5 md:grid-cols-2">
        <h2 className="font-semibold md:col-span-2">{t("profile.section.booking")}</h2>
        <div className="md:col-span-2">{field("bookingInfo", "profile.bookingInfo", { long: true })}</div>
        {field("bookingLink", "profile.bookingLink", { ltr: true })}
        {field("reviewLink", "profile.reviewLink", { ltr: true })}
        <div className="md:col-span-2">{field("paymentMethods", "profile.paymentMethods")}</div>
        {field("paymentLink", "profile.paymentLink", { ltr: true, placeholder: "profile.paymentLinkPlaceholder" })}
        {field("depositPolicy", "profile.depositPolicy", { placeholder: "profile.depositPolicyPlaceholder" })}
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">{t("profile.section.policies")}</h2>
        {field("cancellationPolicy", "profile.cancellationPolicy", { long: true })}
        {field("otherPolicies", "profile.otherPolicies", { long: true })}
      </Card>

      <Card className="grid gap-4 p-5 md:grid-cols-2">
        <h2 className="font-semibold md:col-span-2">{t("profile.section.voice")}</h2>
        <div>
          <Label>{t("profile.tone")}</Label>
          <Select value={p.tone} onChange={(e) => set("tone", e.target.value as Profile["tone"])}>
            {TONES.map((tone) => <option key={tone} value={tone}>{t(`profile.tone.${tone}` as MessageKey)}</option>)}
          </Select>
        </div>
        {field("toneNotes", "profile.toneNotes", { placeholder: "profile.toneNotesPlaceholder" })}
        <div className="md:col-span-2">
          <Label>{t("profile.languages")}</Label>
          <Input
            value={p.languages.join(", ")}
            placeholder={t("profile.languagesPlaceholder")}
            onChange={(e) => set("languages", e.target.value.split(",").map((x) => x.trim()).filter(Boolean))}
          />
        </div>
      </Card>

      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">{t("profile.section.faq")}</h2>
        {p.faq.map((f, i) => (
          <div key={i} className="space-y-2 rounded-lg border border-slate-100 p-3">
            <div className="flex gap-2">
              <Input placeholder={t("profile.faq.q")} value={f.q} onChange={(e) => set("faq", p.faq.map((x, j) => (j === i ? { ...x, q: e.target.value } : x)))} />
              <button className="text-slate-400 hover:text-red-600" aria-label={t("profile.remove")} onClick={() => set("faq", p.faq.filter((_, j) => j !== i))}>
                <Trash2 className="size-4" />
              </button>
            </div>
            <Textarea rows={2} placeholder={t("profile.faq.a")} value={f.a} onChange={(e) => set("faq", p.faq.map((x, j) => (j === i ? { ...x, a: e.target.value } : x)))} />
          </div>
        ))}
        <Button variant="ghost" onClick={() => set("faq", [...p.faq, { q: "", a: "" }])}>
          <Plus className="size-4" /> {t("profile.addFaq")}
        </Button>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">{t("profile.section.limits")}</h2>
        {field("neverPromise", "profile.neverPromise", { long: true, placeholder: "profile.neverPromisePlaceholder" })}
        {field("escalation", "profile.escalation", { long: true, placeholder: "profile.escalationPlaceholder" })}
      </Card>

      <div className="sticky bottom-0 -mx-6 border-t border-slate-200 bg-white/95 px-6 py-3 backdrop-blur">
        <ErrorText error={error} />
        {msg && <p className="mb-2 text-sm text-emerald-700">{msg}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button loading={saving} onClick={save}>{t("profile.save")}</Button>
          <Button variant="secondary" loading={compiling} onClick={compile} title={t("profile.compileHint")}>
            <Sparkles className="size-4" /> {t("profile.compile")}
          </Button>
        </div>
      </div>
    </div>
  );
}

function Placeholders({ items, onDone }: { items: Placeholder[]; onDone: (d: Data) => void }) {
  const { t } = useI18n();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const where = (p: Placeholder) =>
    p.places.map((x) => (x.kind === "about" ? t("profile.placeholders.about") : x.title)).join(", ");
  return (
    <Card className="space-y-3 border-amber-200 bg-amber-50/40 p-5">
      <div>
        <h2 className="flex items-center gap-2 font-semibold"><Wand2 className="size-4 text-amber-600" /> {t("profile.placeholders.title")} ({items.length})</h2>
        <p className="mt-1 text-sm text-slate-600">{t("profile.placeholders.hint")}</p>
      </div>
      <Button
        variant="secondary"
        loading={auto}
        onClick={async () => {
          setAuto(true);
          try {
            const r = await api<{ filled: number }>("/api/profile/placeholders/auto", { body: {} });
            setMsg(t(r.filled ? "profile.placeholders.autoDone" : "profile.placeholders.autoNone", { n: r.filled }));
            onDone(await api<Data>("/api/profile"));
          } finally {
            setAuto(false);
          }
        }}
      >
        <Wand2 className="size-4" /> {t("profile.placeholders.auto")}
      </Button>
      {items.map((p) => (
        <div key={p.token}>
          <Label hint={t("profile.placeholders.places", { places: where(p) })}>
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">{p.token.replace(/_/g, " ")}</span>
          </Label>
          <Input value={values[p.token] ?? ""} onChange={(e) => setValues({ ...values, [p.token]: e.target.value })} />
        </div>
      ))}
      {msg && <p className="text-sm text-emerald-700">{msg}</p>}
      <Button
        loading={busy}
        disabled={!Object.values(values).some((v) => v.trim())}
        onClick={async () => {
          setBusy(true);
          try {
            const r = await api<{ changed: number; placeholders: Placeholder[] }>("/api/profile/placeholders", { body: { values } });
            setMsg(t("profile.placeholders.applied", { n: r.changed }));
            setValues({});
            onDone(await api<Data>("/api/profile"));
          } finally {
            setBusy(false);
          }
        }}
        className={cn()}
      >
        {t("profile.placeholders.apply")}
      </Button>
    </Card>
  );
}
