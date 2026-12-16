/**
 * Creates a demo account with an app, records, documents and an agent team,
 * without calling the AI. Login: demo@example.com / demo12345
 * With MARKET=it (or the argument "it") it creates the Italian demo instead: see seedDemoIt.ts.
 */
import { db } from "./db";
import { createUserWithWorkspace } from "./auth";
import { normalizeSpec, type AppSpec } from "../shared/appSpec";
import { addDocument } from "./modules/brain";
import { saveAgent } from "./modules/agents";
import { createRecord, findEntity, saveSpec } from "./modules/apps";
import { newId, now } from "./db";
import { ENV } from "./env";
import { seedItalianDemo } from "./seedDemoIt";

// The demo follows the market: `MARKET=it npm run seed:demo` or `npm run seed:demo -- it`.
if ((process.argv[2] ?? ENV.market) === "it") {
  seedItalianDemo();
  process.exit(0);
}

const email = "demo@example.com";
if (db().prepare("SELECT 1 FROM users WHERE email = ?").get(email)) {
  console.log("Demo account already exists:", email, "/ demo12345");
  process.exit(0);
}
const { workspaceId } = createUserWithWorkspace(email, "דנה", "demo12345", "סטודיו פילאטיס גל");
db()
  .prepare("UPDATE workspaces SET business_description = ? WHERE id = ?")
  .run("סטודיו פילאטיס בתל אביב. שיעורים קבוצתיים ופרטיים, מנויים חודשיים, שיעור ניסיון ב-50 ש\"ח. פתוח א'-ה' 7:00-21:00, ו' 8:00-13:00.", workspaceId);

const spec: AppSpec = normalizeSpec({
  name: "ניהול לקוחות ושיעורים",
  description: "CRM ללידים ומנויים, ושיבוץ שיעורים",
  color: "#0d9488",
  publicIntro: "רוצים לנסות שיעור? השאירו פרטים ונחזור אליכם היום.",
  entities: [
    {
      key: "leads", name: "לידים", singular: "ליד", icon: "users", boardField: "status", publicForm: true,
      fields: [
        { key: "full_name", label: "שם מלא", type: "text", required: true, options: [], showInList: true },
        { key: "phone", label: "טלפון", type: "phone", required: true, options: [], showInList: true },
        { key: "email", label: "מייל", type: "email", required: false, options: [], showInList: false },
        { key: "source", label: "מקור", type: "select", required: false, options: ["אינסטגרם", "גוגל", "חבר מביא חבר", "אתר"], showInList: true },
        { key: "status", label: "סטטוס", type: "select", required: false, options: ["חדש", "נוצר קשר", "שיעור ניסיון", "נרשם", "לא רלוונטי"], showInList: true },
        { key: "notes", label: "הערות", type: "longtext", required: false, options: [], showInList: false },
      ],
    },
    {
      key: "classes", name: "שיעורים", singular: "שיעור", icon: "calendar", boardField: "", publicForm: false,
      fields: [
        { key: "title", label: "שיעור", type: "text", required: true, options: [], showInList: true },
        { key: "starts_at", label: "מועד", type: "datetime", required: true, options: [], showInList: true },
        { key: "instructor", label: "מדריכה", type: "select", required: false, options: ["גל", "נועה", "מאיה"], showInList: true },
        { key: "capacity", label: "מקומות", type: "number", required: false, options: [], showInList: true },
        { key: "price", label: "מחיר", type: "currency", required: false, options: [], showInList: true },
      ],
    },
  ],
});
const appId = newId();
db()
  .prepare("INSERT INTO apps (id, workspace_id, slug, name, spec, published, created_at, updated_at) VALUES (?,?,?,?,?,1,?,?)")
  .run(appId, workspaceId, "pilates-demo", spec.name, JSON.stringify(spec), now(), now());
saveSpec(workspaceId, appId, spec, "גרסה ראשונה");

const leads = findEntity(spec, "leads")!;
const people: [string, string, string, string][] = [
  ["יעל כהן", "050-1234567", "אינסטגרם", "חדש"],
  ["רוני לוי", "052-7654321", "גוגל", "נוצר קשר"],
  ["מיכל אברהם", "054-1112223", "חבר מביא חבר", "שיעור ניסיון"],
  ["שירה פרץ", "053-9998887", "אינסטגרם", "נרשם"],
  ["עדי מזרחי", "058-4445556", "אתר", "חדש"],
  ["תמר ביטון", "050-2223334", "גוגל", "נרשם"],
];
for (const [full_name, phone, source, status] of people) createRecord(workspaceId, appId, leads, { full_name, phone, source, status });
const classes = findEntity(spec, "classes")!;
createRecord(workspaceId, appId, classes, { title: "פילאטיס מכשירים", starts_at: "2026-12-08T08:00", instructor: "גל", capacity: 6, price: 120 });
createRecord(workspaceId, appId, classes, { title: "מזרן למתחילים", starts_at: "2026-12-08T19:00", instructor: "נועה", capacity: 12, price: 70 });

addDocument(workspaceId, "מחירון 2026", "שיעור ניסיון: 50 ש\"ח.\nמנוי 4 שיעורים בחודש: 380 ש\"ח.\nמנוי 8 שיעורים בחודש: 640 ש\"ח.\nשיעור פרטי: 250 ש\"ח.\nכרטיסייה 10 שיעורי מזרן: 600 ש\"ח, תקפה 4 חודשים.");
addDocument(workspaceId, "מדיניות ביטולים", "ביטול שיעור עד 12 שעות לפני תחילתו – ללא חיוב.\nביטול מאוחר או אי הגעה – השיעור יורד מהמנוי.\nהקפאת מנוי אפשרית פעם בשנה לחודש אחד, באישור הסטודיו.");

const manager = saveAgent(workspaceId, {
  name: "נוי – מענה ללקוחות",
  role: "manager",
  description: "עונה ללקוחות באתר ובוואטסאפ, רושמת לידים ומתאמת שיעורי ניסיון",
  instructions: "דברי בחום ובקצרה. כשמישהו מתעניין – בקשי שם וטלפון ורשמי ליד חדש באפליקציה. מחירים ונהלים – רק מהמוח העסקי.",
  rules: "לא להבטיח הנחות.\nלא למסור פרטים של לקוחות אחרים.",
  tools: ["knowledge", "read_data", "write_data"],
  widget_enabled: true,
  greeting: "היי! אני נוי מסטודיו גל 🙂 איך אפשר לעזור?",
});
saveAgent(workspaceId, {
  name: "אורי – מעקב לידים",
  role: "specialist",
  parent_id: manager.id,
  description: "עובר על לידים פתוחים ומכין הודעות מעקב",
  instructions: "בדוק לידים בסטטוס 'חדש' או 'נוצר קשר' והכן לכל אחד הודעת וואטסאפ אישית וקצרה.",
  rules: "",
  tools: ["read_data", "write_data", "messaging"],
  widget_enabled: false,
  greeting: "",
});
// Demo activity over the last 30 days (sample data, so the results page has something to show).
{
  const d = db();
  const day = 864e5;
  const t0 = Date.now();
  const insConv = d.prepare("INSERT INTO conversations (id, workspace_id, agent_id, kind, channel, external_id, title, created_at, updated_at) VALUES (?,?,?,'agent',?,?,?,?,?)");
  const insMsg = d.prepare("INSERT INTO messages (conversation_id, role, content, created_at) VALUES (?,?,?,?)");
  const questions = ["כמה עולה שיעור ניסיון?", "יש שיעור למתחילות ביום רביעי?", "אפשר להקפיא מנוי?", "איפה אפשר לחנות?", "מה ההבדל בין מזרן למכשירים?"];
  for (let i = 0; i < 46; i++) {
    const when = t0 - Math.floor(Math.random() * 30 * day);
    const channel = i % 3 === 0 ? "whatsapp" : "widget";
    const id = newId();
    const q = questions[i % questions.length];
    insConv.run(id, workspaceId, manager.id, channel, `demo-${i}`, q, when, when);
    insMsg.run(id, "user", JSON.stringify(q), when);
    insMsg.run(id, "assistant", JSON.stringify([{ type: "text", text: "(תשובת דמו)" }]), when + 4000);
  }
  for (let i = 0; i < 12; i++) {
    const when = t0 - Math.floor(Math.random() * 30 * day);
    const r = createRecord(workspaceId, appId, leads, { full_name: `ליד מהאתר ${i + 1}`, phone: "050-0000000", source: "אתר" }, "public_form");
    d.prepare("UPDATE records SET created_at = ?, updated_at = ? WHERE id = ?").run(when, when, r.id);
  }
  const insOut = d.prepare("INSERT INTO outbox (workspace_id, channel, recipient, body, status, created_at) VALUES (?,?,?,?,?,?)");
  for (let i = 0; i < 9; i++) insOut.run(workspaceId, "whatsapp", "050-0000000", "היי! רצינו לבדוק אם תרצי לקבוע שיעור ניסיון 🙂", i < 6 ? "sent" : "pending", t0 - Math.floor(Math.random() * 30 * day));
}
console.log("Demo account created:", email, "/ demo12345");
