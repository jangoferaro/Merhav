import { useState } from "react";
import { Link } from "wouter";
import { Check } from "lucide-react";
import { CHECKED, PAID, payback, worth, type Paid } from "@shared/worth";

const nis = (n: number) => `₪${Math.abs(n).toLocaleString("en-US")}`;
const digits = (s: string) => Number(s.replace(/[^\d]/g, "").slice(0, 6));

/** What they pay today against what it costs here, in their own numbers. When it doesn't save, it says so. */
export function Worth() {
  const [on, setOn] = useState<Record<Paid["key"], boolean>>({ secretary: true, posts: true, design: true, site: true, phone: true, booking: true });
  const [sum, setSum] = useState(() => Object.fromEntries(PAID.map((p) => [p.key, p.month])) as Record<Paid["key"], number>);
  const [customer, setCustomer] = useState(250);
  const r = worth(Object.fromEntries(PAID.filter((p) => on[p.key]).map((p) => [p.key, sum[p.key]])));
  const back = payback(r.ours, customer);
  const money = "w-24 rounded-lg bg-white px-3 py-2 text-center text-lg font-bold tabular-nums ring-1 ring-forest/20 outline-none focus-visible:ring-2 focus-visible:ring-orange";
  return (
    <section id="worth" className="scroll-mt-6 bg-white px-6 py-20 md:py-28">
      <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-[1.15fr_1fr] md:items-start md:gap-14">
        <div>
          <h2 data-reveal className="text-4xl font-bold md:text-5xl">על מה אתם משלמים היום?</h2>
          <ul className="mt-9 space-y-3">
            {PAID.map((p) => (
              <li key={p.key} className={`flex items-center gap-3 rounded-2xl bg-cream p-4 transition duration-200 ${on[p.key] ? "" : "opacity-60"}`}>
                <button type="button" role="switch" aria-checked={on[p.key]} aria-label={p.name} onClick={() => setOn({ ...on, [p.key]: !on[p.key] })} className="flex min-w-0 flex-1 items-center gap-3 py-1 text-start">
                  <span className={`grid size-7 shrink-0 place-items-center rounded-lg ${on[p.key] ? "bg-forest text-cream" : "ring-2 ring-inset ring-forest/40"}`}>{on[p.key] && <Check className="size-4" aria-hidden />}</span>
                  <span className="min-w-0">
                    <span className="block text-lg font-bold leading-tight">{p.name}</span>
                    <span className="mt-0.5 block text-sm text-ink/70">אצלנו: {p.here}</span>
                  </span>
                </button>
                <input aria-label={`${p.name}, שקלים בחודש`} inputMode="numeric" dir="ltr" value={nis(sum[p.key])} onFocus={(e) => e.target.select()} onChange={(e) => (setSum({ ...sum, [p.key]: digits(e.target.value) }), setOn({ ...on, [p.key]: true }))} className={money} />
              </li>
            ))}
          </ul>
          <details className="mt-4 text-ink/75">
            <summary className="cursor-pointer py-1 font-bold">מאיפה המספרים?</summary>
            <p className="mt-2">אלה מחירים שפורסמו בישראל, ונבדקו ב-{CHECKED}. שנו אותם למה שאתם משלמים.</p>
            <ul className="mt-2 list-disc space-y-1 ps-5">{PAID.map((p) => <li key={p.key}>{p.from}</li>)}</ul>
          </details>
        </div>

        <div className="rounded-3xl bg-forest p-7 text-cream md:sticky md:top-8 md:p-9" aria-live="polite">
          <dl className="space-y-2 text-lg">
            <div className="flex justify-between gap-4"><dt>היום</dt><dd className="font-bold tabular-nums" dir="ltr">{nis(r.today)}</dd></div>
            <div className="flex justify-between gap-4"><dt>אצלנו, מסלול {r.plan === "pro" ? "Pro" : "Starter"}</dt><dd className="font-bold tabular-nums" dir="ltr">{nis(r.ours)}</dd></div>
          </dl>
          <div className="mt-6 border-t border-cream/20 pt-6">
            {r.left > 0 ? (
              <>
                <p className="text-lg">נשארים אצלכם בכל שנה</p>
                <p className="mt-1 text-6xl font-bold tabular-nums text-orange md:text-7xl"><bdi dir="ltr">{nis(r.left * 12)}</bdi></p>
                <p className="mt-2 text-cream/80">{nis(r.left)} בכל חודש</p>
              </>
            ) : (
              <p className="text-2xl font-bold leading-snug">על זה לא נחסוך לכם כסף. אנחנו נענה למי שכתב כשהייתם סגורים.</p>
            )}
          </div>
          <div className="mt-6 border-t border-cream/20 pt-6">
            <label className="flex items-center justify-between gap-4 text-lg">
              <span>כמה משאיר אצלכם לקוח אחד?</span>
              <input inputMode="numeric" dir="ltr" value={nis(customer)} onFocus={(e) => e.target.select()} onChange={(e) => setCustomer(digits(e.target.value))} className={`${money} shrink-0 text-ink`} />
            </label>
            {back !== null && <p className="mt-4 text-2xl font-bold leading-snug text-lavender">{back === 1 ? "לקוח אחד בחודש, והמסלול החזיר את עצמו." : `${back} לקוחות בחודש, והמסלול החזיר את עצמו.`}</p>}
          </div>
          <Link href="/register" className="mt-7 flex w-full items-center justify-center rounded-lg bg-orange px-6 py-3.5 text-lg font-bold text-ink transition duration-200 hover:-translate-y-0.5">מתחילים בחינם</Link>
        </div>
      </div>
    </section>
  );
}
