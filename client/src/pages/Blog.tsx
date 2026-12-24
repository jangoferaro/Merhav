import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearch } from "wouter";
import { ArrowRight, ExternalLink, Newspaper, Pencil, Send, Trash2 } from "lucide-react";
import type { Gallery } from "@shared/gallery";
import type { MessageKey } from "@shared/i18n";
import { AtWork } from "../components/AtWork";
import { CarouselPanel } from "../components/CarouselPanel";
import { Markdown } from "../components/Chat";
import { PhotoPick, photosIn } from "../components/PhotoPick";
import { Badge, Button, Card, ErrorText, Input, Label, PageHeader, Spinner, Textarea, buttonCls, inputCls } from "../components/ui";
import { api } from "../lib/api";
import { confirmDialog, notify } from "../lib/dialogs";
import { useI18n } from "../lib/i18n";
import { useNow } from "../lib/now";

type Post = { id: string; slug: string; title: string; excerpt: string; body: string; cover_id: string; status: "draft" | "published"; created_at: number; published_at: number | null };
type Data = { posts: Post[]; site: { slug: string; enabled: boolean } };
/** For whoever does not know what to write about. */
const STARTS = ["ask", "choose", "mistakes"] as const;
const STEPS = ["words", "picture"] as const;
const at = (id: string) => `/blog?article=${id}`;

/** The blog: say what about, press once, read what came out, and put it on the site. One article is open at a time. */
export default function Blog() {
  const { t } = useI18n();
  const [, go] = useLocation();
  const id = new URLSearchParams(useSearch()).get("article") ?? "";
  const [data, setData] = useState<Data | null>(null);
  const [topic, setTopic] = useState("");
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<Data>("/api/blog").then(setData);
  useEffect(() => void load(), []);

  /** Being written for this person, also when they asked for it before they left the page and came back. */
  const { now } = useNow(), run = now?.running.find((r) => r.mine && r.kind === "article"), was = useRef<typeof run>(undefined);
  useEffect(() => {
    const over = was.current;
    was.current = run;
    if (!over || run || asking) return;
    const end = now?.done.find((d) => d.id === over.id);
    void load().then(() => end?.ok && !id && go(end.href));
    if (end && !end.ok) setError(t("now.fail.article"));
  }, [run]);

  if (!data) return <Spinner />;
  const write = async () => {
    if (topic.trim().length < 3) return setError(t("studio.needTopic"));
    setAsking(true);
    setError(null);
    try {
      const p = await api<Post & { duplicate?: boolean }>("/api/blog/write", { body: { topic: topic.trim() } });
      setTopic("");
      await load();
      if (p.duplicate) notify(t("blog.duplicate"));
      go(at(p.id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setAsking(false);
    }
  };
  const post = data.posts.find((p) => p.id === id);
  const off = !data.site.enabled && data.posts.some((p) => p.status === "published") && <p className="mb-4 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-900">{t("blog.siteOff")} <Link href="/site" className="font-medium underline underline-offset-2">{t("blog.siteOn")}</Link></p>;
  if (post || id === "new")
    return (
      <div className="mx-auto max-w-3xl p-6">
        <Link href="/blog" className="mb-4 inline-flex items-center gap-1.5 rounded-lg text-sm font-medium text-brand-600 hover:underline"><ArrowRight className="size-4 ltr:rotate-180" aria-hidden /> {t("blog.back")}</Link>
        {post?.status === "published" && off}
        <Article key={id} post={post ?? null} site={data.site} onSaved={async (p) => (await load(), go(at(p.id), { replace: true }))} onDeleted={async () => (await load(), go("/blog", { replace: true }))} />
      </div>
    );
  return (
    <div className="mx-auto max-w-3xl p-6">
      <PageHeader title={t("blog.title")} subtitle={t("blog.subtitle")} />
      {off}
      {asking || run ? (
        <AtWork steps={STEPS.map((s) => t(`blog.stage.${s}`))} at={Math.max(0, STEPS.findIndex((s) => run?.stage === `blog.stage.${s}`))} />
      ) : (
        <Card className="space-y-4 p-5 md:p-6">
          <div>
            <Label>{t("blog.topic")}</Label>
            <textarea rows={2} value={topic} onChange={(e) => (setError(null), setTopic(e.target.value))} placeholder={t("blog.topicPh")} maxLength={1000} className={inputCls} />
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <span className="me-1 text-sm text-slate-500">{t("studio.starts")}</span>
              {STARTS.map((s) => <button key={s} type="button" onClick={() => (setError(null), setTopic(t(`blog.start.${s}.text`)))} className="rounded-full border border-slate-200 px-3 py-1 text-sm text-slate-700 transition-colors hover:border-brand-500 hover:bg-brand-50">{t(`blog.start.${s}`)}</button>)}
            </div>
          </div>
          <ErrorText error={error} />
          <div>
            <Button className="w-full py-3 text-base" onClick={write}>{t("blog.write")}</Button>
            <Link href={at("new")} className="mt-3 inline-flex items-center gap-1.5 rounded-lg text-sm font-medium text-brand-600 underline underline-offset-2"><Pencil className="size-3.5" aria-hidden /> {t("blog.self")}</Link>
          </div>
        </Card>
      )}

      {data.posts.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 font-semibold text-slate-900">{t("blog.all")}</h2>
          <Card>
            <ul className="divide-y divide-slate-100">
              {data.posts.map((p) => (
                <li key={p.id}>
                  <Link href={at(p.id)} className="flex items-center gap-3 rounded-xl p-3 text-slate-900 transition-colors hover:bg-slate-50 md:gap-4 md:p-4">
                    <Cover id={p.cover_id} className="h-14 w-20 shrink-0 rounded-md md:h-16 md:w-24" />
                    <span className="min-w-0 flex-1">
                      <span className="line-clamp-2 font-medium leading-snug">{p.title}</span>
                      <State post={p} />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </Card>
        </section>
      )}
    </div>
  );
}

/** Its picture, or the sign of an article where it has none. */
const Cover = ({ id, className }: { id: string; className: string }) =>
  id ? <img src={`/api/gallery/small/media/${id}`} alt="" loading="lazy" className={`${className} object-cover`} /> : <span className={`${className} grid place-items-center bg-brand-50 text-brand-600`}><Newspaper className="size-6" strokeWidth={1.4} aria-hidden /></span>;

function State({ post: p }: { post: Post }) {
  const { t, day } = useI18n(), up = p.status === "published";
  return <span className="mt-1 flex flex-wrap items-center gap-2 text-sm text-slate-500"><Badge color={up ? "green" : "amber"}>{t(up ? "blog.published" : "blog.draft")}</Badge> {day(p.published_at ?? p.created_at)}</span>;
}

/** One article: read as a visitor reads it, and corrected only when asked for. */
function Article({ post, site, onSaved, onDeleted }: { post: Post | null; site: Data["site"]; onSaved: (p: Post) => Promise<void>; onDeleted: () => Promise<void> }) {
  const { t } = useI18n();
  const [editing, setEditing] = useState(!post);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const run = async (what: string, fn: () => Promise<unknown>) => {
    setBusy(what);
    setError(null);
    await fn().catch((e: Error) => setError(e.message));
    setBusy("");
  };
  const save = (what: string, x: Partial<Post>) =>
    run(what, async () => {
      await onSaved(await api<Post>(post ? `/api/blog/${post.id}` : "/api/blog", { method: post ? "PUT" : "POST", body: { ...post, ...x } }));
      setEditing(false);
    });
  if (!post || editing) return <Editor post={post} busy={busy === "save"} error={error} onSave={(x) => save("save", x)} onCancel={post ? () => setEditing(false) : undefined} />;

  const up = post.status === "published";
  return (
    <>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {up && site.enabled && <a href={`/p/${site.slug}/blog/${post.slug}`} target="_blank" rel="noreferrer" className={buttonCls("primary")}><ExternalLink className="size-4" aria-hidden /> {t("blog.view")}</a>}
        {!up && <Button loading={busy === "publish"} disabled={!!busy} onClick={() => save("publish", { status: "published" })}><Send className="size-4" aria-hidden /> {t("blog.publish")}</Button>}
        <Button variant="secondary" disabled={!!busy} onClick={() => setEditing(true)}><Pencil className="size-4" aria-hidden /> {t("gallery.edit")}</Button>
        {up && <Button variant="secondary" loading={busy === "publish"} disabled={!!busy} onClick={() => save("publish", { status: "draft" })}>{t("blog.unpublish")}</Button>}
      </div>
      <ErrorText error={error} />
      <Card className="overflow-hidden">
        {post.cover_id && <img src={`/api/studio/media/${post.cover_id}/file`} alt="" className="aspect-[2/1] w-full object-cover" />}
        <div className="p-5 md:p-8">
          <State post={post} />
          <h1 className="mt-3 text-2xl font-bold leading-tight text-slate-900 md:text-3xl" dir="auto">{post.title}</h1>
          {post.excerpt && <p className="mt-3 text-lg leading-relaxed text-slate-600" dir="auto">{post.excerpt}</p>}
          <div className="mt-6 text-[17px] leading-relaxed" dir="auto"><Markdown text={post.body} /></div>
        </div>
      </Card>
      <div className="mt-6"><CarouselPanel postId={post.id} /></div>
      <div className="mt-8 border-t border-slate-200 pt-3">
        <Button variant="ghost" className="-ms-3 text-red-600" disabled={!!busy} onClick={async () => { if (await confirmDialog(t("blog.deleteConfirm"), { danger: true })) await run("delete", async () => (await api(`/api/blog/${post.id}`, { method: "DELETE" }), onDeleted())); }}><Trash2 className="size-4" aria-hidden /> {t("common.delete")}</Button>
      </div>
    </>
  );
}

/** The article in the owner's own hands: its picture, its title and its words. */
function Editor({ post, busy, error, onSave, onCancel }: { post: Post | null; busy: boolean; error: string | null; onSave: (x: Partial<Post>) => void; onCancel?: () => void }) {
  const { t } = useI18n();
  const [p, setP] = useState({ title: post?.title ?? "", excerpt: post?.excerpt ?? "", body: post?.body ?? "", cover_id: post?.cover_id ?? "" });
  const [g, setG] = useState<Gallery | null>(null);
  const [missing, setMissing] = useState(false);
  const load = () => api<Gallery>("/api/gallery").then(setG);
  useEffect(() => void load().catch(() => {}), []);
  const set = (x: Partial<typeof p>) => setP((o) => ({ ...o, ...x }));
  const changed = (Object.keys(p) as (keyof typeof p)[]).some((k) => p[k] !== (post?.[k] ?? ""));
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        setMissing(!p.title.trim());
        if (p.title.trim()) onSave({ ...p, title: p.title.trim() });
      }}
    >
      <Card className="space-y-4 p-5 md:p-6">
        <div>
          <Label>{t("blog.titleField")}</Label>
          <Input value={p.title} maxLength={200} onChange={(e) => (setMissing(false), set({ title: e.target.value }))} autoFocus={!post} />
        </div>
        <div>
          <Label hint={t("studio.optional")}>{t("blog.excerpt")}</Label>
          <Textarea rows={2} value={p.excerpt} maxLength={400} onChange={(e) => set({ excerpt: e.target.value })} />
        </div>
        <div>
          <Label hint={t("blog.bodyHint")}>{t("blog.body")}</Label>
          <Textarea rows={16} value={p.body} maxLength={40000} onChange={(e) => set({ body: e.target.value })} dir="auto" className="leading-relaxed" />
        </div>
        {g && (
          <div role="group" aria-label={t("blog.cover")}>
            <p className="mb-1.5 text-sm font-medium text-slate-700">{t("blog.cover")} <span className="ms-1 font-normal text-slate-500">{t("studio.optional")}</span></p>
            <PhotoPick photos={photosIn(g.pieces)} chosen={p.cover_id ? [p.cover_id] : []} most={1} onChange={(ids) => set({ cover_id: ids[0] ?? "" })} onAdded={load} />
          </div>
        )}
        <ErrorText error={missing ? t("blog.needTitle") : error} />
        <div className="flex flex-wrap gap-2">
          <Button type="submit" loading={busy}>{t("blog.save")}</Button>
          {onCancel && <Button type="button" variant="ghost" disabled={busy} onClick={async () => { if (!changed || (await confirmDialog(t("blog.leave")))) onCancel(); }}>{t("common.cancel")}</Button>}
        </div>
      </Card>
    </form>
  );
}
