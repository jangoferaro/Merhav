import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LastTalk, NowRun } from "@shared/now";
import type { ChatMessage } from "../components/Chat";
import { api } from "./api";
import { useNow } from "./now";

/** Words for the team written on another page (the home page): the office takes them when it opens, and sends them. */
let brought = "";
export const bring = (words: string) => void (brought = words);
export const takeBrought = () => {
  const words = brought;
  brought = "";
  return words;
};

/** What a post is to be about, chosen on another page: the studio opens with it written in the box. */
let asked = "";
export const bringAsk = (words: string) => void (asked = words);
export const takeAsk = () => {
  const words = asked;
  asked = "";
  return words;
};

/**
 * The last talk with an agent (or the business brain), found again when its page opens: what was said, a question that is
 * being answered this moment with the answer so far, or one that was never answered and why. `at` is where to ask for it.
 */
export function useTalk(at: string | undefined) {
  const { now, skew } = useNow(true);
  const [talk, setTalk] = useState<LastTalk | null | undefined>(undefined);
  /** Grows with every fresh start of the chat, so it begins from what stands here. */
  const [round, setRound] = useState(0);
  const looked = useRef(0);
  /** The page's own chat is at work: what it shows is newer than anything asked for here. */
  const [own, setOwn] = useState(false);

  const read = useCallback(async () => {
    const t = await api<LastTalk | null>(at!).catch(() => null);
    looked.current = Date.now();
    return t;
  }, [at]);
  useEffect(() => {
    if (!at) return;
    let left = false;
    void read().then((t) => !left && setTalk(t));
    return () => void (left = true);
  }, [at, read]);

  // Asked before this page opened, and not answered yet: followed on the board until it is.
  const waiting = !own && !!talk?.asking && !talk.error && !talk.cut;
  const live = waiting ? (now?.running.find((r) => r.conversation === talk.id) ?? null) : null;
  const arrived = now ? now.at + skew : 0;
  useEffect(() => {
    if (!waiting || live) return;
    // No longer (or not yet) on a board that is newer than what was read here: the answer is there, or about to be.
    const id = setTimeout(async () => setTalk(await read()), arrived > looked.current ? 150 : 1500);
    return () => clearTimeout(id);
  }, [waiting, live, arrived, read, talk]);

  const found = useMemo((): ChatMessage[] => (talk ? [...talk.messages, ...(talk.asking ? [{ role: "user" as const, text: talk.asking, tools: [] }] : [])] : []), [talk]);
  // Once this page's own chat has begun, it knows best what was said: nothing is put over it any more.
  const past = !!talk && !talk.open && talk.messages.length > 0;
  const kept = useRef({ found, past });
  if (!own) kept.current = { found, past };
  return {
    loading: !!at && talk === undefined,
    id: talk?.id,
    /** For the chat (components/Chat.tsx), which starts afresh with every `round`. */
    round,
    chat: {
      initial: kept.current.found,
      conversationId: talk?.open ? talk.id : undefined,
      live: waiting ? { text: live?.text ?? talk.run?.text ?? "", run: live } : null,
      retry: !own && talk?.asking && (talk.error || talk.cut) ? { words: talk.asking, why: talk.error } : null,
      /** The next words begin a new talk: this one is from another day. */
      past: kept.current.past,
    },
    /** The run that goes on in it now, or the last one: who was on it, and what they handed to whom. */
    run: ((talk && now?.running.find((r) => r.conversation === talk.id)) || talk?.run || null) as NowRun | null,
    started: () => setOwn(true),
    /** The page's own turn is over: who worked on it stays to be seen; the chat already holds the answer. */
    ended: async () => {
      const t = await read();
      if (t) setTalk((was) => (was === undefined ? was : t));
    },
    fresh: () => {
      setTalk(null);
      setOwn(false);
      setRound((n) => n + 1);
    },
  };
}
