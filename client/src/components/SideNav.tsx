import { useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { ChevronDown, Plus } from "lucide-react";
import type { MessageKey } from "@shared/i18n";
import type { Now } from "@shared/now";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { useNow } from "../lib/now";
import { Logo } from "./Logo";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";
import { isAt, isPersonal, navGroups, type NavItem } from "./navItems";
import { cn } from "./ui";

const FOLD = "nav.manage";
const path = (href: string) => href.split(/[?#]/)[0];

/** What waits for this person on that page, and whether something goes on there this moment: the same board as the bar at the top. */
export const waitsAt = (now: Now | null, href: string) => (now?.waiting ?? []).reduce((n, w) => (path(w.href) === href ? n + w.n : n), 0);
const livesAt = (now: Now | null, href: string) => !!now?.running.some((r) => isAt(path(r.href), href));

export const Waits = ({ n, className }: { n: number; className?: string }) => {
  const { t } = useI18n();
  if (!n) return null;
  return (
    <span className={cn("grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-orange px-1.5 text-xs font-bold tabular-nums text-ink", className)}>
      <span><span className="sr-only">{t("now.chip.waiting")} </span>{n > 99 ? "99+" : n}</span>
    </span>
  );
};

/** The menu: a few groups, what waits in each place, and one button for everything that can be made. */
export function SideNav({ onGo, onCreate }: { onGo: () => void; onCreate: () => void }) {
  const [loc] = useLocation();
  const { me } = useAuth();
  const { t } = useI18n();
  const { now } = useNow(false, !!me?.workspace);
  const groups = navGroups(me);
  const [unfolded, setUnfolded] = useState(() => {
    try {
      return localStorage.getItem(FOLD) === "1";
    } catch {
      return false;
    }
  });
  const last = useRef<HTMLDivElement>(null);
  const fold = (open: boolean) => {
    setUnfolded(open);
    // It opens at the end of the menu: what was asked for is brought up, not left under the edge.
    if (open) requestAnimationFrame(() => last.current?.scrollIntoView({ block: "nearest" }));
    try {
      localStorage.setItem(FOLD, open ? "1" : "0");
    } catch {
      /* private mode: only for this visit */
    }
  };

  const item = (n: NavItem) => {
    const here = isAt(loc, n.href), live = livesAt(now, n.href);
    return (
      <Link
        key={n.href}
        href={n.href}
        onClick={onGo}
        aria-current={here ? "page" : undefined}
        className={cn("flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-medium leading-[22px] md:py-1.5", here ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900")}
      >
        <n.icon className="size-[18px] shrink-0" strokeWidth={1.75} aria-hidden />
        <span className="min-w-0 flex-1 truncate">{t(n.label)}</span>
        {live && <span className="now-dot size-2 shrink-0 rounded-full bg-orange" title={t("nav.live")}><span className="sr-only">{t("nav.live")}</span></span>}
        <Waits n={waitsAt(now, n.href)} />
      </Link>
    );
  };

  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-e border-slate-200 bg-white">
      <div className="px-5 pb-3 pt-5">
        <Logo className="text-xl" />
        <WorkspaceSwitcher />
      </div>
      {!isPersonal(me) && (
        <div className="px-3 pb-3">
          <button type="button" onClick={onCreate} className="flex w-full items-center justify-center gap-2 rounded-lg bg-orange px-3 py-2 text-[15px] font-bold text-ink transition-[filter] hover:brightness-95">
            <Plus className="size-[18px]" strokeWidth={2.25} aria-hidden /> {t("create.open")}
          </button>
        </div>
      )}
      <nav aria-label={t("common.menu")} className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {groups.map((g) => {
          if (!g.key) return <div key="first" className="space-y-0.5">{g.items.map(item)}</div>;
          const heading = t(`nav.group.${g.key}` as MessageKey);
          if (g.key !== "manage") {
            return (
              <div key={g.key} role="group" aria-label={heading} className="mt-4 space-y-0.5">
                <p className="px-3 pb-1 text-sm text-slate-500">{heading}</p>
                {g.items.map(item)}
              </div>
            );
          }
          // Set up once and rarely needed after: folded, unless this is where the person is.
          const inside = g.items.some((n) => isAt(loc, n.href)), open = unfolded || inside;
          return (
            <div key={g.key} ref={last} role="group" aria-label={heading} className="mt-4 space-y-0.5">
              <button type="button" aria-expanded={open} disabled={inside} onClick={() => fold(!open)} className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-start text-sm text-slate-500 enabled:hover:bg-slate-50 enabled:hover:text-slate-900">
                <span className="flex-1">{heading}</span>
                {!open && <Waits n={g.items.reduce((n, x) => n + waitsAt(now, x.href), 0)} />}
                {!inside && <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden />}
              </button>
              {open && g.items.map(item)}
            </div>
          );
        })}
      </nav>
      <div className="flex items-center justify-between gap-3 border-t border-slate-100 px-5 py-2.5 text-sm">
        <span className="min-w-0 truncate text-slate-500" title={me?.user?.email}>{me?.user?.email}</span>
        <button
          type="button"
          onClick={async () => {
            await api("/api/auth/logout", { method: "POST", body: {} });
            // A fresh start: nothing of this account stays on the screen, and the next person isn't led to its last page.
            window.location.assign("/login");
          }}
          className="shrink-0 rounded-md py-1 text-slate-700 underline-offset-2 hover:underline"
        >
          {t("nav.logout")}
        </button>
      </div>
    </aside>
  );
}
