import { useEffect, useMemo, useRef, useState } from "react";
import { confirmDialog } from "../lib/dialogs";
import { Link, useLocation } from "wouter";
import { ArrowRight, Download, ExternalLink, History, Plus, Search, Sparkles, Table2, Trash2, Upload, Columns3, Code2 } from "lucide-react";
import type { AppSpec, Entity } from "@shared/appSpec";
import { api, download, fmtDate, parseCsv, toCsv } from "../lib/api";
import { publicBase, useAuth } from "../lib/auth";
import { useWork, type Work } from "../lib/work";
import { Meanwhile } from "../components/AtWork";
import { RecordForm, formatValue } from "../components/RecordForm";
import { AppDashboard } from "../components/AppDashboard";
import { Badge, Button, Card, ErrorText, Input, Modal, Spinner, Textarea, cn } from "../components/ui";
import { useI18n } from "../lib/i18n";

type App = { id: string; slug: string; name: string; published: boolean; spec: AppSpec };
type Rec = { id: string; data: Record<string, unknown>; created_by: string; created_at: number };

const DASHBOARD = "__dashboard";

export default function AppView({ id }: { id: string }) {
  const { me } = useAuth();
  const { t } = useI18n();
  const [app, setApp] = useState<App | null>(null);
  const [entityKey, setEntityKey] = useState<string>("");
  const [records, setRecords] = useState<Rec[]>([]);
  const [search, setSearch] = useState("");
  const [view, setView] = useState<"table" | "board">("table");
  const [editing, setEditing] = useState<Rec | "new" | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [specOpen, setSpecOpen] = useState(false);
  const [importMsg, setImportMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [, nav] = useLocation();
  /** Each correction begins with an empty box. */
  const [turn, setTurn] = useState(0);
  const revise = useWork<App>(`/api/apps/${id}/revise`, (a) => (setApp(a), setAiOpen(false), setTurn((n) => n + 1)));

  useEffect(() => {
    api<App>(`/api/apps/${id}`).then((a) => {
      setApp(a);
      setEntityKey((k) => (k === DASHBOARD || a.spec.entities.some((e) => e.key === k) ? k : a.spec.entities[0]?.key ?? ""));
    });
  }, [id]);

  const entity: Entity | undefined = app?.spec.entities.find((e) => e.key === entityKey);
  const loadRecords = () => entity && api<Rec[]>(`/api/apps/${id}/records?entity=${entity.key}`).then(setRecords);
  useEffect(() => {
    loadRecords();
    setView(entity?.boardField ? "board" : "table");
  }, [entityKey, app?.spec]);

  const filtered = useMemo(() => {
    const s = search.trim().toLowerCase();
    return s ? records.filter((r) => JSON.stringify(r.data).toLowerCase().includes(s)) : records;
  }, [records, search]);

  if (!app) return <Spinner />;
  const color = app.spec.color;
  const columns = entity?.fields.filter((f) => f.showInList) ?? [];
  const boardField = entity?.fields.find((f) => f.key === entity.boardField);
  const publicUrl = `${publicBase(me)}/a/${app.slug}`;
  const hasPublicForm = app.spec.entities.some((e) => e.publicForm);

  const exportCsv = () => {
    if (!entity) return;
    download(`${entity.name}.csv`, toCsv([entity.fields.map((f) => f.label), ...records.map((r) => entity.fields.map((f) => r.data[f.key] as string))]));
  };
  const importCsv = async (file?: File) => {
    if (!file || !entity) return;
    const rows = parseCsv(await file.text());
    const header = rows[0]?.map((h) => h.trim().replace(/^﻿/, "")) ?? [];
    const keyOf = (h: string) => entity.fields.find((f) => f.label === h || f.key === h)?.key;
    const objs = rows.slice(1).map((r) => Object.fromEntries(header.flatMap((h, i) => (keyOf(h) ? [[keyOf(h)!, r[i]]] : []))));
    const res = await api<{ created: number; failed: number; errors: { row: number; errors: string[] }[] }>(`/api/apps/${id}/import`, { body: { entity: entity.key, rows: objs } });
    setImportMsg(t("app.imported", { created: res.created }) + (res.failed ? t("app.importFailed", { failed: res.failed, row: res.errors[0]?.row ?? "", errors: res.errors[0]?.errors.join(", ") ?? "" }) : ""));
    loadRecords();
    if (fileRef.current) fileRef.current.value = "";
  };

  return (
    <div className="flex h-full flex-col">
      <div className="border-b border-slate-200 bg-white px-6 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link href="/apps" className="text-slate-400 hover:text-slate-700"><ArrowRight className="size-5 ltr:rotate-180" /></Link>
            <span className="size-3 rounded-full" style={{ background: color }} />
            <h1 className="text-xl font-bold">{app.name}</h1>
            {app.published ? <Badge color="green">{t("common.published")}</Badge> : <Badge>{t("common.draft")}</Badge>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" loading={revise.busy} onClick={() => setAiOpen(true)}><Sparkles className="size-4" /> {t("app.reviseAi")}</Button>
            <Button variant="ghost" onClick={() => setVersionsOpen(true)} title={t("app.versions")}><History className="size-4" /></Button>
            <Button variant="ghost" onClick={() => setSpecOpen(true)} title={t("app.spec")}><Code2 className="size-4" /></Button>
            {hasPublicForm && (
              <Button
                variant={app.published ? "secondary" : "primary"}
                onClick={async () => setApp({ ...app, ...(await api<App>(`/api/apps/${id}`, { method: "PATCH", body: { published: !app.published } })) })}
              >
                {app.published ? t("app.unpublish") : t("app.publish")}
              </Button>
            )}
            <Button
              variant="danger"
              onClick={async () => {
                if (!(await confirmDialog(t("app.confirmDelete"), { danger: true }))) return;
                await api(`/api/apps/${id}`, { method: "DELETE" });
                nav("/apps");
              }}
            >
              <Trash2 className="size-4" />
            </Button>
          </div>
        </div>
        {/* Asked for before, and not told in its window. */}
        {!aiOpen && <ErrorText error={revise.error} />}
        <Meanwhile on={revise.busy && !aiOpen} className="mt-2" />
        {app.published && (
          <div className="mt-2 text-sm text-slate-500">
            {t("app.publicLink")} <a href={publicUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-brand-600" dir="ltr">{publicUrl} <ExternalLink className="size-3" /></a>
          </div>
        )}
        <nav className="mt-3 flex gap-1 overflow-x-auto">
          <button
            onClick={() => setEntityKey(DASHBOARD)}
            className={cn("whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium", entityKey === DASHBOARD ? "text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800")}
            style={entityKey === DASHBOARD ? { borderColor: color } : undefined}
          >
            {t("appDash.tab")}
          </button>
          {app.spec.entities.map((e) => (
            <button
              key={e.key}
              onClick={() => setEntityKey(e.key)}
              className={cn("whitespace-nowrap border-b-2 px-4 py-2 text-sm font-medium", e.key === entityKey ? "text-slate-900" : "border-transparent text-slate-500 hover:text-slate-800")}
              style={e.key === entityKey ? { borderColor: color } : undefined}
            >
              {e.name}
            </button>
          ))}
        </nav>
      </div>

      {entityKey === DASHBOARD && <div className="min-h-0 flex-1 overflow-auto"><AppDashboard appId={app.id} color={color} /></div>}

      {entity && (
        <div className="min-h-0 flex-1 overflow-auto p-6">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <div className="relative w-64">
              <Search className="absolute start-3 top-2.5 size-4 text-slate-400" />
              <Input className="ps-9" placeholder={t("common.search")} value={search} onChange={(e) => setSearch(e.target.value)} />
            </div>
            {boardField && (
              <div className="flex rounded-lg border border-slate-200 bg-white p-0.5">
                <button onClick={() => setView("board")} className={cn("rounded-md p-1.5", view === "board" && "bg-slate-100")} title={t("app.board")}><Columns3 className="size-4" /></button>
                <button onClick={() => setView("table")} className={cn("rounded-md p-1.5", view === "table" && "bg-slate-100")} title={t("app.table")}><Table2 className="size-4" /></button>
              </div>
            )}
            <div className="flex-1" />
            <Button variant="ghost" onClick={() => fileRef.current?.click()}><Upload className="size-4" /> {t("app.importCsv")}</Button>
            <input ref={fileRef} type="file" accept=".csv" hidden onChange={(e) => importCsv(e.target.files?.[0])} />
            <Button variant="ghost" onClick={exportCsv}><Download className="size-4" /> {t("app.export")}</Button>
            <Button onClick={() => setEditing("new")} style={{ background: color }}><Plus className="size-4" /> {t("app.newRecord", { singular: entity.singular })}</Button>
          </div>
          {importMsg && <p className="mb-3 rounded-lg bg-brand-50 px-3 py-2 text-sm text-brand-700">{importMsg}</p>}

          {view === "board" && boardField ? (
            <div className="flex gap-4 overflow-x-auto pb-4">
              {[...boardField.options, ""].map((opt) => {
                const items = filtered.filter((r) => (r.data[boardField.key] ?? "") === opt);
                if (opt === "" && items.length === 0) return null;
                return (
                  <div
                    key={opt || "none"}
                    className="w-72 shrink-0 rounded-xl bg-slate-100 p-3"
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={async (e) => {
                      const rid = e.dataTransfer.getData("text/plain");
                      setRecords((rs) => rs.map((r) => (r.id === rid ? { ...r, data: { ...r.data, [boardField.key]: opt || null } } : r)));
                      await api(`/api/records/${rid}`, { method: "PATCH", body: { [boardField.key]: opt || null } });
                    }}
                  >
                    <div className="mb-2 flex justify-between px-1 text-sm font-semibold text-slate-600">
                      <span>{opt || t("app.noValue")}</span>
                      <span className="text-slate-400">{items.length}</span>
                    </div>
                    <div className="space-y-2">
                      {items.map((r) => (
                        <div key={r.id} draggable onDragStart={(e) => e.dataTransfer.setData("text/plain", r.id)} onClick={() => setEditing(r)} className="cursor-pointer rounded-lg border border-slate-200 bg-white p-3 text-sm shadow-sm hover:border-slate-300">
                          {columns.filter((f) => f.key !== boardField.key).slice(0, 4).map((f, i) => {
                            const v = formatValue(f, r.data[f.key]);
                            return v ? <div key={f.key} className={i === 0 ? "font-semibold" : "text-slate-500"}>{v}</div> : null;
                          })}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <Card className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-slate-500">
                  <tr>
                    {columns.map((f) => <th key={f.key} className="px-4 py-2.5 text-start font-medium">{f.label}</th>)}
                    <th className="px-4 py-2.5 text-start font-medium">{t("app.created")}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filtered.map((r) => (
                    <tr key={r.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setEditing(r)}>
                      {columns.map((f) => (
                        <td key={f.key} className="max-w-xs truncate px-4 py-2.5">
                          {f.type === "select" && r.data[f.key] ? <Badge>{String(r.data[f.key])}</Badge> : formatValue(f, r.data[f.key])}
                        </td>
                      ))}
                      <td className="whitespace-nowrap px-4 py-2.5 text-slate-400">
                        {fmtDate(r.created_at)}
                        {r.created_by !== "user" && <span className="ms-1 text-xs">({r.created_by === "public_form" ? t("app.fromForm") : r.created_by})</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filtered.length === 0 && <p className="p-8 text-center text-slate-400">{t("app.noRecords")}</p>}
            </Card>
          )}
        </div>
      )}

      {entity && editing && (
        <Modal open onClose={() => setEditing(null)} title={editing === "new" ? t("app.newRecord", { singular: entity.singular }) : t("app.editRecord", { singular: entity.singular })}>
          <RecordForm
            entity={entity}
            accent={color}
            initial={editing === "new" ? {} : editing.data}
            onSubmit={async (data) => {
              if (editing === "new") await api(`/api/apps/${id}/records`, { body: { entity: entity.key, data } });
              else await api(`/api/records/${editing.id}`, { method: "PATCH", body: data });
              setEditing(null);
              loadRecords();
            }}
          />
          {editing !== "new" && (
            <button
              className="mt-4 text-sm text-red-600 hover:underline"
              onClick={async () => {
                if (!(await confirmDialog(t("common.confirmDelete"), { danger: true }))) return;
                await api(`/api/records/${editing.id}`, { method: "DELETE" });
                setEditing(null);
                loadRecords();
              }}
            >
              {t("app.deleteRecord")}
            </button>
          )}
        </Modal>
      )}

      <ReviseModal key={turn} open={aiOpen} onClose={() => setAiOpen(false)} work={revise} />
      <VersionsModal open={versionsOpen} onClose={() => setVersionsOpen(false)} appId={id} onRestore={setApp} />
      <SpecModal open={specOpen} onClose={() => setSpecOpen(false)} app={app} onSaved={setApp} />
    </div>
  );
}

function ReviseModal({ open, onClose, work }: { open: boolean; onClose: () => void; work: Work }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  return (
    <Modal open={open} onClose={onClose} title={t("app.revise.title")}>
      <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder={t("app.revise.placeholder")} />
      <ErrorText error={work.error} />
      <Button className="mt-3" loading={work.busy} disabled={text.trim().length < 2} onClick={() => work.start({ instruction: text })}>
        {t("app.revise.submit")}
      </Button>
      <Meanwhile on={work.busy} className="mt-2" />
      <p className="mt-2 text-xs text-slate-400">{t("app.revise.note")}</p>
    </Modal>
  );
}

function VersionsModal({ open, onClose, appId, onRestore }: { open: boolean; onClose: () => void; appId: string; onRestore: (a: App) => void }) {
  const { t } = useI18n();
  const [versions, setVersions] = useState<{ id: number; prompt: string; created_at: number }[]>([]);
  useEffect(() => {
    if (open) api(`/api/apps/${appId}/versions`).then(setVersions);
  }, [open, appId]);
  return (
    <Modal open={open} onClose={onClose} title={t("app.versions.title")}>
      <ul className="divide-y divide-slate-100">
        {versions.map((v, i) => (
          <li key={v.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <div className="min-w-0">
              <div className="truncate">{v.prompt || "—"}</div>
              <div className="text-xs text-slate-400">{fmtDate(v.created_at)}</div>
            </div>
            {i > 0 && (
              <Button variant="secondary" onClick={async () => { onRestore(await api(`/api/apps/${appId}/versions/${v.id}/restore`, { body: {} })); onClose(); }}>
                {t("app.versions.restore")}
              </Button>
            )}
          </li>
        ))}
      </ul>
    </Modal>
  );
}

function SpecModal({ open, onClose, app, onSaved }: { open: boolean; onClose: () => void; app: App; onSaved: (a: App) => void }) {
  const { t } = useI18n();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (open) setText(JSON.stringify(app.spec, null, 2));
  }, [open]);
  return (
    <Modal open={open} onClose={onClose} title={t("app.spec.title")} wide>
      <p className="mb-2 text-sm text-slate-500">{t("app.spec.text")}</p>
      <Textarea dir="ltr" rows={20} className="font-mono text-xs" value={text} onChange={(e) => setText(e.target.value)} />
      <ErrorText error={error} />
      <div className="mt-3 flex gap-2">
        <Button
          onClick={async () => {
            try {
              onSaved(await api(`/api/apps/${app.id}/spec`, { method: "PUT", body: JSON.parse(text) }));
              onClose();
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          {t("common.save")}
        </Button>
        <Button variant="secondary" onClick={() => download(`${app.slug}.json`, text, "application/json")}>{t("app.spec.download")}</Button>
      </div>
    </Modal>
  );
}
