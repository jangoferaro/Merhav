/** A small page as our designer might build one, right in everything, for trying it in a real browser (atelierBrowser, atelierLook). */
import fs from "node:fs";
import { chromium } from "playwright-core";
import sharp from "sharp";
import type { Work } from "../modules/atelier/browser";
import type { Facts, L, Picture } from "../modules/atelier/page";

export const hasBrowser = !!process.env.CHROMIUM_PATH || fs.existsSync(chromium.executablePath());
const facts = (locale: L): Facts => ({
  name: locale === "he" ? "האופניים של דפנה" : "Ciclofficina Dora", locale, phone: locale === "he" ? "052-555-0143" : "351 555 0143", email: "", hours: "9-17", address: "", area: locale === "he" ? "רחובות" : "Torino",
  services: [{ name: locale === "he" ? "טיפול מלא" : "Revisione", price: locale === "he" ? "180 ₪" : "45 €", duration: "", notes: "" }], faq: [], book: "", chat: "", links: [{ label: locale === "he" ? "פרטיות" : "Privacy", href: "/privacy" }],
});
const wood = sharp({ create: { width: 900, height: 600, channels: 3, background: "#7a5230" } }).webp().toBuffer();
const bench: Picture = { name: "bench", w: 900, h: 600, mime: "image/webp", origin: "drawn", about: "a bench" };
const CSS = `body{background:#fff;color:#141414;font-family:"Rubik";font-size:18px}h1{font-size:min(15vw,18svh);line-height:1}section{padding:20px}.first{min-height:100svh}.first img{width:100%;height:30svh;object-fit:cover}
.wa{position:fixed;inset-block-end:14px;inset-inline-start:16px;background:#0d5c3b;color:#fff;padding:14px 20px}button{padding:14px 20px;border:2px solid #141414}footer{padding:20px 20px 90px}footer a{display:inline-block;padding:10px 0}small{font-size:14px}`;
const JS = `$("#pick").onclick = (e) => { e.target.setAttribute("aria-pressed", "true"); $(".wa").href = kit.wa(TEXT + " " + SITE.services[0].name); };`;
type Parts = { first?: string; second?: string; foot?: string; css?: string; js?: string; wa?: string };
export async function work(l: L, p: Parts = {}): Promise<Work> {
  const text = l === "he" ? "היי דפנה, האופניים צריכים" : "Ciao Dora, la bici ha bisogno di", data = await wood;
  return {
    facts: facts(l), pictures: [bench], data: (n) => (n === "bench" ? data : null),
    files: {
      title: "{{name}}", description: "x", color: "#ffffff", css: CSS + (p.css ?? ""), js: `const TEXT = ${JSON.stringify(text)};\n${JS}\n${p.js ?? ""}`,
      body: `<main><section class="first"><h1>{{name}}</h1><p>{{area}}</p>${p.first ?? '<img src="{{img:bench}}" alt=""><small>{{ai}}</small>'}</section>
<section style="min-height:70svh"><h2>{{service.1.name}}</h2><p>{{service.1.price}}</p><button id="pick" type="button">{{service.1.name}}</button>${p.second ?? ""}</section>
<footer>{{links}}${p.foot ?? ""}</footer></main>${p.wa ?? `<a class="wa" href="{{wa:${text} tutto}}">{{whatsapp}} WhatsApp</a>`}`,
    },
  };
}
