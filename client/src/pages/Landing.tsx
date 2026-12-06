import { Link } from "wouter";
import { Bot, Brain, LayoutGrid, MessageCircle, Globe, Zap } from "lucide-react";
import { Logo } from "../components/Logo";
import { LanguageSelect } from "../components/LanguageSelect";
import { useI18n } from "../lib/i18n";
import LandingIt from "./LandingIt";

const FEATURES = [
  { icon: LayoutGrid, key: "f1" },
  { icon: Bot, key: "f2" },
  { icon: Brain, key: "f3" },
  { icon: MessageCircle, key: "f4" },
  { icon: Zap, key: "f5" },
  { icon: Globe, key: "f6" },
] as const;

export default function Landing() {
  const { t, brand, locale } = useI18n();
  // The Italian market (AIUTO.it) has its own page, written for B&B and agriturismo owners.
  if (locale === "it") return <LandingIt />;
  return (
    <div className="min-h-full bg-white">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Logo className="text-2xl" />
        <div className="flex items-center gap-2">
          <LanguageSelect className="me-2" />
          <Link href="/login" className="rounded-lg px-4 py-2 font-medium text-slate-600 hover:bg-slate-100">{t("landing.login")}</Link>
          <Link href="/register" className="rounded-lg bg-brand-600 px-4 py-2 font-medium text-white hover:bg-brand-700">{t("landing.startFree")}</Link>
        </div>
      </header>
      <section className="mx-auto max-w-4xl px-6 pb-16 pt-14 text-center">
        <h1 className="text-4xl font-extrabold leading-tight text-slate-900 md:text-6xl">{brand.tagline}</h1>
        <p className="mx-auto mt-6 max-w-2xl text-lg text-slate-600">
          {t("landing.subtitle")}
        </p>
        <div className="mt-8 flex justify-center gap-3">
          <Link href="/register" className="rounded-xl bg-brand-600 px-6 py-3 text-lg font-semibold text-white shadow-lg shadow-brand-600/20 hover:bg-brand-700">
            {t("landing.cta")}
          </Link>
        </div>
      </section>
      <section className="mx-auto grid max-w-6xl gap-5 px-6 pb-24 md:grid-cols-3">
        {FEATURES.map((f) => (
          <div key={f.key} className="rounded-2xl border border-slate-200 p-6">
            <f.icon className="mb-3 size-7 text-brand-600" />
            <h3 className="text-lg font-bold">{t(`landing.${f.key}.title`)}</h3>
            <p className="mt-2 text-slate-600">{t(`landing.${f.key}.text`)}</p>
          </div>
        ))}
      </section>
      <footer className="border-t border-slate-100 py-6 text-center text-sm text-slate-400">© {new Date().getFullYear()} <span dir="ltr">{brand.name}</span></footer>
    </div>
  );
}
