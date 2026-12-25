import { Route, Switch, Redirect, useLocation } from "wouter";
import { useEffect, useState } from "react";
import { AuthProvider, useAuth } from "./lib/auth";
import { I18nProvider, useI18n } from "./lib/i18n";
import { DialogHost } from "./lib/dialogs";
import { Shell } from "./components/Shell";
import { Spinner } from "./components/ui";
import Landing from "./pages/Landing";
import PrivacyPage from "./pages/PrivacyPage";
import AuthPage from "./pages/AuthPage";
import Dashboard from "./pages/Dashboard";
import Welcome from "./pages/Welcome";
import BrandPage from "./pages/BrandPage";
import Brain from "./pages/Brain";
import Apps from "./pages/Apps";
import AppView from "./pages/AppView";
import Agents from "./pages/Agents";
import AgentView from "./pages/AgentView";
import Outbox from "./pages/Outbox";
import Payments from "./pages/Payments";
import Decisions from "./pages/Decisions";
import ResultsPage from "./pages/Results";
import Meeting from "./pages/Meeting";
import GoogleKit from "./pages/GoogleKit";
import Inbox from "./pages/Inbox";
import Business from "./pages/Business";
import MySite from "./pages/MySite";
import CalendarPage from "./pages/Calendar";
import BookingPage from "./pages/BookingPage";
import SitePage from "./pages/SitePage";
import Plan from "./pages/Plan";
import Studio from "./pages/Studio";
import Record from "./pages/Record";
import Launch from "./pages/Launch";
import SocialPage from "./pages/Social";
import Office from "./pages/Office";
import GalleryPage from "./pages/Gallery";
import Blog from "./pages/Blog";
import BlogPostPage from "./pages/BlogPostPage";
import { AccessibilityHe, PrivacyHe, TermsHe } from "./pages/LegalHe";
import { AccessibilityIt, PrivacyIt, TermsIt } from "./pages/LegalIt";
import Settings from "./pages/Settings";
import PersonalHome from "./pages/PersonalHome";
import PersonalLanding from "./pages/PersonalLanding";
import Admin from "./pages/Admin";
import PublicApp from "./pages/PublicApp";
import WidgetChat from "./pages/WidgetChat";
import { ForgotPage, InvitePage, ResetPage } from "./pages/PasswordPages";

/** Where to go after login: a safe local ?next= path, else the dashboard. */
const afterLogin = () => {
  const next = new URLSearchParams(window.location.search).get("next") ?? "";
  return next.startsWith("/") && !next.startsWith("//") && !next.includes("\\") ? next : "/dashboard";
};

/** To the sign-in page, and from it back to the very place the person was in. */
function SignIn() {
  const { ended } = useAuth();
  const at = window.location.pathname + window.location.search + window.location.hash;
  const q = new URLSearchParams({ ...(at !== "/dashboard" && { next: at }), ...(ended && { ended: "1" }) }).toString();
  return <Redirect to={q ? `/login?${q}` : "/login"} />;
}

function Private({ children }: { children: React.ReactNode }) {
  const { me } = useAuth();
  if (!me) return <Spinner />;
  if (!me.user) return <SignIn />;
  return <Shell><HashScroll />{children}</Shell>;
}

/** Links like /settings#whatsapp: the page loads its data first, so wait for the section, then scroll to it. */
function HashScroll() {
  const [loc] = useLocation();
  // Also when the person is already on that page: "create a post", pressed in the studio, goes to the place itself.
  const [asked, ask] = useState(0);
  useEffect(() => {
    const again = () => ask((n) => n + 1);
    for (const e of ["pushState", "hashchange"]) window.addEventListener(e, again);
    return () => {
      for (const e of ["pushState", "hashchange"]) window.removeEventListener(e, again);
    };
  }, []);
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return;
    let tries = 0;
    const timer = setInterval(() => {
      const el = document.getElementById(id);
      if (el || ++tries > 30) {
        clearInterval(timer);
        el?.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    }, 100);
    return () => clearInterval(timer);
  }, [loc, asked]);
  return null;
}

function Routes() {
  const { me } = useAuth();
  const { t } = useI18n();
  return (
    <Switch>
      <Route path="/a/:slug">{(p) => <PublicApp slug={p.slug} />}</Route>
      <Route path="/b/:token">{(p) => <BookingPage token={p.token} />}</Route>
      <Route path="/w/:token">{(p) => <WidgetChat token={p.token} />}</Route>
      <Route path="/legal/terms"><TermsHe /></Route>
      <Route path="/legal/privacy"><PrivacyHe /></Route>
      <Route path="/legal/accessibility"><AccessibilityHe /></Route>
      <Route path="/note-legali/termini"><TermsIt /></Route>
      <Route path="/privacy-policy"><PrivacyIt /></Route>
      <Route path="/accessibilita"><AccessibilityIt /></Route>
      <Route path="/privacy/a/:id">{(p) => <PrivacyPage kind="app" id={p.id} />}</Route>
      <Route path="/privacy/w/:id">{(p) => <PrivacyPage kind="agent" id={p.id} />}</Route>
      <Route path="/privacy/b/:id">{(p) => <PrivacyPage kind="booking" id={p.id} />}</Route>
      <Route path="/login">{me?.user ? <Redirect to={afterLogin()} /> : <AuthPage mode="login" />}</Route>
      <Route path="/forgot"><ForgotPage /></Route>
      <Route path="/reset/:token">{(p) => <ResetPage token={p.token} />}</Route>
      <Route path="/invite/:token">{(p) => <InvitePage token={p.token} />}</Route>
      <Route path="/register">{me?.user ? <Redirect to="/welcome" /> : <AuthPage mode="register" />}</Route>
      <Route path="/">{me === null ? <Spinner /> : me.site ? <SitePage slug={me.site} /> : me.user ? <Redirect to="/dashboard" /> : <Landing />}</Route>
      <Route path="/p/:slug/blog/:post">{(p) => <BlogPostPage slug={p.slug} post={p.post} />}</Route>
      <Route path="/blog/:post">{(p) => (me === null ? <Spinner /> : me.site ? <BlogPostPage slug={me.site} post={p.post} /> : <Redirect to="/" />)}</Route>
      <Route path="/p/:slug">{(p) => <SitePage slug={p.slug} />}</Route>
      <Route path="/personal">{me === null ? <Spinner /> : me.user ? <Redirect to="/assistant" /> : <PersonalLanding />}</Route>
      <Route path="/welcome">{me === null ? <Spinner /> : !me.user ? <SignIn /> : me.workspace?.kind === "personal" ? <Redirect to="/assistant" /> : <Welcome />}</Route>
      <Route path="/dashboard">{me?.workspace?.kind === "personal" ? <Redirect to="/assistant" /> : <Private><Dashboard /></Private>}</Route>
      <Route path="/assistant"><Private><PersonalHome /></Private></Route>
      <Route path="/brain"><Private><Brain /></Private></Route>
      <Route path="/apps"><Private><Apps /></Private></Route>
      <Route path="/apps/:id">{(p) => <Private><AppView id={p.id} /></Private>}</Route>
      <Route path="/agents"><Private><Agents /></Private></Route>
      <Route path="/agents/:id">{(p) => <Private><AgentView id={p.id} /></Private>}</Route>
      <Route path="/outbox"><Private><Outbox /></Private></Route>
      <Route path="/payments"><Private><Payments /></Private></Route>
      <Route path="/decisions">{me === null ? <Spinner /> : me.features?.decisions ? <Private><Decisions /></Private> : <Redirect to="/dashboard" />}</Route>
      <Route path="/results"><Private><ResultsPage /></Private></Route>
      <Route path="/meeting"><Private><Meeting /></Private></Route>
      <Route path="/google-kit"><Private><GoogleKit /></Private></Route>
      <Route path="/business"><Private><Business /></Private></Route>
      <Route path="/site"><Private><MySite /></Private></Route>
      <Route path="/brand"><Private><BrandPage /></Private></Route>
      <Route path="/calendar"><Private><CalendarPage /></Private></Route>
      <Route path="/inbox"><Private><Inbox /></Private></Route>
      <Route path="/inbox/:id">{(p) => <Private><Inbox id={p.id} /></Private>}</Route>
      <Route path="/settings"><Private><Settings /></Private></Route>
      <Route path="/plan"><Private><Plan /></Private></Route>
      <Route path="/studio/record"><Private><Record /></Private></Route>
      <Route path="/studio"><Private><Studio /></Private></Route>
      <Route path="/gallery"><Private><GalleryPage /></Private></Route>
      <Route path="/launch"><Private><Launch /></Private></Route>
      <Route path="/social"><Private><SocialPage /></Private></Route>
      <Route path="/office"><Private><Office /></Private></Route>
      <Route path="/blog"><Private><Blog /></Private></Route>
      <Route path="/admin"><Private><Admin /></Private></Route>
      <Route>
        <div className="flex h-full flex-col items-center justify-center gap-2">
          <h1 className="text-4xl font-bold">404</h1>
          <a href="/" className="text-brand-600 underline">{t("common.backHome")}</a>
        </div>
      </Route>
    </Switch>
  );
}

/** Re-mounts the pages when the language changes, so every formatted value follows it. */
function LocaleRoutes() {
  const { locale } = useI18n();
  return <Routes key={locale} />;
}

export default function App() {
  return (
    <AuthProvider>
      <I18nProvider>
        <LocaleRoutes />
        <DialogHost />
      </I18nProvider>
    </AuthProvider>
  );
}
