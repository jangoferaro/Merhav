import { useEffect, useState } from "react";
import { Link } from "wouter";
import { confirmDialog } from "../lib/dialogs";
import { ExternalLink, FileText, Plus, Sparkles, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Markdown } from "../components/Chat";
import { CarouselPanel } from "../components/CarouselPanel";
import { Badge, Button, Card, ErrorText, Input, Label, PageHeader, Spinner, Textarea, cn } from "../components/ui";

type Post = { id: string; slug: string; title: string; excerpt: string; body: string; cover_id: string; status: "draft" | "published"; created_at: number; published_at: number | null };
type Data = { posts: Post[]; site: { slug: string; enabled: boolean } };

/** The owner's blog: the team drafts articles, the owner edits and publishes them on the business page. */
export default function Blog() {
  const { t, day } = useI18n();
  const [data, setData] = useState<Data | null>(null);
  const [sel, setSel] = useState<Post | null>(null);
  const [topic, setTopic] = useState("");
  const [busy, setBusy] = useState<"" | "write" | "save">("");
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState(false);
  const load = async (selectId?: string) => {
    const d = await api<Data>("/api/blog");
    setData(d);
    if (selectId) setSel(d.posts.find((p) => p.id === selectId) ?? null);
  };
  useEffect(() => {
    load();
  }, []);
  if (!data) return <Spinner />;

  const run = async (what: typeof busy, fn: () => Promise<void>) => {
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
  const write = () =>
    run("write", async () => {
      const p = await api<Post>("/api/blog/write", { body: { topic } });
      setTopic("");
      await load(p.id);
    });
  const blank = () =>
    run("save", async () => {
      const p = await api<Post>("/api/blog", { body: { title: t("blog.new") } });
      await load(p.id);
    });
  const save = (patch: Partial<Post> = {}) =>
    run("save", async () => {
      if (!sel) return;
      const p = await api<Post>(`/api/blog/${sel.id}`, { method: "PUT", body: { ...sel, ...patch } });
      await load(p.id);
    });
  const remove = async () => {
    if (!sel || !(await confirmDialog(t("blog.deleteConfirm"), { danger: true }))) return;
    await api(`/api/blog/${sel.id}`, { method: "DELETE" });
    setSel(null);
    load();
  };

  return (
    <div className="mx-auto max-w-6xl p-6">
      <PageHeader title={t("blog.title")} subtitle={t("blog.subtitle")} />
      {!data.site.enabled && <p className="mb-4 rounded-lg bg-amber-50 px-4 py-2 text-sm text-amber-900">{t("blog.siteOff")} <Link href="/site" className="font-medium underline">{t("nav.site")}</Link></p>}
      <Card className="mb-6 p-4">
        <Label>{t("blog.topic")}</Label>
        <div className="flex flex-wrap gap-2">
          <Input className="min-w-64 flex-1" value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={t("blog.topicPh")} />
          <Button onClick={write} loading={busy === "write"} disabled={topic.trim().length < 3 || !!busy}>
            <Sparkles className="size-4" /> {busy === "write" ? t("blog.writing") : t("blog.write")}
          </Button>
          <Button variant="secondary" onClick={blank} disabled={!!busy}>
            <Plus className="size-4" /> {t("blog.new")}
          </Button>
        </div>
        <ErrorText error={error} />
      </Card>

      <div className="grid gap-6 lg:grid-cols-5">
        <Card className="p-3 lg:col-span-2">
          {data.posts.length === 0 ? (
            <p className="p-3 text-sm text-slate-500">{t("blog.empty")}</p>
          ) : (
            <ul className="space-y-1">
              {data.posts.map((p) => (
                <li key={p.id}>
                  <button onClick={() => setSel(p)} className={cn("flex w-full items-start gap-3 rounded-lg p-3 text-start hover:bg-slate-50", sel?.id === p.id && "bg-brand-50")}>
                    <FileText className="mt-0.5 size-4 shrink-0 text-brand-600" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{p.title}</span>
                      <span className="text-xs text-slate-500">{day(p.published_at ?? p.created_at)}</span>
                    </span>
                    <Badge color={p.status === "published" ? "green" : "slate"}>{t(p.status === "published" ? "blog.published" : "blog.draft")}</Badge>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        {sel && (
          <Card className="space-y-3 p-5 lg:col-span-3">
            {sel.cover_id && <img src={`/api/studio/media/${sel.cover_id}/file`} alt="" className="aspect-[2/1] w-full rounded-lg object-cover" />}
            <div>
              <Label>{t("blog.titleField")}</Label>
              <Input value={sel.title} maxLength={200} onChange={(e) => setSel({ ...sel, title: e.target.value })} />
            </div>
            <div>
              <Label>{t("blog.excerpt")}</Label>
              <Textarea rows={2} value={sel.excerpt} maxLength={400} onChange={(e) => setSel({ ...sel, excerpt: e.target.value })} />
            </div>
            <div>
              <div className="flex items-center justify-between">
                <Label>{t("blog.body")}</Label>
                <button className="text-xs text-brand-600 underline" onClick={() => setPreview((v) => !v)}>{preview ? "✎" : "👁"}</button>
              </div>
              {preview ? (
                <div className="max-h-[50vh] overflow-y-auto rounded-lg border border-slate-200 p-4"><Markdown text={sel.body} /></div>
              ) : (
                <Textarea rows={16} value={sel.body} onChange={(e) => setSel({ ...sel, body: e.target.value })} dir="auto" />
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => save()} loading={busy === "save"} disabled={!!busy}>{t("blog.save")}</Button>
              {sel.status === "draft" ? (
                <Button variant="secondary" onClick={() => save({ status: "published" })} disabled={!!busy}>{t("blog.publish")}</Button>
              ) : (
                <Button variant="secondary" onClick={() => save({ status: "draft" })} disabled={!!busy}>{t("blog.unpublish")}</Button>
              )}
              {sel.status === "published" && data.site.enabled && (
                <a href={`/p/${data.site.slug}/blog/${sel.slug}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-brand-600 underline">
                  {t("blog.view")} <ExternalLink className="size-3.5" />
                </a>
              )}
              <Button variant="ghost" className="ms-auto text-red-600" onClick={remove} aria-label={t("common.delete")}><Trash2 className="size-4" /></Button>
            </div>
            <CarouselPanel key={sel.id} postId={sel.id} />
          </Card>
        )}
      </div>
    </div>
  );
}
