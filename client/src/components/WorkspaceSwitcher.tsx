import { useEffect, useState } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";

/** Shows the current business; a picker appears when the user belongs to more than one. */
export function WorkspaceSwitcher() {
  const { me, refresh } = useAuth();
  const { t } = useI18n();
  const [list, setList] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    api<{ id: string; name: string }[]>("/api/workspaces").then(setList).catch(() => setList([]));
  }, [me?.workspace?.id]);
  if (list.length < 2) return <div className="mt-1 truncate text-sm text-slate-500">{me?.workspace?.name}</div>;
  return (
    <select
      aria-label={t("shell.switchWorkspace")}
      title={t("shell.switchWorkspace")}
      className="mt-1 w-full truncate rounded-md border border-slate-200 bg-white px-2 py-1 text-sm text-slate-600"
      value={me?.workspace?.id}
      onChange={async (e) => {
        await api("/api/workspaces/switch", { body: { id: e.target.value } });
        await refresh();
        window.location.assign("/dashboard");
      }}
    >
      {list.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
    </select>
  );
}
