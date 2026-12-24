import { useEffect, useState } from "react";
import { Brain, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Card, Input } from "./ui";

type Memory = { id: number; text: string };

/** The owner's standing preferences the whole team follows; the CEO also saves them from conversation. */
export function MemoriesCard() {
  const { t } = useI18n();
  const [items, setItems] = useState<Memory[]>([]);
  const [text, setText] = useState("");
  useEffect(() => {
    api<Memory[]>("/api/memories").then(setItems);
  }, []);
  return (
    <Card className="space-y-3 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Brain className="size-4 text-brand-600" /> {t("memory.title")}</h2>
      <p className="text-sm text-slate-600">{t("memory.text")}</p>
      {items.length === 0 ? (
        <p className="text-sm text-slate-500">{t("memory.empty")}</p>
      ) : (
        <ul className="divide-y divide-slate-100 rounded-lg border border-slate-100">
          {items.map((m) => (
            <li key={m.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="flex-1">{m.text}</span>
              <Button variant="ghost" className="px-2 text-red-600" aria-label={t("common.delete")} onClick={async () => setItems(await api<Memory[]>(`/api/memories/${m.id}`, { method: "DELETE" }))}>
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (text.trim().length < 3) return;
          setItems(await api<Memory[]>("/api/memories", { body: { text } }));
          setText("");
        }}
      >
        <Input value={text} onChange={(e) => setText(e.target.value)} placeholder={t("memory.placeholder")} maxLength={300} />
        <Button type="submit" disabled={text.trim().length < 3}>{t("memory.add")}</Button>
      </form>
    </Card>
  );
}
