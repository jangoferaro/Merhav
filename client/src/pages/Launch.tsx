import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Check, Copy, Rocket, Sparkles } from "lucide-react";
import { api } from "../lib/api";
import { useCopy } from "../lib/copy";
import { useWork } from "../lib/work";
import { Meanwhile } from "../components/AtWork";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, PageHeader, Spinner, Textarea, cn } from "../components/ui";

type Plan = {
  audience: string;
  offer: { title: string; details: string; why: string };
  week: { day: number; task: string; why: string; post: string; message: string }[];
  messages: { friends: string; status: string; partner: string };
  googleProfile: string[];
  month: string[];
};
type Data = { plan: Plan; done: string[]; createdAt: number } | null;

function CopyText({ text }: { text: string }) {
  const { t } = useI18n();
  const { copied, copy } = useCopy();
  const ok = copied !== null;
  if (!text.trim()) return null;
  return (
    <div className="mt-2 rounded-lg bg-slate-50 p-3 text-sm">
      <p className="whitespace-pre-line">{text}</p>
      <button
        type="button"
        className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-brand-600"
        onClick={() => copy(text)}
      >
        {ok ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {ok ? t("common.copied") : t("launch.copy")}
      </button>
    </div>
  );
}

/** First customers: a month's plan for a business that has none yet, with ready posts and messages. */
export default function Launch() {
  const { t } = useI18n();
  const [data, setData] = useState<Data | undefined>(undefined);
  const [goal, setGoal] = useState("");
  const [posts, setPosts] = useState<number | null>(null);
  /** Another plan is wanted: the one there is stays until the new one is here. */
  const [again, setAgain] = useState(false);
  const planning = useWork<Data>("/api/launch/generate", (d) => (setData(d), setAgain(false))), making = useWork<{ made: number }>("/api/launch/posts", (r) => setPosts(r.made), { late: true });
  useEffect(() => {
    api<Data>("/api/launch").then(setData);
  }, []);
  if (data === undefined) return <Spinner />;

  const toggle = async (key: string) => {
    if (!data) return;
    const done = data.done.includes(key) ? data.done.filter((d) => d !== key) : [...data.done, key];
    setData({ ...data, done });
    await api("/api/launch/done", { method: "PUT", body: { done } });
  };

  if (!data || again || planning.busy) {
    return (
      <div className="mx-auto max-w-3xl p-6">
        <PageHeader title={t("launch.title")} subtitle={t("launch.subtitle")} />
        <Card className="space-y-4 p-6">
          <Rocket className="size-10 text-brand-600" />
          <p className="text-slate-700">{t("launch.intro")}</p>
          <Textarea rows={3} value={goal} onChange={(e) => setGoal(e.target.value)} placeholder={t("launch.goalPh")} />
          <ErrorText error={planning.error} />
          <div className="flex flex-wrap gap-2">
            <Button loading={planning.busy} onClick={() => planning.start({ goal })}>
              <Sparkles className="size-4" /> {planning.busy ? t("launch.building") : t("launch.build")}
            </Button>
            {data && !planning.busy && <Button variant="ghost" onClick={() => setAgain(false)}>{t("common.cancel")}</Button>}
          </div>
          <Meanwhile on={planning.busy} />
          <p className="text-xs text-slate-500">{t("launch.profileHint")} <Link href="/business" className="underline">{t("nav.business")}</Link></p>
        </Card>
      </div>
    );
  }

  const { plan, done } = data;
  const total = plan.week.length + plan.googleProfile.length;
  const count = done.length;
  return (
    <div className="mx-auto max-w-4xl space-y-6 p-6">
      <PageHeader title={t("launch.title")} subtitle={t("launch.subtitle")} />
      <Card className="p-5">
        <div className="mb-2 flex items-center justify-between text-sm">
          <span className="font-semibold">{t("launch.progress", { done: count, total })}</span>
          <button type="button" className="text-xs text-slate-500 underline" onClick={() => setAgain(true)}>{t("launch.again")}</button>
        </div>
        <div className="h-2 rounded-full bg-slate-100" role="progressbar" aria-valuenow={count} aria-valuemax={total} aria-label={t("launch.progress", { done: count, total })}>
          <div className="h-2 rounded-full bg-brand-600 transition-all" style={{ width: `${Math.round((count / Math.max(1, total)) * 100)}%` }} />
        </div>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-2 font-semibold">{t("launch.audience")}</h2>
          <p className="text-sm text-slate-700">{plan.audience}</p>
        </Card>
        <Card className="p-5">
          <h2 className="mb-2 font-semibold">{t("launch.offer")}: {plan.offer.title}</h2>
          <p className="text-sm text-slate-700">{plan.offer.details}</p>
          <p className="mt-2 text-xs text-slate-500">{plan.offer.why}</p>
        </Card>
      </div>

      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold">{t("launch.week")}</h2>
          <Button variant="secondary" loading={making.busy} onClick={() => (setPosts(null), making.start())}>
            <Sparkles className="size-4" /> {t("launch.makePosts")}
          </Button>
        </div>
        {posts !== null && <p className="mb-3 text-sm text-emerald-700">{t("launch.postsMade", { n: posts })} <Link href="/studio" className="underline">{t("nav.studio")}</Link></p>}
        <ErrorText error={making.error ?? planning.error} />
        <Meanwhile on={making.busy} className="mb-3" />
        <ol className="space-y-3">
          {plan.week.map((d) => {
            const key = `d${d.day}`;
            const ok = done.includes(key);
            return (
              <li key={key} className={cn("rounded-xl border p-4", ok ? "border-emerald-200 bg-emerald-50/50" : "border-slate-200")}>
                <label className="flex cursor-pointer items-start gap-3">
                  <input type="checkbox" className="mt-1 size-4 accent-brand-600" checked={ok} onChange={() => toggle(key)} />
                  <span>
                    <span className="text-xs font-bold text-slate-500">{t("launch.day", { n: d.day })}</span>
                    <span className={cn("block font-medium", ok && "line-through opacity-70")}>{d.task}</span>
                    <span className="block text-xs text-slate-500">{d.why}</span>
                  </span>
                </label>
                <CopyText text={d.post} />
                <CopyText text={d.message} />
              </li>
            );
          })}
        </ol>
      </Card>

      <Card className="space-y-3 p-5">
        <h2 className="font-semibold">{t("launch.messages")}</h2>
        <p className="text-xs font-semibold text-slate-500">{t("launch.toFriends")}</p>
        <CopyText text={plan.messages.friends} />
        <p className="text-xs font-semibold text-slate-500">{t("launch.toStatus")}</p>
        <CopyText text={plan.messages.status} />
        <p className="text-xs font-semibold text-slate-500">{t("launch.toPartner")}</p>
        <CopyText text={plan.messages.partner} />
      </Card>

      <Card className="p-5">
        <h2 className="mb-3 font-semibold">{t("launch.google")}</h2>
        <ul className="space-y-2">
          {plan.googleProfile.map((s, i) => {
            const key = `g${i}`;
            const ok = done.includes(key);
            return (
              <li key={key}>
                <label className="flex cursor-pointer items-start gap-3 text-sm">
                  <input type="checkbox" className="mt-0.5 size-4 accent-brand-600" checked={ok} onChange={() => toggle(key)} />
                  <span className={cn(ok && "line-through opacity-70")}>{s}</span>
                </label>
              </li>
            );
          })}
        </ul>
      </Card>

      <Card className="p-5">
        <h2 className="mb-2 font-semibold">{t("launch.month")}</h2>
        <ul className="list-disc space-y-1 ps-5 text-sm text-slate-700">{plan.month.map((m) => <li key={m}>{m}</li>)}</ul>
      </Card>
    </div>
  );
}
