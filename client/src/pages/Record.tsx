import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Camera, Minus, Plus, RefreshCw, Sparkles, Square, Video, X } from "lucide-react";
import { sendFile } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { useWork } from "../lib/work";
import { Meanwhile } from "../components/AtWork";
import { Button, Card, ErrorText, Input, Label, PageHeader, Textarea, cn } from "../components/ui";

type Step = "script" | "camera" | "review";
type Take = { blob: Blob; url: string };
/** A take that did not get through to the studio: it was filmed once, so it waits here until it does, or is filmed again. */
let kept: (Take & { title: string; why: string }) | null = null;

/**
 * Film it here: a script written for the owner, the phone's camera with a teleprompter close to the
 * lens, and the take goes straight to the studio, where it becomes a captioned Reel by itself.
 * A web page, not an app: it works on any phone, nothing to install.
 */
export default function Record() {
  const { t, info } = useI18n();
  const [, go] = useLocation();
  const [step, setStep] = useState<Step>(kept ? "review" : "script");
  const [topic, setTopic] = useState("");
  const [seconds, setSeconds] = useState<30 | 45 | 60>(45);
  const [title, setTitle] = useState(kept?.title ?? "");
  const [script, setScript] = useState("");
  const [error, setError] = useState<string | null>(kept?.why ?? null);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [speed, setSpeed] = useState(3);
  const [count, setCount] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [take, setTake] = useState<Take | null>(kept);
  const preview = useRef<HTMLVideoElement>(null);
  const prompter = useRef<HTMLDivElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  const writing = useWork<{ title: string; lines: string[] }>("/api/studio/scripts", (r) => (setTitle(r.title), setScript(r.lines.join("\n"))), { late: true });

  // The camera, while on the camera step.
  useEffect(() => {
    if (step !== "camera") return;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: facing, width: { ideal: 1080 }, height: { ideal: 1920 } }, audio: { echoCancellation: true, noiseSuppression: true } })
      .then((s) => {
        if (cancelled) return s.getTracks().forEach((x) => x.stop());
        stream.current = s;
        if (preview.current) preview.current.srcObject = s;
      })
      .catch(() => setError(t("rec.noCamera")));
    return () => {
      cancelled = true;
      stream.current?.getTracks().forEach((x) => x.stop());
      stream.current = null;
    };
  }, [step, facing]);

  // The teleprompter scrolls while recording, at the chosen speed.
  useEffect(() => {
    if (!recording) return;
    let raf = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const el = prompter.current;
      if (el) el.scrollTop += ((now - last) / 1000) * speed * 12;
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [recording, speed]);

  const start = () => {
    if (!stream.current) return;
    if (prompter.current) prompter.current.scrollTop = 0;
    setCount(3);
    let n = 3;
    const id = setInterval(() => {
      n -= 1;
      if (n > 0) return setCount(n);
      clearInterval(id);
      setCount(null);
      const type = ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm"].find((x) => MediaRecorder.isTypeSupported(x)) ?? "";
      const r = new MediaRecorder(stream.current!, type ? { mimeType: type, videoBitsPerSecond: 6_000_000 } : undefined);
      chunks.current = [];
      r.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      r.onstop = () => {
        const blob = new Blob(chunks.current, { type: (r.mimeType || "video/mp4").split(";")[0] });
        setTake({ blob, url: URL.createObjectURL(blob) });
        setStep("review");
      };
      r.start(1000);
      recorder.current = r;
      setRecording(true);
    }, 1000);
  };
  const stop = () => {
    recorder.current?.stop();
    setRecording(false);
  };

  /** To the studio at once: it goes up while they are there, or anywhere else, and the bar at the top says how far it is. */
  const use = () => {
    if (!take) return;
    kept = null;
    const name = `${title || t("rec.take")}.${take.blob.type.includes("webm") ? "webm" : "mp4"}`;
    sendFile("/api/studio/videos", take.blob, name, { "X-File-Name": encodeURIComponent(name), "X-Auto-Clip": encodeURIComponent(title) }).then(
      () => URL.revokeObjectURL(take.url),
      (e: Error) => void (kept = { ...take, title, why: e.message })
    );
    go("/studio#video");
  };

  if (step === "camera" || step === "review") {
    return (
      <div dir={info.dir} className="fixed inset-0 z-50 bg-black text-white">
        {step === "camera" ? (
          <video ref={preview} autoPlay muted playsInline className={cn("absolute inset-0 size-full object-cover", facing === "user" && "-scale-x-100")} />
        ) : (
          <video src={take?.url} controls playsInline className="absolute inset-0 size-full object-contain" />
        )}

        {step === "camera" && (
          <>
            {/* The teleprompter, at the top, close to the lens. */}
            <div ref={prompter} className="absolute inset-x-0 top-0 h-[38%] overflow-hidden bg-black/55 px-6 pt-6 [mask-image:linear-gradient(to_bottom,black_70%,transparent)]">
              <p className="whitespace-pre-line pb-[60vh] text-center text-[1.7rem] font-semibold leading-snug">{script || t("rec.noScript")}</p>
            </div>
            {count !== null && <div className="absolute inset-0 grid place-items-center text-[9rem] font-black drop-shadow-xl">{count}</div>}
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-4 bg-gradient-to-t from-black/80 to-transparent px-4 pb-10 pt-16 md:px-6">
              <div className="flex items-center gap-2">
                <button aria-label={t("rec.slower")} className="grid size-10 shrink-0 place-items-center rounded-full bg-white/15" onClick={() => setSpeed((s) => Math.max(1, s - 1))}><Minus className="size-4" /></button>
                <span className="w-8 text-center text-sm tabular-nums">{speed}</span>
                <button aria-label={t("rec.faster")} className="grid size-10 shrink-0 place-items-center rounded-full bg-white/15" onClick={() => setSpeed((s) => Math.min(10, s + 1))}><Plus className="size-4" /></button>
              </div>
              {recording ? (
                <button aria-label={t("rec.stop")} onClick={stop} className="grid size-20 shrink-0 place-items-center rounded-full border-4 border-white"><Square className="size-8 fill-red-500 text-red-500" /></button>
              ) : (
                <button aria-label={t("rec.start")} onClick={start} disabled={count !== null} className="grid size-20 shrink-0 place-items-center rounded-full border-4 border-white"><span className="size-14 rounded-full bg-red-500" /></button>
              )}
              <div className="flex items-center gap-2">
                <button aria-label={t("rec.flip")} disabled={recording} className="grid size-10 shrink-0 place-items-center rounded-full bg-white/15" onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))}><RefreshCw className="size-4" /></button>
                <button aria-label={t("rec.back")} title={t("rec.back")} disabled={recording} className="grid size-10 shrink-0 place-items-center rounded-full bg-white/15" onClick={() => setStep("script")}><X className="size-4" /></button>
              </div>
            </div>
          </>
        )}

        {step === "review" && (
          <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-center gap-3 bg-gradient-to-t from-black/85 to-transparent px-6 pb-10 pt-16">
            <ErrorText error={error} />
            <Button variant="secondary" onClick={() => { kept = null; setTake(null); setError(null); setStep("camera"); }}><RefreshCw className="size-4" /> {t("rec.retake")}</Button>
            <Button onClick={use}><Video className="size-4" /> {t("rec.use")}</Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl p-6">
      <PageHeader title={t("rec.title")} subtitle={t("rec.subtitle")} />
      <Card className="space-y-4 p-5">
        <div>
          <Label>{t("rec.topic")}</Label>
          <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder={t("rec.topicPh")} />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {([30, 45, 60] as const).map((s) => (
            <button key={s} onClick={() => setSeconds(s)} className={cn("rounded-full px-3 py-1 text-sm", seconds === s ? "bg-brand-600 text-white" : "bg-slate-100")}>{t("rec.seconds", { n: s })}</button>
          ))}
          <Button variant="secondary" onClick={() => writing.start({ topic, seconds })} loading={writing.busy} disabled={topic.trim().length < 2}><Sparkles className="size-4" /> {t("rec.write")}</Button>
        </div>
        <Meanwhile on={writing.busy} />
        <div>
          <Label>{t("rec.hook")}</Label>
          <Input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <Label hint={t("rec.scriptHint")}>{t("rec.script")}</Label>
          <Textarea rows={9} value={script} onChange={(e) => setScript(e.target.value)} />
        </div>
        <ErrorText error={error ?? writing.error} />
        <Button onClick={() => { setError(null); setStep("camera"); }} disabled={!script.trim()}><Camera className="size-4" /> {t("rec.toCamera")}</Button>
      </Card>
    </div>
  );
}
