import { useEffect, useState } from "react";
import { Link } from "wouter";
import { Star } from "lucide-react";
import { api } from "../lib/api";
import { BroadcastCard } from "../components/BroadcastCard";
import { ConnectLabel, connectCls, MUSE, useMuse } from "../components/Muse";
import type { MessageKey } from "@shared/i18n";
import { confirmDialog } from "../lib/dialogs";
import { smallOf } from "../lib/gallery";
import { useI18n } from "../lib/i18n";
import { useWork } from "../lib/work";
import { Meanwhile } from "../components/AtWork";
import { Badge, Button, Card, ErrorText, PageHeader, Select, Spinner, Textarea, buttonCls } from "../components/ui";

type Post = { id: string; media_id: string; caption: string; targets: string[]; status: string; publish_at: number; results: Record<string, { ok: boolean; error?: string; link?: string }> };
type Social = { meta: { connected: boolean; igUsername: string; pageName: string }; google: { connected: boolean; location: { account: string; location: string; title: string } | null }; posts: Post[] };
type Review = { id: string; author: string; stars: number; comment: string; createdAt: string; reply: string };
type Loc = { account: string; location: string; title: string };

/** An answer to one review: drafted by the team, corrected and sent by the owner. */
function Reply({ review: r, onSent }: { review: Review; onSent: (reply: string) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const draft = useWork<{ reply: string }>(`/api/gbp/reviews/draft?for=${encodeURIComponent(r.id)}`, (d) => setText(d.reply), { late: true });
  const send = async () => {
    setBusy(true);
    setError(null);
    await api(`/api/gbp/reviews/${r.id}/reply`, { method: "PUT", body: { comment: text } }).then(() => onSent(text!), (e: Error) => setError(e.message));
    setBusy(false);
  };
  return (
    <div className="mt-2 space-y-2">
      {text === null ? (
        <Button variant="secondary" loading={draft.busy} onClick={() => draft.start({ author: r.author, stars: r.stars, comment: r.comment })}>{t("gbp.draft")}</Button>
      ) : (
        <>
          <Textarea rows={3} value={text} onChange={(e) => setText(e.target.value)} />
          <Button loading={busy} disabled={!text.trim()} onClick={send}>{t("gbp.send")}</Button>
        </>
      )}
      <Meanwhile on={draft.busy} />
      <ErrorText error={draft.error ?? error} />
    </div>
  );
}

/** What was published and what is scheduled, and the Google reviews with replies drafted by the team. */
export default function SocialPage() {
  const { t, when } = useI18n();
  const [data, setData] = useState<Social | null>(null);
  const [locs, setLocs] = useState<Loc[] | null>(null);
  const [reviews, setReviews] = useState<Review[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<Social>("/api/social").then(setData);
  const { muse } = useMuse();
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (!data?.google.connected) return;
    if (!data.google.location) api<Loc[]>("/api/gbp/locations").then(setLocs).catch((e) => setError((e as Error).message));
    else api<Review[]>("/api/gbp/reviews").then(setReviews).catch((e) => setError((e as Error).message));
  }, [data?.google.connected, data?.google.location?.location]);
  if (!data) return <Spinner />;

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-4 md:p-6">
      <PageHeader title={t("social.page")} subtitle={t("social.pageSub")} />
      {muse?.on && muse.state !== "connected" && (
        <Card className="flex flex-wrap items-center gap-x-6 gap-y-3 p-5">
          <p className="min-w-0 flex-1 basis-64 text-slate-700">{t("muse.text")}</p>
          <Link href="/settings#muse" className={connectCls + " max-sm:w-full"}><ConnectLabel /></Link>
        </Card>
      )}
      {muse && !muse.on && !data.meta.connected && !data.google.connected && (
        <Card className="flex flex-wrap items-center gap-x-6 gap-y-3 p-5">
          <p className="min-w-0 flex-1 basis-64 text-slate-700">{t("social.nothingConnected")}</p>
          <Link href="/settings#links" className={buttonCls("primary", "max-sm:w-full")}>{t("social.connectNow")}</Link>
        </Card>
      )}
      <ErrorText error={error} />

      {data.posts.length === 0 ? (
        <Card className="flex flex-wrap items-center gap-x-6 gap-y-3 p-5">
          <p className="min-w-0 flex-1 basis-64 text-slate-700">{t("social.noPosts")}</p>
          <Link href="/studio#post" className={buttonCls("secondary", "max-sm:w-full")}>{t("gallery.first.posts")}</Link>
        </Card>
      ) : (
        ([["muse", (p: Post) => p.status === "ready"], ["next", (p: Post) => p.status === "scheduled" || p.status === "publishing"], ["failed", (p: Post) => p.status === "failed"], ["up", (p: Post) => p.status === "published"]] as const).map(([k, is]) => {
          const list = data.posts.filter(is).sort((a, b) => (k === "next" || k === "muse" ? a.publish_at - b.publish_at : b.publish_at - a.publish_at));
          if (!list.length) return null;
          return (
            <Card key={k} className="p-5">
              <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-semibold">{t(`social.list.${k}`)}</h2>
                {k === "muse" && <a href={MUSE} target="_blank" rel="noopener noreferrer" className={buttonCls("secondary")}>{t("muse.openIt")}</a>}
              </div>
              <ul className="divide-y divide-slate-100">
                {list.map((p) => (
                  <li key={p.id} className="flex flex-wrap items-center gap-3 py-3">
                    <Link href={`/gallery?see=${encodeURIComponent(`media:${p.media_id}`)}`} className="flex min-w-0 flex-1 basis-64 items-center gap-3 rounded-lg hover:text-brand-700">
                      <img src={smallOf(p.media_id)} alt="" loading="lazy" className="size-14 shrink-0 rounded-lg bg-slate-100 object-cover" />
                      <span className="min-w-0 flex-1">
                        <span className="block font-medium text-slate-900">{when(p.publish_at)} · {p.targets.map((where) => t(`now.where.${where}` as MessageKey)).join(", ")}</span>
                        <span className="line-clamp-1 text-sm text-slate-600">{p.caption}</span>
                        {Object.entries(p.results).filter(([, r]) => !r.ok).map(([where, r]) => <span key={where} className="block text-sm text-red-700">{t(`now.where.${where}` as MessageKey)}: {r.error}</span>)}
                      </span>
                    </Link>
                    {p.results.muse?.link && <a href={p.results.muse.link} target="_blank" rel="noopener noreferrer" className={buttonCls("secondary")}>{t("muse.see")}</a>}
                    {p.status === "ready" && (
                      <span className="flex gap-2">
                        <Button variant="secondary" onClick={async () => { await api(`/api/muse/handed/${p.id}/up`, { method: "POST", body: {} }).catch((e: Error) => setError(e.message)); load(); }}>{t("muse.isUp")}</Button>
                        <Button variant="ghost" onClick={async () => { if (!(await confirmDialog(t("muse.takeBackConfirm"), { confirmLabel: t("muse.takeBack") }))) return; await api(`/api/social/posts/${p.id}`, { method: "DELETE" }); load(); }}>{t("muse.takeBack")}</Button>
                      </span>
                    )}
                    {p.status === "publishing" && <Badge color="amber">{t("social.status.publishing")}</Badge>}
                    {p.status === "scheduled" && (
                      <Button variant="ghost" onClick={async () => { if (!(await confirmDialog(t("social.cancelConfirm"), { confirmLabel: t("social.cancelYes") }))) return; await api(`/api/social/posts/${p.id}`, { method: "DELETE" }); load(); }}>{t("common.cancel")}</Button>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          );
        })
      )}

      <div id="message" className="scroll-mt-6"><BroadcastCard /></div>

      {!data.google.location && (
        <Card className="flex flex-wrap items-center gap-3 p-5">
          <p className="min-w-56 flex-1 text-sm text-slate-600">{t("gkit.socialHint")}</p>
          <Link href="/google-kit" className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-medium text-white hover:bg-brand-700">{t("gkit.title")}</Link>
        </Card>
      )}

      {data.google.connected && !data.google.location && (
        <Card className="space-y-2 p-5">
          <h2 className="font-semibold">{t("gbp.chooseTitle")}</h2>
          {!locs ? <Spinner /> : locs.length === 0 ? (
            <p className="text-sm text-slate-600">{t("gbp.noLocations")}</p>
          ) : (
            <Select defaultValue="" onChange={async (e) => { const l = locs[Number(e.target.value)]; if (l) { await api("/api/gbp/location", { method: "PUT", body: l }); load(); } }} aria-label={t("gbp.chooseTitle")}>
              <option value="" disabled>{t("gbp.choose")}</option>
              {locs.map((l, i) => <option key={l.location} value={i}>{l.title}</option>)}
            </Select>
          )}
        </Card>
      )}

      {data.google.location && (
        <div id="reviews" className="scroll-mt-6">
        <Card className="p-5">
          <h2 className="mb-3 font-semibold">{t("gbp.reviews", { place: data.google.location.title })}</h2>
          {!reviews ? <Spinner /> : reviews.length === 0 ? <p className="text-sm text-slate-500">{t("gbp.noReviews")}</p> : (
            <ul className="space-y-4">
              {reviews.map((r) => (
                <li key={r.id} className="rounded-xl border border-slate-200 p-4">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="font-medium">{r.author}</span>
                    <span className="flex" aria-label={`${r.stars}/5`}>{Array.from({ length: 5 }, (_, i) => <Star key={i} className={`size-3.5 ${i < r.stars ? "fill-amber-400 text-amber-400" : "text-slate-300"}`} />)}</span>
                  </div>
                  {r.comment && <p className="mt-1 text-sm text-slate-700">{r.comment}</p>}
                  {r.reply ? (
                    <p className="mt-2 rounded-lg bg-slate-50 p-2 text-sm text-slate-600">{t("gbp.yourReply")}: {r.reply}</p>
                  ) : (
                    <Reply review={r} onSent={(reply) => setReviews(reviews.map((x) => (x.id === r.id ? { ...x, reply } : x)))} />
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
        </div>
      )}
    </div>
  );
}
