import { Bot, Brain, Building2, CalendarDays, Clapperboard, Gem, Globe, Headset, Home, Images, LayoutGrid, ListChecks, Megaphone, Newspaper, Palette, PhoneOutgoing, Rocket, Send, Settings, Shield, Store, TrendingUp, Wallet } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import type { Me } from "../lib/auth";

export type NavItem = { href: string; label: MessageKey; icon: typeof Bot; ownerOnly?: boolean };
/** The first group has no heading: it is what everyone comes for. The last one is folded until it is needed. */
export type NavGroup = { key: "" | "customers" | "marketing" | "manage"; items: NavItem[] };

export const NAV: NavGroup[] = [
  {
    key: "",
    items: [
      { href: "/dashboard", label: "nav.dashboard", icon: Home },
      { href: "/office", label: "nav.office", icon: Building2 },
      { href: "/gallery", label: "nav.gallery", icon: Images },
      { href: "/brand", label: "nav.brand", icon: Palette },
      { href: "/site", label: "nav.site", icon: Globe },
    ],
  },
  {
    key: "customers",
    items: [
      { href: "/inbox", label: "nav.inbox", icon: Headset },
      { href: "/calendar", label: "nav.calendar", icon: CalendarDays },
      { href: "/outbox", label: "nav.outbox", icon: Send },
      // The business's money is the owner's (the API refuses staff): staff don't see the item (7D.13-C2).
      { href: "/payments", label: "nav.payments", icon: Wallet, ownerOnly: true },
    ],
  },
  {
    key: "marketing",
    items: [
      { href: "/studio", label: "nav.studio", icon: Clapperboard },
      { href: "/social", label: "nav.social", icon: Megaphone },
      { href: "/blog", label: "nav.blog", icon: Newspaper },
      { href: "/launch", label: "nav.launch", icon: Rocket },
      { href: "/results", label: "nav.results", icon: TrendingUp },
    ],
  },
  {
    key: "manage",
    items: [
      { href: "/business", label: "nav.business", icon: Store },
      { href: "/agents", label: "nav.agents", icon: Bot },
      { href: "/brain", label: "nav.brain", icon: Brain },
      { href: "/apps", label: "nav.apps", icon: LayoutGrid },
      { href: "/plan", label: "nav.plan", icon: Gem },
      { href: "/settings", label: "nav.settings", icon: Settings },
    ],
  },
];

const PERSONAL_NAV: NavGroup[] = [
  {
    key: "",
    items: [
      { href: "/assistant", label: "nav.assistant", icon: PhoneOutgoing },
      { href: "/plan", label: "nav.plan", icon: Gem },
      { href: "/settings", label: "nav.settings", icon: Settings },
    ],
  },
];

/** A personal account has the assistant only: her page, the plan, the settings. */
export const isPersonal = (me: Me | null) => me?.workspace?.kind === "personal";

/** The menu for this person. Owner-only items need the server's yes (features.payments); none means hidden. */
export function navGroups(me: Me | null): NavGroup[] {
  const groups = (isPersonal(me) ? PERSONAL_NAV : NAV).map((g) => ({ ...g, items: g.items.filter((n) => !n.ownerOnly || me?.features?.payments === true) }));
  if (me?.features?.decisions && !isPersonal(me)) groups[0].items.splice(1, 0, { href: "/decisions", label: "nav.decisions", icon: ListChecks });
  if (me?.user?.isAdmin) groups.at(-1)!.items.push({ href: "/admin", label: "nav.admin", icon: Shield });
  return groups;
}
export const visibleNav = (me: Me | null): NavItem[] => navGroups(me).flatMap((g) => g.items);

/** The page this address belongs to, in the menu. */
export const isAt = (loc: string, href: string) => loc === href || loc.startsWith(`${href}/`);

/** Always under the thumb on a phone, around "create"; everything else is one press away, in the menu. */
const BAR = ["/dashboard", "/inbox", "/gallery"];
export const barItems = (me: Me | null): NavItem[] => (isPersonal(me) ? [] : BAR.map((href) => visibleNav(me).find((n) => n.href === href)!));
