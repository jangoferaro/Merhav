import { useEffect, useState, type ReactNode } from "react";
import { useLocation } from "wouter";
import { Check, X } from "lucide-react";
import type { Chance, ChancePerson, Chances as Found, Deal } from "@shared/chances";
import { api } from "../lib/api";
import { notify } from "../lib/dialogs";
import { useI18n } from "../lib/i18n";
import { bringAsk } from "../lib/talk";
import { WhatsAppMark } from "../site/WhatsAppMark";
import { Button, Card, buttonCls, cn } from "./ui";

const FIRST = 3;
const waTo = (phone: string, text: string) => `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;

/** Where money waits, found by the team in the business's own records: each thing ready, one press from done. Nothing here, nothing shown. */
export function Chances() {
  const { t, num } = useI18n();
  const [x, setX] = useState<Found | null>(null);
  const [open, setOpen] = useState("");
  const [all, setAll] = useState(false);
  useEffect(() => void api<Found>("/api/chances").then(setX, () => {}), []);
  if (!x?.on || (!x.list.length && !x.won)) return null;
  const list = all ? x.list : x.list.slice(0, FIRST), rest = x.list.length - list.length;
  const later = (id: string) => void api<Found>("/api/chances/later", { body: { id } }).then(setX, (e: Error) => notify(e.message));
  return (
    <section id="chances">
      <h2 className="mb-2.5 text-lg font-bold text-slate-900">{t("chance.title")}</h2>
      {x.won && (
        <p className="mb-3 flex items-start gap-2 text-slate-700">
          <Check className="mt-0.5 size-5 shrink-0 text-emerald-600" aria-hidden />
          <span>{x.won.n === 1 ? t("chance.wonOne") : t("chance.won", { n: num(x.won.n) })}{x.won.worth && <> {t("chance.wonWorth", { sum: x.won.worth })}</>}</span>
        </p>
      )}
      <ul className="grid items-stretch gap-2.5 md:gap-4 lg:grid-cols-3">
        {list.map((c) => (
          <li key={c.id} className={cn(open === c.id && "lg:col-span-full")}><One c={c} open={open === c.id} onOpen={() => setOpen(open === c.id ? "" : c.id)} onLater={() => later(c.id)} /></li>
        ))}
      </ul>
      {rest > 0 && <button type="button" onClick={() => setAll(true)} className="mt-2.5 min-h-11 text-brand-600 underline">{t("chance.more", { n: num(rest) })}</button>}
    </section>
  );
}

function One({ c, open, onOpen, onLater }: { c: Chance; open: boolean; onOpen: () => void; onLater: () => void }) {
  const { t } = useI18n();
  const [, go] = useLocation();
  const post = (ask: string) => (bringAsk(ask), go("/studio#post"));
  const fold = (words: string) => <Button variant={open ? "secondary" : "primary"} aria-expanded={open} onClick={onOpen}>{words}</Button>;
  const main: ReactNode =
    c.kind === "offer" ? (
      <>
        <Button onClick={() => post(c.ask!)}>{t("chance.post")}</Button>
        <a className={buttonCls("secondary")} href={waTo("", c.people![0].text)} target="_blank" rel="noreferrer"><WhatsAppMark className="size-4" /> {t("chance.send")}</a>
      </>
    ) : c.deals ? fold(t("chance.choose"))
    : c.people ? fold(t(c.people.length === 1 ? "chance.seeOne" : "chance.see"))
    : c.ask ? <Button onClick={() => post(c.ask!)}>{t("chance.post")}</Button>
    : <Button onClick={() => go(c.href!)}>{t(c.kind === "due" ? "chance.go.due" : "chance.go.waiting")}</Button>;
  return (
    <Card className="flex h-full flex-col p-4 md:p-5">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          {c.by && <p className="mb-1 text-sm text-slate-600"><span aria-hidden>{c.by.avatar} </span>{c.by.name}</p>}
          <h3 className="text-lg font-bold leading-snug text-slate-900">{c.title}</h3>
          <p className="mt-1 leading-relaxed text-slate-700">{c.why}</p>
          {c.worth && <p className="mt-1.5 font-semibold text-slate-900">{c.worth}</p>}
        </div>
        <button type="button" onClick={onLater} aria-label={t("chance.later")} title={t("chance.later")} className="-me-2 -mt-2 grid size-11 shrink-0 place-items-center rounded-lg text-slate-500 transition-colors hover:text-slate-900"><X className="size-5" aria-hidden /></button>
      </div>
      <div className="mt-auto flex flex-wrap gap-2 pt-3.5">{main}</div>
      {open && c.deals && <Deals deals={c.deals} onPost={post} />}
      {open && !c.deals && c.people && <People id={c.id} people={c.people} />}
    </Card>
  );
}

function People({ id, people }: { id: string; people: ChancePerson[] }) {
  const { t } = useI18n();
  const [sent, setSent] = useState<string[]>([]);
  return (
    <div className="mt-4 border-t border-slate-200 pt-1">
      <ul className="divide-y divide-slate-200">
        {people.map((p) => {
          const done = sent.includes(p.phone);
          return (
            <li key={p.phone} className="py-3.5 md:flex md:items-center md:gap-4">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-slate-900">{p.name || <bdi dir="ltr">{p.phone}</bdi>}</p>
                <p className="mt-0.5 whitespace-pre-line break-words text-[15px] leading-relaxed text-slate-700">{p.text}</p>
              </div>
              <a
                href={waTo(p.phone, p.text)} target="_blank" rel="noreferrer"
                onClick={() => (setSent((s) => [...s, p.phone]), void api("/api/chances/wrote", { body: { id, phone: p.phone } }).catch(() => {}))}
                className={cn(buttonCls(done ? "secondary" : "primary"), "mt-2.5 shrink-0 md:mt-0")}
              >
                {done ? <Check className="size-4" aria-hidden /> : <WhatsAppMark className="size-4" />} {t(done ? "chance.sent" : "chance.send")}
              </a>
            </li>
          );
        })}
      </ul>
      <p className="text-sm text-slate-600">{t("chance.fromYou")}</p>
    </div>
  );
}

/** What it is on, what is given: two taps, and the post and the message say it. The owner sees what it means in money before anybody else does. */
function Deals({ deals, onPost }: { deals: NonNullable<Chance["deals"]>; onPost: (ask: string) => void }) {
  const { t } = useI18n();
  const [at, setAt] = useState(0);
  const [give, setGive] = useState<Deal["key"] | null>(null);
  const deal = deals[at].gives.find((g) => g.key === give);
  const chip = (on: boolean) => cn("min-h-11 rounded-full border px-4 text-[15px] transition-colors", on ? "border-brand-600 bg-brand-600 font-semibold text-white" : "border-slate-300 bg-white text-slate-800 hover:border-brand-500");
  return (
    <div className="mt-4 space-y-4 border-t border-slate-200 pt-4">
      {deals.length > 1 && (
        <fieldset>
          <legend className="mb-2 font-semibold text-slate-900">{t("chance.on")}</legend>
          <div className="flex flex-wrap gap-2">{deals.map((d, i) => <button key={d.service} type="button" aria-pressed={i === at} onClick={() => setAt(i)} className={chip(i === at)}>{d.service}</button>)}</div>
        </fieldset>
      )}
      <fieldset>
        <legend className="mb-2 font-semibold text-slate-900">{t("chance.give")}</legend>
        <div className="flex flex-wrap gap-2">{deals[at].gives.map((g) => <button key={g.key} type="button" aria-pressed={g.key === give} onClick={() => setGive(g.key)} className={chip(g.key === give)}>{g.label}</button>)}</div>
      </fieldset>
      {deal && (
        <div className="space-y-3" aria-live="polite">
          {deal.note && <p className="font-semibold text-slate-900">{deal.note}</p>}
          <p className="whitespace-pre-line break-words rounded-xl bg-slate-50 p-3.5 leading-relaxed text-slate-800">{deal.text}</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => onPost(deal.ask)}>{t("chance.post")}</Button>
            <a className={buttonCls("secondary")} href={waTo("", deal.text)} target="_blank" rel="noreferrer"><WhatsAppMark className="size-4" /> {t("chance.send")}</a>
          </div>
          <p className="text-sm text-slate-600">{t("chance.dealNote")}</p>
        </div>
      )}
    </div>
  );
}
