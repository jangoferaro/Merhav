/**
 * The files an owner downloads hold the whole name, however long it is. It was measured in the letters that stand in
 * until the brand's own have loaded, and a long name came out cut at both ends.
 */
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { chromium } from "playwright-core";
import { openDb, setDb, db } from "./db";
import { LAYOUTS } from "../shared/brandkit";

setDb(openDb(":memory:"));
const { renderBrandAsset, saveBrandKit } = await import("./modules/brandkit");
const hasBrowser = !!process.env.CHROMIUM_PATH || fs.existsSync(chromium.executablePath());

/** How far the drawing stays from the left and right edges of its file, in parts of the width. */
async function margins(png: Buffer) {
  const { data, info } = await sharp(png).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const inked = (x: number) => {
    for (let y = 0; y < info.height; y++) if (data[(y * info.width + x) * 4 + 3] > 40) return true;
    return false;
  };
  let l = 0, r = info.width - 1;
  while (l < info.width && !inked(l)) l++;
  while (r > l && !inked(r)) r--;
  return [l / info.width, 1 - (r + 1) / info.width];
}

describe.skipIf(!hasBrowser)("a long name", () => {
  for (const [market, name] of [["he", "סדנת אובניים למתחילים של דני ובניו"], ["it", "Corso di tornio per principianti"]] as const)
    it(`is whole in the logo file, in every layout (${market})`, async () => {
      db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES (?,?,?,0)").run(market, name, market);
      for (const layout of LAYOUTS)
        for (const voice of ["classic", "strong"] as const) {
          saveBrandKit(market, { name, tagline: "", layout, voice, palette: { primary: "#2F4A3A", secondary: "#7A9A7E", accent: "#D9A441", ink: "#1D201C", paper: "#F7F3EC" } });
          const [left, right] = await margins(await renderBrandAsset(market, "logo"));
          expect([layout, voice, left > 0.01, right > 0.01]).toEqual([layout, voice, true, true]);
        }
    }, 60_000);
});
