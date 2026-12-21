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
import { reasonLines } from "./ownerReasons";

type Pick = { unpublishable?: boolean; readability?: string[]; reasons?: import("./ownerReasons").OwnerReason[]; productionId: string; mediaId: string; ready: boolean; tech: "passed" | "blocked"; art: "passed" | "fix_first" | "rethink" | "not_critiqued"; judgement: ArtJudgement | null; why: string; outcome?: string; next?: string; role?: "original" | "fix" };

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
  // T18: a delivered version the critic called not publishable is not ready, even if it was delivered before the rule.
  const ready = delivered ? j.status === "ready" && !delivered.unpublishable : c.ready;
  // The owner reads the critic's note on the version shown (the comparison is stored with the fix's critique).
  const media = best.compared?.role === "original" ? best.compared.otherMediaId : best.mediaId;
  const row = db().prepare("SELECT judgement FROM design_critiques WHERE workspace_id = ? AND media_id = ? AND judgement IS NOT NULL ORDER BY round DESC LIMIT 1").get(ws, media) as { judgement: string } | undefined;
  const judgement = row ? (JSON.parse(row.judgement) as ArtJudgement) : null;
  return { unpublishable: !!best.unpublishable, readability: best.readability, reasons: best.reasons, productionId: best.productionId, mediaId: best.mediaId, ready, tech: best.tech, art: best.art, judgement, why: c.why, outcome: c.outcome, next: c.next, role: best.compared?.role };
}

// T18: the Italian lines follow the Giada review (G263-G281, giada-revisions.json), and the Hebrew lines where the
// same point holds (G267 one formula for one or more texts; G271/G272 no promise the code has not verified; G275
// "selected", not "the best"; G276/G277 a comparison line only for what the comparison showed). Rejected parts and why:
// docs/agents-audit/tamar/T18/READY.md.
const T = {
  he: {
    none: "עוד לא נוצרה מודעה בעבודה הזאת.",
    ready: "המודעה מוכנה לאישורך.",
    draft: "המודעה עדיין לא מוכנה: זו טיוטה.",
    blocked: "יש בה בעיה טכנית שעוד לא תוקנה.",
    unreadable: (xs: string) => `בטלפון קשה לקרוא את ${xs}. אפשר לראות את המודעה, אבל היא נשארת טיוטה.`,
    notCritiqued: "היא עוד לא עברה ביקורת מקצועית.",
    fixes: (n: number) => `המבקר ביקש ${n === 1 ? "תיקון אחד" : `${n} תיקונים`} לפני שהיא מוכנה.`,
    critic: "המבקר:",
    // T18, T20 (every mode): the critic's own "not publishable as it is" keeps the version a draft.
    unpublishable: "לפי המבקר, במצבה הנוכחי אי אפשר לפרסם אותה.",
    // T16 (G271/G272), merged with T18: the reason is said as the records show it (the budget stops a job when the
    // money left cannot pay the next step); "saved" only when a piece exists (T18's condition); "you can ask to
    // continue" only while the job is still open (T16, 7D.8: nothing was made, so the job was not closed).
    budget: "עצרתי כי התקציב של העבודה הזאת לא מספיק לשלב הבא.",
    error: "עצרתי כי שלב בעבודה נכשל.",
    saved: "כל מה שנוצר עד עכשיו נשמר.",
    canContinue: "העבודה עדיין פתוחה, ואפשר לבקש להמשיך.",
    nothingSent: "לא נשלח כלום. אפשר לאשר, לדחות או לבקש תיקון.",
    // T18, T20 (every mode): a draft is shown, not offered for approval to publish.
    nothingSentDraft: "לא נשלח כלום. אפשר לראות אותה, לבקש תיקון או לדחות אותה. היא עוד לא מוכנה לאישור לפרסום.",
    left: "מה שנשאר:",
    noneReady: "אף אחת מהגרסאות לא מוכנה לפרסום. מוצגת הגרסה שנבחרה, כטיוטה.",
    keptOriginal: "ההשוואה לא הראתה שהתיקון שיפר את המודעה, ולכן מוצגת הגרסה שלפניו.",
    tookFix: "ההשוואה הראתה שיפור, ולכן מוצגת הגרסה המתוקנת.",
    ideaFails: "המבקר ממליץ להתחיל מרעיון אחר.",
    next: { technical: "תיקון טכני", typography: "תיקון טיפוגרפיה", composition: "שינוי קומפוזיציה", copy_rewrite: "כתיבה מחדש של הטקסט", visual_language: "שינוי השפה החזותית", back_to_team: "חזרה לצוות הקריאייטיב", method_change: "שינוי שיטת העבודה", ai_edit: "עריכה בתמונת AI (בתשלום, באישורך)", reject_restart: "רעיון חדש מההתחלה", none: "" } as Record<string, string>,
    nextLine: (s: string) => `הצעד הבא המומלץ: ${s}.`,
    quote: (xs: string[]) => xs.map((x) => `"${x}"`).join(", "),
  },
  it: {
    none: "Per ora in questo lavoro non c’è ancora nessun annuncio.",
    ready: "L’annuncio è pronto per la tua approvazione.",
    draft: "L’annuncio è ancora in bozza.",
    blocked: "Un problema tecnico impedisce di completare l’annuncio.",
    unreadable: (xs: string) => `Sul telefono si fa fatica a leggere ${xs}. Puoi vedere l’annuncio, ma resta in bozza.`,
    notCritiqued: "Manca ancora la revisione professionale dell’annuncio.",
    fixes: (n: number) => `Prima della pubblicazione il revisore ha richiesto ${n === 1 ? "una correzione" : `${n} correzioni`}.`,
    critic: "Il revisore:",
    unpublishable: "Secondo il revisore, così com’è non si può pubblicare.",
    // T9: impersonal, so it fits whoever speaks (the designer is Giada unless the owner renamed her). T18: G272's
    // "Non sono riuscita" is gendered, so the impersonal form is kept. T16 (G271/G272): as in Hebrew above.
    budget: "Il budget di questo lavoro non basta per il passaggio successivo, quindi il lavoro si è fermato.",
    error: "Un passaggio non è riuscito e il lavoro si è interrotto.",
    saved: "Ciò che è stato creato finora è salvato.",
    canContinue: "Il lavoro resta aperto: puoi chiedere di continuare.",
    nothingSent: "Non è stato inviato nulla. Puoi approvare, rifiutare o chiedere una correzione.",
    nothingSentDraft: "Non è stato inviato nulla. Puoi vedere l’annuncio, chiedere una correzione o rifiutarlo. Non è ancora pronto da approvare per la pubblicazione.",
    left: "Cosa resta:",
    noneReady: "Nessuna versione è pronta per la pubblicazione. Ti mostro la versione selezionata, come bozza.",
    keptOriginal: "Il confronto non ha confermato un miglioramento, quindi ti mostro la versione precedente.",
    tookFix: "Dal confronto emerge un miglioramento, quindi ti mostro la versione corretta.",
    ideaFails: "Il revisore consiglia di ripartire da un’idea diversa.",
    next: { technical: "risolvere il problema tecnico", typography: "correggere la tipografia", composition: "rivedere la composizione", copy_rewrite: "riscrivere il testo", visual_language: "rivedere lo stile visivo", back_to_team: "chiedere una nuova proposta al team creativo", method_change: "cambiare metodo di produzione", ai_edit: "aggiungere o modificare un’immagine con l’AI, senza toccare il prodotto (a pagamento, solo con la tua approvazione)", reject_restart: "ripartire da una nuova idea", none: "" } as Record<string, string>,
    nextLine: (s: string) => `Ti consiglio di ${s}.`,
    // «...» once, "a e b" / "a, b e c"; a non-breaking space between an amount and the euro sign (G281).
    quote: (xs: string[]) => {
      const q = xs.map((x) => `«${x.replace(/(\d) €/g, "$1\u00a0€")}»`);
      return q.length > 1 ? `${q.slice(0, -1).join(", ")} e ${q.at(-1)}` : (q[0] ?? "");
    },
  },
};

/** T5: the owner's line when meaningful text failed the readability gate (the piece stays a draft, still shown). */
export const readabilityLine = (locale: "he" | "it", texts: string[]) => T[locale].unreadable(T[locale].quote(texts.slice(0, 3)));

/**
 * T18: the three states the owner can be in with a piece, kept apart (G151/G152): shown as a draft; ready for the
 * owner to approve; approved for publishing (only the owner's own decision does that). A draft is not offered for
 * approval in the message, in every mode (T20: T18 had this under TAMAR_GUIDANCE=apply only; owner decisions 5, item 3).
 */
export type OwnerState = "none" | "draft" | "ready_for_approval" | "approved_for_publish" | "rejected" | "fix_asked";
export type OwnerAction = "view" | "approve" | "reject" | "ask_fix" | "send" | "export";

/** costUsd: the job's cost for the record and the admin; never in `text` (7D.16-M4: dollar costs are the admin's only). */
export type JobStatus = { text: string; jobId: string; ready: boolean; pieceId: string | null; mediaId: string | null; costUsd: number | null; state: OwnerState; actions: OwnerAction[] };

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
    // T18 (G277): "the comparison showed an improvement" only when it did (take_fix); a fix shown for another
    // reason (the version before it had a material defect) gets no comparison line.
    else if (p.outcome === "take_fix" && p.role === "fix") lines.push(t.tookFix);
    if (!(p.outcome && !p.ready && lines.length && lines[lines.length - 1] === t.noneReady)) lines.push(p.ready ? t.ready : t.draft);
    if (p.tech === "blocked") {
      // T22: what blocks it, naming the text (story interface, split price, overlap, covered product, direction); the
      // generic line only when no finding names a text.
      const loc = t === T.it ? "it" : "he";
      const why = reasonLines(loc, p.reasons ?? [], t.quote, !!p.readability?.length);
      if (p.readability?.length) lines.push(readabilityLine(loc, p.readability));
      lines.push(...why);
      if (!p.readability?.length && !why.length) lines.push(t.blocked);
    }
    if (p.art === "not_critiqued") lines.push(t.notCritiqued);
    if (p.unpublishable) lines.push(t.unpublishable);
    if (p.judgement?.forOwner?.trim()) lines.push(`${t.critic} ${p.judgement.forOwner.trim()}`);
    else if (!p.ready && p.judgement?.topFixes.length) lines.push(t.fixes(p.judgement.topFixes.length));
  }
  if (p && !p.ready && p.next && t.next[p.next]) lines.push(t.nextLine(t.next[p.next]));
  if (o.unmet?.length) lines.push(`${t.left} ${o.unmet.join("; ")}`);
  if (o.left?.length) lines.push(`${t.left} ${o.left.join("; ")}`);
  if (o.stopped === "budget") lines.push(t.budget);
  if (o.stopped === "error") lines.push(t.error);
  if (o.stopped && p) lines.push(t.saved);
  if (o.stopped === "error" && j.status === "open") lines.push(t.canContinue);
  // The caller may know the whole cost (the pipeline counts its first call, made before the job existed).
  // In the agent loop the job starts inside the designer's first step, so the job's own ledger misses that step:
  // there the cost is left out rather than said too low (showCost false).
  // T9: the cost is returned, not written to the owner. This message is the owner's (in both markets), and the
  // owner's decision 7D.16-M4 shows internal AI costs in dollars to the platform admin only (T7 I-6 found
  // "Costo del lavoro finora: $0.58." in an Italian owner's chat; the Hebrew line said the same in dollars).
  const c = o.showCost === false ? null : (o.costUsd ?? jobCost(ws, j.id)?.total ?? null);
  // T20: approved for publishing only by the owner's own approval: decide_piece (the job's status) or approve_piece
  // (the piece's own status; both are owner-only tools, checked at run time, never in a routine). Approval is offered
  // only for a version that is ready: a draft, or a piece the owner rejected or sent back, is never offered it.
  const approvedPiece = p ? ["approved", "exported", "sent", "published"].includes((db().prepare("SELECT status FROM productions WHERE workspace_id = ? AND id = ?").get(ws, p.productionId) as { status: string } | undefined)?.status ?? "") : false;
  const state: OwnerState = !p ? "none" : j.status === "approved" || approvedPiece ? "approved_for_publish" : j.status === "rejected" ? "rejected" : j.status === "fix_asked" ? "fix_asked" : p.ready ? "ready_for_approval" : "draft";
  const offer = !!p?.ready && state !== "approved_for_publish";
  const actions: OwnerAction[] = !p ? [] : state === "approved_for_publish" ? ["view", "send", "export"] : offer ? ["view", "approve", "reject", "ask_fix"] : ["view", "ask_fix", "reject"];
  if (p) lines.push(state === "approved_for_publish" || offer ? t.nothingSent : t.nothingSentDraft);
  return { text: lines.join("\n"), jobId: j.id, ready: !!p?.ready, pieceId: p?.productionId ?? null, mediaId: p?.mediaId ?? null, costUsd: c, state, actions };
}
