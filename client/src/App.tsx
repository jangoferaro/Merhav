import { Route, Switch, Redirect } from "wouter";
import { AuthProvider, useAuth } from "./lib/auth";
import { Shell } from "./components/Shell";
import { Spinner } from "./components/ui";
import Landing from "./pages/Landing";
import AuthPage from "./pages/AuthPage";
import Dashboard from "./pages/Dashboard";
import Brain from "./pages/Brain";
import Apps from "./pages/Apps";
import AppView from "./pages/AppView";
import Agents from "./pages/Agents";
import AgentView from "./pages/AgentView";
import Outbox from "./pages/Outbox";
import Settings from "./pages/Settings";
import Admin from "./pages/Admin";
import PublicApp from "./pages/PublicApp";
import WidgetChat from "./pages/WidgetChat";

function Private({ children }: { children: React.ReactNode }) {
  const { me } = useAuth();
  if (!me) return <Spinner />;
  if (!me.user) return <Redirect to="/login" />;
  return <Shell>{children}</Shell>;
}

function Routes() {
  const { me } = useAuth();
  return (
    <Switch>
      <Route path="/a/:slug">{(p) => <PublicApp slug={p.slug} />}</Route>
      <Route path="/w/:token">{(p) => <WidgetChat token={p.token} />}</Route>
      <Route path="/login">{me?.user ? <Redirect to="/dashboard" /> : <AuthPage mode="login" />}</Route>
      <Route path="/register">{me?.user ? <Redirect to="/dashboard" /> : <AuthPage mode="register" />}</Route>
      <Route path="/">{me === null ? <Spinner /> : me.user ? <Redirect to="/dashboard" /> : <Landing />}</Route>
      <Route path="/dashboard"><Private><Dashboard /></Private></Route>
      <Route path="/brain"><Private><Brain /></Private></Route>
      <Route path="/apps"><Private><Apps /></Private></Route>
      <Route path="/apps/:id">{(p) => <Private><AppView id={p.id} /></Private>}</Route>
      <Route path="/agents"><Private><Agents /></Private></Route>
      <Route path="/agents/:id">{(p) => <Private><AgentView id={p.id} /></Private>}</Route>
      <Route path="/outbox"><Private><Outbox /></Private></Route>
      <Route path="/settings"><Private><Settings /></Private></Route>
      <Route path="/admin"><Private><Admin /></Private></Route>
      <Route>
        <div className="flex h-full flex-col items-center justify-center gap-2">
          <h1 className="text-4xl font-bold">404</h1>
          <a href="/" className="text-brand-600 underline">חזרה לדף הבית</a>
        </div>
      </Route>
    </Switch>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <Routes />
    </AuthProvider>
  );
}
