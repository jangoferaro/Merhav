/**
 * The scene engine (studio phase 6): turns a director's script (data) into frames. Each frame is
 * one SVG drawn from the frame number alone, by the engine's own code: parts from the parts
 * library, moved by verbs from the motion library, set in the film's type, under the shot's camera,
 * joined by its transitions. Nothing the model wrote is ever run.
 *
 * Every object and every piece of type is marked (`data-ad`) so the frame check can measure it:
 * is it on screen, is it clipped, is it big enough to read.
 */

import { poseAt, REST, type Pose, type MotionUse as Use, noise } from "./motions";
import { PARTS, poseTransform, type Colors } from "./parts";
import type { DirectorScript, ObjectUse, Palette, Shot, TypeUse } from "./script";

export const W = 1080;
export const H = 1920;
export const FPS = 30;

const n = (x: number) => +x.toFixed(2);
const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const ease = (p: number) => p * p * (3 - 2 * p);
const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");

/** A colour role of the palette, or the hex itself. */
export function paint(c: string | undefined, pal: Palette, fallback: string) {
  if (!c) return fallback;
  return c.startsWith("#") ? c : (pal as Record<string, string>)[c] ?? fallback;
}

/** When each shot starts: a transition overlaps the end of its shot with the start of the next. */
export function timeline(s: DirectorScript) {
  const starts: number[] = [];
  let t = 0;
  s.shots.forEach((shot, i) => {
    starts.push(t);
    const tr = i < s.shots.length - 1 && shot.transition.kind !== "cut" ? Math.min(shot.transition.seconds, shot.seconds / 2) : 0;
    t += shot.seconds - tr;
  });
  const last = s.shots[s.shots.length - 1];
  return { starts, seconds: starts[starts.length - 1] + last.seconds };
}

/** Hebrew letters with their points kept on them (a point never moves away from its letter). */
export function graphemes(text: string) {
  const out: string[] = [];
  for (const ch of text) {
    if (/[֑-ׇ]/.test(ch) && out.length) out[out.length - 1] += ch;
    else out.push(ch);
  }
  return out;
}

/** The pose values of an object at time t: its start pose, moved toward each change in turn. */
function poseValues(o: ObjectUse, t: number) {
  const part = PARTS[o.part];
  const v: Record<string, number> = Object.fromEntries(Object.entries(part?.pose ?? {}).map(([k, d]) => [k, d.value]));
  Object.assign(v, o.pose);
  for (const c of [...o.poseTo].sort((a, b) => a.at - b.at)) {
    const p = ease(clamp((t - c.at) / c.seconds));
    if (p <= 0) continue;
    for (const [k, to] of Object.entries(c.pose)) v[k] = (v[k] ?? 0) + (to - (v[k] ?? 0)) * p;
  }
  return v;
}

function usesFor(shot: Shot, target: string): Use[] {
  return shot.motion.filter((m) => m.target === target).map((m) => ({ verb: m.verb, start: m.start, seconds: m.seconds, intensity: m.intensity, speed: m.speed, direction: m.direction }));
}

function drawObject(shot: Shot, o: ObjectUse, t: number, pal: Palette) {
  const part = PARTS[o.part];
  if (!part) throw new Error(`unknown part: ${o.part}`);
  const c: Colors = {
    fill: paint(o.colors.fill, pal, part.colors.fill),
    shade: paint(o.colors.shade, pal, part.colors.shade),
    light: paint(o.colors.light, pal, part.colors.light),
    ink: paint(o.colors.ink, pal, part.colors.ink),
  };
  const joint = (name: string, svg: string) => {
    const uses = usesFor(shot, `${o.id}.${name}`);
    if (!uses.length) return svg;
    return `<g transform="${poseTransform(poseAt(uses, t), part.joints[name] ?? [0, 0])}">${svg}</g>`;
  };
  const body = part.draw(c, poseValues(o, t), joint, t);
  const pose = poseAt(usesFor(shot, o.id), t);
  if (pose.opacity <= 0.001) return "";
  const k = o.scale;
  const drawn = `<g data-ad="obj:${esc(o.id)}" transform="translate(${n(o.x * W + pose.dx)} ${n(o.y * H + pose.dy)}) rotate(${n(pose.rot + o.rotate)}) scale(${n(pose.sx * k * (o.flip ? -1 : 1))} ${n(pose.sy * k)})" opacity="${n(pose.opacity)}">${body}</g>`;
  if (o.cropBottom === undefined) return drawn;
  const id = `crop-${o.id.replace(/[^\w-]/g, "")}`;
  return `<defs><clipPath id="${id}"><rect x="-2000" y="-2000" width="${W + 4000}" height="${n(2000 + o.cropBottom * H)}"/></clipPath></defs><g clip-path="url(#${id})">${drawn}</g>`;
}

function drawType(shot: Shot, ty: TypeUse, t: number, pal: Palette) {
  const uses = usesFor(shot, ty.id);
  const fill = paint(ty.color, pal, pal.ink);
  const font = `font-family="Display, Heebo, sans-serif" font-size="${ty.size}" font-weight="${ty.weight}" fill="${fill}" text-anchor="middle" direction="rtl" unicode-bidi="embed"`;
  let whole: Pose;
  let inner: string;
  if (ty.perLetter && uses.length) {
    // Each letter moves on its own; a letter's offset is written as the change from the letter before.
    const letters = graphemes(ty.text);
    const stagger = Math.min(0.08, (Math.max(...uses.map((u) => u.seconds)) * 0.4) / letters.length);
    const poses = letters.map((_, k) => poseAt(uses, t, k, stagger));
    whole = { ...REST, sx: poses[0].sx, sy: poses[0].sy };
    let px = 0;
    let py = 0;
    inner = letters
      .map((ch, k) => {
        const p = poses[k];
        const s = `<tspan dx="${n(p.dx - px)}" dy="${n(p.dy - py)}" rotate="${n(p.rot)}" fill-opacity="${n(p.opacity)}">${esc(ch)}</tspan>`;
        px = p.dx;
        py = p.dy;
        return s;
      })
      .join("");
  } else {
    whole = poseAt(uses, t);
    inner = esc(ty.text);
  }
  if (whole.opacity <= 0.001) return "";
  const pill = ty.box ? `<rect x="${n(-ty.size * (ty.text.length * 0.26 + 0.8))}" y="${n(-ty.size * 1.12)}" width="${n(ty.size * (ty.text.length * 0.52 + 1.6))}" height="${n(ty.size * 1.62)}" rx="${n(ty.size * 0.81)}" fill="${paint("accent", pal, pal.accent)}"/>` : "";
  return `<g data-ad="type:${esc(ty.id)}" transform="translate(${n(ty.x * W + whole.dx)} ${n(ty.y * H + whole.dy)}) rotate(${n(whole.rot)}) scale(${n(whole.sx)} ${n(whole.sy)})" opacity="${n(whole.opacity)}">${pill}<text x="0" y="0" ${font}>${inner}</text></g>`;
}

function setting(shot: Shot, pal: Palette, id: string) {
  const s = shot.setting;
  const a = paint(s.color, pal, pal.bg);
  const b = paint(s.color2, pal, pal.soft);
  if (s.kind === "gradient") return `<defs><linearGradient id="${id}g" x2="0" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="${W}" height="${H}" fill="url(#${id}g)"/>`;
  if (s.kind === "floor") return `<rect width="${W}" height="${H}" fill="${a}"/><rect y="${n(s.floorY * H)}" width="${W}" height="${n(H - s.floorY * H)}" fill="${b}"/>`;
  if (s.kind === "spot") return `<defs><radialGradient id="${id}r" cx="0.5" cy="0.45" r="0.7"><stop offset="0" stop-color="${b}"/><stop offset="1" stop-color="${a}"/></radialGradient></defs><rect width="${W}" height="${H}" fill="url(#${id}r)"/>`;
  return `<rect width="${W}" height="${H}" fill="${a}"/>`;
}

function camera(shot: Shot, t: number) {
  const c = shot.camera;
  const p = ease(clamp(t / shot.seconds));
  const fx = c.focusX * W;
  const fy = c.focusY * H;
  const a = c.amount;
  let k = 1;
  let x = 0;
  let y = 0;
  let r = 0;
  if (c.move === "push-in") k = 1 + 0.3 * a * p;
  else if (c.move === "pull-out") k = 1 + 0.3 * a * (1 - p);
  else if (c.move === "pan-left") x = 160 * a * (0.5 - p) * 2;
  else if (c.move === "pan-right") x = -160 * a * (0.5 - p) * 2;
  else if (c.move === "tilt-up") y = 220 * a * (0.5 - p) * 2 * -1;
  else if (c.move === "tilt-down") y = 220 * a * (0.5 - p) * 2;
  else if (c.move === "shake") {
    x = 18 * a * noise(t * 16, 41);
    y = 14 * a * noise(t * 16, 42);
    r = 0.8 * a * noise(t * 12, 43);
  } else if (c.move === "drift") {
    x = 30 * a * Math.sin(t * 0.7);
    y = 20 * a * Math.sin(t * 0.5 + 1);
  }
  // Moves need room: the shot is drawn a little larger, so a pan never shows its edge.
  const room = c.move.startsWith("pan") || c.move.startsWith("tilt") ? 1 + 0.32 * a : c.move === "shake" || c.move === "drift" ? 1.05 : 1;
  k *= room;
  return `translate(${n(fx + x)} ${n(fy + y)}) rotate(${n(r)}) scale(${n(k)}) translate(${n(-fx)} ${n(-fy)})`;
}

/** One shot at its own time t, under its camera. */
function drawShot(s: DirectorScript, i: number, t: number) {
  const shot = s.shots[i];
  const items = [
    ...shot.objects.map((o) => ({ layer: o.layer, draw: () => drawObject(shot, o, t, s.palette) })),
    ...shot.type.map((ty) => ({ layer: ty.layer, draw: () => drawType(shot, ty, t, s.palette) })),
  ].sort((a, b) => a.layer - b.layer);
  return `<g transform="${camera(shot, t)}">${setting(shot, s.palette, `s${i}`)}${items.map((x) => x.draw()).join("")}</g>`;
}

/** The SVG of frame f. */
export function frameAt(s: DirectorScript, f: number) {
  const T = f / FPS;
  const { starts } = timeline(s);
  let i = 0;
  while (i < starts.length - 1 && T >= starts[i + 1]) i++;
  const shot = s.shots[i];
  const t = T - starts[i];
  // Is the shot before still leaving (a transition into this one)?
  const prev = i > 0 ? s.shots[i - 1] : null;
  const inTr = prev && prev.transition.kind !== "cut" ? Math.min(prev.transition.seconds, prev.seconds / 2) : 0;
  let body: string;
  if (prev && t < inTr) {
    const p = ease(t / inTr);
    const out = drawShot(s, i - 1, T - starts[i - 1]);
    const inn = drawShot(s, i, t);
    const kind = prev.transition.kind;
    const id = `tr${f}`;
    if (kind === "crossfade") body = `${out}<g opacity="${n(p)}">${inn}</g>`;
    else if (kind === "push-left") body = `<g transform="translate(${n(-W * p)} 0)">${out}</g><g transform="translate(${n(W * (1 - p))} 0)">${inn}</g>`;
    else if (kind === "push-right") body = `<g transform="translate(${n(W * p)} 0)">${out}</g><g transform="translate(${n(-W * (1 - p))} 0)">${inn}</g>`;
    else if (kind === "push-up") body = `<g transform="translate(0 ${n(-H * p)})">${out}</g><g transform="translate(0 ${n(H * (1 - p))})">${inn}</g>`;
    else if (kind === "wipe-down") body = `${out}<defs><clipPath id="${id}"><rect width="${W}" height="${n(H * p)}"/></clipPath></defs><g clip-path="url(#${id})">${inn}</g>`;
    else if (kind === "iris") body = `${out}<defs><clipPath id="${id}"><circle cx="${W / 2}" cy="${H / 2}" r="${n(Math.hypot(W, H) * 0.55 * p)}"/></clipPath></defs><g clip-path="url(#${id})">${inn}</g>`;
    else body = p < 0.5 ? `${out}<rect width="${W}" height="${H}" fill="${s.palette.ink}" opacity="${n(p * 2)}"/>` : `${inn}<rect width="${W}" height="${H}" fill="${s.palette.ink}" opacity="${n((1 - p) * 2)}"/>`;
  } else body = drawShot(s, i, t);
  void shot;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${body}</svg>`;
}

/** Every sound of the film at its time in the film. */
export function soundTimeline(s: DirectorScript) {
  const { starts } = timeline(s);
  return s.shots.flatMap((shot, i) => shot.sound.map((x) => ({ ...x, t: starts[i] + x.at, shot: shot.id })));
}

/** The frame in the middle of each shot (after its transition in), and the last frame: what a reviewer looks at. */
export function keyFrames(s: DirectorScript) {
  const { starts, seconds } = timeline(s);
  const mids = s.shots.map((shot, i) => Math.round((starts[i] + Math.min(shot.seconds * 0.6, shot.seconds - 0.2)) * FPS));
  return [...mids.slice(0, -1), Math.round((seconds - 0.1) * FPS)];
}
