/**
 * 7D.1-C: the owner's decisions about the team's upgrades, in plain words.
 *
 * Behind a flag, off by default (OWNER_DECISIONS=on). Nothing here is shown to customers.
 * What reaches the owner is matched to risk and real impact:
 *   - a new ability an agent got (informational; the owner may undo it);
 *   - a permission that waits for a yes (an agent may act outside: search the web, send, write records);
 *   - a routine version that costs more;
 *   - a choice only the owner can make (two front desks; their own note vs the new role text; a new schedule).
 * Small fixes that change nothing the owner sees (a wording fix, a tool taken away by the platform) are not
 * shown: they are in the activity log.
 * The text never names functions, internal versions or JSON. The same items are rendered for the web screen
 * and for the owner's WhatsApp chat (renderWhatsApp, which only builds the text; nothing is sent here).
 */
import { pastTexts } from "./upgrades/pastTexts";
import { db, now } from "./db";
import { workspaceLocale } from "./locale";
import type { Locale } from "../shared/locale";
import { catalogContent, catalogEntry } from "./upgrades/catalog";
import { approveGrant, declineGrant, rollbackUpgrade } from "./upgrades/engine";
import { frontDeskOf, setFrontDesk } from "./upgrades/frontDesk";

export const decisionsEnabled = () => process.env.OWNER_DECISIONS === "on";

export type Action = "approve" | "decline" | "later" | "choose";
export type Decision = {
  key: string;
  kind: "news" | "permission" | "choice";
  agent: string;
  title: string;
  whatChanges: string;
  benefit: string;
  kept: string;
  cost: string;
  permission: string;
  undo: string;
  details: string[];
  /** The buttons, in the owner's words. */
  actions: { action: Action; label: string; value?: string }[];
  state: "open" | "later";
};

type L = Locale;
const T = (l: L, he: string, it: string) => (l === "it" ? it : he);
const first = (name: string) => name.split(" · ")[0];

/** What each new ability means for the business, in the owner's words. */
const CAPS: Record<string, { he: string; it: string }> = {
  carousel: { he: "ליצור קרוסלות מעוצבות עבור העסק שלך", it: "creare caroselli curati per la tua attività" },
  professional_brief: { he: "לבנות בריף מקצועי מבקשה של משפט אחד", it: "costruire un brief professionale da una richiesta di una riga" },
  motion_reel: { he: "להכין רילס מונפש בצבעי המותג", it: "preparare reel animati nei colori del marchio" },
  chat_film: { he: "להכין סרטון קצר בסגנון שיחת וואטסאפ", it: "preparare un breve video in stile chat WhatsApp" },
  word_film: { he: "להכין סרטון מילים קצבי", it: "preparare un video ritmato di parole" },
  video_ad: { he: "להכין מודעת וידאו קצרה מרעיון שנבחר מתוך שלושה", it: "preparare un breve video pubblicitario da un'idea scelta fra tre" },
  self_review: { he: "לבדוק כל טיוטה לפני שהיא מגיעה אליך, כולל מחירים", it: "controllare ogni bozza prima che ti arrivi, prezzi compresi" },
  revisions: { he: "לתקן לפי ההערות שלך בלי להתחיל מחדש", it: "correggere secondo le tue note senza ricominciare" },
  draft_for_approval: { he: "להשאיר כל דבר כטיוטה עד שתאשר", it: "lasciare tutto in bozza finché non approvi" },
  headline_method: { he: "לכתוב כמה כותרות ולבחור את החזקה", it: "scrivere più titoli e scegliere il più forte" },
  reads_records: { he: "לקרוא את הרשומות של העסק", it: "leggere i dati dell'attività" },
};
const HEADLINE_ORDER = ["carousel", "video_ad", "chat_film", "motion_reel", "word_film", "headline_method", "professional_brief", "reads_records"];

/** What a permission lets an agent do, and the benefit. */
const TOOLS: Record<string, { he: [string, string]; it: [string, string] }> = {
  web_search: { he: ["לחקור מקורות באינטרנט לפני כתיבת תוכן", "תוכן מדויק ועדכני יותר"], it: ["cercare fonti su internet prima di scrivere", "contenuti più precisi e aggiornati"] },
  messaging: { he: ["לשלוח הודעות ללקוחות", "מענה מהיר יותר ללקוחות"], it: ["inviare messaggi ai clienti", "risposte più rapide ai clienti"] },
  write_data: { he: ["לרשום פניות ולקוחות במערכת", "שום פנייה לא הולכת לאיבוד"], it: ["registrare richieste e clienti", "nessuna richiesta va persa"] },
  booking: { he: ["לקבוע ולבטל תורים", "פחות שיחות טלפון"], it: ["fissare e annullare appuntamenti", "meno telefonate"] },
  studio: { he: ["להכין עיצובים וסרטונים בסטודיו", "תוכן מוכן לרשתות"], it: ["preparare grafiche e video nello studio", "contenuti pronti per i social"] },
  blog: { he: ["לפרסם כתבות באתר", "אתר חי ומתעדכן"], it: ["pubblicare articoli sul sito", "un sito sempre aggiornato"] },
  invoices: { he: ["להפיק קבלות", "פחות עבודה ידנית"], it: ["emettere ricevute", "meno lavoro manuale"] },
  approvals: { he: ["לטפל בהודעות שמחכות לאישור", "פחות דברים תקועים"], it: ["gestire i messaggi in attesa", "meno cose ferme"] },
};

const seen = (ws: string) =>
  new Map((db().prepare("SELECT item_key, state, later_until FROM owner_decisions WHERE workspace_id = ?").all(ws) as { item_key: string; state: string; later_until: number }[]).map((r) => [r.item_key, r]));

function agentName(id: string) {
  return first((db().prepare("SELECT name FROM agents WHERE id = ?").get(id) as { name: string } | undefined)?.name ?? "");
}

export function listDecisions(ws: string): Decision[] {
  const l = workspaceLocale(ws);
  const s = seen(ws);
  const out: Decision[] = [];
  const state = (key: string): Decision["state"] | null => {
    const r = s.get(key);
    if (!r) return "open";
    if (r.state === "later") return r.later_until > now() ? null : "open";
    return null;
  };
  const yesNo = (yes: string, no: string): Decision["actions"] => [
    { action: "approve", label: yes },
    { action: "decline", label: no },
    { action: "later", label: T(l, "אחליט אחר כך", "Decido dopo") },
  ];

  // New abilities from an upgrade (informational; can be undone).
  const ups = db().prepare("SELECT id, agent_id, catalog_key, from_version, to_version, run_id FROM agent_upgrades WHERE workspace_id = ? AND action = 'upgraded' AND status = 'applied' ORDER BY id").all(ws) as { id: number; agent_id: string; catalog_key: string; from_version: number; to_version: number; run_id: string }[];
  for (const u of ups) {
    const caps = (catalogEntry(u.catalog_key)?.versions.slice(u.from_version, u.to_version) ?? []).flatMap((v) => v.capabilitiesAdded).filter((c) => CAPS[c]);
    if (!caps.length) continue; // a fix that changes nothing the owner sees: activity log only
    const key = `up:${u.id}`;
    const st = state(key);
    if (!st) continue;
    const name = agentName(u.agent_id);
    const head = HEADLINE_ORDER.find((c) => caps.includes(c)) ?? caps[0];
    const waiting = (db().prepare("SELECT tool FROM agent_grants WHERE agent_id = ? AND to_version = ? AND status = 'waiting'").all(u.agent_id, u.to_version) as { tool: string }[]).length;
    const ownNote = db().prepare("SELECT 1 FROM agent_conflicts WHERE agent_id = ? AND to_version = ? AND status = 'open' AND field = 'instructions'").get(u.agent_id, u.to_version);
    out.push({
      key,
      kind: "news",
      agent: name,
      title: T(l, `חדש אצל ${name}: אפשר עכשיו ${CAPS[head].he}.`, `Novità per ${name}: ora può ${CAPS[head].it}.`),
      whatChanges: T(l, `${caps.length} יכולות חדשות. הרשימה המלאה בפרטים.`, `${caps.length} nuove capacità. L'elenco completo nei dettagli.`),
      benefit: T(l, "תוכן מקצועי יותר בפחות זמן שלך. כל דבר מחכה לאישור שלך לפני שהוא יוצא.", "Contenuti più professionali con meno tempo tuo. Niente esce senza la tua approvazione."),
      kept: T(l, `השם, ההנחיות האישיות שלך, השיחות והזיכרון של העסק נשארו כמו שהם${ownNote ? ". ההנחיה האישית שלך מחכה להחלטה שלך למטה" : ""}.`, `Il nome, le tue istruzioni personali, le conversazioni e la memoria dell'attività restano come sono${ownNote ? ". La tua istruzione personale attende una tua decisione qui sotto" : ""}.`),
      cost: T(l, "אין עלות קבועה נוספת. כל עיצוב או סרטון נספר מהמכסה החודשית, כמו היום.", "Nessun costo fisso in più. Ogni grafica o video conta nella quota mensile, come oggi."),
      permission: waiting ? T(l, "יש הרשאה אחת שמחכה לך בנפרד.", "C'è un permesso che ti aspetta a parte.") : T(l, "לא נוספה שום הרשאה. שום דבר לא נשלח ולא מתפרסם בלי אישור שלך.", "Nessun nuovo permesso. Niente viene inviato o pubblicato senza di te."),
      undo: T(l, "אפשר לבטל בכל רגע ולחזור למצב הקודם.", "Puoi annullare in ogni momento e tornare a prima."),
      details: caps.map((c) => CAPS[c][l === "it" ? "it" : "he"]),
      actions: yesNo(T(l, "מעולה, להשאיר", "Perfetto, tienilo"), T(l, "לבטל את השדרוג", "Annulla l'aggiornamento")),
      state: st,
    });
  }

  // Permissions that wait for a yes (tools, and routine versions that cost more).
  const grants = db().prepare("SELECT agent_id, tool, to_version FROM agent_grants WHERE workspace_id = ? AND status = 'waiting' ORDER BY created_at").all(ws) as { agent_id: string; tool: string; to_version: number }[];
  for (const g of grants) {
    const key = `grant:${g.agent_id}:${g.tool}`;
    const st = state(key);
    if (!st) continue;
    const name = agentName(g.agent_id);
    if (g.tool.startsWith("routine:")) {
      const r = db().prepare("SELECT name FROM routines WHERE agent_id = ? AND catalog_key = ?").get(g.agent_id, g.tool.slice(8)) as { name: string } | undefined;
      out.push({
        key,
        kind: "permission",
        agent: name,
        title: T(l, `גרסה משופרת למשימה הקבועה "${r?.name ?? ""}" של ${name}. להפעיל?`, `Una versione migliore dell'attività fissa "${r?.name ?? ""}" di ${name}. La attivo?`),
        whatChanges: T(l, "המשימה תעשה יותר בכל הפעלה.", "L'attività farà di più a ogni esecuzione."),
        benefit: T(l, "תוצאה מלאה יותר בלי עבודה שלך.", "Un risultato più completo senza lavoro tuo."),
        kept: T(l, "התזמון שקבעת, וההפעלה או הכיבוי שלה, לא משתנים.", "L'orario che hai scelto, e se è attiva o no, non cambiano."),
        cost: T(l, "יש עלות נוספת קטנה בכל הפעלה, מתוך המכסה החודשית.", "Un piccolo costo in più a ogni esecuzione, dalla quota mensile."),
        permission: T(l, "צריך את האישור שלך.", "Serve la tua approvazione."),
        undo: T(l, "אפשר לבטל ולחזור לגרסה הקודמת.", "Puoi annullare e tornare alla versione di prima."),
        details: [],
        actions: yesNo(T(l, "כן, להפעיל", "Sì, attiva"), T(l, "לא, להשאיר כמו שזה", "No, lascia così")),
        state: st,
      });
      continue;
    }
    const tt = TOOLS[g.tool];
    if (!tt) continue;
    const [what, benefit] = tt[l === "it" ? "it" : "he"];
    out.push({
      key,
      kind: "permission",
      agent: name,
      title: T(l, `לתת ל${name} אפשרות ${what}?`, `Dare a ${name} la possibilità di ${what}?`),
      whatChanges: T(l, `ל${name} תהיה אפשרות ${what}.`, `${name} potrà ${what}.`),
      benefit,
      kept: T(l, "כל השאר נשאר כמו שהוא.", "Tutto il resto resta com'è."),
      cost: g.tool === "web_search" ? T(l, "חיפוש עולה מעט, מתוך המכסה החודשית.", "Ogni ricerca costa poco, dalla quota mensile.") : T(l, "אין עלות נוספת.", "Nessun costo in più."),
      permission: T(l, "זו הרשאה חדשה: היא לא תופעל בלי האישור שלך.", "È un permesso nuovo: non si attiva senza di te."),
      undo: T(l, "אפשר להוריד את ההרשאה בכל רגע בעמוד הצוות.", "Puoi toglierlo in ogni momento nella pagina del team."),
      details: [],
      actions: yesNo(T(l, "כן, לאשר", "Sì, approva"), T(l, "לא עכשיו", "Non ora")),
      state: st,
    });
  }

  // Choices only the owner can make.
  const conflicts = db().prepare("SELECT id, agent_id, catalog_key, field, to_version, reason FROM agent_conflicts WHERE workspace_id = ? AND status = 'open' ORDER BY id").all(ws) as { id: number; agent_id: string; catalog_key: string; field: string; to_version: number; reason: string }[];
  for (const c of conflicts) {
    const key = `conflict:${c.id}`;
    const st = state(key);
    if (!st) continue;
    if (c.field === "front_desk") {
      const desks = db().prepare("SELECT id, name FROM agents WHERE workspace_id = ? AND widget_enabled = 1 ORDER BY created_at").all(ws) as { id: string; name: string }[];
      const today = first(frontDeskOf(ws)?.name ?? "");
      out.push({
        key,
        kind: "choice",
        agent: "",
        title: T(l, "מצאנו שתי הגדרות לקבלת לקוחות. מי תרצה שיענה לפניות חדשות?", "Abbiamo trovato due impostazioni per l'accoglienza. Chi vuoi che risponda alle nuove richieste?"),
        whatChanges: T(l, `רק מי שעונה ללקוחות חדשים באתר, בטלפון ובווידאו. היום עונה ${today}.`, `Solo chi risponde ai nuovi clienti sul sito, al telefono e in video. Oggi risponde ${today}.`),
        benefit: T(l, "לקוחות פוגשים תמיד את אותו נציג.", "I clienti trovano sempre lo stesso assistente."),
        kept: T(l, "השיחות הקיימות והקישורים הקיימים ממשיכים לעבוד.", "Le conversazioni e i link esistenti continuano a funzionare."),
        cost: T(l, "אין עלות.", "Nessun costo."),
        permission: T(l, "לא נדרשת הרשאה.", "Nessun permesso necessario."),
        undo: T(l, "אפשר לשנות בכל רגע בהגדרות.", "Puoi cambiarlo quando vuoi nelle impostazioni."),
        details: [],
        actions: [...desks.map((d) => ({ action: "choose" as const, label: first(d.name), value: d.id })), { action: "later", label: T(l, "אחליט אחר כך", "Decido dopo") }],
        state: st,
      });
      continue;
    }
    if (c.field === "instructions") {
      const name = agentName(c.agent_id);
      out.push({
        key,
        kind: "choice",
        agent: name,
        title: T(l, `הוספת הנחיות אישיות ל${name}. לשמור אותן לצד השדרוג החדש?`, `Avevi aggiunto istruzioni personali per ${name}. Le teniamo insieme all'aggiornamento?`),
        whatChanges: T(l, `אם תאשר: ${name} יקבל את הנחיות העבודה החדשות, וההנחיות האישיות שלך יישארו בסוף.`, `Se approvi: ${name} riceve le nuove istruzioni di lavoro e le tue restano in fondo.`),
        benefit: T(l, "עבודה מקצועית יותר, בלי לאבד את מה שביקשת.", "Lavoro più professionale, senza perdere ciò che avevi chiesto."),
        kept: T(l, "ההנחיות האישיות שלך נשמרות בכל מקרה.", "Le tue istruzioni personali restano in ogni caso."),
        cost: T(l, "אין עלות.", "Nessun costo."),
        permission: T(l, "לא נדרשת הרשאה.", "Nessun permesso necessario."),
        undo: T(l, "אפשר לחזור להנחיות הקודמות בכל רגע.", "Puoi tornare alle istruzioni di prima in ogni momento."),
        details: [],
        actions: yesNo(T(l, "כן, לשמור את שתיהן", "Sì, tieni entrambe"), T(l, "רק ההנחיות שלי", "Solo le mie")),
        state: st,
      });
      continue;
    }
    if (c.field === "routine.every_minutes" && c.reason.startsWith("schedule_proposed:")) {
      const mins = Number(c.reason.split(":")[1]);
      const r = db().prepare("SELECT name, every_minutes FROM routines WHERE agent_id = ? AND catalog_key = ?").get(c.agent_id, c.catalog_key) as { name: string; every_minutes: number } | undefined;
      const every = (m: number) => (m % 10080 === 0 ? T(l, `כל ${m / 10080 === 1 ? "שבוע" : `${m / 10080} שבועות`}`, `ogni ${m / 10080 === 1 ? "settimana" : `${m / 10080} settimane`}`) : m % 1440 === 0 ? T(l, `כל ${m / 1440 === 1 ? "יום" : `${m / 1440} ימים`}`, `ogni ${m / 1440 === 1 ? "giorno" : `${m / 1440} giorni`}`) : T(l, `כל ${Math.round(m / 60)} שעות`, `ogni ${Math.round(m / 60)} ore`));
      out.push({
        key,
        kind: "choice",
        agent: agentName(c.agent_id),
        title: T(l, `להריץ את "${r?.name ?? ""}" ${every(mins)} במקום ${every(r?.every_minutes ?? mins)}?`, `Eseguire "${r?.name ?? ""}" ${every(mins)} invece di ${every(r?.every_minutes ?? mins)}?`),
        whatChanges: T(l, "רק התדירות.", "Solo la frequenza."),
        benefit: T(l, "זו התדירות שעובדת הכי טוב לרוב העסקים.", "È la frequenza che funziona meglio per la maggior parte delle attività."),
        kept: T(l, "אם תסרב, התזמון שלך נשאר.", "Se rifiuti, resta il tuo orario."),
        cost: mins < (r?.every_minutes ?? mins) ? T(l, "יותר הפעלות, מתוך המכסה החודשית.", "Più esecuzioni, dalla quota mensile.") : T(l, "אין עלות נוספת.", "Nessun costo in più."),
        permission: T(l, "לא נדרשת הרשאה.", "Nessun permesso necessario."),
        undo: T(l, "אפשר לשנות בכל רגע.", "Puoi cambiarlo quando vuoi."),
        details: [],
        actions: yesNo(T(l, "כן, לעדכן", "Sì, aggiorna"), T(l, "להשאיר כמו שזה", "Lascia così")),
        state: st,
      });
    }
  }
  // What needs an answer first; news last.
  const order = { choice: 0, permission: 1, news: 2 };
  return out.sort((a, b) => order[a.kind] - order[b.kind]);
}

const mark = (ws: string, key: string, st: "approved" | "declined" | "later") =>
  db()
    .prepare("INSERT INTO owner_decisions (workspace_id, item_key, state, decided_at, later_until) VALUES (?,?,?,?,?) ON CONFLICT(workspace_id, item_key) DO UPDATE SET state = excluded.state, decided_at = excluded.decided_at, later_until = excluded.later_until")
    .run(ws, key, st, now(), st === "later" ? now() + 3 * 86400e3 : 0);

/** Carries out the owner's answer. Only an item on the owner's current list can be answered. */
export function decide(ws: string, key: string, action: Action, value?: string): { ok: boolean } {
  const item = listDecisions(ws).find((d) => d.key === key);
  if (!item || !item.actions.some((a) => a.action === action && (action !== "choose" || a.value === value))) return { ok: false };
  if (action === "later") {
    mark(ws, key, "later");
    return { ok: true };
  }
  const [type, a] = key.split(":");
  const tool = key.split(":").slice(2).join(":");
  if (type === "up") {
    if (action === "decline") {
      const r = db().prepare("SELECT run_id, agent_id FROM agent_upgrades WHERE id = ? AND workspace_id = ?").get(Number(a), ws) as { run_id: string; agent_id: string };
      rollbackUpgrade(ws, r.run_id, r.agent_id);
    }
  } else if (type === "grant") {
    if (action === "approve" ? !approveGrant(ws, a, tool) : !declineGrant(ws, a, tool)) return { ok: false };
  } else if (type === "conflict") {
    const c = db().prepare("SELECT agent_id, catalog_key, field, to_version, reason FROM agent_conflicts WHERE id = ? AND workspace_id = ?").get(Number(a), ws) as { agent_id: string; catalog_key: string; field: string; to_version: number; reason: string };
    if (c.field === "front_desk" && action === "choose" && value && !setFrontDesk(ws, value)) return { ok: false };
    if (c.field === "instructions" && action === "approve") keepBoth(ws, c.agent_id, c.catalog_key, c.to_version);
    if (c.field === "routine.every_minutes" && action === "approve") db().prepare("UPDATE routines SET every_minutes = ? WHERE agent_id = ? AND catalog_key = ?").run(Number(c.reason.split(":")[1]), c.agent_id, c.catalog_key);
    db().prepare("UPDATE agent_conflicts SET status = 'resolved' WHERE id = ?").run(Number(a));
  }
  mark(ws, key, action === "decline" ? "declined" : "approved");
  return { ok: true };
}

/** "Keep both": the new role text, with the owner's own lines (those not in the catalog text before) at the end. */
function keepBoth(ws: string, agentId: string, key: string, to: number) {
  const l = workspaceLocale(ws);
  const cur = (db().prepare("SELECT instructions, catalog_version FROM agents WHERE id = ?").get(agentId) as { instructions: string; catalog_version: number });
  // Lines the platform wrote: every earlier catalog version, the texts shipped before versioning (T12 pastTexts), and
  // the agent's own recorded base before this upgrade. What is left is the owner's.
  const upBase = db().prepare("SELECT base_before FROM agent_upgrades WHERE agent_id = ? AND to_version = ? AND action = 'upgraded' AND status = 'applied' ORDER BY id DESC LIMIT 1").get(agentId, to) as { base_before: string | null } | undefined;
  let recorded = "";
  try {
    recorded = upBase?.base_before ? ((JSON.parse(JSON.parse(upBase.base_before).base) as { instructions?: string }).instructions ?? "") : "";
  } catch {
    recorded = "";
  }
  const before = new Set([...Array.from({ length: Math.max(1, to - 1) }, (_, i) => catalogContent(key, l, i + 1)?.instructions ?? ""), ...pastTexts(key, l, "instructions"), recorded].flatMap((t) => t.split("\n")));
  const own = cur.instructions.split("\n").filter((line) => line.trim() && !before.has(line));
  const next = [catalogContent(key, l, to)?.instructions ?? cur.instructions, ...own].join("\n");
  db().prepare("UPDATE agents SET instructions = ? WHERE id = ?").run(next, agentId);
}

/**
 * The same decisions as one WhatsApp message to the owner, with short replies ("1 כן", "1 לא", "1 אחר כך").
 * Only the text: sending goes through the owner line's normal path, and nothing calls it yet.
 */
export function renderWhatsApp(ws: string): string {
  const l = workspaceLocale(ws);
  const items = listDecisions(ws).filter((d) => d.state === "open").slice(0, 5);
  if (!items.length) return "";
  const lines = [T(l, "כמה דברים חדשים בצוות שלך:", "Qualche novità nel tuo team:"), ""];
  items.forEach((d, i) => {
    lines.push(`${i + 1}. ${d.title}`);
    if (d.cost && d.kind !== "choice") lines.push(`   ${d.cost}`);
    const word = { approve: T(l, "כן", "sì"), decline: T(l, "לא", "no"), later: T(l, "אחר כך", "dopo") } as const;
    const meaning = (label: string) => label.replace(/^(כן|לא|sì|no),\s*/i, "");
    const opts = d.actions.map((a, j) =>
      a.action === "choose" ? `${i + 1}${String.fromCharCode(97 + j)} = ${a.label}` : a.action === "later" ? `${i + 1} ${word.later}` : `${i + 1} ${word[a.action]} = ${meaning(a.label)}`
    );
    lines.push(`   ${T(l, "לענות", "Rispondi")}: ${opts.join(" · ")}`);
  });
  return lines.join("\n");
}

/** The owner's WhatsApp reply to that message ("1 כן", "2b", "3 אחר כך") as a decision; null if it is not one. */
export function parseWhatsAppReply(ws: string, text: string): { key: string; action: Action; value?: string } | null {
  const l = workspaceLocale(ws);
  const items = listDecisions(ws).filter((d) => d.state === "open").slice(0, 5);
  const m = text.trim().match(/^(\d)([a-e])?(?:\s+(.*))?$/iu);
  if (!m) return null;
  const d = items[Number(m[1]) - 1];
  if (!d) return null;
  if (m[2]) {
    const a = d.actions[m[2].toLowerCase().charCodeAt(0) - 97];
    return a?.action === "choose" ? { key: d.key, action: "choose", value: a.value } : null;
  }
  const w = (m[3] ?? "").trim().toLowerCase();
  const yes = l === "it" ? /^(sì|si|ok|va bene|approv)/ : /^(כן|מאשר|מאשרת|אוקיי|ok|יאללה)/;
  const no = l === "it" ? /^(no|annull)/ : /^(לא|בטל|ביטול)/;
  const later = l === "it" ? /^(dopo|più tardi|piu tardi)/ : /^(אחר כך|אח"כ|אחכ|מאוחר)/;
  if (later.test(w)) return { key: d.key, action: "later" };
  if (yes.test(w)) return { key: d.key, action: "approve" };
  if (no.test(w)) return { key: d.key, action: "decline" };
  return null;
}
