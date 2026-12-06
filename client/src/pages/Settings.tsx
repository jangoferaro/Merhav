import { useEffect, useState } from "react";
import { Key, Trash2 } from "lucide-react";
import { api, fmtDate } from "../lib/api";
import { publicBase, useAuth } from "../lib/auth";
import { Button, Card, ErrorText, Input, Label, PageHeader, Textarea } from "../components/ui";

type ApiKey = { id: string; name: string; prefix: string; created_at: number };

export default function Settings() {
  const { me, refresh } = useAuth();
  const [name, setName] = useState(me?.workspace?.name ?? "");
  const [desc, setDesc] = useState(me?.workspace?.business_description ?? "");
  const [saved, setSaved] = useState(false);
  const [keys, setKeys] = useState<ApiKey[]>([]);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [keyName, setKeyName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const loadKeys = () => api<ApiKey[]>("/api/keys").then(setKeys);
  useEffect(() => {
    loadKeys();
  }, []);
  const base = publicBase(me);

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-6">
      <PageHeader title="הגדרות" />
      <Card className="space-y-4 p-5">
        <h2 className="font-semibold">על העסק</h2>
        <div><Label>שם העסק</Label><Input value={name} onChange={(e) => setName(e.target.value)} /></div>
        <div>
          <Label hint="כל ה-AI בפלטפורמה משתמש בזה">תיאור העסק</Label>
          <Textarea rows={6} value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="מה העסק עושה, מי הלקוחות, שעות פעילות, אזור שירות, סגנון דיבור..." />
        </div>
        <ErrorText error={error} />
        <div className="flex items-center gap-3">
          <Button
            onClick={async () => {
              try {
                await api("/api/workspace", { method: "PATCH", body: { name, business_description: desc } });
                await refresh();
                setSaved(true);
                setTimeout(() => setSaved(false), 2000);
              } catch (e) {
                setError((e as Error).message);
              }
            }}
          >
            שמירה
          </Button>
          {saved && <span className="text-sm text-emerald-600">נשמר</span>}
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <h2 className="flex items-center gap-2 font-semibold"><Key className="size-4" /> מפתחות API</h2>
        <p className="text-sm text-slate-500">
          לחיבור מערכות אחרות. שלחו <code dir="ltr">Authorization: Bearer &lt;key&gt;</code> לכל נתיב תחת <code dir="ltr">{base}/api</code>, למשל{" "}
          <code dir="ltr">GET /api/apps</code>, <code dir="ltr">POST /api/apps/:id/records</code>, <code dir="ltr">POST /api/agents/:id/chat</code>.
        </p>
        {newKey && (
          <div className="rounded-lg bg-amber-50 p-3 text-sm">
            המפתח החדש (מוצג פעם אחת בלבד):
            <code dir="ltr" className="mt-1 block break-all rounded bg-white p-2">{newKey}</code>
          </div>
        )}
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await api<{ key: string }>("/api/keys", { body: { name: keyName } });
            setNewKey(r.key);
            setKeyName("");
            loadKeys();
          }}
        >
          <Input value={keyName} onChange={(e) => setKeyName(e.target.value)} placeholder="שם המפתח, למשל Zapier" required />
          <Button type="submit">יצירה</Button>
        </form>
        <ul className="divide-y divide-slate-100">
          {keys.map((k) => (
            <li key={k.id} className="flex items-center justify-between py-2 text-sm">
              <span>{k.name} <code dir="ltr" className="text-slate-400">{k.prefix}…</code></span>
              <span className="flex items-center gap-2 text-slate-400">
                {fmtDate(k.created_at)}
                <button onClick={async () => { if (confirm("לבטל את המפתח?")) { await api(`/api/keys/${k.id}`, { method: "DELETE" }); loadKeys(); } }} className="hover:text-red-600"><Trash2 className="size-4" /></button>
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
