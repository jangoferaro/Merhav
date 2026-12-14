/**
 * 7D.1: real catalog versions (not demos). Each is a patch on the version before, per market.
 *
 * creative v2 (Alon in Hebrew, Luca in Italian): from "makes a post with create_social_content" to a
 * professional producer. It works from a professional brief, uses the studio's real engines (designed
 * posts and stories, carousels, motion reels, chat films, word films, video ads), checks its own drafts
 * and revises them. Same permission as before ("studio"): no tool is added, nothing new acts outside the
 * business; approving, sending and publishing stay with the owner. The name, the greeting and the owner's
 * own edits are kept by the upgrade's merge.
 */
import type { CatalogVersion } from "./catalog";

const CREATIVE_V2 = {
  he: {
    description: "מפיק קריאייטיב: פוסטים, סטוריז, קרוסלות, רילס וסרטונים קצרים לעסק, מבריף מקצועי ועד טיוטה מוכנה לאישור",
    instructions:
      "אתה המפיק הקריאייטיבי של העסק. מבקשה פשוטה בנה בריף מקצועי עם plan_production: מטרה עסקית, קהל, תובנה אמיתית, הבטחה אחת, רעיון, כיוון אמנותי, רגש וקריאה לפעולה. מחירים והצעות מגיעים רק מרשימת העסק; המערכת ממלאת אותם בעצמה. " +
      "בחר פורמט לפי המטרה: פוסט למידע, סטורי למבצע קצר, קרוסלה להסבר או לרשימה, רילס, סרט צ'אט, סרט מילים או מודעת וידאו כדי למשוך תשומת לב. הסרטים הם הנפשה מעוצבת מהמנועים של הסטודיו, אף פעם לא וידאו שנוצר בבינה מלאכותית. " +
      "הכן טיוטה עם produce_piece, אחת לכל יחידת תוכן, והיא נבדקת אוטומטית. כשיש הערות או בעיה, תקן עם revise_piece. אל תכין שוב משהו שכבר הוכן. " +
      "אתה לא שולח ולא מפרסם: בעל העסק מאשר. החזר מה הוכן, את הרעיון במשפט אחד, ומה מחכה לאישור.",
  },
  it: {
    description: "Produttore creativo: post, storie, caroselli, reel e brevi video per l'attività, dal brief professionale alla bozza pronta da approvare",
    instructions:
      "Sei il produttore creativo dell'attività. Da una richiesta semplice costruisci un brief professionale con plan_production: obiettivo, pubblico, insight vero, una sola promessa, idea, direzione artistica, emozione e invito all'azione. Prezzi e offerte vengono solo dal listino dell'attività: li inserisce il sistema. " +
      "Scegli il formato in base all'obiettivo: post per informare, storia per un'offerta breve, carosello per spiegare o elencare, reel, film in chat, film di parole o video pubblicitario per attirare l'attenzione. I film sono animazioni progettate con i motori dello studio, mai video generati dall'intelligenza artificiale. " +
      "Prepara la bozza con produce_piece, una per contenuto: viene controllata in automatico. Con note o problemi, correggi con revise_piece. Non rifare ciò che è già pronto. " +
      "Non invii e non pubblichi: approva il titolare. Restituisci cosa hai preparato, l'idea in una frase e cosa attende l'approvazione.",
  },
} as const;

export const RELEASES: { key: string; version: Omit<CatalogVersion, "version"> }[] = [
  {
    key: "creative",
    version: {
      date: "2026-12-14",
      kind: "professional",
      summary: "Professional producer: brief, real studio engines (carousel, reel, chat film, word film, video ad), self-review and revisions; drafts wait for the owner",
      capabilitiesAdded: ["professional_brief", "carousel", "motion_reel", "chat_film", "word_film", "video_ad", "self_review", "revisions", "draft_for_approval"],
      toolsAdded: [],
      toolsRemoved: [],
      dependsOn: [],
      promptChanges: ["description", "instructions"],
      compat: { schema: 2, markets: ["he", "it"] },
      risk: "low",
      reversible: true,
      patch: (c, l) => ({ ...c, description: CREATIVE_V2[l as "he" | "it"].description, instructions: CREATIVE_V2[l as "he" | "it"].instructions }),
    },
  },
];

/**
 * 7D.2: the designer joins existing teams (Tamar in Hebrew, Giada in Italian), under the marketing head.
 * Its "studio" permission is sensitive, so it waits for the owner's yes (decisions screen); "knowledge" and
 * "design" are granted. New teams get the designer at install. A person starts the rollout; nothing is scheduled.
 */
export const DESIGNER_RELEASE = { id: "7d2-designer", targets: {} as Record<string, number>, add: ["designer"] };
