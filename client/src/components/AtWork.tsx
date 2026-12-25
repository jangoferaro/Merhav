import type { ReactNode } from "react";
import type { NowRun, NowWorker } from "@shared/now";
import type { MessageKey } from "@shared/i18n";
import { useI18n } from "../lib/i18n";
import { useNowWords } from "../lib/nowWords";
import { Crew } from "./Crew";
import { Card, cn } from "./ui";

/** Beside a button that is at it: nobody has to wait here. `file`: something goes up from this device. */
export function Meanwhile({ on, file, className }: { on: boolean; file?: boolean; className?: string }) {
  const { t } = useI18n();
  return on ? <p role="status" className={cn("late text-sm text-slate-600", className)}>{t(file ? "now.file.stay" : "studio.leave")}</p> : null;
}

/**
 * The team at it: who has done their part, who is at it now, who comes next. Whoever asked is free to go on to another
 * page. `first`: the steps to expect, until the board tells who does them (a moment after it was asked).
 */
export function AtWork(x: { run?: NowRun; first: MessageKey[]; /** What is known of it already. */ children?: ReactNode }) {
  return <Card className="p-6 md:p-8"><Hands {...x} /></Card>;
}
/** The same without a card of its own. */
export function Hands({ run, first, children }: { run?: NowRun; first: MessageKey[]; children?: ReactNode }) {
  const { t } = useI18n(), w = useNowWords();
  const told = run ? w.people(run) : [];
  const people = told.length ? told : first.map((does, i): NowWorker => ({ id: "", name: "", avatar: "", state: i ? "next" : "working", does, tool: "", task: "" }));
  return (
    <>
      <Crew people={people} big className="mx-auto max-w-sm" />
      {children}
      <p className="mx-auto mt-7 max-w-sm text-sm text-slate-600">{t("studio.leave")}</p>
    </>
  );
}
