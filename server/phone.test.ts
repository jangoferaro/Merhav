import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { saveAgent } from "./modules/agents";
import { createApp } from "./index";
import { twilioSignature } from "./channels";

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, created_at, plan) VALUES ('p','מספרה','he',0,'pro')").run();
db().prepare("INSERT INTO workspaces (id, name, locale, created_at, plan) VALUES ('f','Free','he',0,'free')").run();

describe("phone receptionist", () => {
  let server: Server;
  let base = "";
  let token = "";
  let freeToken = "";
  beforeAll(async () => {
    Object.assign(ENV, { twilioToken: "secret", publicUrl: "" });
    delete process.env.OPENAI_API_KEY;
    const a = { name: "נוי", role: "manager" as const, tools: [] as string[], description: "", instructions: "", rules: "", widget_enabled: false, greeting: "" };
    token = saveAgent("p", a).public_token;
    freeToken = saveAgent("f", a).public_token;
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server.close());
  // Signed like Twilio does (the hooks refuse anything unsigned).
  const post = (path: string, params: Record<string, string>) =>
    fetch(base + path, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded", "x-twilio-signature": twilioSignature("secret", base + path, params) },
      body: new URLSearchParams(params),
    }).then((r) => r.text());

  it("answers with the AI disclosure and listens in Hebrew", async () => {
    const x = await post(`/hooks/voice/${token}`, { CallSid: "CA1", From: "+972501111111", To: "+97230000000" });
    expect(x).toContain('<Gather input="speech" language="he-IL"');
    expect(x).toContain("מבוססת AI");
    expect(x).toContain("מספרה");
    expect(x).toContain("/silence");
  });

  it("asks once if nobody speaks, then says goodbye", async () => {
    expect(await post(`/hooks/voice/${token}/silence`, { CallSid: "CA1" })).toContain("עדיין איתי");
    const bye = await post(`/hooks/voice/${token}/silence?again=1`, { CallSid: "CA1" });
    expect(bye).toContain("<Hangup/>");
  });

  it("says the emergency numbers first, by a fixed rule, then keeps listening", async () => {
    const x = await post(`/hooks/voice/${token}/turn`, { CallSid: "CA7", SpeechResult: "יש פה ריח של גז במטבח", From: "+972501111111" });
    expect(x).toContain("מאה ואחת"); // 101, said as a word
    expect(x).toContain("<Gather");
    expect(x).not.toContain("/wait");
  });

  it("says the emergency numbers first, by a fixed rule, then keeps listening", async () => {
    const x = await post(`/hooks/voice/${token}/turn`, { CallSid: "CA7", SpeechResult: "יש פה ריח של גז במטבח", From: "+972501111111" });
    expect(x).toContain("מאה ואחת"); // 101, said as a word
    expect(x).toContain("<Gather");
    expect(x).not.toContain("/wait");
  });

  it("when the answer fails, apologises and puts the call through to the owner", async () => {
    db().prepare("UPDATE workspaces SET owner_whatsapp = '+972521234567' WHERE id = 'p'").run();
    const t = await post(`/hooks/voice/${token}/turn`, { CallSid: "CA9", SpeechResult: "אפשר לקבוע תספורת למחר?", From: "+972501111111", To: "+97230000000" });
    expect(t).toContain("/wait?n=0");
    const w = await post(`/hooks/voice/${token}/wait?n=0`, { CallSid: "CA9", To: "+97230000000" });
    expect(w).toContain('<Dial timeout="25" callerId="+97230000000">+972521234567</Dial>');
    const conv = db().prepare("SELECT channel, external_id FROM conversations WHERE external_id = 'CA9'").get();
    expect(conv).toEqual({ channel: "phone", external_id: "CA9" });
  });

  it("only in plans with phone minutes, and stops when they run out", async () => {
    expect(await post(`/hooks/voice/${freeToken}`, { CallSid: "CA2" })).toContain("<Hangup/>");
    db().prepare("INSERT INTO phone_calls (call_sid, workspace_id, started_at, last_at) VALUES ('old','p',?,?)").run(Date.now() - 3600e3, Date.now());
    expect(await post(`/hooks/voice/${token}`, { CallSid: "CA4" })).toContain("<Hangup/>");
    db().prepare("DELETE FROM phone_calls WHERE call_sid = 'old'").run();
  });

  it("rejects calls not signed by Twilio", async () => {
    const r = await fetch(`${base}/hooks/voice/${token}`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: "CallSid=CA3" });
    expect(r.status).toBe(403);
  });
});

import { soundsLikeEmergency } from "../shared/emergency";
describe("emergency words", () => {
  it("catches danger in Hebrew and Italian, not everyday words", () => {
    expect(soundsLikeEmergency("מישהו התעלף פה", "he")).toBe(true);
    expect(soundsLikeEmergency("C'è odore di gas in cucina", "it")).toBe(true);
    expect(soundsLikeEmergency("אפשר לקבוע תור למחר?", "he")).toBe(false);
    expect(soundsLikeEmergency("Avete una camera per sabato?", "it")).toBe(false);
    for (const t of ["Esce del fumo dal quadro elettrico", "Mio padre è svenuto", "La cantina è allagata", "Ho preso la scossa dalla presa", "Sta perdendo molto sangue, sanguina tanto", "La caldaia ha preso fuoco"])
      expect(soundsLikeEmergency(t, "it"), t).toBe(true);
    for (const t of ["Mi serve un servizio fotografico, sapete mettere a fuoco bene i ritratti?", "Si può fumare in terrazza?", "Devo fare le analisi del sangue prima del corso?", "Per emergenze avete un numero?"])
      expect(soundsLikeEmergency(t, "it"), t).toBe(false);
  });
});
