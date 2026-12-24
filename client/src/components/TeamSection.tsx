import { useEffect, useState } from "react";
import { confirmDialog } from "../lib/dialogs";
import { Users, Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import type { MessageKey } from "@shared/i18n";
import { Badge, Button, Card, ErrorText, Input } from "./ui";

type Grants = { kinds: string[]; grants: { user_id: string; kind: string }[] };

type Team = {
  myRole: "owner" | "member" | null;
  members: { id: string; name: string; email: string; role: string; primary_owner: number }[];
  invites: { id: string; email: string; role: string; expires_at: number }[];
};

export function TeamSection() {
  const { t, date } = useI18n();
  const { me, refresh } = useAuth();
  const [team, setTeam] = useState<Team | null>(null);
  const [email, setEmail] = useState("");
  const [link, setLink] = useState<{ link: string; mailed: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [grants, setGrants] = useState<Grants | null>(null);
  const load = () =>
    api<Team>("/api/team").then((tm) => {
      setTeam(tm);
      // 7D.13: who may approve: the owner sets explicit, revocable permissions for staff.
      if (tm.myRole === "owner") api<Grants>("/api/team/approval-grants").then(setGrants).catch(() => setGrants(null));
    });
  useEffect(() => {
    load();
  }, []);
  const toggleGrant = async (userId: string, kind: string, on: boolean) => {
    setError(null);
    try {
      setGrants(await api<Grants>("/api/team/approval-grants", { method: on ? "POST" : "DELETE", body: { userId, kinds: [kind] } }));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  if (!team) return null;
  const owner = team.myRole === "owner";
  const primary = team.members.find((m) => m.primary_owner)?.id;
  const soleOwner = (id: string) => id === primary || (team.members.filter((m) => m.role === "owner").length === 1 && team.members.find((m) => m.id === id)?.role === "owner");
  // Only the primary owner removes another owner.
  const mayRemove = (m: Team["members"][number]) => m.id === me?.user?.id || (owner && (m.role !== "owner" || me?.user?.id === primary));

  const remove = async (id: string, name: string) => {
    const self = id === me?.user?.id;
    if (!(await confirmDialog(self ? t("team.leaveConfirm") : t("team.removeConfirm", { name }), { danger: true }))) return;
    setError(null);
    try {
      await api(`/api/team/members/${id}`, { method: "DELETE" });
      if (self) await refresh();
      else load();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  return (
    <Card className="space-y-4 p-5">
      <div>
        <h2 className="flex items-center gap-2 font-semibold"><Users className="size-4" /> {t("team.title")}</h2>
        <p className="mt-1 text-sm text-slate-500">{t("team.text")}</p>
      </div>
      <ul className="divide-y divide-slate-100">
        {team.members.map((m) => (
          <li key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-2 text-sm">
            <div className="min-w-0">
              <span className="font-medium">{m.name}</span> {m.id === me?.user?.id && <span className="text-slate-400">{t("team.you")}</span>}
              <div dir="ltr" className="truncate text-start text-xs text-slate-400">{m.email}</div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Badge color={m.role === "owner" ? "brand" : "slate"}>{m.primary_owner ? t("team.primaryOwner") : m.role === "owner" ? t("team.owner") : t("team.member")}</Badge>
              {mayRemove(m) && !soleOwner(m.id) && (
                <button onClick={() => remove(m.id, m.name)} className="text-xs text-slate-400 hover:text-red-600">
                  {m.id === me?.user?.id ? t("team.leave") : t("team.remove")}
                </button>
              )}
            </div>
            {owner && grants && m.role !== "owner" && (
              <div className="basis-full pt-1">
                <div className="mb-1 text-xs font-medium text-slate-500">{t("team.approvals.title")}</div>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
                  {grants.kinds.map((k) => {
                    const on = grants.grants.some((g) => g.user_id === m.id && g.kind === k);
                    return (
                      <label key={k} className="flex items-center gap-1">
                        <input type="checkbox" checked={on} onChange={(e) => toggleGrant(m.id, k, e.target.checked)} />
                        {t(`team.approvals.kind.${k}` as MessageKey)}
                      </label>
                    );
                  })}
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
      {owner && grants && team.members.some((m) => m.role !== "owner") && <p className="text-xs text-slate-500">{t("team.approvals.hint")}</p>}
      <ErrorText error={error} />
      {owner && (
        <>
          <form
            className="flex gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              setError(null);
              try {
                setLink(await api("/api/team/invites", { body: { email } }));
                setEmail("");
                load();
              } catch (err) {
                setError((err as Error).message);
              }
            }}
          >
            <Input type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("team.inviteEmailPlaceholder")} />
            <Button type="submit">{t("team.invite")}</Button>
          </form>
          {link && (
            <div className="rounded-lg bg-brand-50 p-3 text-sm">
              {t("team.inviteLink")}
              <code dir="ltr" className="mt-1 block break-all rounded bg-white p-2 text-xs">{link.link}</code>
              {link.mailed && <div className="mt-1 text-emerald-700">{t("team.inviteMailed")}</div>}
            </div>
          )}
          {team.invites.length > 0 && (
            <div>
              <h3 className="mb-1 text-sm font-medium text-slate-600">{t("team.pending")}</h3>
              <ul className="space-y-1 text-sm">
                {team.invites.map((i) => (
                  <li key={i.id} className="flex items-center justify-between">
                    <span dir={i.email ? "ltr" : undefined}>{i.email || t("team.anyone")}</span>
                    <span className="flex items-center gap-2 text-xs text-slate-400">
                      {date(i.expires_at)}
                      <button onClick={async () => { await api(`/api/team/invites/${i.id}`, { method: "DELETE" }); load(); }} className="hover:text-red-600" aria-label={t("team.cancelInvite")}>
                        <Trash2 className="size-4" />
                      </button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </Card>
  );
}
