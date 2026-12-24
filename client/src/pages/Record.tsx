import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { naturalSeconds } from "@shared/prompter";
import { Camera, FlipHorizontal2, Minus, Plus, RefreshCw, Sparkles, Square, Upload, X } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { keepStills, writtenMirrored } from "../lib/mirror";
import { sendVideo } from "../lib/takes";
import { useWork } from "../lib/work";
import { Meanwhile } from "../components/AtWork";
import { Prompter } from "../components/Prompter";
import { TakeVideo } from "../components/TakeVideo";
import { Button, Card, ErrorText, Input, Label, PageHeader, Textarea, cn } from "../components/ui";

type Step = "script" | "camera" | "review";
type Facing = "user" | "environment";
const LENGTHS = [30, 45, 60] as const;
/** A Reel of ours may be three minutes long: there the camera stops by itself. */
const MOST = 180;
/** What was written stays when the page is left and opened again. */
const draft = { topic: "", title: "", script: "", seconds: 45 };

/** Whether this camera gives a mirror picture is known only to whoever looks at it: told once, it is remembered on this device. */
const mirrored = {
  is(f: Facing) {
    try {
      return localStorage.getItem(`rec.mirror.${f}`) === "1";
    } catch {
      return false;
    }
  },
  set(f: Facing, on: boolean) {
    try {
      localStorage.setItem(`rec.mirror.${f}`, on ? "1" : "0");
    } catch {
      /* private mode: only for this take */
    }
  },
};

/**
 * Film it here: a script written for the owner, the phone's camera with a teleprompter close to the lens, timed to the
 * length they chose, and the take goes up to the studio in the background. There its words wait for the owner; once they
 * approve them it becomes a captioned Reel. What is seen while filming is what comes out, never its mirror picture.
 * A web page, not an app: it works on any phone, nothing to install.
 */
export default function Record() {
  const { t, info } = useI18n();
  const [, go] = useLocation();
  const [step, setStep] = useState<Step>("script");
  const [topic, setTopic] = useState(draft.topic);
  const [seconds, setSeconds] = useState(draft.seconds);
  const [title, setTitle] = useState(draft.title);
  const [script, setScript] = useState(draft.script);
  const [error, setError] = useState<string | null>(null);
  const [facing, setFacing] = useState<Facing>("user");
  const [flip, setFlip] = useState(() => mirrored.is("user"));
  /** The phone wrote the file the other way round than its camera showed it (lib/mirror.ts); null: still looking. */
  const [turned, setTurned] = useState<boolean | null>(false);
  const [count, setCount] = useState<number | null>(null);
  const [since, setSince] = useState(0);
  const [take, setTake] = useState<{ blob: Blob; url: string } | null>(null);
  const preview = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const counting = useRef(0);
  useEffect(() => void Object.assign(draft, { topic, title, script, seconds }), [topic, title, script, seconds]);

  const writing = useWork<{ title: string; lines: string[] }>("/api/studio/scripts", (r) => (setTitle(r.title), setScript(r.lines.join("\n"))), { late: true });

  // The camera, while on the camera step.
  useEffect(() => {
    if (step !== "camera") return;
    let cancelled = false, awake: { release: () => Promise<void> } | undefined;
    // Reading from it, nobody touches the screen: it must not go dark in the middle.
    void navigator.wakeLock?.request("screen").then((l) => (cancelled ? l.release() : void (awake = l)), () => {});
    (navigator.mediaDevices?.getUserMedia({ video: { facingMode: facing, width: { ideal: 1080 }, height: { ideal: 1920 } }, audio: { echoCancellation: true, noiseSuppression: true } }) ?? Promise.reject(new Error("no camera")))
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((x) => x.stop());
        stream.current = s;
        if (preview.current) preview.current.srcObject = s;
      })
      .catch(() => cancelled || (setError(t("rec.noCamera")), setStep("script")));
    return () => {
      cancelled = true;
      window.clearInterval(counting.current);
      setCount(null);
      setSince(0);
      if (recorder.current?.state === "recording") recorder.current.stop();
      stream.current?.getTracks().forEach((x) => x.stop());
      stream.current = null;
      void awake?.release().catch(() => {});
    };
  }, [step, facing]);

  const start = () => {
    if (!stream.current) return;
    setCount(3);
    let n = 3;
    counting.current = window.setInterval(() => {
      n -= 1;
      if (n > 0) return setCount(n);
      window.clearInterval(counting.current);
      setCount(null);
      const type = ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((x) => MediaRecorder.isTypeSupported(x)) ?? "";
      const r = new MediaRecorder(stream.current!, type ? { mimeType: type, videoBitsPerSecond: 6_000_000 } : undefined);
      const chunks: Blob[] = [], stills = keepStills(preview.current);
      r.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      r.onstop = () => {
        const blob = new Blob(chunks, { type: (r.mimeType || "video/mp4").split(";")[0] });
        const url = URL.createObjectURL(blob);
        setTurned(null);
        void writtenMirrored(url, stills()).then(setTurned);
        setTake({ blob, url });
        setStep("review");
      };
      r.start(1000);
      recorder.current = r;
      setSince(performance.now());
    }, 1000);
  };
  const stop = () => {
    if (recorder.current?.state === "recording") recorder.current.stop();
    setSince(0);
  };
  useEffect(() => {
    if (!since) return;
    const id = window.setTimeout(stop, MOST * 1000);
    return () => window.clearTimeout(id);
  }, [since]);

  /** What is seen while filming is what comes out, whatever the phone wrote. */
  const out = flip !== !!turned;
  const turn = () => {
    mirrored.set(facing, !flip);
    setFlip(!flip);
  };
  const again = () => {
    if (take) URL.revokeObjectURL(take.url);
    setTake(null);
    setStep("camera");
  };
  /** Up to the studio, and nobody has to stay for it: it goes on wherever they are (lib/takes.ts). */
  const use = () => {
    if (!take || turned === null) return;
    void sendVideo(take.blob, `${title || t("rec.take")}.${take.blob.type.includes("webm") ? "webm" : "mp4"}`, { auto: title.trim(), flip: out });
    URL.revokeObjectURL(take.url);
    Object.assign(draft, { topic: "", title: "", script: "" });
    go("/studio#video");
  };

  const round = "grid size-11 shrink-0 place-items-center rounded-full bg-white/15 disabled:opacity-30";
  if (step === "camera") {
    return (
      <div dir={info.dir} className="fixed inset-0 z-50 bg-black text-white" data-record={since ? "on" : "off"}>
        <video ref={preview} autoPlay muted playsInline className={cn("absolute inset-0 size-full object-cover", flip && "-scale-x-100")} />
        <Prompter script={script} seconds={seconds} since={since} />
        {count !== null && <div className="absolute inset-0 grid place-items-center text-[9rem] font-black drop-shadow-xl">{count}</div>}
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/85 to-transparent px-4 pb-[max(2rem,env(safe-area-inset-bottom))] pt-14 md:px-6">
          {!since && (
            <div className="mb-5 flex items-center justify-center gap-3" role="group" aria-label={t("rec.length")}>
              <button aria-label={t("rec.shorter")} className={round} disabled={seconds <= 15} onClick={() => setSeconds((s) => Math.max(15, s - 5))}><Minus className="size-4" /></button>
              <span className="min-w-24 text-center font-medium tabular-nums">{t("rec.seconds", { n: seconds })}</span>
              <button aria-label={t("rec.longer")} className={round} disabled={seconds >= MOST} onClick={() => setSeconds((s) => Math.min(MOST, s + 5))}><Plus className="size-4" /></button>
            </div>
          )}
          <div className="mx-auto flex max-w-md items-center justify-between gap-4">
            <button aria-label={t("rec.back")} title={t("rec.back")} disabled={!!since} className={round} onClick={() => setStep("script")}><X className="size-5" /></button>
            {since ? (
              <button aria-label={t("rec.stop")} onClick={stop} className="grid size-20 shrink-0 place-items-center rounded-full border-4 border-white"><Square className="size-8 fill-red-500 text-red-500" /></button>
            ) : (
              <button aria-label={t("rec.start")} onClick={start} disabled={count !== null} className="grid size-20 shrink-0 place-items-center rounded-full border-4 border-white"><span className="size-14 rounded-full bg-red-500" /></button>
            )}
            <button aria-label={t("rec.flip")} title={t("rec.flip")} disabled={!!since || count !== null} className={round} onClick={() => { const next = facing === "user" ? "environment" : "user"; setFacing(next); setFlip(mirrored.is(next)); }}><RefreshCw className="size-5" /></button>
          </div>
        </div>
      </div>
    );
  }

  if (step === "review" && take) {
    return (
      <div dir={info.dir} className="fixed inset-0 z-50 flex flex-col bg-black text-white">
        <TakeVideo src={take.url} flip={out} className="min-h-0 flex-1" />
        <div className="space-y-3 px-5 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-4 text-center">
          <p className="text-sm text-white/80">
            {t("rec.asSeen")}{" "}
            <button type="button" onClick={turn} aria-pressed={flip} className="inline-flex items-center gap-1.5 rounded-md px-1 py-1 font-medium text-white underline underline-offset-4"><FlipHorizontal2 className="size-4" aria-hidden /> {t("rec.mirrored")}</button>
          </p>
          <div className="mx-auto grid max-w-md gap-2.5">
            <Button className="py-3" disabled={turned === null} onClick={use}><Upload className="size-4" aria-hidden /> {t("rec.use")}</Button>
            <Button variant="secondary" className="py-3" onClick={again}><RefreshCw className="size-4" aria-hidden /> {t("rec.retake")}</Button>
          </div>
        </div>
      </div>
    );
  }

  const natural = naturalSeconds(script), long = natural > seconds * 1.2;
  return (
    <div className="mx-auto max-w-2xl p-6">
      <PageHeader title={t("rec.title")} subtitle={t("rec.subtitle")} />
      <Card className="space-y-4 p-5">
        <div>
          <Label>{t("rec.topic")}</Label>
          <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={t("rec.topicPh")} />
        </div>
        <div role="group" aria-label={t("rec.length")} className="grid grid-cols-3 gap-2">
          {LENGTHS.map((s) => (
            <button key={s} type="button" aria-pressed={seconds === s} onClick={() => setSeconds(s)} className={cn("rounded-xl border py-2.5 text-[15px] font-medium transition-colors", seconds === s ? "border-brand-600 bg-brand-50 text-brand-700" : "border-slate-200 bg-white text-slate-700")}>{t("rec.seconds", { n: s })}</button>
          ))}
        </div>
        <Button variant="secondary" className="w-full py-3" onClick={() => writing.start({ topic, seconds: LENGTHS.find((s) => s >= seconds) ?? 60 })} loading={writing.busy} disabled={topic.trim().length < 2}><Sparkles className="size-4" aria-hidden /> {t("rec.write")}</Button>
        <Meanwhile on={writing.busy} />
        <div>
          <Label>{t("rec.hook")}</Label>
          <Input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <Label hint={t("rec.scriptHint")}>{t("rec.script")}</Label>
          <Textarea rows={9} value={script} onChange={(e) => setScript(e.target.value)} />
          {natural > 3 && <p className={cn("mt-1.5 text-sm", long ? "font-medium text-amber-800" : "text-slate-600")}>{long ? t("rec.long", { s: seconds, n: natural }) : t("rec.fits", { n: natural })}</p>}
        </div>
        <ErrorText error={error ?? writing.error} />
        <Button className="w-full py-3" onClick={() => { setError(null); setStep("camera"); }}><Camera className="size-4" aria-hidden /> {t("rec.toCamera")}</Button>
      </Card>
    </div>
  );
}
