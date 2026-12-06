import { useEffect, useState } from "react";
import { api, fmtDate } from "../lib/api";
import { useAuth } from "../lib/auth";
import { Card, PageHeader, Select } from "../components/ui";

type W = { id: string; name: string; plan: string; created_at: number; emails: string; apps: number; agents: number; tokens: number };

export default function Admin() {
  const { me } = useAuth();
  const [list, setList] = useState<W[]>([]);
  const load = () => api<W[]>("/api/admin/workspaces").then(setList);
  useEffect(() => {
    if (me?.user?.isAdmin) load();
  }, [me]);
  if (!me?.user?.isAdmin) return <p className="p-6">אין הרשאה</p>;
  return (
    <div className="mx-auto max-w-6xl p-6">
      <PageHeader title="ניהול פלטפורמה" subtitle={`${list.length} לקוחות`} />
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-500">
            <tr>{["עסק", "משתמשים", "אפליקציות", "סוכנים", "טוקנים", "מסלול", "נוצר"].map((h) => <th key={h} className="px-4 py-2.5 text-start font-medium">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {list.map((w) => (
              <tr key={w.id}>
                <td className="px-4 py-2.5 font-medium">{w.name}</td>
                <td className="px-4 py-2.5" dir="ltr">{w.emails}</td>
                <td className="px-4 py-2.5">{w.apps}</td>
                <td className="px-4 py-2.5">{w.agents}</td>
                <td className="px-4 py-2.5 tabular-nums">{w.tokens.toLocaleString("he-IL")}</td>
                <td className="px-4 py-2.5">
                  <Select className="w-28 py-1" value={w.plan} onChange={async (e) => { await api(`/api/admin/workspaces/${w.id}`, { method: "PATCH", body: { plan: e.target.value } }); load(); }}>
                    {["free", "pro", "business"].map((p) => <option key={p}>{p}</option>)}
                  </Select>
                </td>
                <td className="px-4 py-2.5 text-slate-400">{fmtDate(w.created_at)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
