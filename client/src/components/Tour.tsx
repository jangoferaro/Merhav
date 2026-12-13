import { useEffect, useState } from "react";
import { BarChart3, Headset, MessageCircle, Sparkles } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button } from "./ui";

const STEPS = [
  { icon: Headset, key: "tour.1", noWa: true },
  { icon: MessageCircle, key: "tour.2", noWa: true },
  { icon: Sparkles, key: "tour.3", noWa: false },
  { icon: BarChart3, key: "tour.4", noWa: true },
] as const;

const seenKey = (userId: string) => `tour-seen:${userId}`;

/**
 * Once, for a new owner: four short cards on what the team does for them, ending with one step
 * (write to the CEO on WhatsApp). Skippable at any point; never shown again on this device.
 */
export function Tour({ userId }: { userId: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(() => {
    try {
      return !localStorage.getItem(seenKey(userId));
    } catch {
      return false;
    }
  });
  const [i, setI] = useState(0);
  const [wa, setWa] = useState("");
  // Shown once we know whether WhatsApp is there, so no card promises what the business doesn't have.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!open) return;
    api<{ whatsapp: boolean; line?: string; code: string; phones: string[] }>("/api/owner-line")
      .then((d) => {
        if (d.whatsapp && d.line) setWa(`https://wa.me/${d.line}?text=${encodeURIComponent(`${t("welcome.waText")}${d.code ? ` 🔑${d.code}` : ""}`)}`);
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);
  const close = () => {
    try {
      localStorage.setItem(seenKey(userId), "1");
    } catch {
      /* private mode: it just shows again next time */
    }
    setOpen(false);
  };
  if (!open || !ready) return null;
  const step = STEPS[i];
  const last = i === STEPS.length - 1;
  const Icon = step.icon;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      <div className="w-full max-w-sm rounded-2xl bg-white p-6 text-center shadow-xl">
        <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-brand-50">
          <Icon className="size-7 text-brand-600" aria-hidden />
        </div>
        <h2 id="tour-title" className="text-xl font-bold">{t(`${step.key}.title`)}</h2>
        <p className="mt-2 text-slate-600">{!wa && step.noWa ? t(`${step.key as "tour.1" | "tour.2" | "tour.4"}.textNoWa`) : t(`${step.key}.text`)}</p>
        <div className="mt-5 flex justify-center gap-1.5" aria-hidden>
          {STEPS.map((_, n) => (
            <span key={n} className={`h-1.5 rounded-full transition-all ${n === i ? "w-6 bg-brand-600" : "w-1.5 bg-slate-200"}`} />
          ))}
        </div>
        <div className="mt-6 space-y-2">
          {!last ? (
            <Button className="w-full" onClick={() => setI(i + 1)}>{t("tour.next")}</Button>
          ) : wa ? (
            <a href={wa} target="_blank" rel="noreferrer" onClick={close}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 font-medium text-white hover:bg-emerald-700">
              <MessageCircle className="size-4" /> {t("tour.write")}
            </a>
          ) : (
            <Button className="w-full" onClick={close}>{t("tour.start")}</Button>
          )}
          <button type="button" onClick={close} className="block w-full py-1 text-sm text-slate-500 hover:text-slate-700">
            {last && wa ? t("tour.later") : t("tour.skip")}
          </button>
        </div>
      </div>
    </div>
  );
}
