import fs from "node:fs";
import { beforeAll, afterAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { chromium } from "playwright-core";
import { db, openDb, setDb } from "./db";
import { createApp } from "./index";

setDb(openDb(":memory:"));

// A real 2x2 red PNG.
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEklEQVR4nGP4z8DAwMDAwMAAAA0BAf+XxUQAAAAASUVORK5CYII=";
const hasBrowser = !!process.env.CHROMIUM_PATH || fs.existsSync(chromium.executablePath());

describe("content studio", () => {
  let server: Server;
  let base: string;
  const jar: Record<string, string> = {};
  const call = async (who: string, path: string, opts: { method?: string; body?: unknown } = {}) => {
    const res = await fetch(base + path, {
      method: opts.method ?? (opts.body ? "POST" : "GET"),
      headers: { "content-type": "application/json", ...(jar[who] ? { cookie: jar[who] } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    const set = res.headers.get("set-cookie");
    if (set) jar[who] = set.split(";")[0];
    const type = res.headers.get("content-type") ?? "";
    return { status: res.status, type, json: type.includes("json") ? await res.json() : null, bytes: type.includes("json") ? null : Buffer.from(await res.arrayBuffer()) };
  };
  beforeAll(async () => {
    server = createApp().listen(0);
    await new Promise((r) => server.once("listening", r));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await call("a", "/api/auth/register", { body: { name: "גל", email: "a@studio.test", password: "tramonto-verde-42", workspaceName: "סטודיו גל", locale: "he" } });
    await call("b", "/api/auth/register", { body: { name: "Bea", email: "b@studio.test", password: "tramonto-verde-42", workspaceName: "Bea", locale: "it" } });
  });
  afterAll(() => server.close());

  it("draws a photo from a description through the image model, counted in the plan", async () => {
    const off = await call("a", "/api/studio/generate", { body: { prompt: "pilates studio at sunrise", aspect: "square" } });
    expect(off.status).toBe(400);
    let seen: { model?: string; size?: string; prompt?: string } = {};
    const fake = (await import("node:http")).createServer((req, res) => {
      let body = "";
      req.on("data", (d) => (body += d));
      req.on("end", () => {
        seen = JSON.parse(body);
        expect(req.headers.authorization).toBe("Bearer test-key");
        res.setHeader("content-type", "application/json");
        res.end(JSON.stringify({ data: [{ b64_json: PNG }] }));
      });
    });
    fake.listen(0);
    await new Promise((r) => fake.once("listening", r));
    process.env.OPENAI_API_KEY = "test-key";
    process.env.OPENAI_BASE_URL = `http://127.0.0.1:${(fake.address() as AddressInfo).port}/v1`;
    try {
      const before = (await call("a", "/api/studio")).json;
      expect(before.imageGen).toBe(true);
      const g = await call("a", "/api/studio/generate", { body: { prompt: "pilates studio at sunrise", aspect: "portrait" } });
      expect(g.status).toBe(200);
      expect(g.json.kind).toBe("upload");
      expect(g.json.meta.generated).toBe(true);
      expect(seen.size).toBe("1024x1536");
      expect(seen.prompt).toContain("No text");
      expect((await call("a", "/api/studio")).json.used).toBe(before.used + 1);
      db().prepare("DELETE FROM media WHERE id = ?").run(g.json.id);
    } finally {
      delete process.env.OPENAI_API_KEY;
      delete process.env.OPENAI_BASE_URL;
      fake.close();
    }
  });

  it("the landing page shows only the business's own chosen pictures", async () => {
    const mine = (await call("a", "/api/studio/uploads", { body: { filename: "hero.png", base64: PNG } })).json.id;
    const other = (await call("b", "/api/studio/uploads", { body: { filename: "x.png", base64: PNG } })).json.id;
    const unused = (await call("a", "/api/studio/uploads", { body: { filename: "private.png", base64: PNG } })).json.id;
    const saved = await call("a", "/api/site/content", {
      method: "PUT",
      body: { headline: "פילאטיס שמרגישים", heroId: other, gallery: [mine, other], benefits: [{ icon: "nope", title: "קבוצות קטנות", text: "עד 6" }], color: "#0f766e" },
    });
    expect(saved.json.content.heroId).toBe("");
    expect(saved.json.content.gallery).toEqual([mine]);
    expect(saved.json.content.benefits[0].icon).toBe("sparkles");
    const s = await call("a", "/api/site");
    await call("a", "/api/site", { method: "PUT", body: { ...s.json, enabled: true } });
    const page = await call("anon", `/api/public/site/${s.json.slug}`);
    expect(page.json.content.headline).toBe("פילאטיס שמרגישים");
    expect(page.json.content.galleryUrls).toEqual([`/api/public/site/${s.json.slug}/media/${mine}`]);
    expect((await call("anon", page.json.content.galleryUrls[0])).type).toBe("image/png");
    expect((await call("anon", `/api/public/site/${s.json.slug}/media/${unused}`)).status).toBe(404);
    expect((await call("anon", `/api/public/site/${s.json.slug}/media/${other}`)).status).toBe(404);
  });

  it("accepts real images only, and keeps each business's files private", async () => {
    const bad = await call("a", "/api/studio/uploads", { body: { filename: "x.png", base64: Buffer.from("<svg onload=alert(1)>").toString("base64") } });
    expect(bad.status).toBe(400);
    const up = await call("a", "/api/studio/uploads", { body: { filename: "studio.png", base64: PNG } });
    expect(up.status).toBe(200);
    expect(up.json.kind).toBe("upload");
    expect(up.json.file).toBeUndefined();
    const own = await call("a", `/api/studio/media/${up.json.id}/file`);
    expect(own.type).toBe("image/png");
    expect((await call("b", `/api/studio/media/${up.json.id}/file`)).status).toBe(404);
    const list = await call("b", "/api/studio");
    expect(list.json.media.map((m: { id: string }) => m.id)).not.toContain(up.json.id);
  });

  it("needs a headline and respects the plan's monthly limit", async () => {
    const empty = await call("a", "/api/studio/create", { body: { format: "post", layout: "bold", copy: { headline: "" } } });
    expect(empty.status).toBe(400);
    const w = db().prepare("SELECT workspace_id FROM members m JOIN users u ON u.id = m.user_id WHERE u.email = 'b@studio.test'").get() as { workspace_id: string };
    db().prepare("UPDATE workspaces SET plan = 'free', trial_ends_at = 0 WHERE id = ?").run(w.workspace_id);
    for (let i = 0; i < 10; i++)
      db().prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, created_at) VALUES (?,?,?,?,?,?,?)").run(`m${i}`, w.workspace_id, "image", `m${i}.png`, "image/png", 1, Date.now());
    const over = await call("b", "/api/studio/create", { body: { format: "post", layout: "bold", copy: { headline: "Ciao" } } });
    expect(over.status).toBe(402);
    expect((await call("b", "/api/plan")).json.usage.media).toBe(10);
  });

  it.skipIf(!hasBrowser)("makes a post and a short video with the caption ready to copy", { timeout: 90_000 }, async () => {
    const photo = (await call("a", "/api/studio")).json.media[0].id;
    const post = await call("a", "/api/studio/create", {
      body: { format: "post", layout: "photo", photoIds: [photo], copy: { headline: "שיעור ניסיון ב-50 ₪", sub: "רק החודש", cta: "לקביעת תור", caption: "בואו להתנסות", hashtags: ["פילאטיס", "#תל אביב"] } },
    });
    expect(post.status).toBe(200);
    expect(post.json.caption).toBe("בואו להתנסות\n\n#פילאטיס #תלאביב");
    const img = await call("a", `/api/studio/media/${post.json.id}/file?download=1`);
    expect(img.bytes!.subarray(1, 4).toString()).toBe("PNG");
    expect(img.bytes!.readUInt32BE(16)).toBe(1080);

    const reel = await call("a", "/api/studio/create", {
      body: { format: "reel", layout: "bold", copy: { headline: "פילאטיס", cta: "הצטרפו", scenes: [{ headline: "מתחילות?" }, { headline: "קבוצות קטנות" }] } },
    });
    expect(reel.status).toBe(200);
    expect(reel.json.kind).toBe("video");
    const mp4 = await call("a", `/api/studio/media/${reel.json.id}/file`);
    expect(mp4.type).toBe("video/mp4");
    expect(mp4.bytes!.subarray(4, 8).toString()).toBe("ftyp");

    const after = await call("a", "/api/studio");
    expect(after.json.used).toBe(2);
    await call("a", `/api/studio/media/${reel.json.id}`, { method: "DELETE" });
    expect((await call("a", `/api/studio/media/${reel.json.id}/file`)).status).toBe(404);
  });
});
