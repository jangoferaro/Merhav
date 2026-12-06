import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { api } from "./api";

export type Me = {
  user: { id: string; email: string; name: string; isAdmin: boolean } | null;
  workspace?: { id: string; name: string; business_description: string; plan: string; locale?: string };
  publicUrl?: string;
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
