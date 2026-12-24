import { db, now } from "../../db";
import { saveBrandKit } from "../brandkit";

/**
 * The creative studio's test bench: once a day (only when CREATIVE_BENCH=on, so the spend is the
 * owner's choice) the full ad engine runs for one of a few very different made-up businesses, each
 * with its own colours and type, and the result is written to the server log: the brief's idea, the
 * words, the director's scores and notes. That log is what the engine is improved from.
 * The businesses are workspaces of their own (kind 'bench'): no owner, no phone, no site, left out of the admin's numbers.
 */

type Bench = { key: string; name: string; about: string; services: string[]; topic: string; palette: [string, string, string, string, string]; font: string; bodyFont: string };

export const BENCH: Bench[] = [
  { key: "salon", name: "סטודיו נועה", about: "מספרה בוטיק בגבעתיים: תספורות, צבע, החלקות ותסרוקות לאירועים. נועה עובדת לבד, בתיאום מראש.", services: ["תספורת נשים", "צבע ושורשים", "החלקה", "תסרוקת ערב"], topic: "תסרוקת לאירוע", palette: ["#3B2A4A", "#5C4470", "#E07A5F", "#221A2B", "#FAF6F1"], font: "frank-ruhl-libre", bodyFont: "assistant" },
  { key: "falafel", name: "הפלאפל של שמעון", about: "דוכן פלאפל בשוק התקווה מאז 1987. פלאפל מטוגן במקום, חומוס בבית, סלטים טריים כל בוקר.", services: ["מנת פלאפל", "חצי מנה", "צלחת חומוס", "משלוחים באזור"], topic: "ארוחת צהריים מהירה", palette: ["#1F4D2B", "#2E6B3C", "#F2B705", "#1A1A1A", "#FFF8E7"], font: "secular-one", bodyFont: "heebo" },
  { key: "lawyer", name: "משרד עו״ד מיכל לוי", about: "עורכת דין לדיני משפחה בחיפה: גירושין, הסכמי ממון, משמורת וצוואות. פגישת היכרות ראשונה ללא עלות.", services: ["הסכם ממון", "גירושין בהסכמה", "צוואות", "משמורת"], topic: "הסכם ממון לפני החתונה", palette: ["#14213D", "#22335C", "#C9A227", "#0B1222", "#F5F3EE"], font: "frank-ruhl-libre", bodyFont: "assistant" },
  { key: "plumber", name: "אבי אינסטלציה", about: "אינסטלטור מוסמך בשרון: איתור נזילות, פתיחת סתימות, דודים ותיקונים. מגיע תוך שעתיים, גם בערב.", services: ["איתור נזילות", "פתיחת סתימות", "החלפת דוד", "תיקוני צנרת"], topic: "נזילה בלילה", palette: ["#0B3C5D", "#1D5F8A", "#F26B1D", "#0A1F2E", "#F4F7F9"], font: "heebo", bodyFont: "heebo" },
  { key: "yoga", name: "נשימה – סטודיו ליוגה", about: "סטודיו ליוגה קטן בפרדס חנה: שיעורי ויניאסה, יוגה עדינה ומדיטציה, קבוצות של עד 10 משתתפים.", services: ["ויניאסה", "יוגה עדינה", "מדיטציה", "שיעור ניסיון"], topic: "שיעור ניסיון ראשון", palette: ["#5B6B4E", "#7D8C6A", "#D98E73", "#2B2F27", "#F6F2EA"], font: "assistant", bodyFont: "assistant" },
  { key: "bakery", name: "לחם בבית", about: "מאפייה שכונתית בירושלים: לחמי מחמצת, חלות לשבת, עוגות שמרים. אופים כל לילה, פותחים בשש.", services: ["לחם מחמצת", "חלות לשבת", "עוגת שמרים", "הזמנות מראש"], topic: "חלות לשבת", palette: ["#6B3E26", "#8C5A3C", "#E8B04B", "#2A1A12", "#FBF5EC"], font: "suez-one", bodyFont: "heebo" },
];

/** The bench's workspace for one business, made once. */
export function benchWorkspace(b: Bench) {
  const id = `bench-${b.key}`;
  if (!db().prepare("SELECT 1 FROM workspaces WHERE id = ?").get(id)) {
    const profile = { services: b.services.map((name) => ({ name, price: "", duration: "", notes: "" })) };
    db()
      .prepare("INSERT INTO workspaces (id, name, locale, plan, kind, business_description, profile, created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(id, b.name, "he", "business", "bench", b.about, JSON.stringify(profile), 0); // created "at 0": never a signup in the stats
    const [primary, secondary, accent, ink, paper] = b.palette;
    saveBrandKit(id, { name: b.name, font: b.font, bodyFont: b.bodyFont, palette: { primary, secondary, accent, ink, paper } } as never);
  }
  return id;
}

/** Every attempt is written down before it starts, so a failing run is not retried all day (each try costs). */
const runs = () => {
  db().exec("CREATE TABLE IF NOT EXISTS bench_runs (day TEXT NOT NULL, business TEXT NOT NULL, at INTEGER NOT NULL)");
  return db();
};
const today = () => new Date().toISOString().slice(0, 10);
export const benchRunsToday = () => (runs().prepare("SELECT count(*) AS n FROM bench_runs WHERE day = ?").get(today()) as { n: number }).n;

/** One run, for the business whose turn it is today; logged in full. */
export async function runBench(key?: string) {
  const day = Math.floor(Date.now() / 86400e3);
  const b = BENCH.find((x) => x.key === key) ?? BENCH[day % BENCH.length];
  const ws = benchWorkspace(b);
  runs().prepare("INSERT INTO bench_runs (day, business, at) VALUES (?,?,?)").run(today(), b.key, now());
  const t0 = Date.now();
  const { makeVideoAd } = await import("./ad");
  const r = await makeVideoAd(ws, b.topic);
  const meta = JSON.parse((db().prepare("SELECT meta FROM media WHERE id = ?").get(r.id) as { meta: string }).meta) as {
    brief?: { truth: string; promise: string; why: string };
    reviews?: { score: number; verdict: string }[];
  };
  const line = [
    `creative bench ${b.key} (${Math.round((Date.now() - t0) / 1000)}s, ${r.format})`,
    `idea: ${r.idea}`,
    meta.brief ? `truth: ${meta.brief.truth} | promise: ${meta.brief.promise}` : "no brief",
    `film: ${r.title}`,
    `scores: ${(meta.reviews ?? []).map((x) => x.score).join(" -> ") || "none"}`,
    ...(meta.reviews ?? []).map((x, i) => `review ${i + 1}: ${x.verdict}`),
  ].join("\n  ");
  console.info(line);
  return { id: r.id, workspace: ws, log: line };
}

/** The scheduler's step: at most CREATIVE_BENCH_PER_DAY runs a day (default 1), only when it is on. */
export async function dueBench() {
  if (process.env.CREATIVE_BENCH !== "on") return;
  if (benchRunsToday() >= Math.max(1, Number(process.env.CREATIVE_BENCH_PER_DAY || 1))) return;
  await runBench().catch((e) => console.warn("creative bench failed:", (e as Error).message));
}
