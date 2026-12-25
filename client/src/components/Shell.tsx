import { Link, useLocation } from "wouter";
import { PauseBanner } from "./Pause";
import { useEffect, useState, type ReactNode } from "react";
import { ArrowRight, Menu, Plus } from "lucide-react";
import { useAuth } from "../lib/auth";
import { useI18n } from "../lib/i18n";
import { useNow } from "../lib/now";
import { api } from "../lib/api";
import { goOnWith } from "../lib/takes";
import { CreateMenu } from "./CreateMenu";
import { ErrorBoundary } from "./ErrorBoundary";
import { Logo } from "./Logo";
import { NowBar } from "./NowBar";
import { SideNav, Waits, waitsAt } from "./SideNav";
import { cn } from "./ui";
import { barItems, isAt, visibleNav, type NavItem } from "./navItems";

/** The frame around every page of the app: the menu, the bar that says what is happening, and on a phone a bar under the thumb. */
export function Shell({ children }: { children: ReactNode }) {
  const [loc, navigate] = useLocation();
  const { me } = useAuth();
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const bar = barItems(me);
  const menu = <SideNav onGo={() => setOpen(false)} onCreate={() => (setOpen(false), setCreating(true))} />;
  // Videos of this person that did not get through before the window was closed.
  const owner = me?.user && me.workspace ? `${me.user.id}:${me.workspace.id}` : "";
  useEffect(() => goOnWith(owner), [owner]);
  // A page can open the same window ("create something new"), wherever on it the button stands.
  useEffect(() => {
    const create = () => setCreating(true);
    window.addEventListener("create", create);
    return () => window.removeEventListener("create", create);
  }, []);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open]);

  return (
    <div className="flex h-full">
      <div className="hidden h-full md:block">{menu}</div>
      {open && (
        <div className="fixed inset-0 z-40 flex md:hidden" onClick={() => setOpen(false)}>
          <div className="h-full" onClick={(e) => e.stopPropagation()}>{menu}</div>
          <div className="flex-1 bg-slate-900/30" />
        </div>
      )}
      {creating && <CreateMenu onClose={() => setCreating(false)} />}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex min-h-12 items-center gap-3 border-b border-slate-200 bg-white px-4 py-2 md:hidden">
          {!bar.length && (
            <button type="button" onClick={() => setOpen(true)} aria-label={t("common.menu")}>
              <Menu className="size-6" />
            </button>
          )}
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
        {me?.workspace && <NowBar />}
        {me?.user?.weakPassword && (
          // Asked, not forced: the owner keeps working and changes it when it suits them.
          <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-amber-200 sm:justify-center bg-amber-50 px-4 py-2 text-sm text-amber-900">
            <span>{t("banner.weakPassword")}</span>
            <Link href="/settings#password" className="font-medium underline">{t("banner.weakPasswordAction")}</Link>
          </div>
        )}
        {me?.user && me.user.emailVerified === false && <VerifyEmailBanner email={me.user.email} />}
        {typeof location !== "undefined" && new URLSearchParams(window.location.search).get("verified") === "1" && (
          <div role="status" className="border-b border-emerald-200 bg-emerald-50 px-4 py-2 text-center text-sm text-emerald-900">{t("banner.verified")}</div>
        )}
        {me?.workspace && <PauseBanner />}
        {/* relative: what is hidden for the eye but not for a screen reader (sr-only) stays inside the page it belongs to, and does not stretch the window under it. */}
        <main className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain"><ErrorBoundary key={loc} inside>{children}</ErrorBoundary></main>
        {bar.length > 0 && <PhoneBar items={bar} onCreate={() => setCreating(true)} onMenu={() => setOpen(true)} menuOpen={open} />}
      </div>
    </div>
  );
}

/** On a phone: the pages people come back to all day, making something new in the middle, and the whole menu. */
function PhoneBar({ items, onCreate, onMenu, menuOpen }: { items: NavItem[]; onCreate: () => void; onMenu: () => void; menuOpen: boolean }) {
  const [loc] = useLocation();
  const { me } = useAuth();
  const { t } = useI18n();
  const { now } = useNow(false, !!me?.workspace);
  const rest = visibleNav(me).filter((n) => !items.some((i) => i.href === n.href));
  const cell = "relative flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs font-medium";
  const page = (n: NavItem) => (
    <Link key={n.href} href={n.href} aria-current={isAt(loc, n.href) ? "page" : undefined} className={cn(cell, isAt(loc, n.href) ? "text-brand-700" : "text-slate-600")}>
      <n.icon className="size-6" strokeWidth={isAt(loc, n.href) ? 2 : 1.6} aria-hidden />
      {t(n.label)}
      <Waits n={waitsAt(now, n.href)} className="absolute start-1/2 top-1" />
    </Link>
  );
  return (
    <nav aria-label={t("common.menu")} className="grid shrink-0 grid-cols-5 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden">
      {items.slice(0, 2).map(page)}
      <button type="button" onClick={onCreate} className={cn(cell, "text-slate-900")}>
        <span className="grid size-8 place-items-center rounded-full bg-orange text-ink"><Plus className="size-5" strokeWidth={2.4} aria-hidden /></span>
        {t("create.short")}
      </button>
      {items.slice(2).map(page)}
      <button type="button" onClick={onMenu} aria-expanded={menuOpen} className={cn(cell, rest.some((n) => isAt(loc, n.href)) ? "text-brand-700" : "text-slate-600")}>
        <Menu className="size-6" strokeWidth={1.6} aria-hidden />
        {t("common.menu")}
        <Waits n={rest.reduce((n, x) => n + waitsAt(now, x.href), 0)} className="absolute start-1/2 top-1" />
      </button>
    </nav>
  );
}

/** The e-mail isn't verified yet: one line, and the link again in one tap. */
function VerifyEmailBanner({ email }: { email: string }) {
  const { t } = useI18n();
  const [sent, setSent] = useState(false);
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-sky-200 sm:justify-center bg-sky-50 px-4 py-2 text-sm text-sky-900">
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
