import { useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, Input, Label } from "./ui";

/** The owner deletes the business and all its data (right to erasure). Typing the name confirms. */
export function DeleteAccountCard() {
  const { t } = useI18n();
  const { me } = useAuth();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const business = me?.workspace?.name ?? "";
  const [owner, setOwner] = useState(false);
  useEffect(() => {
    api<{ myRole: string | null }>("/api/team").then((r) => setOwner(r.myRole === "owner")).catch(() => {});
  }, []);
  if (!owner) return null;
  return (
    <Card className="space-y-3 border-red-200 p-5">
      <h2 className="flex items-center gap-2 font-semibold text-red-700"><Trash2 className="size-4" /> {t("account.deleteTitle")}</h2>
      <p className="text-sm text-slate-600">{t("account.deleteText")}</p>
      {!open ? (
        <Button variant="secondary" className="text-red-700" onClick={() => setOpen(true)}>{t("account.deleteStart")}</Button>
      ) : (
        <div className="space-y-2">
          <Label>{t("account.deleteConfirm", { name: business })}</Label>
          <Input value={name} onChange={(e) => setName(e.target.value)} />
          <ErrorText error={error} />
          <Button
            className="bg-red-600 hover:bg-red-700"
            loading={busy}
            disabled={name.trim() !== business.trim()}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await api("/api/account/delete", { body: { confirm: name } });
                location.href = "/";
              } catch (e) {
                setError((e as Error).message);
                setBusy(false);
              }
            }}
          >
            {t("account.deleteFinal")}
          </Button>
        </div>
      )}
    </Card>
  );
}
