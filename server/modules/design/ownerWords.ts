/**
 * 7D.4: what the owner actually wrote in this turn, for checks that may trust it.
 *
 * 7D.3 found that a price the owner wrote in the request ("€120", "49 ש"ח") was blocked as made up, because the
 * check only knew the business's price list. The owner's own words are a source. They are taken from the turn
 * itself (set by runAgentTurn when the owner is the one asking), never from text a model wrote, so a model cannot
 * make a price "the owner's" by writing it into a tool's input.
 */
import { AsyncLocalStorage } from "node:async_hooks";

const store = new AsyncLocalStorage<{ text: string; photos: string[]; since?: number }>();

/**
 * photos: the media ids the code saved from the owner's own pictures in this turn (keepOwnerPhotos), never a model's.
 * since: when the owner's request (this turn) started, so the work of this request can be told from earlier work
 * (requestPlan.ts).
 */
export function withOwnerWords<T>(text: string, fn: () => Promise<T>, photos: string[] = [], since?: number): Promise<T> {
  return store.run({ text: text.slice(0, 20_000), photos: photos.slice(0, 4), ...(since != null ? { since } : {}) }, fn);
}
/** When this owner's request started (undefined outside an owner's turn, or when the caller did not say). */
export const ownerTurnStart = () => store.getStore()?.since;
export const ownerWords = () => store.getStore()?.text ?? "";
/** T15: the owner's photos of this turn, as the code saved them (empty outside an owner's turn). */
export const ownerTurnPhotos = () => store.getStore()?.photos ?? [];
