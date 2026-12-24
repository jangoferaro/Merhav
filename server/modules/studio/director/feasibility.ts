/**
 * The feasibility check (studio phase 6): before a frame is drawn, every part, joint, motion and
 * sound the script asks for is looked up. What the engine cannot do is named, never swapped
 * quietly for plain type: the script goes back to the director to be adapted, and a film whose
 * essential element still cannot be made is not produced.
 *
 * The one thing that may be taken out without the director is a non-essential sound with no
 * source, and only out loud: it is listed in the film's report as removed.
 */

import { VERBS } from "./motions";
import { PARTS } from "./parts";
import { sourceOf } from "./sound";
import { timeline } from "./compile";
import type { DirectorScript } from "./script";

export type Issue = {
  shot: string;
  kind: "part" | "joint" | "verb" | "verb-target" | "target" | "pose" | "sound" | "focus" | "timing" | "end" | "length" | "duplicate";
  what: string;
  essential: boolean;
  /** In words, for the director and for the report. */
  detail: string;
};

export function check(s: DirectorScript): Issue[] {
  const out: Issue[] = [];
  const add = (i: Issue) => out.push(i);
  for (const shot of s.shots) {
    const objects = new Map(shot.objects.map((o) => [o.id, o]));
    const types = new Map(shot.type.map((t) => [t.id, t]));
    const ids = [...shot.objects.map((o) => o.id), ...shot.type.map((t) => t.id)];
    for (const id of new Set(ids.filter((x, i) => ids.indexOf(x) !== i))) add({ shot: shot.id, kind: "duplicate", what: id, essential: true, detail: `two elements share the id "${id}"` });
    for (const o of shot.objects) {
      const part = PARTS[o.part];
      if (!part) {
        add({ shot: shot.id, kind: "part", what: o.part, essential: o.essential, detail: `no part "${o.part}" in the parts library (needed for: ${o.why})` });
        continue;
      }
      for (const k of [...Object.keys(o.pose), ...o.poseTo.flatMap((c) => Object.keys(c.pose))]) {
        if (!Object.hasOwn(part.pose, k)) add({ shot: shot.id, kind: "pose", what: `${o.id}.${k}`, essential: o.essential, detail: `part "${o.part}" has no pose value "${k}" (it has: ${Object.keys(part.pose).join(", ") || "none"})` });
      }
    }
    for (const m of shot.motion) {
      const verb = VERBS[m.verb];
      const [id, joint] = m.target.split(".");
      const obj = objects.get(id);
      const ty = types.get(id);
      const essential = obj?.essential ?? ty?.essential ?? true;
      if (!obj && !ty) {
        add({ shot: shot.id, kind: "target", what: m.target, essential: true, detail: `motion "${m.verb}" moves "${m.target}", which is not in the shot` });
        continue;
      }
      if (joint !== undefined && (!obj || !PARTS[obj.part] || !Object.hasOwn(PARTS[obj.part].joints, joint))) {
        add({ shot: shot.id, kind: "joint", what: m.target, essential, detail: `"${id}" has no joint "${joint}"${obj && PARTS[obj.part] ? ` (it has: ${Object.keys(PARTS[obj.part].joints).join(", ") || "none"})` : ""}` });
        continue;
      }
      if (!verb) {
        add({ shot: shot.id, kind: "verb", what: m.verb, essential, detail: `no motion "${m.verb}" in the motion library (on "${m.target}")` });
        continue;
      }
      const kind = joint !== undefined ? "joint" : obj ? "object" : "text";
      if (!verb.on.includes(kind)) add({ shot: shot.id, kind: "verb-target", what: `${m.verb}→${m.target}`, essential, detail: `motion "${m.verb}" works on ${verb.on.join("/")}, not on a ${kind}` });
      if (m.start >= shot.seconds) add({ shot: shot.id, kind: "timing", what: `${m.verb}→${m.target}`, essential: false, detail: `starts at ${m.start}s, after the shot ends (${shot.seconds}s)` });
    }
    for (const x of shot.sound) {
      if (!sourceOf(x.sound)) add({ shot: shot.id, kind: "sound", what: x.sound, essential: x.essential, detail: `no source for the sound "${x.sound}" (${x.describe})` });
      if (x.at >= shot.seconds) add({ shot: shot.id, kind: "timing", what: x.sound, essential: x.essential, detail: `sound at ${x.at}s, after the shot ends (${shot.seconds}s)` });
    }
    if (!objects.has(shot.composition.focus) && !types.has(shot.composition.focus)) add({ shot: shot.id, kind: "focus", what: shot.composition.focus, essential: false, detail: `the focus "${shot.composition.focus}" is not in the shot` });
  }
  const last = s.shots[s.shots.length - 1];
  for (const role of ["brand", "cta"] as const) {
    if (!last.type.some((t) => t.role === role)) add({ shot: last.id, kind: "end", what: role, essential: true, detail: `the last shot has no ${role === "brand" ? "business name" : "action"}` });
  }
  const { seconds } = timeline(s);
  if (seconds < 6 || seconds > 20) add({ shot: "-", kind: "length", what: `${seconds.toFixed(1)}s`, essential: true, detail: `the film is ${seconds.toFixed(1)}s long; it must be 6-20s` });
  return out;
}

/** Only non-essential sounds with no source are left: they may be taken out, and are listed. */
export function onlyRemovable(issues: Issue[]) {
  return issues.length > 0 && issues.every((i) => i.kind === "sound" && !i.essential);
}

/** The script without the non-essential sounds that have no source, and what was taken out. */
export function removeUnavailableSounds(s: DirectorScript): { script: DirectorScript; removed: string[] } {
  const removed: string[] = [];
  const script = {
    ...s,
    shots: s.shots.map((shot) => ({
      ...shot,
      sound: shot.sound.filter((x) => {
        if (sourceOf(x.sound) || x.essential) return true;
        removed.push(`${shot.id}: ${x.sound} (${x.describe})`);
        return false;
      }),
    })),
  };
  return { script, removed };
}
