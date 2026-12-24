import { forwardRef, useImperativeHandle, useRef, useState } from "react";
import { Pause, Play } from "lucide-react";
import { useI18n } from "../lib/i18n";
import { cn } from "./ui";

export type Player = { /** Play from this second (to `till`). */ from: (s: number, till?: number) => void };

/**
 * A video of the owner's, as it will come out. The browser's own controls would be turned round together with a mirror
 * picture, so it has its own: a press plays and stops, and the line under it shows how far it is.
 */
export const TakeVideo = forwardRef<Player, { src: string; flip?: boolean; fit?: string; className?: string; onBroken?: () => void }>(function TakeVideo({ src, flip, fit = "object-contain", className, onBroken }, ref) {
  const { t } = useI18n();
  const video = useRef<HTMLVideoElement>(null), till = useRef(Infinity);
  const [on, setOn] = useState(false), [far, setFar] = useState(0);
  const play = () => void video.current?.play().catch(() => {});
  useImperativeHandle(ref, () => ({
    from(s, to = Infinity) {
      if (!video.current) return;
      video.current.currentTime = s;
      till.current = to;
      play();
    },
  }));
  const press = () => {
    if (!video.current) return;
    till.current = Infinity;
    if (video.current.paused) play();
    else video.current.pause();
  };
  return (
    <div className={cn("relative overflow-hidden bg-black", className)}>
      <video
        ref={video}
        src={src}
        playsInline
        preload="metadata"
        className={cn("size-full", fit, flip && "-scale-x-100")}
        onPlay={() => setOn(true)}
        onPause={() => setOn(false)}
        onError={onBroken}
        onTimeUpdate={(e) => {
          const v = e.currentTarget;
          if (v.currentTime >= till.current) v.pause();
          // A take straight from the camera does not know its own length yet.
          setFar(Number.isFinite(v.duration) && v.duration ? v.currentTime / v.duration : 0);
        }}
      />
      <button type="button" onClick={press} aria-label={t(on ? "video.pause" : "video.play")} className="absolute inset-0 grid place-items-center">
        <span className={cn("grid size-16 place-items-center rounded-full bg-black/55 text-white transition-opacity", on && "opacity-0")}>{on ? <Pause className="size-7" /> : <Play className="size-7 translate-x-0.5 fill-current" />}</span>
      </button>
      {far > 0 && <span dir="ltr" className="absolute inset-x-0 bottom-0 h-1 bg-white/25" aria-hidden><span className="block h-full bg-orange" style={{ width: `${far * 100}%` }} /></span>}
    </div>
  );
});
