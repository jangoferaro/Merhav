import { useEffect, useState } from "react";
import { confirmDialog } from "../lib/dialogs";
import { Megaphone } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useWork } from "../lib/work";
import { Meanwhile } from "./AtWork";
import { Badge, Button, Card, ErrorText, Input, Label, Textarea } from "./ui";

type Item = { id: string; body: string; status: string; reason: string; total: number; sent: number; created_at: number };
type Data =
  | { active: false }
  | { active: true; ready: boolean; left: number; contacts: { phone: string; name: string; source: string }[]; optedOut: number; broadcasts: Item[] };

/** WhatsApp broadcasts: the system drafts, the owner edits and sends; only to people who agreed. */
export function BroadcastCard() {
  const { t, date } = useI18n();
  const [d, setD] = useState<Data | null>(null);
  const [occasion, setOccasion] = useState("");
  const [text, setText] = useState("");
  const [preview, setPreview] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [list, setList] = useState("");
  const [consent, setConsent] = useState(false);
  const [msg, setMsg] = useState("");
  const idea = useWork<{ text: string }>("/api/broadcasts/suggest", (r) => setText(r.text), { late: true });
  const load = () => api<Data>("/api/broadcasts").then(setD).catch(() => setD({ active: false }));
  useEffect(() => {
    load();
  }, []);
  useEffect(() => {
    if (!text.trim()) return setPreview("");
    const id = setTimeout(() => api<{ body: string }>("/api/broadcasts/preview", { method: "POST", body: { text }, quiet: true }).then((r) => setPreview(r.body)).catch(() => null), 400);
    return () => clearTimeout(id);
  }, [text]);
  if (!d) return null;
  if (!d.active)
    return (
      <Card className="p-5 text-sm text-slate-600">
        <h2 className="mb-1 flex items-center gap-2 font-semibold text-slate-900"><Megaphone className="size-4 text-brand-600" /> {t("broadcast.title")}</h2>
        {t("broadcast.locked")} <a href="/plan" className="text-brand-600 underline">{t("plan.title")}</a>
      </Card>
    );
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };
  const n = Math.min(d.contacts.length, d.left);
  const open = d.broadcasts.some((b) => b.status === "pending" || b.status === "sending");
  const status = (b: Item) => {
    const k = `broadcast.status.${b.status}` as Parameters<typeof t>[0];
    return t(k, { sent: b.sent, total: b.total, reason: b.reason || "—" });
  };
  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="flex items-center gap-2 font-semibold"><Megaphone className="size-4 text-brand-600" /> {t("broadcast.title")}</h2>
        <p className="mt-1 text-sm text-slate-500">{t("broadcast.hint")}</p>
        <div className="mt-2 flex flex-wrap gap-2 text-xs">
          <Badge color="brand">{t("broadcast.audience", { n: d.contacts.length })}</Badge>
          <Badge>{t("broadcast.left", { n: d.left })}</Badge>
          {d.optedOut > 0 && <Badge>{t("broadcast.optedOutCount", { n: d.optedOut })}</Badge>}
        </div>
        {!d.ready && <p className="mt-2 text-sm text-amber-700">{t("broadcast.notReady")}</p>}
      </div>

      {!open && d.contacts.length > 0 && (
        <div className="space-y-3">
          <div>
            <Label>{t("broadcast.occasion")}</Label>
            <div className="flex gap-2">
              <Input value={occasion} onChange={(e) => setOccasion(e.target.value)} placeholder={t("broadcast.occasionPh")} />
              <Button variant="secondary" loading={idea.busy} onClick={() => idea.start({ occasion })}>
                {t("broadcast.suggest")}
              </Button>
            </div>
            <ErrorText error={idea.error} />
            <Meanwhile on={idea.busy} className="mt-2" />
          </div>
          {text !== "" && (
            <>
              <div>
                <Label>{t("broadcast.text")}</Label>
                <Textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} maxLength={900} />
              </div>
              {preview && (
                <div>
                  <Label>{t("broadcast.preview")}</Label>
                  <p className="whitespace-pre-line rounded-xl bg-emerald-50 p-3 text-sm text-slate-800">{preview}</p>
                </div>
              )}
              <Button
                loading={busy === "send"}
                disabled={!n || !d.ready}
                onClick={async () =>
                  (await confirmDialog(t("broadcast.confirm", { n }))) &&
                  run("send", async () => {
                    await api("/api/broadcasts", { method: "POST", body: { text } });
                    setText("");
                    setOccasion("");
                    await load();
                  })
                }
              >
                {t("broadcast.send", { n })}
              </Button>
            </>
          )}
        </div>
      )}

      {d.broadcasts.length > 0 && (
        <ul className="divide-y text-sm">
          {d.broadcasts.map((b) => (
            <li key={b.id} className="flex items-start justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="line-clamp-2 whitespace-pre-line text-slate-700">{b.body}</p>
                <p className="mt-0.5 text-xs text-slate-500">{date(b.created_at)} · {status(b)}</p>
              </div>
              {(b.status === "pending" || b.status === "sending") && (
                <Button variant="ghost" onClick={() => run("cancel", async () => (await api(`/api/broadcasts/${b.id}`, { method: "DELETE" }), await load()))}>
                  {t("broadcast.cancel")}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      <div className="border-t pt-3">
        <p className="text-xs text-slate-500">{t("broadcast.fromForms")}</p>
        {!adding ? (
          <button type="button" className="mt-2 text-sm text-brand-600 underline" onClick={() => setAdding(true)}>{t("broadcast.add")}</button>
        ) : (
          <div className="mt-2 space-y-2">
            <Label hint={t("broadcast.addHint")}>{t("broadcast.add")}</Label>
            <Textarea rows={4} value={list} onChange={(e) => setList(e.target.value)} dir="auto" />
            <label className="flex items-start gap-2 text-sm">
              <input type="checkbox" className="mt-1 size-4 accent-brand-600" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
              {t("broadcast.addConsent")}
            </label>
            <Button
              variant="secondary"
              disabled={!consent || !list.trim()}
              loading={busy === "add"}
              onClick={() =>
                run("add", async () => {
                  const contacts = list
                    .split("\n")
                    .map((l) => l.trim())
                    .filter(Boolean)
                    .map((l) => {
                      const m = l.match(/(\+?[\d\s\-().]{8,})\s*$/);
                      return { phone: m ? m[1].trim() : l, name: m ? l.slice(0, m.index).replace(/[,;:\t]+$/, "").trim() : "" };
                    });
                  const r = await api<{ added: number; bad: string[] }>("/api/broadcasts/contacts", { method: "POST", body: { contacts, consent: true } });
                  setMsg([t("broadcast.added", { n: r.added }), r.bad.length ? t("broadcast.bad", { list: r.bad.join(", ") }) : ""].filter(Boolean).join(" · "));
                  setList("");
                  setConsent(false);
                  setAdding(false);
                  await load();
                })
              }
            >
              {t("broadcast.addDo")}
            </Button>
          </div>
        )}
        {msg && <p className="mt-2 text-sm text-emerald-700">{msg}</p>}
      </div>
      <ErrorText error={error} />
    </Card>
  );
}
