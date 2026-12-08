import { describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { speakable, speak, saveClip, clipPath } from "./modules/tts";
import { createApp } from "./index";

setDb(openDb(":memory:"));
ENV.dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "voice-"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('v','Studio','he',0)").run();

describe("voice answers", () => {
  it("reads only words: no markdown, links or emoji", () => {
    expect(speakable("**שלום** 😊\n- תור ב-10:00\n[לקביעה](https://x.co/b)")).toBe("שלום \nתור בעשר בבוקר\nלקביעה");
  });
  it("says emails and web addresses the way people do", () => {
    expect(speakable("Scrivici a info@studiorossi.it o visita aigenti.it", "it")).toBe("Scrivici a info chiocciola studiorossi punto it o visita aigenti punto it");
    expect(speakable("כתבו ל-dana@salon.co.il או היכנסו ל-https://www.salon.co.il/book", "he")).toBe("כתבו ל-dana שטרודל salon נקודה co נקודה il או היכנסו ל-salon נקודה co נקודה il");
  });

  it("asks for natural speech in the business's language and keeps the clip for WhatsApp", async () => {
    let seen: { input?: string; instructions?: string; response_format?: string } = {};
    const fake = (await import("node:http")).createServer((req, res) => {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        seen = JSON.parse(body);
        res.setHeader("content-type", "audio/mpeg");
        res.end(Buffer.from("ID3fake"));
      });
    });
    fake.listen(0);
    await new Promise((r) => fake.once("listening", r));
    process.env.OPENAI_API_KEY = "k";
    process.env.OPENAI_BASE_URL = `http://127.0.0.1:${(fake.address() as AddressInfo).port}/v1`;
    try {
      const audio = await speak("**מחר** ב-10:00 יש מקום", "he");
      expect(seen).toMatchObject({ input: "מחר בעשר בבוקר יש מקום", response_format: "mp3" });
      expect(seen.instructions).toContain("Hebrew");
      const id = saveClip("v", audio);
      expect(clipPath(id)).toBeTruthy();
      expect(clipPath("../../etc/passwd")).toBeNull();
      const server = createApp().listen(0);
      await new Promise((r) => server.once("listening", r));
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      const r = await fetch(`${base}/api/public/voice/${id}.mp3`);
      expect(r.headers.get("content-type")).toContain("audio/mpeg");
      expect((await fetch(`${base}/api/public/voice/${"0".repeat(32)}.mp3`)).status).toBe(404);
      server.close();
    } finally {
      delete process.env.OPENAI_API_KEY;
      delete process.env.OPENAI_BASE_URL;
      fake.close();
    }
  });
});

import { stripNiqqud } from "./modules/niqqud";
describe("hebrew niqqud", () => {
  it("compares letters without the vowel points", () => {
    expect(stripNiqqud("שָׁלוֹם, מָה שְׁלוֹמֵךְ?")).toBe("שלום, מה שלומך?");
  });
});
