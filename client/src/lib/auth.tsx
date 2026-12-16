import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "./api";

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

const Ctx = createContext<{ me: Me | null; refresh: () => Promise<void> }>({ me: null, refresh: async () => {} });

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const refresh = async () => setMe(await api<Me>("/api/me").catch(() => ({ user: null })));
  useEffect(() => {
    refresh();
  }, []);
  return <Ctx.Provider value={{ me, refresh }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
export const publicBase = (me: Me | null) => me?.publicUrl || window.location.origin;
