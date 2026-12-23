/**
 * The model that designs a page, and the one that looks at it with fresh eyes: the newest one, for this work only. It
 * costs the same as the one everything else runs on, and how good a page is depends on it more than on anything we
 * write around it. An account that may not use it gets the general model, and the page is built all the same.
 */
import { ENV } from "../../env";

let general = false;
const designer = () => (general ? ENV.model : process.env.SITE_PAGE_MODEL?.trim() || "claude-opus-5-6");

/** The API says this account cannot use this model (there is no such model for it, or its data terms do not allow it): nothing was made and nothing was paid. */
const notForUs = (e: unknown) => {
  const { status, message } = e as { status?: number; message?: string };
  return status === 404 || status === 403 || (status === 400 && /data retention/i.test(message ?? ""));
};

export async function thinking<T>(work: (model: string) => Promise<T>): Promise<T> {
  const model = designer();
  try {
    return await work(model);
  } catch (e) {
    if (model === ENV.model || !notForUs(e)) throw e;
    console.warn(`[atelier] this account may not use ${model}: pages are built with ${ENV.model}`);
    general = true;
    return work(ENV.model);
  }
}
/** Tests start with an account that has everything. */
export const forget = () => void (general = false);
