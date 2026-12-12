import { useEffect, useState } from "react";
import { CirclePause, CirclePlay } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { confirmDialog, notify } from "../lib/dialogs";
import { Button, Card } from "./ui";

/**
 * The pause switch: one tap and everything goes back to people (no AI replies, nothing sent on its
 * own); one tap and the team works again. The banner shows on every page while it is paused.
 */

type State = { paused: boolean; pausedAt: number | null };
const EVENT = "pause-changed";

function usePause() {
  const [s, setS] = useState<State | null>(null);
  useEffect(() => {
    const load = () => api<State>("/api/pause").then(setS).catch(() => undefined);
    load();
    window.addEventListener(EVENT, load);
    return () => window.removeEventListener(EVENT, load);
  }, []);
  return s;
}

async function setPaused(paused: boolean, t: ReturnType<typeof useI18n>["t"]) {
  if (paused && !(await confirmDialog(t("pause.confirm"), { danger: true }))) return;
  await api("/api/pause", { body: { paused } });
  window.dispatchEvent(new Event(EVENT));
}

export function PauseBanner() {
  const { t, info } = useI18n();
  const s = usePause();
  if (!s?.paused) return null;
  const since = s.pausedAt ? new Date(s.pausedAt).toLocaleString(info.intl, { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: info.timeZone }) : "";
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-900">
      <span className="font-semibold">{t("pause.banner", { since })}</span>
      <button type="button" className="font-medium underline" onClick={() => setPaused(false, t).catch((e) => notify((e as Error).message))}>
        {t("pause.resume")}
      </button>
    </div>
  );
}

export function PauseCard() {
  const { t } = useI18n();
  const s = usePause();
  if (!s) return null;
  return (
    <Card className="flex flex-wrap items-center gap-4 p-5">
      <div className="min-w-0 flex-1">
        <h2 className="font-semibold">{t(s.paused ? "pause.cardPausedTitle" : "pause.cardTitle")}</h2>
        <p className="mt-1 text-sm text-slate-600">{t(s.paused ? "pause.cardPausedText" : "pause.cardText")}</p>
      </div>
      {s.paused ? (
        <Button onClick={() => setPaused(false, t).catch((e) => notify((e as Error).message))}>
          <CirclePlay className="size-4" /> {t("pause.resume")}
        </Button>
      ) : (
        <Button variant="secondary" className="text-red-700" onClick={() => setPaused(true, t).catch((e) => notify((e as Error).message))}>
          <CirclePause className="size-4" /> {t("pause.pause")}
        </Button>
      )}
    </Card>
  );
}
