import { Link, useLocation } from "wouter";
import { PauseBanner } from "./Pause";
import { useState, type ReactNode } from "react";
import { ArrowRight, Palette, Bot, Brain, LayoutDashboard, LayoutGrid, LogOut, Menu, Send, Settings, Shield, TrendingUp, Headset, Store, CalendarDays, Gem, Clapperboard, Building2, Newspaper, Rocket, Megaphone, Globe, PhoneOutgoing, ListChecks, Wallet } from "lucide-react";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import type { MessageKey } from "@shared/i18n";
import { api } from "../lib/api";
import { Logo } from "./Logo";
import { WorkspaceSwitcher } from "./WorkspaceSwitcher";
import { cn } from "./ui";

const NAV: { href: string; label: MessageKey; icon: typeof Bot }[] = [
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
  { href: "/payments", label: "nav.payments", icon: Wallet },
  { href: "/plan", label: "nav.plan", icon: Gem },
  { href: "/settings", label: "nav.settings", icon: Settings },
];

const PERSONAL_NAV: typeof NAV = [
  { href: "/assistant", label: "nav.assistant", icon: PhoneOutgoing },
  { href: "/plan", label: "nav.plan", icon: Gem },
  { href: "/settings", label: "nav.settings", icon: Settings },
];

export function Shell({ children }: { children: ReactNode }) {
  const [loc, navigate] = useLocation();
  const { me, refresh } = useAuth();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  // A personal account has the assistant only: her page, the plan, the settings.
  const base = me?.workspace?.kind === "personal" ? PERSONAL_NAV : NAV;
  const withDecisions = me?.features?.decisions && base === NAV ? [base[0], { href: "/decisions", label: "nav.decisions" as MessageKey, icon: ListChecks }, ...base.slice(1)] : base;
  // The business's money is the owner's: a team member doesn't get a menu item that only says "forbidden".
  const forRole = me?.isOwner === false ? withDecisions.filter((n) => n.href !== "/payments") : withDecisions;
  const nav = me?.user?.isAdmin ? [...forRole, { href: "/admin", label: "nav.admin" as MessageKey, icon: Shield }] : forRole;

  const sidebar = (
    <aside className="flex h-full w-64 shrink-0 flex-col overflow-y-auto border-e border-slate-200 bg-white">
      <div className="px-5 py-5">
        <Logo className="text-xl" />
        <WorkspaceSwitcher />
      </div>
      <nav className="flex-1 space-y-1 px-3">
        {nav.map((n) => {
          const active = loc === n.href || loc.startsWith(n.href + "/");
          return (
            <Link
              key={n.href}
              href={n.href}
              onClick={() => setOpen(false)}
              className={cn(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-[15px] font-medium",
                active ? "bg-brand-50 text-brand-700" : "text-slate-600 hover:bg-slate-50"
              )}
            >
              <n.icon className="size-5" />
              {t(n.label)}
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-slate-100 p-3">
        <div className="mb-2 truncate px-3 text-sm text-slate-500">{me?.user?.email}</div>
        <button
          onClick={async () => {
            await api("/api/auth/logout", { method: "POST", body: {} });
            await refresh();
          }}
          className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-[15px] text-slate-600 hover:bg-slate-50"
        >
          <LogOut className="size-5" /> {t("nav.logout")}
        </button>
      </div>
    </aside>
  );

  return (
    <div className="flex h-full">
      <div className="hidden h-full md:block">{sidebar}</div>
      {open && (
        <div className="fixed inset-0 z-40 flex md:hidden" onClick={() => setOpen(false)}>
          <div className="h-full" onClick={(e) => e.stopPropagation()}>{sidebar}</div>
          <div className="flex-1 bg-slate-900/30" />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center gap-3 border-b border-slate-200 bg-white px-4 py-3 md:hidden">
          <button onClick={() => setOpen(true)} aria-label={t("common.menu")}>
            <Menu className="size-6" />
          </button>
          <Logo />
          {/* Every page but home has a way back, in plain words (the menu alone left owners lost). */}
          {loc !== "/dashboard" && (
            <button
              type="button"
              onClick={() => (window.history.length > 1 ? window.history.back() : navigate("/dashboard"))}
              className="ms-auto flex items-center gap-1 rounded-lg px-2 py-1 text-[15px] font-medium text-slate-700"
            >
              <ArrowRight className="size-5 ltr:rotate-180" /> {t("common.back")}
            </button>
          )}
        </header>
        {me?.user?.weakPassword && (
          // Asked, not forced: the owner keeps working and changes it when it suits them.
          <div role="status" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
            <span>{t("banner.weakPassword")}</span>
            <Link href="/settings#password" className="font-medium underline">{t("banner.weakPasswordAction")}</Link>
          </div>
        )}
        {me?.user && me.user.emailVerified === false && <VerifyEmailBanner email={me.user.email} />}
        {typeof location !== "undefined" && new URLSearchParams(window.location.search).get("verified") === "1" && (
          <div role="status" className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-center text-sm text-emerald-900">{t("banner.verified")}</div>
        )}
        {me?.workspace && <PauseBanner />}
        <main className="min-h-0 flex-1 overflow-y-auto">{children}</main>
      </div>
    </div>
  );
}

/** The e-mail isn't verified yet: one line, and the link again in one tap. */
function VerifyEmailBanner({ email }: { email: string }) {
  const { t } = useI18n();
  const [sent, setSent] = useState(false);
  return (
    <div role="status" className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 border-b border-sky-200 bg-sky-50 px-4 py-2 text-sm text-sky-900">
      <span>{t("banner.verifyEmail", { email })}</span>
      {sent ? (
        <span>{t("banner.verifyEmailSent")}</span>
      ) : (
        <button type="button" className="font-medium underline" onClick={() => api("/api/auth/verify/resend", { body: {} }).then(() => setSent(true)).catch(() => setSent(true))}>
          {t("banner.verifyEmailAction")}
        </button>
      )}
    </div>
  );
}
