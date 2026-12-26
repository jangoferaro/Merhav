import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { Check } from "lucide-react";
import { motionOff } from "../lib/motion";
import { MuseMark } from "./Muse";

/** Told on the home page only once the connection is open to everybody (MUSE=on): the server marks the page. */
export const museTold = () => typeof document !== "undefined" && document.documentElement.dataset.muse === "on";

/** A post the way our designer makes one: flat colour, one idea. A bakery's Friday: the sun that comes up is the loaf. */
function Post({ up }: { up: boolean }) {
  return (
    <div className="relative aspect-[5/4] overflow-hidden rounded-2xl bg-orange" role="img" aria-label="פוסט לדוגמה של מאפייה: חלות חמות, שישי בשבע">
      <svg viewBox="0 0 500 400" preserveAspectRatio="xMidYMax slice" className="absolute inset-0 size-full" aria-hidden>
        <rect y="292" width="500" height="108" fill="#193d33" />
        <g fill="#ffd9a8">
          <rect x="66" y="262" width="394" height="50" rx="24" />
          <ellipse cx="116" cy="284" rx="62" ry="50" transform="rotate(-24 116 284)" />
          <ellipse cx="190" cy="258" rx="70" ry="58" transform="rotate(-24 190 258)" />
          <ellipse cx="272" cy="248" rx="74" ry="62" transform="rotate(-20 272 248)" />
          <ellipse cx="352" cy="262" rx="68" ry="56" transform="rotate(-14 352 262)" />
          <ellipse cx="416" cy="286" rx="54" ry="44" transform="rotate(-8 416 286)" />
        </g>
        <g fill="none" stroke="#c4581f" strokeWidth="9" strokeLinecap="round">
          <path d="M150 212 C176 236 184 276 168 316" />
          <path d="M228 192 C256 220 262 268 244 312" />
          <path d="M314 194 C338 224 342 272 324 314" />
          <path d="M388 224 C404 248 406 284 392 314" />
        </g>
        <rect y="312" width="500" height="88" fill="#193d33" />
      </svg>
      <p className="absolute start-6 top-5 text-4xl font-bold leading-none text-ink sm:text-5xl" aria-hidden>חלות חמות</p>
      <p className="absolute bottom-5 start-6 text-2xl font-bold text-cream" aria-hidden>שישי, משבע בבוקר</p>
      <span className={`absolute bottom-5 end-5 inline-flex items-center gap-1.5 rounded-full bg-cream px-3.5 py-1.5 font-bold text-forest transition duration-300 ${up ? "scale-100 opacity-100" : "scale-75 opacity-0"}`} aria-hidden><Check className="size-4" /> באוויר</span>
    </div>
  );
}

const Line = ({ from, children, on = true }: { from: "bee" | "muse"; children: React.ReactNode; on?: boolean }) => (
  <div className={`flex items-end gap-3 transition duration-300 ${on ? "translate-y-0 opacity-100" : "translate-y-3 opacity-0"}`} aria-hidden={!on}>
    <span className={`grid size-12 shrink-0 place-items-center rounded-full ${from === "bee" ? "bg-lavender" : "bg-white ring-1 ring-forest/15"}`}>{from === "bee" ? <img src="/brand/beesness/bee.svg" alt="" className="size-9 object-contain" /> : <MuseMark className="size-7" />}</span>
    <p className={`rounded-2xl px-4 py-2.5 text-lg ${from === "bee" ? "rounded-es-sm bg-lavender" : "rounded-es-sm bg-white ring-1 ring-forest/15"}`}>{children}</p>
  </div>
);

/** The visitor gives the approval, and sees what follows. An example, and it says so. */
export function MuseHome() {
  const [at, setAt] = useState<"asks" | "goes" | "up">("asks");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  const approve = () => {
    setAt("goes");
    timer.current = setTimeout(() => setAt("up"), motionOff() ? 0 : 1400);
  };
  return (
    <section id="muse" className="scroll-mt-6 bg-lavender px-6 py-20 md:py-28">
      <div className="mx-auto grid max-w-6xl items-center gap-12 md:grid-cols-[1.05fr_1fr] md:gap-16">
        <div>
          <h2 data-reveal className="text-4xl font-bold leading-tight md:text-6xl">הצוות מכין.<br />אתם מאשרים.<br /><span lang="en">Muse</span> מפרסם.</h2>
          <p data-reveal className="mt-6 max-w-lg text-xl leading-relaxed text-ink/80">מחברים פעם אחת את Muse, הסוכן האישי של Meta, לצוות שלכם. הוא לוקח את הפוסט המוכן ומעלה אותו אצלכם, רק אחרי שאמרתם כן.</p>
          <Link href="/register" data-reveal className="mt-8 inline-flex min-h-14 items-center justify-center gap-3 rounded-lg bg-white px-7 py-3.5 text-xl font-bold text-ink shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-lg max-sm:w-full">
            <MuseMark className="size-7" /><span lang="en" dir="ltr">Connect to Muse</span>
          </Link>
          <p className="mt-3 text-ink/75">פותחים חשבון בחינם, ומחברים.</p>
          <p className="mt-8 max-w-lg text-sm leading-relaxed text-ink/70">Muse הוא מוצר של Meta, ואין בינינו קשר עסקי. צריך חשבון Muse משלכם, מגיל 18. לאן הוא יכול לפרסם תלוי בחיבורים שפתוחים אצלכם ב-Muse.</p>
        </div>
        <div data-nosnippet className="rounded-3xl bg-cream p-5 sm:p-7">
          <div className="space-y-4">
            <Line from="bee">הפוסט לשישי מוכן. מאשרים?</Line>
            <Post up={at === "up"} />
            <div className="flex min-h-14 items-center" aria-live="polite">
              {at === "asks" ? (
                <button type="button" onClick={approve} className="min-h-14 w-full rounded-lg bg-forest px-6 text-xl font-bold text-cream transition duration-200 hover:-translate-y-0.5">כן, שיעלה</button>
              ) : (
                <Line from="muse">{at === "goes" ? "קיבלתי. מעלה עכשיו." : "עלה. הנה הפוסט שלכם."}</Line>
              )}
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between text-sm text-ink/70">
            <span>הדגמה</span>
            <button type="button" onClick={() => (clearTimeout(timer.current), setAt("asks"))} className={`min-h-8 font-bold underline underline-offset-4 ${at === "up" ? "" : "invisible"}`}>שוב</button>
          </div>
        </div>
      </div>
    </section>
  );
}
