import { useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { Camera, Minus, Plus, RefreshCw, Sparkles, Square, Video } from "lucide-react";
import { api } from "../lib/api";
import { useI18n } from "../lib/i18n";
import { Button, Card, ErrorText, Input, Label, PageHeader, Textarea, cn } from "../components/ui";

type Step = "script" | "camera" | "review" | "upload";

/**
 * Film it here: a script written for the owner, the phone's camera with a teleprompter close to the
 * lens, and the take goes straight to the studio, where it becomes a captioned Reel by itself.
 * A web page, not an app: it works on any phone, nothing to install.
 */
export default function Record() {
  const { t, info } = useI18n();
  const [, go] = useLocation();
  const [step, setStep] = useState<Step>("script");
  const [topic, setTopic] = useState("");
  const [seconds, setSeconds] = useState<30 | 45 | 60>(45);
  const [title, setTitle] = useState("");
  const [script, setScript] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [speed, setSpeed] = useState(3);
  const [count, setCount] = useState<number | null>(null);
  const [recording, setRecording] = useState(false);
  const [take, setTake] = useState<{ blob: Blob; url: string } | null>(null);
  const [pct, setPct] = useState(0);
  const preview = useRef<HTMLVideoElement>(null);
  const prompter = useRef<HTMLDivElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  const write = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ title: string; lines: string[] }>("/api/studio/scripts", { method: "POST", body: { topic, seconds } });
      setTitle(r.title);
      setScript(r.lines.join("\n"));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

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

  const use = () => {
    if (!take) return;
    setStep("upload");
    setPct(0);
    const xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/studio/videos");
    xhr.withCredentials = true;
    xhr.setRequestHeader("Content-Type", take.blob.type || "video/mp4");
    xhr.setRequestHeader("X-File-Name", encodeURIComponent(`${title || t("rec.take")}.${take.blob.type.includes("webm") ? "webm" : "mp4"}`));
    xhr.setRequestHeader("X-Auto-Clip", encodeURIComponent(title));
    xhr.upload.onprogress = (e) => e.lengthComputable && setPct(Math.round((e.loaded / e.total) * 100));
    xhr.onload = () => {
      if (xhr.status >= 400) {
        setStep("review");
        try {
          setError((JSON.parse(xhr.responseText) as { error: string }).error);
        } catch {
          setError(t("video.failed"));
        }
        return;
      }
      go("/studio");
    };
    xhr.onerror = () => {
      setStep("review");
      setError(t("video.failed"));
    };
    xhr.send(take.blob);
  };

  if (step === "camera" || step === "review" || step === "upload") {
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
            <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-4 bg-gradient-to-t from-black/80 to-transparent px-6 pb-10 pt-16">
              <div className="flex items-center gap-2">
                <button aria-label={t("rec.slower")} className="grid size-10 place-items-center rounded-full bg-white/15" onClick={() => setSpeed((s) => Math.max(1, s - 1))}><Minus className="size-4" /></button>
                <span className="w-8 text-center text-sm tabular-nums">{speed}</span>
                <button aria-label={t("rec.faster")} className="grid size-10 place-items-center rounded-full bg-white/15" onClick={() => setSpeed((s) => Math.min(10, s + 1))}><Plus className="size-4" /></button>
              </div>
              {recording ? (
                <button aria-label={t("rec.stop")} onClick={stop} className="grid size-20 place-items-center rounded-full border-4 border-white"><Square className="size-8 fill-red-500 text-red-500" /></button>
              ) : (
                <button aria-label={t("rec.start")} onClick={start} disabled={count !== null} className="grid size-20 place-items-center rounded-full border-4 border-white"><span className="size-14 rounded-full bg-red-500" /></button>
              )}
              <div className="flex items-center gap-2">
                <button aria-label={t("rec.flip")} disabled={recording} className="grid size-10 place-items-center rounded-full bg-white/15" onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))}><RefreshCw className="size-4" /></button>
                <button className="rounded-full bg-white/15 px-3 py-2 text-sm" disabled={recording} onClick={() => setStep("script")}>{t("rec.back")}</button>
              </div>
            </div>
          </>
        )}

        {step === "review" && (
          <div className="absolute inset-x-0 bottom-0 flex flex-wrap items-center justify-center gap-3 bg-gradient-to-t from-black/85 to-transparent px-6 pb-10 pt-16">
            <ErrorText error={error} />
            <Button variant="secondary" onClick={() => { setTake(null); setError(null); setStep("camera"); }}><RefreshCw className="size-4" /> {t("rec.retake")}</Button>
            <Button onClick={use}><Video className="size-4" /> {t("rec.use")}</Button>
          </div>
        )}
        {step === "upload" && (
          <div className="absolute inset-0 grid place-items-center bg-black/70 text-xl font-semibold">{t("video.uploading", { pct })}</div>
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
          <Button variant="secondary" onClick={write} loading={busy} disabled={topic.trim().length < 2 || busy}><Sparkles className="size-4" /> {t("rec.write")}</Button>
        </div>
        <div>
          <Label>{t("rec.hook")}</Label>
          <Input value={title} maxLength={80} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div>
          <Label hint={t("rec.scriptHint")}>{t("rec.script")}</Label>
          <Textarea rows={9} value={script} onChange={(e) => setScript(e.target.value)} />
        </div>
        <ErrorText error={error} />
        <Button onClick={() => { setError(null); setStep("camera"); }} disabled={!script.trim()}><Camera className="size-4" /> {t("rec.toCamera")}</Button>
      </Card>
    </div>
  );
}
