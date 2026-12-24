import { useEffect, useState } from "react";
import { confirmDialog } from "../lib/dialogs";
import { Plus, Sparkles, Trash2, Wand2 } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import { GIVEN, QUICK_FOR, TONES, type Given, type Profile, type Quick } from "@shared/profile";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { localPhone } from "../lib/phone";
import { useWork } from "../lib/work";
import { Meanwhile } from "../components/AtWork";
import { SiteImportCard } from "../components/SiteImportCard";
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
  const compiling = useWork<{ updated: number }>("/api/profile/compile", (r) => setMsg(t("profile.compiled", { n: r.updated })));
  // Simple first: what the team knows, one question, "just write what changed". The full form is one tap away.
  const [advanced, setAdvanced] = useState(false);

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
    setError(null);
    await compiling.start(async () => (await api("/api/profile", { method: "PUT", body: { about, profile: p } }), {}));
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
      <SiteImportCard reviewOnly onApplied={() => api<Data>("/api/profile").then(apply)} />
      {!advanced ? (
        <SimpleProfile onAdvanced={() => setAdvanced(true)} onChanged={() => api<Data>("/api/profile").then(apply)} />
      ) : (
      <>
      <button type="button" onClick={() => setAdvanced(false)} className="text-sm text-slate-500 underline">{t("profile.simple.back")}</button>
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

      <Card className="scroll-mt-20 space-y-3 p-5">
        <h2 id="profile" className="scroll-mt-20 font-semibold">{t("profile.section.about")}</h2>
        <Textarea rows={4} value={about} onChange={(e) => setAbout(e.target.value)} placeholder={t("profile.aboutHint")} />
      </Card>

      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">{t("profile.section.services")}</h2>
        <div className="max-w-sm">
          <Label>{t("profile.given")}</Label>
          <Select value={p.given} onChange={(e) => set("given", e.target.value as Given)}>
            {GIVEN.map((g) => <option key={g} value={g}>{t(`profile.given.${g || "unsaid"}` as MessageKey)}</option>)}
          </Select>
        </div>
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
        <ErrorText error={error ?? compiling.error} />
        <Meanwhile on={compiling.busy} className="mb-2" />
        {msg && <p className="mb-2 text-sm text-emerald-700">{msg}</p>}
        <div className="flex flex-wrap items-center gap-2">
          <Button loading={saving} onClick={save}>{t("profile.save")}</Button>
          <Button variant="secondary" loading={compiling.busy} onClick={compile} title={t("profile.compileHint")}>
            <Sparkles className="size-4" /> {t("profile.compile")}
          </Button>
        </div>
      </div>
      </>
      )}
    </div>
  );
}

function Placeholders({ items, onDone }: { items: Placeholder[]; onDone: (d: Data) => void }) {
  const { t } = useI18n();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const auto = useWork<{ filled: number }>("/api/profile/placeholders/auto", async (r) => {
    setMsg(t(r.filled ? "profile.placeholders.autoDone" : "profile.placeholders.autoNone", { n: r.filled }));
    onDone(await api<Data>("/api/profile"));
  });
  const where = (p: Placeholder) =>
    p.places.map((x) => (x.kind === "about" ? t("profile.placeholders.about") : x.title)).join(", ");
  return (
    <Card className="space-y-3 border-amber-200 bg-amber-50/40 p-5">
      <div>
        <h2 className="flex items-center gap-2 font-semibold"><Wand2 className="size-4 text-amber-600" /> {t("profile.placeholders.title")} ({items.length})</h2>
        <p className="mt-1 text-sm text-slate-600">{t("profile.placeholders.hint")}</p>
      </div>
      <Button variant="secondary" loading={auto.busy} onClick={() => auto.start()}>
        <Wand2 className="size-4" /> {t("profile.placeholders.auto")}
      </Button>
      <ErrorText error={auto.error} />
      <Meanwhile on={auto.busy} />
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

type Simple = {
  summary: { name: string; about: string; services: { name: string; price: string; duration: string }[]; given: Given; hours: string; where: string; contact: string };
  question: { key: string; token: string } | null;
};

/** The profile without a form: a short summary, the next plain question, and a box for whatever changed. */
function SimpleProfile({ onAdvanced, onChanged }: { onAdvanced: () => void; onChanged: () => void }) {
  const { t } = useI18n();
  const [d, setD] = useState<Simple | null>(null);
  const [skip, setSkip] = useState<string[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem("profile-skip") ?? "[]");
    } catch {
      return [];
    }
  });
  const [answer, setAnswer] = useState("");
  const [news, setNews] = useState("");
  /** Which of the two boxes was sent from here (neither, when they come back and it still goes on). */
  const [sent, setSent] = useState<"" | "answer" | "news">("");
  const [done, setDone] = useState<{ text: string; same: boolean } | null>(null);
  const [more, setMore] = useState(false);
  const { busy, error, start } = useWork<Simple & { changed: string[]; same: boolean }>("/api/profile/tell", (r) => {
    setD(r);
    setDone({ same: r.same, text: r.same ? t("profile.simple.same") : r.changed.length ? t("profile.simple.updated", { what: r.changed.join(", ") }) : t("profile.simple.saved") });
    // What found no place stays in the box: they may want to put it another way.
    if (!r.same) sent === "answer" ? setAnswer("") : sent && setNews("");
    onChanged();
  });
  useEffect(() => {
    api<Simple>(`/api/profile/simple?skip=${encodeURIComponent(skip.join(","))}`).then(setD);
    try {
      sessionStorage.setItem("profile-skip", JSON.stringify(skip));
    } catch {
      /* private mode */
    }
  }, [skip]);
  if (!d) return <Spinner />;
  const send = (text: string, key: string, which: "answer" | "news") => {
    setSent(which);
    setDone(null);
    void start({ text, key, skip });
  };
  /** One press is an answer: "nobody pays", "no fixed hours", "that has no place with us". */
  const quick = (key: string, says: Quick) => {
    setSent("answer");
    setDone(null);
    void start({ quick: says, key, skip });
  };
  const q = d.question;
  const s = d.summary;
  const about = s.about.length > 220 && !more ? s.about.slice(0, 220).trimEnd() + "…" : s.about;
  return (
    <>
      {q && (
        <div id="profile" className="scroll-mt-20">
        <Card className="space-y-3 border-amber-200 bg-amber-50/50 p-5">
          <p className="text-sm text-amber-800">{t("profile.simple.oneQuestion")}</p>
          <h2 className="text-lg font-bold">
            {q.token ? t("profile.ask.blank", { what: q.token }) : t(`profile.ask.${q.key}` as MessageKey)}
          </h2>
          <Textarea rows={2} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={q.token ? "" : t(`profile.ask.${q.key}.eg` as MessageKey)} />
          {!q.token && QUICK_FOR[q.key] && (
            <div className="flex flex-wrap gap-2">
              {QUICK_FOR[q.key].map((k) => (
                <button key={k} type="button" disabled={busy} onClick={() => quick(q.key, k)} className="rounded-full border border-slate-300 bg-white px-4 py-2 text-sm font-semibold hover:border-slate-500 disabled:opacity-50">
                  {t(`profile.quick.${k}`)}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <Button loading={busy && sent !== "news"} disabled={!answer.trim() || busy} onClick={() => send(answer, q.key, "answer")}>{t("profile.simple.save")}</Button>
            <button type="button" className="text-sm text-slate-500 underline" onClick={() => { setAnswer(""); setSkip([...skip, q.key]); }}>
              {t("profile.simple.skip")}
            </button>
          </div>
        </Card>
        </div>
      )}

      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">{t("profile.simple.knows")}</h2>
        {about && (
          <p className="whitespace-pre-line text-slate-700">
            {about}{" "}
            {s.about.length > 220 && <button type="button" className="text-sm text-slate-500 underline" onClick={() => setMore(!more)}>{t(more ? "profile.simple.less" : "profile.simple.more")}</button>}
          </p>
        )}
        {s.services.length > 0 && (
          <ul className="space-y-1">
            {s.services.map((x) => (
              <li key={x.name} className="flex justify-between gap-3 border-b border-slate-100 py-1.5 last:border-0">
                <span>{x.name}{x.duration ? <span className="text-slate-400"> · {x.duration}</span> : null}</span>
                <span className="shrink-0 font-medium">{x.price || (s.given === "free" || s.given === "donation" ? null : <span className="text-slate-400">{t("profile.simple.noPrice")}</span>)}</span>
              </li>
            ))}
          </ul>
        )}
        {(s.given === "free" || s.given === "donation") && <p><span className="text-slate-500">{t("profile.given")}:</span> {t(`profile.quick.${s.given}`)}</p>}
        {s.hours && <p><span className="text-slate-500">{t("profile.simple.hours")}</span> {s.hours}</p>}
        {s.where && <p><span className="text-slate-500">{t("profile.simple.where")}</span> {s.where}</p>}
        {s.contact && <p><span className="text-slate-500">{t("profile.simple.contact")}</span> <bdi dir="ltr">{s.contact.split(" · ").map(localPhone).join(" · ")}</bdi></p>}
      </Card>

      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">{t("profile.simple.tellTitle")}</h2>
        <Textarea rows={3} value={news} onChange={(e) => setNews(e.target.value)} placeholder={t("profile.simple.tellEg")} />
        <Button loading={busy && sent !== "answer"} disabled={!news.trim() || busy} onClick={() => send(news, "", "news")}>{t("profile.simple.tellSend")}</Button>
      </Card>

      <ErrorText error={error} />
      <Meanwhile on={busy} />
      {done && <p role="status" className={`text-sm ${done.same ? "text-slate-700" : "text-emerald-700"}`}>{done.text}</p>}
      <button type="button" onClick={onAdvanced} className="block text-sm text-slate-500 underline">{t("profile.simple.advanced")}</button>
    </>
  );
}
