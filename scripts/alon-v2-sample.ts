/**
 * 7D.1-D local sample: Alon v2's production path, end to end, on a dummy business, with the REAL renderers
 * (Chromium, the studio's layouts, the carousel's frame) and NO model and NO paid service. Where a model would
 * write (the brief's creative fields, the copy), the text below is written by hand and marked as such.
 * Output: docs/agents-audit/7d1/sample/ (PNG files, brief.json, flow.json).
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { db, openDb, setDb } from "../server/db";
import { ENV } from "../server/env";
import { installTeam } from "../server/modules/team";
import { buildBrief, produce, review, approve, exportProduction, getProduction, type Engines } from "../server/modules/studio/production";
import { createContent, getMedia, mediaPath, saveUpload } from "../server/modules/studio";
import { slideHtml, type CarouselText } from "../server/modules/carousel";
import { renderPng } from "../server/modules/studio/render";

(ENV as { market?: unknown }).market = null;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "alon-v2-"));
(ENV as { dataDir: string }).dataDir = tmp;
setDb(openDb(path.join(tmp, "db.sqlite")));
const OUT = path.join(process.cwd(), "docs/agents-audit/7d1/sample");
fs.mkdirSync(OUT, { recursive: true });

db()
  .prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, business_description, profile) VALUES ('he1',?,'he','pro',0,?,?)")
  .run(
    "מספרת הגל",
    "מספרה שכונתית בחיפה, ליד הים. תספורות לנשים ולגברים, צבע ופן.",
    JSON.stringify({ services: [{ name: "תספורת נשים", price: "220 ₪" }, { name: "תספורת גברים", price: "90 ₪" }, { name: "פן", price: "120 ₪" }], tone: "warm" })
  );
installTeam("he1");

const OWNER_SENTENCE = "תעשה לי משהו לאינסטגרם על תספורת נשים לקראת החורף";
// What Alon (the model) would add as creative director. HAND-WRITTEN here, in place of the model.
const BY_HAND = {
  goal: "יותר תורים לתספורת נשים בנובמבר-דצמבר",
  audience: "נשים 25-55 בשכונה, שמסתפרות פעמיים-שלוש בשנה",
  insight: "בחורף השיער נראה עייף בדיוק כשמורידים את הכובע",
  promise: "שיער שנראה טוב גם מתחת לכובע",
  message: "זה הזמן לתספורת חורף",
  concept: "החורף מתחיל בראש",
  artDirection: "צבעי הים של חיפה, טיפוגרפיה גדולה, הרבה אוויר",
  emotion: "חום, ביטחון",
  cta: "קובעים תור בוואטסאפ",
};

const engine: Engines = {
  async copyPiece(ws, b) {
    if (b.format === "carousel") {
      const t: CarouselText = {
        cover: { title: "החורף מתחיל בראש", sub: "3 סימנים שהגיע הזמן לתספורת חורף" },
        points: [
          { title: "הקצוות יבשים", text: "אחרי הקיץ והים הקצוות *נשברים*. גזירה קטנה מחזירה *תנועה*." },
          { title: "הצורה נעלמה", text: "תספורת של יוני כבר *לא מחזיקה* צורה. מתאימים אותה *לעונה*." },
          { title: "הכובע משטיח", text: "שכבות נכונות *מרימות* את השיער גם *אחרי הכובע*." },
        ],
        end: { title: "תספורת נשים · 220 ₪", text: "קובעים תור בוואטסאפ, אנחנו ליד הים." },
        caption: "החורף מתחיל בראש. תספורת נשים 220 ₪.\n#חיפה #מספרה #תספורתחורף",
        coverImage: "",
      };
      const ids: string[] = [];
      for (let i = 0; i < t.points.length + 2; i++) {
        const png = await renderPng(slideHtml(ws, t, i, null), 1080, 1350);
        ids.push(saveUpload(ws, `slide-${i + 1}`, png.toString("base64"), { carousel: "sample", index: i }).id);
      }
      return { mediaIds: ids, text: [t.cover.title, ...t.points.map((p) => p.text), t.end.title, t.caption].join("\n") };
    }
    const m = await createContent(ws, {
      format: b.format as "post" | "story",
      layout: "bold",
      photoIds: [],
      copy: { setup: "מספרת הגל · חיפה", headline: "החורף מתחיל בראש", sub: "תספורת נשים לעונה החדשה · 220 ₪", cta: "קובעים תור בוואטסאפ", caption: "החורף מתחיל בראש.\nתספורת נשים 220 ₪, ליד הים.", hashtags: ["חיפה", "מספרה"], scenes: [] },
      title: "החורף מתחיל בראש",
    });
    return { mediaIds: [m.id], text: "החורף מתחיל בראש\nתספורת נשים לעונה החדשה · 220 ₪" };
  },
};

const flow: Record<string, unknown>[] = [];
const t0 = Date.now();
for (const format of ["post", "story", "carousel"] as const) {
  const brief = await buildBrief("he1", { request: OWNER_SENTENCE, format, ...BY_HAND });
  if (format === "carousel") fs.writeFileSync(path.join(OUT, "brief.json"), JSON.stringify({ ownerSentence: OWNER_SENTENCE, handWrittenInPlaceOfModel: Object.keys(BY_HAND), brief }, null, 2));
  const s = Date.now();
  const { row } = await produce("he1", "אלון · קריאייטיב", brief, engine);
  const steps = [row.status, review("he1", row.id).status];
  const media = JSON.parse(getProduction("he1", row.id)!.media) as string[];
  media.forEach((id, i) => fs.copyFileSync(mediaPath(getMedia("he1", id)!), path.join(OUT, `${format}${media.length > 1 ? `-${i + 1}` : ""}.png`)));
  steps.push(approve("he1", row.id, "owner").status, exportProduction("he1", row.id).status);
  flow.push({ format, id: row.id, steps, files: media.length, ms: Date.now() - s, review: JSON.parse(getProduction("he1", row.id)!.review) });
}
// And one with a wrong price, as a model might write: the check sends it back.
const wrong = await buildBrief("he1", { request: "פוסט מבצע על פן", format: "post" });
const bad: Engines = { copyPiece: async (ws, b) => ({ ...(await engine.copyPiece(ws, b)), text: "פן ב-80 ₪ בלבד!" }) };
const { row } = await produce("he1", "אלון · קריאייטיב", wrong, bad);
flow.push({ format: "post (wrong price)", id: row.id, steps: [row.status, review("he1", row.id).status], review: JSON.parse(getProduction("he1", row.id)!.review) });
fs.writeFileSync(path.join(OUT, "flow.json"), JSON.stringify({ totalMs: Date.now() - t0, paidCalls: 0, flow }, null, 2));
fs.rmSync(tmp, { recursive: true, force: true });
console.log(JSON.stringify({ totalMs: Date.now() - t0, pieces: flow.length, files: fs.readdirSync(OUT) }));
