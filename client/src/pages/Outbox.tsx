import { useEffect, useState } from "react";
import { Mail, MessageCircle, Send } from "lucide-react";
import { api, fmtDate } from "../lib/api";
import { Badge, Button, Card, Empty, ErrorText, PageHeader, Textarea } from "../components/ui";
import { useI18n } from "../lib/i18n";

type Item = { id: number; channel: string; recipient: string; subject: string; body: string; status: string; error?: string; created_at: number };
type Channels = { whatsapp: boolean; email: boolean };

export default function Outbox() {
  const { t } = useI18n();
  const [items, setItems] = useState<Item[]>([]);
  const [filter, setFilter] = useState<"pending" | "all">("pending");
  const [channels, setChannels] = useState<Channels>({ whatsapp: false, email: false });
  // 7D.13: approving is the owner's (or a staff member's with the owner's permission).
  const [mayApprove, setMayApprove] = useState(true);
  const load = () => api<Item[]>("/api/outbox").then(setItems);
  useEffect(() => {
    load();
    api<Channels>("/api/channels").then(setChannels).catch(() => {});
    api<{ kinds: string[] }>("/api/team/my-approvals").then((r) => setMayApprove(r.kinds.includes("messages"))).catch(() => {});
  }, []);
  const shown = filter === "pending" ? items.filter((i) => i.status === "pending" || i.status === "failed") : items;
  const setStatus = async (i: Item, status: string, body?: string) => {
    await api(`/api/outbox/${i.id}`, { method: "PATCH", body: { status, body } });
    load();
  };
  const openSend = (i: Item, body: string) => {
    if (i.channel === "whatsapp") window.open(`https://wa.me/${i.recipient.replace(/\D/g, "")}?text=${encodeURIComponent(body)}`, "_blank");
    else window.open(`mailto:${i.recipient}?subject=${encodeURIComponent(i.subject)}&body=${encodeURIComponent(body)}`);
  };
  return (
    <div className="mx-auto max-w-4xl p-6">
      <PageHeader
        title={t("outbox.title")}
        subtitle={t("outbox.subtitle")}
        actions={
          <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-sm">
            <button onClick={() => setFilter("pending")} className={`rounded-md px-3 py-1 ${filter === "pending" ? "bg-slate-100" : ""}`}>{t("outbox.pending")}</button>
            <button onClick={() => setFilter("all")} className={`rounded-md px-3 py-1 ${filter === "all" ? "bg-slate-100" : ""}`}>{t("outbox.all")}</button>
          </div>
        }
      />
      {!mayApprove && <p className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">{t("outbox.notAllowed")}</p>}
      {shown.length === 0 ? (
        <Empty icon={<Send className="size-7" />} title={t("outbox.emptyTitle")} text={t("outbox.emptyText")} />
      ) : (
        <div className="space-y-4">
          {shown.map((i) => (
            <OutboxItem key={i.id} item={i} mayApprove={mayApprove} connected={i.channel === "whatsapp" ? channels.whatsapp : channels.email} onStatus={setStatus} onOpen={openSend} onSent={load} />
          ))}
        </div>
      )}
    </div>
  );
}

function OutboxItem({
  item,
  mayApprove,
  connected,
  onStatus,
  onOpen,
  onSent,
}: {
  item: Item;
  mayApprove: boolean;
  connected: boolean;
  onStatus: (i: Item, s: string, b?: string) => void;
  onOpen: (i: Item, b: string) => void;
  onSent: () => void;
}) {
  const { t } = useI18n();
  const [body, setBody] = useState(item.body);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(item.status === "failed" ? item.error || null : null);
  const open = item.status === "pending" || item.status === "failed";
  const statusLabel =
    item.status === "pending" ? t("outbox.status.pending") : item.status === "sent" ? t("outbox.status.sent") : item.status === "failed" ? t("outbox.status.failed") : t("outbox.status.discarded");
  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/api/outbox/${item.id}/send`, { body: { body } });
      onSent();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="p-4">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-sm">
        {item.channel === "whatsapp" ? <MessageCircle className="size-4 text-emerald-600" /> : <Mail className="size-4 text-brand-600" />}
        <span dir="ltr" className="font-medium">{item.recipient}</span>
        {item.subject && <span className="text-slate-500">· {item.subject}</span>}
        <span className="flex-1" />
        <Badge color={item.status === "pending" ? "amber" : item.status === "sent" ? "green" : item.status === "failed" ? "red" : "slate"}>{statusLabel}</Badge>
        <span className="text-xs text-slate-400">{fmtDate(item.created_at)}</span>
      </div>
      <Textarea rows={Math.min(10, body.split("\n").length + 1)} value={body} onChange={(e) => setBody(e.target.value)} disabled={!open} />
      <ErrorText error={error} />
      {open && mayApprove && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {connected ? (
            <Button loading={busy} onClick={send}>
              {item.status === "failed" ? t("outbox.retry") : item.channel === "whatsapp" ? t("outbox.sendWhatsapp") : t("outbox.sendEmail")}
            </Button>
          ) : (
            <Button title={t("outbox.notConnected")} onClick={() => { onOpen(item, body); onStatus(item, "sent", body); }}>
              {item.channel === "whatsapp" ? t("outbox.openWhatsapp") : t("outbox.openEmail")}
            </Button>
          )}
          <Button variant="secondary" onClick={() => onStatus(item, "sent", body)}>{t("outbox.markSent")}</Button>
          <Button variant="ghost" onClick={() => onStatus(item, "discarded")}>{t("common.cancel")}</Button>
        </div>
      )}
    </Card>
  );
}
