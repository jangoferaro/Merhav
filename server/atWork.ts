import { AsyncLocalStorage } from "node:async_hooks";

/**
 * What is being done this very moment: said at the very place in the code where it is done (a text is being written, a
 * picture is being made), and heard by whoever shows it (modules/now.ts). Nothing has to be handed on for it from one
 * function to the next. Where nobody listens nothing happens, and no work ever depends on it.
 */
export type Heard = {
  /** What is begun now, by its name in the code. None: what was being done is over, and that is all that is known. */
  step: string;
  /** What comes after it, as far as that is known already. */
  next: string[];
  /** Which of several who are at it side by side. */
  who: string;
  /** What was being done did not work out, and the work goes on without it. */
  fell: boolean;
  /** One of several alike, made one after the other: the second of three posts. */
  part?: { n: number; of: number };
};
type Listener = (h: Heard) => void;
const scope = new AsyncLocalStorage<Listener>();

const say = (h: Partial<Heard>) => {
  try {
    scope.getStore()?.({ step: "", next: [], who: "", fell: false, ...h });
  } catch (e) {
    console.error("at work:", (e as Error).message);
  }
};
/** This is begun now; `next`, when it is known what follows. Every request to a model says its own name by itself (llm.ts). */
export const at = (step: string, ...next: string[]) => say({ step, next });
export const through = () => say({});
export const fell = () => say({ fell: true });
export const part = (n: number, of: number) => say({ part: { n, of } });

/** Whatever is said while this goes on, `by` hears. */
export const heard = <T>(by: Listener, work: () => T): T => scope.run(by, work);
/** The same for one of several who are at it side by side: what is said here is theirs (of one inside the other, the inner one's). */
export const as = <T>(who: string, work: () => T): T => {
  const by = scope.getStore();
  return by ? scope.run((h) => by({ ...h, who: h.who || who }), work) : work();
};
/** Something that goes on by itself from here, and is shown by itself: it is no part of what it was asked in. */
export const apart = <T>(work: () => T): T => scope.run(() => {}, work);
