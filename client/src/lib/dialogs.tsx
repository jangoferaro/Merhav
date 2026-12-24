import { useEffect, useRef, useState } from "react";
import { useI18n } from "./i18n";
import { cn } from "../components/ui";

/**
 * Our own confirm, prompt and notice, instead of the browser's ("www.site.com says… OK / Cancel",
 * in the phone's language and look). Called the same way, awaited: `if (!(await confirmDialog(text))) return;`.
 */
type Ask =
  | { kind: "confirm"; message: string; confirmLabel?: string; danger?: boolean; resolve: (v: boolean) => void }
  | { kind: "text"; message: string; value: string; resolve: (v: string | null) => void };
type Notice = { id: number; message: string };

let push: ((a: Ask) => void) | null = null;
let toast: ((message: string) => void) | null = null;

export function confirmDialog(message: string, opts: { confirmLabel?: string; danger?: boolean } = {}): Promise<boolean> {
  return new Promise((resolve) => (push ? push({ kind: "confirm", message, ...opts, resolve }) : resolve(window.confirm(message))));
}

export function askText(message: string, value = ""): Promise<string | null> {
  return new Promise((resolve) => (push ? push({ kind: "text", message, value, resolve }) : resolve(window.prompt(message, value))));
}

/** A short notice at the bottom of the screen that goes away on its own (errors, "done"). */
export function notify(message: string) {
  if (toast) toast(message);
  else console.warn(message);
}

/** Mounted once, inside the language provider. */
export function DialogHost() {
  const { t } = useI18n();
  const [ask, setAsk] = useState<Ask | null>(null);
  const [text, setText] = useState("");
  const [notices, setNotices] = useState<Notice[]>([]);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    push = (a) => {
      setAsk(a);
      if (a.kind === "text") setText(a.value);
    };
    let n = 0;
    toast = (message) => {
      const id = ++n;
      setNotices((all) => [...all, { id, message }]);
      setTimeout(() => setNotices((all) => all.filter((x) => x.id !== id)), 6000);
    };
    return () => {
      push = null;
      toast = null;
    };
  }, []);

  const close = (ok: boolean) => {
    if (!ask) return;
    if (ask.kind === "confirm") ask.resolve(ok);
    else ask.resolve(ok ? text : null);
    setAsk(null);
  };

  // Focus stays in the dialog: the first field or the main button, Tab cycles, Esc cancels.
  useEffect(() => {
    if (!ask) return;
    const prev = document.activeElement as HTMLElement | null;
    const el = box.current;
    (el?.querySelector<HTMLElement>("input") ?? el?.querySelector<HTMLElement>("[data-main]"))?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close(false);
      } else if (e.key === "Tab" && el) {
        const items = [...el.querySelectorAll<HTMLElement>("button, input")];
        const i = items.indexOf(document.activeElement as HTMLElement);
        const next = e.shiftKey ? (i <= 0 ? items.length - 1 : i - 1) : (i + 1) % items.length;
        e.preventDefault();
        items[next]?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);

  return (
    <>
      {ask && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-slate-900/40 p-4" onMouseDown={() => close(false)}>
          <div
            ref={box}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="dialog-message"
            className="w-full max-w-sm space-y-4 rounded-2xl bg-white p-5 shadow-xl"
            onMouseDown={(e) => e.stopPropagation()}
          >
            <p id="dialog-message" className="whitespace-pre-line text-[15px] leading-relaxed text-slate-800">{ask.message}</p>
            {ask.kind === "text" && (
              <input
                dir="auto"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 focus:border-brand-500 focus:outline-none"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && close(true)}
              />
            )}
            <div className="flex justify-end gap-2">
              <button type="button" className="rounded-lg px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100" onClick={() => close(false)}>
                {t("common.cancel")}
              </button>
              <button
                type="button"
                data-main
                className={cn("rounded-lg px-4 py-2 text-sm font-medium text-white", ask.kind === "confirm" && ask.danger ? "bg-red-600 hover:bg-red-700" : "bg-brand-600 hover:bg-brand-700")}
                onClick={() => close(true)}
              >
                {ask.kind === "confirm" ? ask.confirmLabel ?? t("common.confirm") : t("common.confirm")}
              </button>
            </div>
          </div>
        </div>
      )}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[70] flex flex-col items-center gap-2 px-4" aria-live="assertive">
        {notices.map((n) => (
          <div key={n.id} role="alert" className="pointer-events-auto max-w-md rounded-xl bg-slate-900 px-4 py-3 text-sm text-white shadow-lg">
            {n.message}
          </div>
        ))}
      </div>
    </>
  );
}
