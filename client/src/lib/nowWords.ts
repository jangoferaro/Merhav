import { doing } from "@shared/doing";
import { fmtWhen, hasKey, type MessageKey } from "@shared/i18n";
import type { NowDone, NowKind, NowNext, NowRun, NowWorker } from "@shared/now";
import { useI18n } from "./i18n";
import type { Ask } from "./now";

/** The name a person goes by, without their role. */
export const first = (name: string) => name.split(" · ")[0];
/** A file's name or someone's words inside a sentence: they read in their own direction and leave the sentence in its. */
export const apart = (s: string) => s && `\u2068${s}\u2069`;

/** The words for what is on the board, for the bar and for whoever else shows it (the office, the gallery, a page that waits). */
export function useNowWords() {
  const { t, locale } = useI18n();
  const say = (kind: string, how: "run" | "done" | "fail", who = "") => t(`now.${how}.${kind}` as MessageKey, { who: who ? first(who) : t("now.team") });
  // "Your request" to whoever asked; "a request" to everyone else in the business.
  const about = (r: { kind: NowKind; mine: boolean }, how: "run" | "done" | "fail", who = "") =>
    (r.kind === "talk" || r.kind === "brain") && !r.mine ? say("request", how, r.kind === "brain" ? t("nav.brain") : who) : say(r.kind, how, who);
  /** What someone does this moment: a step of the work, or the tool they use. */
  const act = (w: NowWorker) => (hasKey(w.does) ? t(w.does) : w.tool ? t(doing(w.tool)) : w.task || t("doing.work"));
  return {
    act,
    /** Everyone who is on it, in their order. A talk is led by whoever was asked: when no colleague is at it, they are, and what the others came back with is theirs to put together. */
    people: (r: NowRun): NowWorker[] =>
      r.who && (r.kind === "talk" || r.kind === "customer" || r.kind === "routine") && !r.workers.some((x) => x.state === "working")
        ? [...r.workers, { ...r.who, state: "working", does: r.stage || (r.tool || !r.workers.length ? "" : "office.gathers"), tool: r.tool, task: r.kind === "routine" ? r.title : "" }]
        : r.workers,
    part: (r: NowRun) => (r.part && r.part.of > 1 ? t("now.file.of", { n: r.part.n, all: r.part.of }) : ""),
    run: (r: NowRun) => about(r, "run", r.who?.name),
    end: (d: NowDone) => about(d, d.ok ? "done" : "fail", d.who),
    /** Why it did not work, for whoever asked. */
    why: (d: NowDone) => d.error || (d.cut ? t("now.cut") : ""),
    /** What this window itself has in the air. */
    ask: (a: Ask) => {
      const how = !a.ended ? "run" : a.ok ? "done" : "fail";
      return a.file ? `${t(`now.${how}.file`)}: ${apart(a.file.name)}` : t(`now.${how}.other`);
    },
    far: ({ file }: Ask) => (!file ? "" : file.part >= 1 ? t("now.file.arrived") : [file.of > 1 ? t("now.file.of", { n: file.n, all: file.of }) : "", `${Math.floor(file.part * 100)}%`, file.waits ? t("now.file.waits") : ""].filter(Boolean).join(" · ")),
    /** What exactly happens in it this moment. */
    step: (r: NowRun) => {
      const busy = r.workers.filter((w) => w.state === "working");
      if (busy.length > 1) return busy.map((w) => first(w.name) || act(w)).join(", ");
      if (busy[0]) return [first(busy[0].name), act(busy[0])].filter(Boolean).join(": ");
      return hasKey(r.stage) ? t(r.stage) : r.tool ? t(doing(r.tool)) : "";
    },
    channel: (r: NowRun) => (r.channel && r.channel !== "web" && hasKey(`channel.${r.channel}`) ? t(`channel.${r.channel}` as MessageKey) : ""),
    for: (ms: number) => {
      const min = Math.floor(ms / 60e3);
      return min < 1 ? t("now.for.moment") : min < 60 ? t("now.for.min", { n: min }) : t("now.for.hours", { h: Math.floor(min / 60), m: String(min % 60).padStart(2, "0") });
    },
    ago: (at: number, clock: number) => {
      const min = Math.floor((clock - at) / 60e3);
      return min < 1 ? t("now.ago.moment") : min < 60 ? t("now.ago.min", { n: min }) : fmtWhen(locale, at, clock);
    },
    when: (at: number, clock: number) => fmtWhen(locale, at, clock),
    next: (n: NowNext) => t(`now.next.${n.kind}` as MessageKey),
    where: (n: NowNext) => n.where.map((w) => (hasKey(`now.where.${w}`) ? t(`now.where.${w}` as MessageKey) : w)).join(", "),
  };
}
