/**
 * 7D.8 part 2: the closing message of an ad job, written by code from what is true: the pieces made, the measured
 * check, the critic's verdict and its note for the owner, the real cost and what was not done. No model call.
 *
 * Why: a production that made and critiqued its piece must not end as a failure because the money left could not
 * pay one more model call to say so (7D.7 simulation at +26% tokens: the piece and its critique were saved, the
 * closing answer was not). The message never claims more than the records show: "ready" only when the delivered
 * piece passed the measured check and the critic; otherwise it says plainly that it is a draft and what is left.
 */
import { db } from "../../db";
import { workspaceLocale } from "../../locale";
import { finishJob, getJob, jobCost, openJob, type AdJob } from "./adJob";
import type { ArtJudgement } from "./blindCritic";

type Pick = { readability?: string[]; productionId: string; mediaId: string; ready: boolean; tech: "passed" | "blocked"; art: "passed" | "fix_first" | "rethink" | "not_critiqued"; judgement: ArtJudgement | null; why: string; outcome?: string; next?: string; role?: "original" | "fix" };

/** The piece to show: the delivered one if the job was finished, else the best on evidence (as finish_ad_job ranks). */
async function pickPiece(ws: string, j: AdJob): Promise<Pick | null> {
  if (!j.pieces.length) return null;
  const D = await import("./delivery");
  const vs = await D.versionsOf(ws, j.pieces, j.selected);
  if (!vs.length) return null;
  // 7D.10: the version is chosen professionally (chooseVersion: the comparison after a fix decides, checked in code).
  const c = D.chooseVersion(vs)!;
  const delivered = j.selected ? vs.find((v) => v.productionId === j.selected) : undefined;
  const best = delivered ?? vs.find((v) => v.productionId === c.productionId)!;
  const ready = delivered ? j.status === "ready" : c.ready;
  // The owner reads the critic's note on the version shown (the comparison is stored with the fix's critique).
  const media = best.compared?.role === "original" ? best.compared.otherMediaId : best.mediaId;
  const row = db().prepare("SELECT judgement FROM design_critiques WHERE workspace_id = ? AND media_id = ? AND judgement IS NOT NULL ORDER BY round DESC LIMIT 1").get(ws, media) as { judgement: string } | undefined;
  const judgement = row ? (JSON.parse(row.judgement) as ArtJudgement) : null;
  return { readability: best.readability, productionId: best.productionId, mediaId: best.mediaId, ready, tech: best.tech, art: best.art, judgement, why: c.why, outcome: c.outcome, next: c.next, role: best.compared?.role };
}

const T = {
  he: {
    none: "עוד לא נוצרה מודעה בעבודה הזאת.",
    ready: "המודעה מוכנה לאישורך.",
    draft: "המודעה עדיין לא מוכנה: זו טיוטה.",
    blocked: "יש בה בעיה טכנית שעוד לא תוקנה.",
    unreadable: (xs: string) => `טקסט חשוב בה לא ייקרא טוב בטלפון (קטן מדי, דק מדי או חלש מול הרקע): ${xs}. לכן היא נשארת טיוטה, ועדיין אפשר לראות אותה.`,
    notCritiqued: "היא עוד לא עברה ביקורת מקצועית.",
    fixes: (n: number) => `המבקר ביקש ${n === 1 ? "תיקון אחד" : `${n} תיקונים`} לפני שהיא מוכנה.`,
    critic: "המבקר:",
    budget: "עצרתי כי התקציב של העבודה הזאת לא מספיק לשלב הבא. כל מה שנוצר עד עכשיו נשמר.",
    error: "עצרתי כי שלב בעבודה נכשל. כל מה שנוצר עד עכשיו נשמר.",
    errorOpen: "עצרתי כי שלב בעבודה נכשל. כל מה שנוצר נשמר, ואפשר לבקש להמשיך.",
    nothingSent: "לא נשלח כלום. אפשר לאשר, לדחות או לבקש תיקון.",
    left: "מה שנשאר:",
    noneReady: "אף אחת מהגרסאות לא מוכנה לפרסום. מוצגת הגרסה שנבחרה, כטיוטה.",
    keptOriginal: "ההשוואה לא הראתה שהתיקון שיפר את המודעה, ולכן מוצגת הגרסה שלפניו.",
    tookFix: "התיקון שיפר את המודעה, ולכן מוצגת הגרסה המתוקנת.",
    ideaFails: "לפי המבקר הרעיון עצמו לא עובד. כדאי להתחיל רעיון חדש.",
    next: { technical: "תיקון טכני", typography: "תיקון טיפוגרפיה", composition: "שינוי קומפוזיציה", copy_rewrite: "כתיבה מחדש של הטקסט", visual_language: "שינוי השפה החזותית", back_to_team: "חזרה לצוות הקריאייטיב", method_change: "שינוי שיטת העבודה", ai_edit: "עריכה בתמונת AI (בתשלום, באישורך)", reject_restart: "רעיון חדש מההתחלה", none: "" } as Record<string, string>,
    nextLine: (s: string) => `הצעד הבא המומלץ: ${s}.`,
  },
  it: {
    none: "Per ora in questo lavoro non c'è ancora nessun annuncio.",
    ready: "L'annuncio è pronto per la tua approvazione.",
    draft: "L’annuncio è ancora in bozza.",
    blocked: "Un problema tecnico impedisce di completare l’annuncio.",
    unreadable: (xs: string) => `Sul telefono si fa fatica a leggere ${xs}. Puoi vedere l’annuncio, ma resta in bozza.`,
    notCritiqued: "Manca ancora la revisione professionale dell’annuncio.",
    fixes: (n: number) => `Prima della pubblicazione il revisore ha richiesto ${n === 1 ? "una correzione" : `${n} correzioni`}.`,
    critic: "Il revisore:",
    // T9: impersonal, so it fits whoever speaks (the designer is Giada, a woman, unless the owner renamed her; the
    // Hebrew "עצרתי" has no gender, the Italian "mi sono fermato" has).
    // T16 (G271/G272): the budget stops a job when the money left cannot pay the next step, not only when it is zero;
    // "saved" stays because every render is saved as a draft piece when it is made (the job is then closed on it), and
    // "you can ask to continue" only while the job is still open (nothing was made, so it was not closed: 7D.8); a job
    // closed on its piece cannot be continued (both markets; the Hebrew open line is the one shipped before).
    budget: "Il budget di questo lavoro non basta per il passaggio successivo, quindi il lavoro si è fermato. Ciò che è stato creato finora è salvato.",
    error: "Un passaggio non è riuscito e il lavoro si è interrotto. Ciò che è stato creato finora è salvato.",
    errorOpen: "Un passaggio non è riuscito e il lavoro si è interrotto. Il lavoro resta aperto: puoi chiedere di continuare.",
    nothingSent: "Non è stato inviato nulla. Puoi approvare, rifiutare o chiedere una correzione.",
    left: "Cosa resta:",
    noneReady: "Nessuna versione è pronta per la pubblicazione. Ti mostro la versione selezionata, come bozza.",
    keptOriginal: "Il confronto non ha confermato un miglioramento, quindi ti mostro la versione precedente.",
    tookFix: "Dal confronto emerge un miglioramento, quindi ti mostro la versione corretta.",
    ideaFails: "Il revisore consiglia di ripartire da un’idea diversa.",
    next: { technical: "risolvere il problema tecnico", typography: "correggere la tipografia", composition: "rivedere la composizione", copy_rewrite: "riscrivere il testo", visual_language: "rivedere lo stile visivo", back_to_team: "chiedere una nuova proposta al team creativo", method_change: "cambiare metodo di produzione", ai_edit: "aggiungere o modificare un’immagine con l’AI, senza toccare il prodotto (a pagamento, solo con la tua approvazione)", reject_restart: "ripartire da una nuova idea", none: "" } as Record<string, string>,
    nextLine: (s: string) => `Ti consiglio di ${s}.`,
  },
};

/** T5: the owner's line when meaningful text failed the readability gate (the piece stays a draft, still shown). */
export const readabilityLine = (locale: "he" | "it", texts: string[]) => {
  const xs = texts.slice(0, 3);
  // T16 (G267/G281): Italian quotes, and "e" before the last item; the Hebrew line is as before.
  if (locale === "it") {
    const q = xs.map((x) => `«${x}»`);
    return T.it.unreadable(q.length > 1 ? `${q.slice(0, -1).join(", ")} e ${q[q.length - 1]}` : q.join(""));
  }
  return T[locale].unreadable(xs.map((x) => `"${x}"`).join(", "));
};

/** costUsd: the job's cost for the record and the admin; never in `text` (7D.16-M4: dollar costs are the admin's only). */
export type JobStatus = { text: string; jobId: string; ready: boolean; pieceId: string | null; mediaId: string | null; costUsd: number | null };

/**
 * The owner's message for a job (the open one, or the one named). With close, an open job is closed on the best
 * piece by evidence, as finish_ad_job would (ready only if it passed; otherwise a draft with what is left).
 */
export async function jobStatusMessage(ws: string, o: { jobId?: string; stopped?: "budget" | "error" | null; left?: string[]; close?: boolean; costUsd?: number; showCost?: boolean; unmet?: string[] } = {}): Promise<JobStatus | null> {
  let j = o.jobId ? getJob(ws, o.jobId) : openJob(ws);
  if (!j) return null;
  const t = T[workspaceLocale(ws) === "it" ? "it" : "he"];
  const picked = await pickPiece(ws, j);
  // 7D.12: a requirement code verified as unmet (an AI picture asked for and not made) keeps the piece a draft.
  const p = picked && o.unmet?.length ? { ...picked, ready: false, why: `${picked.why}; not met: ${o.unmet.join("; ")}` } : picked;
  if (o.close && j.status === "open" && p) {
    const why = p.why;
    finishJob(ws, j.id, { pieceId: p.productionId, ready: p.ready, why: `${why}; closed by the system${o.stopped === "budget" ? " when the job's money ran out" : o.stopped === "error" ? " after a step failed" : ""}` });
    j = getJob(ws, j.id)!;
  }
  const lines: string[] = [];
  if (!p) lines.push(t.none);
  else {
    if (p.outcome === "idea_fails") lines.push(t.ideaFails);
    else if (p.outcome && !p.ready && (p.outcome === "neither_ready" || p.outcome === "partial_improvement")) lines.push(t.noneReady);
    else if (p.outcome && p.role === "original") lines.push(t.keptOriginal);
    else if (p.outcome && p.role === "fix") lines.push(t.tookFix);
    if (!(p.outcome && !p.ready && lines.length && lines[lines.length - 1] === t.noneReady)) lines.push(p.ready ? t.ready : t.draft);
    if (p.tech === "blocked") lines.push(p.readability?.length ? readabilityLine(t === T.it ? "it" : "he", p.readability) : t.blocked);
    if (p.art === "not_critiqued") lines.push(t.notCritiqued);
    if (p.judgement?.forOwner?.trim()) lines.push(`${t.critic} ${p.judgement.forOwner.trim()}`);
    else if (!p.ready && p.judgement?.topFixes.length) lines.push(t.fixes(p.judgement.topFixes.length));
  }
  if (p && !p.ready && p.next && t.next[p.next]) lines.push(t.nextLine(t.next[p.next]));
  if (o.unmet?.length) lines.push(`${t.left} ${o.unmet.join("; ")}`);
  if (o.left?.length) lines.push(`${t.left} ${o.left.join("; ")}`);
  if (o.stopped === "budget") lines.push(t.budget);
  if (o.stopped === "error") lines.push(j.status === "open" ? t.errorOpen : t.error);
  // The caller may know the whole cost (the pipeline counts its first call, made before the job existed).
  // In the agent loop the job starts inside the designer's first step, so the job's own ledger misses that step:
  // there the cost is left out rather than said too low (showCost false).
  // T9: the cost is returned, not written to the owner. This message is the owner's (in both markets), and the
  // owner's decision 7D.16-M4 shows internal AI costs in dollars to the platform admin only (T7 I-6 found
  // "Costo del lavoro finora: $0.58." in an Italian owner's chat; the Hebrew line said the same in dollars).
  const c = o.showCost === false ? null : (o.costUsd ?? jobCost(ws, j.id)?.total ?? null);
  if (p) lines.push(t.nothingSent);
  return { text: lines.join("\n"), jobId: j.id, ready: !!p?.ready, pieceId: p?.productionId ?? null, mediaId: p?.mediaId ?? null, costUsd: c };
}
