import { useState } from "react";
import { confirmDialog } from "../lib/dialogs";
import { LogOut } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText } from "./ui";

/** Signs out every browser and phone at once: a lost phone, a computer someone else uses. */
export function SignOutEverywhereCard() {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Card className="space-y-3 p-5">
      <h2 className="flex items-center gap-2 font-semibold"><LogOut className="size-4" /> {t("account.sessionsTitle")}</h2>
      <p className="text-sm text-slate-600">{t("account.sessionsText")}</p>
      <ErrorText error={error} />
      <Button
        variant="secondary"
        loading={busy}
        onClick={async () => {
          if (!(await confirmDialog(t("account.sessionsConfirm")))) return;
          setBusy(true);
          setError(null);
          try {
            await api("/api/auth/logout-all", { method: "POST", body: {} });
            window.location.href = "/login";
          } catch (e) {
            setError((e as Error).message);
            setBusy(false);
          }
        }}
      >
        {t("account.sessionsButton")}
      </Button>
    </Card>
  );
}
