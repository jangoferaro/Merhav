import { useEffect, useState } from "react";
import { Check, Undo2 } from "lucide-react";
import { lettersIn } from "@shared/initials";
import { logoBoard, type LogoRoom, type LogoWork } from "@shared/logo";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { poke, useNow, useSeen } from "../lib/now";
import { AtWork } from "./AtWork";
import { Button, Card, ErrorText, Input, Label, Textarea, cn } from "./ui";

/**
 * The logo our designer draws. One thing at a time: asking for it, the team at it, choosing between what came out, and
 * asking for a change to it. `on`: the drawing the business uses now.
 */
export function LogoDesk({ room, name, on, onRoom, onKit }: { room: LogoRoom; name: string; on?: string; onRoom: (r: LogoRoom) => void; onKit: () => void }) {
  const { t } = useI18n(), { now: board } = useNow();
  const { work } = room, making = work?.status === "making", run = making ? board?.running.find((r) => r.id === work.id) : undefined;
  const [seen, setSeen] = useState(0), [busy, setBusy] = useState(""), [error, setError] = useState<string | null>(null);
  const [called, setCalled] = useState(name), [ask, setAsk] = useState(""), [stands, setStands] = useState(room.stands ?? ""), [again, setAgain] = useState(false);
  useSeen("logo", work?.status === "ready" && work.made.length ? work.id : "");
  useEffect(() => setCalled(name), [name]);
  useEffect(() => setStands(room.stands ?? ""), [room.stands]);
  // A name of first letters: whoever sees it asks what it stands for.
  const short = lettersIn(called);
  // The one in use stands open; before one is chosen, the one the designer recommends.
  useEffect(() => { if (work?.made.length) setSeen(Math.max(0, work.made.findIndex((m) => (on ? m.drawn.id === on : m.best)))); }, [work?.id, work?.status, on]);
  // The board says when a step is over: then what came out is read.
  useEffect(() => {
    if (making) api<{ logo: LogoRoom }>("/api/brand").then((r) => r.logo.work?.status !== "making" && onRoom(r.logo), () => {});
  }, [making, !!run, run?.workers[0]?.does]);

  const send = async (what: string, path: string, body?: object) => {
    setBusy(what);
    setError(null);
    try {
      const r = await api<{ logo: LogoRoom; kit?: unknown }>(`/api/brand/drawn${path}`, { method: "POST", body: body ?? {} });
      onRoom(r.logo);
      if (r.kit) onKit();
      else { setAsk(""); setAgain(false); poke(0); }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy("");
    }
  };

  if (making) return <AtWork run={run} first={["logo.stage.waiting"]} />;
  const back = room.back && <button type="button" disabled={!!busy} onClick={() => send("back", `/${room.back}/back`)} className="inline-flex min-h-11 items-center gap-2 text-sm text-slate-600 hover:underline"><Undo2 className="size-4" /> {t("logo.back")}</button>;
  if (!work?.made.length || again)
    return (
      <Card className="space-y-4 p-6 md:p-8">
        <div>
          <h2 className="text-xl font-bold">{t("logo.title")}</h2>
          <p className="mt-1 leading-relaxed text-slate-600">{t("logo.text")}</p>
        </div>
        {room.fell && <p role="status" className="text-sm text-slate-700">{t("logo.failed")}</p>}
        {room.left ? (
          <form className="space-y-4" onSubmit={(e) => (e.preventDefault(), void send("new", "", { name: called.trim(), ask: ask.trim(), ...(short && (stands.trim() || room.stands) ? { stands: stands.trim() } : {}) }))}>
            <div>
              <Label>{t("brand.name")}</Label>
              <Input value={called} maxLength={40} required onChange={(e) => setCalled(e.target.value)} />
            </div>
            {short && (
              <div>
                <Label>{t("logo.stands", { word: short.word })}</Label>
                <Input value={stands} maxLength={80} aria-label={t("logo.stands", { word: short.word })} onChange={(e) => setStands(e.target.value)} />
                <p className="mt-1 text-sm text-slate-600">{t("logo.standsHint")}</p>
              </div>
            )}
            <div>
              <Label>{t("logo.wish")}</Label>
              <Textarea value={ask} maxLength={1000} rows={2} placeholder={t("logo.wishHint")} onChange={(e) => setAsk(e.target.value)} />
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <Button type="submit" className="px-6 py-3 text-base" loading={busy === "new"} disabled={!called.trim()}>{t("logo.go")}</Button>
              {again && <button type="button" onClick={() => setAgain(false)} className="min-h-11 text-sm text-slate-600 hover:underline">{t("logo.never")}</button>}
            </div>
          </form>
        ) : <p className="text-slate-600">{t("logo.err.month")}</p>}
        {back}
        <ErrorText error={error} />
      </Card>
    );

  const m: LogoWork["made"][number] = work.made[seen] ?? work.made[0], used = m.drawn.id === on;
  return (
    <Card className="overflow-hidden">
      <div className="p-5 md:p-6">
        <h2 className="text-xl font-bold">{t(on ? "logo.yours" : "logo.choose")}</h2>
        {room.fell && <p role="status" className="mt-1 text-sm text-slate-700">{t("logo.failed")}</p>}
      </div>
      {work.made.length > 1 && (
        <div role="tablist" aria-label={t("logo.choose")} className="-mt-2 flex gap-3 overflow-x-auto px-5 pb-5 pt-2 md:px-6">
          {work.made.map((x, i) => (
            <button key={x.drawn.id} type="button" role="tab" aria-selected={i === seen} aria-label={x.title} onClick={() => setSeen(i)}
              className={cn("relative h-20 w-28 flex-none rounded-xl bg-cover ring-offset-2 md:h-24 md:w-36", i === seen ? "ring-2 ring-brand-600" : "ring-1 ring-black/10")} style={{ background: x.drawn.colours.ground }}>
              <Picture drawn={x.drawn} name />
              {x.drawn.id === on && <span className="absolute end-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-white text-slate-900"><Check className="size-3.5" /></span>}
            </button>
          ))}
        </div>
      )}
      <Picture drawn={m.drawn} />
      <div className="space-y-5 p-5 md:p-6">
        <div>
          <h3 className="flex flex-wrap items-center gap-2 text-lg font-bold">{m.title}{m.best && !used && <span className="rounded-full bg-brand-600 px-2.5 py-0.5 text-xs font-semibold text-white">{t("brand.recommended")}</span>}</h3>
          <p className="mt-1 leading-relaxed text-slate-700">{m.why}</p>
        </div>
        {used ? <p className="flex items-center gap-2 font-medium"><Check className="size-5 text-brand-600" /> {t("logo.used")}</p>
          : <Button className="w-full py-3 text-base sm:w-auto sm:px-8" loading={busy === "choose"} disabled={!!busy} onClick={() => send("choose", `/${m.of}/${m.n}/choose`)}>{t("logo.take")}</Button>}
        {room.changes > 0 && (
          <form className="flex flex-col gap-2 border-t border-slate-100 pt-5 sm:flex-row sm:items-end" onSubmit={(e) => (e.preventDefault(), void send("change", `/${m.of}/${m.n}/change`, { ask: ask.trim() }))}>
            <div className="min-w-0 flex-1">
              <Label>{t("logo.change")}</Label>
              <Input value={ask} maxLength={1000} placeholder={t("logo.changeHint")} onChange={(e) => setAsk(e.target.value)} />
            </div>
            <Button type="submit" variant="secondary" className="py-2.5" loading={busy === "change"} disabled={ask.trim().length < 2 || !!busy}>{t("logo.changeGo")}</Button>
          </form>
        )}
        <div className="flex flex-wrap gap-x-6">
          {back}
          {room.left > 0 && <button type="button" onClick={() => setAgain(true)} className="min-h-11 text-sm text-slate-600 hover:underline">{t("logo.again")}</button>}
        </div>
        <ErrorText error={error} />
      </div>
    </Card>
  );
}

/** The logo out in the world, or only its name. */
function Picture({ drawn, name = false }: { drawn: LogoWork["made"][number]["drawn"]; name?: boolean }) {
  // The upper part of the same picture, where the name stands large on its ground.
  const svg = name ? logoBoard(drawn).replace('viewBox="0 0 1600 1200"', 'viewBox="290 132 1020 480"') : logoBoard(drawn);
  return <img src={`data:image/svg+xml,${encodeURIComponent(svg)}`} alt="" className={name ? "size-full object-contain p-1" : "block w-full"} />;
}
