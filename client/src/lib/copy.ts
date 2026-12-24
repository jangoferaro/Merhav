import { useRef, useState } from "react";
import { notify } from "./dialogs";
import { useI18n } from "./i18n";

/** Puts a text on the clipboard. False when the browser would not: an old phone, or our page opened inside another app. */
export async function toClipboard(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // The older way, which the browsers inside other apps still let through.
    const box = document.createElement("textarea");
    box.value = text;
    box.readOnly = true;
    box.style.cssText = "position:fixed;top:0;opacity:0";
    document.body.append(box);
    box.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch {
      /* refused as well */
    }
    box.remove();
    return ok;
  }
}

/** What a copy button needs: `copied` is what was copied last, for a moment. When nothing could be copied, the owner is told how to do it by hand. */
export function useCopy() {
  const { t } = useI18n();
  const [copied, setCopied] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const copy = async (text: string, what = "") => {
    if (!(await toClipboard(text))) return notify(t("common.copyFailed"));
    setCopied(what);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(null), 1500);
  };
  return { copied, copy };
}
