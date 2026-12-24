import { Component, type ReactNode } from "react";

// Shown outside every provider, so the words are here, by the page's language.
const TEXT = {
  he: { title: "משהו השתבש בתצוגה", body: "הנתונים שלך שמורים. טעינה מחדש של העמוד תחזיר הכל.", button: "לטעון מחדש" },
  it: { title: "Qualcosa è andato storto", body: "I tuoi dati sono al sicuro. Ricarica la pagina e torna tutto a posto.", button: "Ricarica" },
} as const;

/** Instead of a blank page, a calm message and one button that reloads. `inside`: only the page is replaced, the menu stays. */
export class ErrorBoundary extends Component<{ children: ReactNode; inside?: boolean }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.error(error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    const t = document.documentElement.lang.startsWith("it") ? TEXT.it : TEXT.he;
    return (
      <div role="alert" className={`flex items-center justify-center p-6 text-center ${this.props.inside ? "min-h-full" : "min-h-screen"}`}>
        <div className="max-w-sm space-y-3">
          <h1 className="text-xl font-semibold">{t.title}</h1>
          <p className="text-slate-600">{t.body}</p>
          <button className="rounded-lg bg-brand-600 px-4 py-2 font-medium text-white" onClick={() => window.location.reload()}>
            {t.button}
          </button>
        </div>
      </div>
    );
  }
}
