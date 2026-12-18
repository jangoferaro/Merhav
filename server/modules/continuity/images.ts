/**
 * 7D.13 F: image continuity for the visual pipeline (server/modules/visual/*, frozen for the studio
 * experiment, so nothing there is edited). This wraps any visual ImageProvider:
 *  - before gpt-image-2's shutdown date the request goes through untouched (same model, size, quality);
 *  - from that date a request for gpt-image-2 goes out with OPENAI_IMAGE_SUCCESSOR_MODEL instead;
 *  - with no successor set it is refused with ProviderError("no_access") and a clear admin message,
 *    which visual/provider.ts already treats as "nothing was spent" (no charge, budget released).
 *
 * WIRING (one line, to do after the studio experiment, when visual/* unfreezes), in visual/provider.ts:
 *     let provider: ImageProvider = continuityImageProvider(openAI);
 * (import { continuityImageProvider } from "../continuity/images"). Until then the visual pipeline calls
 * gpt-image-2 directly and needs OPENAI_IMAGE_MODEL changed by hand before 2027-02-10.
 * Known limits once wired: visual's price estimate and stored asset metadata are computed from the
 * model it asked for (gpt-image-2), not the successor actually called; sizes are kept as asked (the
 * 2.6 family accepts the standard sizes; visual's sizeFor picks sizes per model only for the asked one).
 * studio/imagegen.ts (outside visual) already uses the same guard directly.
 */
import { ProviderError, type EditRequest, type GenRequest, type ImageProvider } from "../visual/provider";
import { ModelRetiredError, resolveModel } from "./retirements";

function guard<R extends GenRequest>(r: R, now?: () => number): R {
  try {
    const d = resolveModel(r.model, { now: now?.() });
    return d.action === "switch" ? { ...r, model: d.model } : r;
  } catch (e) {
    if (e instanceof ModelRetiredError) {
      const x = e.retirement;
      throw new ProviderError("no_access", `${x.model} was shut down on ${x.shutdown}; the platform admin must set ${x.successorSetting} (documented: ${x.documented.join(", ")}). No picture was made and nothing was charged.`, "not_sent");
    }
    throw e;
  }
}

export function continuityImageProvider(inner: ImageProvider, opts: { now?: () => number } = {}): ImageProvider {
  return {
    name: inner.name,
    generate: async (r: GenRequest) => inner.generate(guard(r, opts.now)),
    edit: async (r: EditRequest) => inner.edit(guard(r, opts.now)),
  };
}
