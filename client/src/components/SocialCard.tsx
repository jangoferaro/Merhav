import { useEffect, useState } from "react";
import { Instagram } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, Select } from "./ui";

type Meta = { available: boolean; connected: boolean; pageId: string; pageName: string; igUsername: string; pages: { id: string; name: string; igUsername: string }[]; error: string };

/** Connect the business's Facebook Page and Instagram account, to publish from the studio. */
export function SocialCard() {
  const { t } = useI18n();
  const [meta, setMeta] = useState<Meta | null>(null);
  const [error, setError] = useState<string | null>(null);
  const result = new URLSearchParams(location.search).get("meta");
  useEffect(() => {
    api<{ meta: Meta }>("/api/social").then((s) => setMeta(s.meta)).catch(() => {});
  }, []);
  if (!meta || !meta.available) return null;
  return (
    <Card className="space-y-3 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><Instagram className="size-4 text-brand-600" /> {t("social.title")}</h2>
      <p className="text-sm text-slate-600">{t("social.text")}</p>
      {result === "nopages" && <p className="text-sm text-amber-800">{t("social.noPages")}</p>}
      {result === "failed" && <p className="text-sm text-red-700">{t("social.failed")}</p>}
      {meta.connected ? (
        <div className="space-y-2">
          <p className="text-sm">
            {t("social.connected", { page: meta.pageName })}
            {meta.igUsername ? ` · Instagram @${meta.igUsername}` : ` · ${t("social.noInstagram")}`}
          </p>
          {meta.pages.length > 1 && (
            <Select value={meta.pageId} onChange={async (e) => setMeta({ ...(await api<Meta>("/api/meta/page", { method: "PUT", body: { pageId: e.target.value } })) })} aria-label={t("social.choosePage")}>
              {meta.pages.map((p) => (
                <option key={p.id} value={p.id}>{p.name}{p.igUsername ? ` (@${p.igUsername})` : ""}</option>
              ))}
            </Select>
          )}
          <Button variant="secondary" onClick={async () => setMeta(await api<Meta>("/api/meta", { method: "DELETE" }))}>{t("google.disconnect")}</Button>
        </div>
      ) : (
        <Button
          onClick={async () => {
            setError(null);
            try {
              location.href = (await api<{ url: string }>("/api/meta/connect", { body: {} })).url;
            } catch (e) {
              setError((e as Error).message);
            }
          }}
        >
          {t("social.connect")}
        </Button>
      )}
      <ErrorText error={error} />
    </Card>
  );
}
