import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { api, whenSignedOut } from "./api";
import { forget } from "./now";

export type Me = {
  user: { id: string; email: string; name: string; isAdmin: boolean; weakPassword?: boolean; emailVerified?: boolean } | null;
  /** Set when this host is a business's own domain: show that business's page. */
  site?: string | null;
  workspace?: {
    id: string;
    name: string;
    /** "personal": the assistant alone, for a person (no business). */
    kind?: string;
    business_description: string;
    plan: string;
    locale?: string;
    legal_name?: string;
    vat_id?: string;
    address?: string;
    privacy_email?: string;
    privacy_url?: string;
    marketing_consent?: number;
    whatsapp_from?: string;
  };
  publicUrl?: string;
  /** Set on a single-market instance (e.g. "it" on AIGENTI.it): the whole site uses this language. */
  market?: string | null;
  /** Screens behind a flag (off unless the server turns them on). */
  features?: { decisions?: boolean; payments?: boolean };
  /** 7D.13-H: false for a team member (not an owner): screens hide what only the owner may do. */
  isOwner?: boolean;
};

/** `ended`: this device was signed out while someone was working on it (the sign-in page says so, and leads back). */
const Ctx = createContext<{ me: Me | null; ended: boolean; refresh: () => Promise<void> }>({ me: null, ended: false, refresh: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [ended, setEnded] = useState(false);
  const cur = useRef(me);
  cur.current = me;
  const ask = () => api<Me>("/api/me").catch(() => null);
  const refresh = async () => {
    const next = await ask();
    // A request lost on the way says nothing about who is signed in: what was known stays.
    setMe((m) => next ?? m ?? { user: null });
    if (next?.user) setEnded(false);
  };
  useEffect(() => {
    refresh();
    let asking = false;
    whenSignedOut(async () => {
      if (asking || !cur.current?.user) return;
      asking = true;
      const next = await ask();
      asking = false;
      if (!next || next.user) return;
      forget();
      setEnded(true);
      setMe(next);
    });
    // The address was confirmed on another device: back on this screen, the line that asks for it goes away.
    const back = () => {
      if (document.visibilityState === "visible" && cur.current?.user?.emailVerified === false) refresh();
    };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => {
      whenSignedOut(() => {});
      document.removeEventListener("visibilitychange", back);
      window.removeEventListener("focus", back);
    };
  }, []);
  return <Ctx.Provider value={{ me, ended, refresh }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
export const publicBase = (me: Me | null) => me?.publicUrl || window.location.origin;
