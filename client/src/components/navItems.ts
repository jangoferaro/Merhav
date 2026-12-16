import { Palette, Bot, Brain, LayoutDashboard, LayoutGrid, Send, Settings, Shield, TrendingUp, Headset, Store, CalendarDays, Gem, Clapperboard, Building2, Newspaper, Rocket, Megaphone, Globe, PhoneOutgoing, ListChecks, Wallet } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import type { Me } from "../lib/auth";

export type NavItem = { href: string; label: MessageKey; icon: typeof Bot; ownerOnly?: boolean };

export const NAV: NavItem[] = [
  { href: "/dashboard", label: "nav.dashboard", icon: LayoutDashboard },
  { href: "/office", label: "nav.office", icon: Building2 },
  { href: "/launch", label: "nav.launch", icon: Rocket },
  { href: "/business", label: "nav.business", icon: Store },
  { href: "/site", label: "nav.site", icon: Globe },
  { href: "/brand", label: "nav.brand", icon: Palette },
  { href: "/inbox", label: "nav.inbox", icon: Headset },
  { href: "/calendar", label: "nav.calendar", icon: CalendarDays },
  { href: "/studio", label: "nav.studio", icon: Clapperboard },
  { href: "/social", label: "nav.social", icon: Megaphone },
  { href: "/blog", label: "nav.blog", icon: Newspaper },
  { href: "/results", label: "nav.results", icon: TrendingUp },
  { href: "/apps", label: "nav.apps", icon: LayoutGrid },
  { href: "/agents", label: "nav.agents", icon: Bot },
  { href: "/brain", label: "nav.brain", icon: Brain },
  { href: "/outbox", label: "nav.outbox", icon: Send },
  // The business's money is the owner's (the API refuses staff): staff don't see the item (7D.13-C2).
  { href: "/payments", label: "nav.payments", icon: Wallet, ownerOnly: true },
  { href: "/plan", label: "nav.plan", icon: Gem },
  { href: "/settings", label: "nav.settings", icon: Settings },
];

export const PERSONAL_NAV: NavItem[] = [
  { href: "/assistant", label: "nav.assistant", icon: PhoneOutgoing },
  { href: "/plan", label: "nav.plan", icon: Gem },
  { href: "/settings", label: "nav.settings", icon: Settings },
];

/** The menu for this person. Owner-only items need the server's yes (features.payments); none means hidden. */
export function visibleNav(me: Me | null): NavItem[] {
  // A personal account has the assistant only: her page, the plan, the settings.
  const base = me?.workspace?.kind === "personal" ? PERSONAL_NAV : NAV.filter((n) => !n.ownerOnly || me?.features?.payments === true);
  const withDecisions = me?.features?.decisions && base !== PERSONAL_NAV ? [base[0], { href: "/decisions", label: "nav.decisions" as MessageKey, icon: ListChecks }, ...base.slice(1)] : base;
  return me?.user?.isAdmin ? [...withDecisions, { href: "/admin", label: "nav.admin" as MessageKey, icon: Shield }] : withDecisions;
}
