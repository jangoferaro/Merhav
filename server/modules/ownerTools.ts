import { z } from "zod";
import type { ToolImpl } from "../llm";
import { UserError } from "../errors";
import { wsText } from "../locale";

/**
 * Tools for the agent the owner talks to directly (on WhatsApp or in the dashboard), so the owner can run
 * the business from the chat: see how it is going, and send a message to their customer list. Nothing
 * reaches customers before the owner says yes in the chat to the exact text.
 */
/**
 * Sends to the owner's own WhatsApp and records what really happened (action owner.whatsapp):
 * sent (accepted by WhatsApp; there is no delivery receipt), held (outside the 24-hour window only a
 * short notice went, the file waits for the owner's reply), or failed (nothing went; the file is
 * saved, so it must not be made again). The tool's words come from this, not from hope.
 */
async function toOwnerWhatsApp(ws: string, phone: string, text: string, mediaUrl: string | undefined, mediaId: string) {
  const { sendWhatsAppDetailed, whatsappSender } = await import("../channels");
  const { recordAction } = await import("../actionResults");
  try {
    const r = await sendWhatsAppDetailed(phone, text, whatsappSender(ws), mediaUrl, wsText(ws, "wa.fromTeam"), true);
    if (r.mediaHeld || r.textHeld) {
      recordAction({ workspaceId: ws, kind: "owner.whatsapp", status: "PARTIAL_SUCCESS", delivery: "accepted", failure: "partial", proof: { sid: r.sid, media: mediaId },
        reason: "the owner's 24-hour WhatsApp window is closed: only a short notice went", recovery: "the file goes out when the owner replies on WhatsApp (within 7 days); it is also in the content studio", next: "waiting for the owner's reply" });
      return { state: "held" as const };
    }
    recordAction({ workspaceId: ws, kind: "owner.whatsapp", status: "SUCCESS", delivery: "accepted", proof: { sid: r.sid, media: mediaId } });
    return { state: "sent" as const };
  } catch (e) {
    const reason = (e as Error).message;
    recordAction({ workspaceId: ws, kind: "owner.whatsapp", status: "FAILED", failure: "temporary", proof: { media: mediaId }, reason, recovery: "it is saved in the content studio: resend it, do not make it again", needsHuman: true });
    return { state: "failed" as const, reason };
  }
}

/** The tool's sentence for each outcome. `sent` is the old success sentence. */
/**
 * F06/F07: what a film had to do without (pictures, brief, review, music, sound). Kept in the action
 * record and said to the agent, so it is never presented as made to the full brief.
 */
async function filmGaps(ws: string, f: { id: string; gaps?: string[] }) {
  if (!f.gaps?.length) return "";
  const { recordAction } = await import("../actionResults");
  recordAction({ workspaceId: ws, kind: "studio.video", status: "PARTIAL_SUCCESS", failure: "partial", reason: f.gaps.join("; "), recovery: "delivered as a draft with its limits stated; the owner decides whether to post it", proof: { media: f.id }, needsHuman: true });
  return ` NOTE, not everything in the brief was made: ${f.gaps.join("; ")}. Tell the owner these limits plainly and that it is a draft to check before posting; do not present it as the full brief.`;
}

/** The note on the owner's WhatsApp that comes with a film made with gaps (localized, no technical detail). */
const filmLimits = (ws: string, f: { gaps?: string[] }) => (f.gaps?.length ? wsText(ws, "studio.film.limits") : "");

function ownerSendLine(r: { state: "sent" | "held" | "failed"; reason?: string }, sent: string, what: string) {
  if (r.state === "sent") return sent;
  if (r.state === "held")
    return `The ${what} is saved in the content studio. The owner's WhatsApp 24-hour window is closed, so only a short notice went out: the ${what} waits until they reply on WhatsApp. Do not say it was sent; tell them to reply there to get it.`;
  return `The ${what} is saved in the content studio, but sending it to the owner's WhatsApp failed (${String(r.reason ?? "").slice(0, 120)}). Do not make it again; tell the owner and offer to send it again.`;
}

export function ownerTools(ws: string): ToolImpl[] {
  return [
    {
      name: "business_snapshot",
      description:
        "Real numbers on how the business is doing: the last 30 days against the 30 before (inquiries, bookings, after-hours inquiries the team caught, " +
        "time saved), what is waiting for the owner now, today's bookings, and what is left of this month's plan. Use it before any insight or praise, " +
        "and whenever the owner asks how things are going. Never quote a number you didn't get from a tool.",
      schema: z.object({}),
      inputSchema: { type: "object", properties: {} },
      run: async () => {
        const { workspaceResults } = await import("./results");
        const { briefNumbers } = await import("./brief");
        const { meters, renewsAt } = await import("./meters");
        const r = workspaceResults(ws, 30);
        const pick = (p: typeof r.current) => ({
          inquiries: p.inquiries,
          bookings: p.bookings,
          afterHoursCaught: p.afterHours,
          formSubmissions: p.formSubmissions,
          messagesSent: p.messagesSent,
          minutesSavedEstimate: p.minutesSaved,
        });
        return JSON.stringify({
          last30Days: pick(r.current),
          previous30Days: pick(r.previous),
          now: briefNumbers(ws),
          planLeft: meters(ws).map((m) => ({ meter: m.key, left: m.left, of: m.limit })),
          planRenews: new Date(renewsAt(ws)).toISOString().slice(0, 10),
        });
      },
    },
    {
      name: "draft_customer_broadcast",
      description:
        "Draft one WhatsApp message to the business's customer list (people who agreed to hear from it), for an occasion the owner named or you proposed. " +
        "Returns the text only: nothing is sent. Show the owner the exact text and ask for a yes; send it with send_customer_broadcast only after they approve.",
      schema: z.object({ occasion: z.string().max(500) }),
      inputSchema: { type: "object", properties: { occasion: { type: "string", description: "What the message is about, in the owner's words" } }, required: ["occasion"] },
      run: async ({ occasion }: { occasion: string }) => {
        const { suggestBroadcast, audience, allowanceLeft } = await import("./broadcast");
        try {
          const text = await suggestBroadcast(ws, occasion);
          return JSON.stringify({ text, recipients: audience(ws).filter((c) => !c.opted_out_at).length, messagesLeftThisMonth: allowanceLeft(ws) });
        } catch (e) {
          return toolError(ws, e);
        }
      },
    },
    {
      name: "send_customer_broadcast",
      description:
        "Send an approved message to the business's customer list. ONLY after the owner replied yes to this exact text in this chat. " +
        "WhatsApp checks marketing messages first, usually within a day; the team sends it once approved and tells the owner.",
      schema: z.object({ text: z.string().min(5).max(900), ownerApproved: z.literal(true) }),
      inputSchema: {
        type: "object",
        properties: {
          text: { type: "string", description: "The exact text the owner approved" },
          ownerApproved: { type: "boolean", description: "true only if the owner said yes to this exact text" },
        },
        required: ["text", "ownerApproved"],
      },
      run: async ({ text }: { text: string }) => {
        const { submitBroadcast } = await import("./broadcast");
        try {
          const b = await submitBroadcast(ws, text);
          return `Submitted for WhatsApp approval; will go to ${b.total} customers once approved.`;
        } catch (e) {
          return toolError(ws, e);
        }
      },
    },
    {
      name: "send_profile_picture",
      description:
        "Make the business's profile picture (square, from its logo and brand colours) and send it to the owner's WhatsApp, ready for Instagram, Facebook or WhatsApp Business. " +
        "Use it at once whenever you help them open an account: it is part of opening it, never a later step.",
      schema: z.object({}),
      inputSchema: { type: "object", properties: {} },
      run: async () => {
        const { ownerOf, ownerPhones } = await import("./ownerline");
        const { sendWhatsApp, whatsappConfigured, whatsappSender } = await import("../channels");
        const { publicMediaUrl } = await import("./social");
        const { renderBrandAsset } = await import("./brandkit");
        const { saveUpload } = await import("./studio");
        const phone = ownerPhones(ws).find((p) => ownerOf(p) === ws);
        if (!phone || !whatsappConfigured()) return "Not possible: the owner's WhatsApp number isn't linked yet.";
        const png = await renderBrandAsset(ws, "profile");
        const m = saveUpload(ws, wsText(ws, "brand.profilePicture"), png.toString("base64"), { brand: "profile" });
        const r = await toOwnerWhatsApp(ws, phone, wsText(ws, "brand.profileSent"), await publicMediaUrl(ws, m.id), m.id);
        return ownerSendLine(r, "Sent the profile picture to the owner's WhatsApp.", "picture");
      },
    },
    {
      name: "send_to_my_whatsapp",
      description:
        "Send a finished picture or video from the content studio (by its id, e.g. from create_social_content) to the owner's own WhatsApp, " +
        "so they can put it on their WhatsApp Status or forward it in one tap. Use it for businesses without Instagram, or when the owner asks for it on their phone.",
      schema: z.object({ mediaId: z.string().min(1).max(80) }),
      inputSchema: { type: "object", properties: { mediaId: { type: "string", description: "The content studio id of the picture or video" } }, required: ["mediaId"] },
      run: async ({ mediaId }: { mediaId: string }) => {
        const { ownerOf, ownerPhones } = await import("./ownerline");
        const { sendWhatsApp, whatsappConfigured, whatsappSender } = await import("../channels");
        const { publicMediaUrl } = await import("./social");
        const { getMedia } = await import("./studio");
        // Only to a number the owner linked with the code, never to any number typed in the settings.
        const phone = ownerPhones(ws).find((p) => ownerOf(p) === ws);
        if (!phone || !whatsappConfigured()) return "Not possible: the owner's WhatsApp number isn't linked yet (Settings, the WhatsApp card: tap the button and send the message as is).";
        const m = getMedia(ws, mediaId);
        if (!m || !/^(image|video)\//.test(m.mime)) return "No such picture or video in the content studio.";
        const url = await publicMediaUrl(ws, mediaId);
        const text = [m.caption?.trim(), wsText(ws, "status.howTo")].filter(Boolean).join("\n\n");
        const r = await toOwnerWhatsApp(ws, phone, text.slice(0, 1500), url, mediaId);
        return ownerSendLine(r, "Sent to the owner's WhatsApp, with how to put it on their Status.", m.mime.startsWith("video/") ? "video" : "picture");
      },
    },
    {
      name: "make_instagram_carousel",
      description:
        "Make an Instagram carousel (6-8 slides in the business's brand: colours, fonts, logo) with its caption, from a topic, an idea or an article's text, " +
        "and send it to the owner's WhatsApp ready to post. Offer it for useful tips, a service explained, a list, or an article from the blog.",
      schema: z.object({ topic: z.string().min(3).max(8000) }),
      inputSchema: { type: "object", properties: { topic: { type: "string", description: "What it's about, with the points to make (or the article's text)" } }, required: ["topic"] },
      run: async ({ topic }: { topic: string }) => {
        const { makeCarousel, sendCarouselDetailed } = await import("./carousel");
        const c = await makeCarousel(ws, { body: topic });
        const r = await sendCarouselDetailed(ws, c.slides.map((x) => x.id), c.caption);
        const made = `Made ${c.slides.length} slides ("${c.title}").${c.coverError ? ` NOTE: the cover photo could not be made (${c.coverError}); the cover is set in type instead. Say so to the owner.` : ""}`;
        if (r.state === "none") return `${made} They're in the content studio (the owner's WhatsApp isn't linked, so they weren't sent).`;
        if (r.state === "partial") return `${made} Only ${r.sent} of ${r.total} reached the owner's WhatsApp; the rest did not go (${String(r.reason ?? "").slice(0, 120)}). All are saved in the content studio. Do not make them again; tell the owner and offer to resend.`;
        return `${made} ` + ownerSendLine({ state: r.state, reason: r.reason }, "Sent them to the owner's WhatsApp with the caption. Tell them in one line.", "slides");
      },
    },
    {
      name: "make_video_ad",
      description:
        "Make a short video ad (about 10 seconds, feed size, the brand's colours, fonts and sound), the way a top studio does: the brief is cracked first (the customer, their tension, the truth, the one promise), " +
        "three ideas are judged and the strongest chosen, and the idea picks the format. Sent to the owner's WhatsApp with its caption, ready to post. " +
        "This is the one to use whenever the owner wants a video, a reel or an ad; use make_chat_video or make_word_video only when they ask for that exact format.",
      schema: z.object({ topic: z.string().min(3).max(2000) }),
      inputSchema: { type: "object", properties: { topic: { type: "string", description: "What the ad is for: the service, the moment, the goal, anything the owner said about it" } }, required: ["topic"] },
      run: async ({ topic }: { topic: string }) => {
        const { makeVideoAd } = await import("./studio/ad");
        const { ownerOf, ownerPhones } = await import("./ownerline");
        const { sendWhatsApp, whatsappConfigured, whatsappSender } = await import("../channels");
        const { publicMediaUrl } = await import("./social");
        const f = await makeVideoAd(ws, topic);
        const about = (f.idea ? ` The idea behind it: ${f.idea}.` : "") + (await filmGaps(ws, f));
        const phone = ownerPhones(ws).find((p) => ownerOf(p) === ws);
        if (!phone || !whatsappConfigured()) return `Made the video ("${f.title}").${about} It's in the content studio (the owner's WhatsApp isn't linked, so it wasn't sent).`;
        const text = [wsText(ws, "chatFilm.waIntro"), filmLimits(ws, f), f.caption].filter(Boolean).join("\n\n");
        const r = await toOwnerWhatsApp(ws, phone, text.slice(0, 1500), await publicMediaUrl(ws, f.id), f.id);
        return `Made the video ("${f.title}").${about} ` + ownerSendLine(r, `Sent it to the owner's WhatsApp with the caption. Tell them in one or two lines, the idea first.`, "video");
      },
    },
    {
      name: "make_chat_video",
      description:
        "Make a short video ad (about 10 seconds, feed size, the brand's colours and fonts): a WhatsApp conversation in which a customer writes at an hour no one could answer, " +
        "the business answers at once and books or sends what was asked, then two closing lines. Sent to the owner's WhatsApp with its caption, ready to post. " +
        "Only when the owner asks for this exact format; otherwise make_video_ad chooses the format from the idea.",
      schema: z.object({ topic: z.string().min(3).max(2000) }),
      inputSchema: { type: "object", properties: { topic: { type: "string", description: "What the conversation is about: the service, the moment, what the customer asks" } }, required: ["topic"] },
      run: async ({ topic }: { topic: string }) => {
        const { makeChatFilm } = await import("./studio/chatFilm");
        const { ownerOf, ownerPhones } = await import("./ownerline");
        const { sendWhatsApp, whatsappConfigured, whatsappSender } = await import("../channels");
        const { publicMediaUrl } = await import("./social");
        const f = await makeChatFilm(ws, topic);
        const gaps = await filmGaps(ws, f);
        const phone = ownerPhones(ws).find((p) => ownerOf(p) === ws);
        if (!phone || !whatsappConfigured()) return `Made the video ("${f.title}").${gaps} It's in the content studio (the owner's WhatsApp isn't linked, so it wasn't sent).`;
        const text = [wsText(ws, "chatFilm.waIntro"), filmLimits(ws, f), f.caption].filter(Boolean).join("\n\n");
        const r = await toOwnerWhatsApp(ws, phone, text.slice(0, 1500), await publicMediaUrl(ws, f.id), f.id);
        return `Made the video ("${f.title}").${gaps} ` + ownerSendLine(r, "Sent it to the owner's WhatsApp with the caption. Tell them in one line.", "video");
      },
    },
    {
      name: "make_word_video",
      description:
        "Make a short, punchy video ad (about 9 seconds, feed size). First the brief is cracked (the customer, their tension, the truth, the one promise) and the strongest of three ideas chosen; " +
        "then fast scenes, each one huge word in a move that carries the idea (struck out, made of a material, an object over it), cut on the beat with sound, then the brand and a closing line. Sent to the owner's WhatsApp with its caption, ready to post. " +
        "Only when the owner asks for this exact format; otherwise make_video_ad chooses the format from the idea.",
      schema: z.object({ topic: z.string().min(3).max(2000) }),
      inputSchema: { type: "object", properties: { topic: { type: "string", description: "What the film celebrates: the service, the feeling, the season" } }, required: ["topic"] },
      run: async ({ topic }: { topic: string }) => {
        const { makeWordFilm } = await import("./studio/wordFilm");
        const { ownerOf, ownerPhones } = await import("./ownerline");
        const { sendWhatsApp, whatsappConfigured, whatsappSender } = await import("../channels");
        const { publicMediaUrl } = await import("./social");
        const f = await makeWordFilm(ws, topic);
        const gaps = await filmGaps(ws, f);
        const phone = ownerPhones(ws).find((p) => ownerOf(p) === ws);
        if (!phone || !whatsappConfigured()) return `Made the video ("${f.title}"; the idea: ${f.idea}).${gaps} It's in the content studio (the owner's WhatsApp isn't linked, so it wasn't sent).`;
        const text = [wsText(ws, "chatFilm.waIntro"), filmLimits(ws, f), f.caption].filter(Boolean).join("\n\n");
        const r = await toOwnerWhatsApp(ws, phone, text.slice(0, 1500), await publicMediaUrl(ws, f.id), f.id);
        return `Made the video ("${f.title}"). The idea behind it: ${f.idea}.${gaps} ` + ownerSendLine(r, "Sent it to the owner's WhatsApp with the caption. Tell them in one or two lines, the idea first.", "video");
      },
    },
    {
      name: "google_kit",
      description:
        "For a business with no Google Business Profile: prepare everything for opening one (name, category, description, hours, services, photos to take, first update) " +
        "and get the link to the page where the owner copies it, with the steps. Google lets only the owner open and verify the profile; it takes them a few minutes with the kit.",
      schema: z.object({}),
      inputSchema: { type: "object", properties: {} },
      run: async () => {
        const k = await import("./googleKit");
        const { ENV } = await import("../env");
        if (!k.googleKitNeeded(ws)) return "This business already has a Google profile connected.";
        const kit = k.getGoogleKit(ws) ?? (await k.makeGoogleKit(ws));
        return `Ready. Name: ${kit.name}; category: ${kit.category}. The owner opens ${ENV.publicUrl}/google-kit to copy each field and follow the steps.`;
      },
    },
    {
      name: "meeting_link",
      description:
        "The link to a face-to-face video meeting with you (the CEO), when the owner wants to sit down and go over the business (\"let's have a meeting\"). " +
        "Returns the link to send, or why it isn't available.",
      schema: z.object({}),
      inputSchema: { type: "object", properties: {} },
      run: async () => {
        const { meetingStatus } = await import("./meeting");
        const { ENV } = await import("../env");
        const s = meetingStatus(ws);
        if (!s.active) return "Not available: the video meeting is an add-on the owner can turn on in the plan page (/plan).";
        if (!s.ready) return "Not available right now: video meetings are not switched on yet, or this month's meeting minutes are used up.";
        return `${ENV.publicUrl}/meeting`;
      },
    },
  ] as unknown as ToolImpl[];
}

/** A plain reason the agent can pass on, e.g. that the add-on isn't active, instead of a failed turn. */
function toolError(ws: string, e: unknown) {
  if (e instanceof UserError) return `Not possible: ${wsText(ws, e.key, e.vars)}`;
  throw e;
}
