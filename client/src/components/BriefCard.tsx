import { useEffect, useState } from "react";
import { Sun } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Card } from "./ui";

/** Today's morning brief on the dashboard: one short summary instead of many pings. */
export function BriefCard() {
  const { t } = useI18n();
  const [text, setText] = useState<string | null>(null);
  useEffect(() => {
    api<{ today: { text: string } | null }>("/api/brief").then((d) => setText(d.today?.text ?? null)).catch(() => setText(null));
  }, []);
  if (!text) return null;
  return (
    <Card className="mb-6 border-brand-100 bg-brand-50/50 p-5">
      <h2 className="mb-2 flex items-center gap-2 font-semibold"><Sun className="size-4 text-brand-600" /> {t("brief.cardTitle")}</h2>
      <p className="whitespace-pre-line text-sm leading-relaxed text-slate-700">{waBold(text.split("\n").slice(1).join("\n"))}</p>
    </Card>
  );
}

/** The brief is written for WhatsApp: its *bold* shows as bold here too, not as asterisks. */
function waBold(text: string) {
  return text.split(/(\*[^*\n]+\*)/g).map((part, i) => (/^\*[^*\n]+\*$/.test(part) ? <strong key={i}>{part.slice(1, -1)}</strong> : part));
}

