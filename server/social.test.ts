import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { openDb, setDb, db } from "./db";
import { ENV } from "./env";
import { seal } from "./modules/google";
import { dueSocial, metaStatus, publish, sharedFile } from "./modules/social";

setDb(openDb(":memory:"));
ENV.dataDir = fs.mkdtempSync(path.join(os.tmpdir(), "social-"));
Object.assign(ENV, { publicUrl: "https://beesness.ai" });
process.env.GOOGLE_CLIENT_SECRET = "s";
process.env.META_APP_ID = "app";
process.env.META_APP_SECRET = "sec";
db().prepare("INSERT INTO workspaces (id, name, locale, created_at) VALUES ('s','Studio','he',0)").run();
fs.mkdirSync(path.join(ENV.dataDir, "media", "s"), { recursive: true });
fs.writeFileSync(path.join(ENV.dataDir, "media", "s", "v1.mp4"), "video");
db().prepare("INSERT INTO media (id, workspace_id, kind, file, mime, size, title, caption, meta, created_at) VALUES ('v1','s','video','v1.mp4','video/mp4',5,'t','c','{}',0)").run();
db()
  .prepare("INSERT INTO meta_accounts (workspace_id, page_id, page_name, page_token, ig_id, ig_username, pages, created_at) VALUES ('s','P1','Studio page',?, 'IG1','studio', ?, 0)")
  .run(seal("PAGE_TOKEN"), seal(JSON.stringify([{ id: "P1", name: "Studio page", token: "PAGE_TOKEN", ig_id: "IG1", ig_username: "studio" }])));
afterEach(() => vi.unstubAllGlobals());

describe("publishing to Instagram and Facebook", () => {
  it("shows the connected page and account, never the token", () => {
    const s = metaStatus("s");
    expect(s).toMatchObject({ connected: true, pageName: "Studio page", igUsername: "studio" });
    expect(JSON.stringify(s)).not.toContain("PAGE_TOKEN");
  });

  it("publishes a reel to Instagram (container, wait, publish) and to the Facebook page, from a public link", async () => {
    const calls: { url: string; body: string }[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit = {}) => {
        calls.push({ url, body: String(init.body ?? "") });
        if (url.includes("/IG1/media_publish")) return new Response(JSON.stringify({ id: "IGPOST" }));
        if (url.includes("/IG1/media")) return new Response(JSON.stringify({ id: "C1" }));
        if (url.includes("/C1?")) return new Response(JSON.stringify({ status_code: "FINISHED" }));
        if (url.includes("/P1/videos")) return new Response(JSON.stringify({ id: "FBV" }));
        return new Response("{}", { status: 404 });
      })
    );
    const p = await publish("s", { mediaId: "v1", caption: "שלום", targets: ["instagram", "facebook"] });
    expect(p?.status).toBe("published");
    expect(p?.results).toMatchObject({ instagram: { ok: true, id: "IGPOST" }, facebook: { ok: true, id: "FBV" } });
    const container = new URLSearchParams(calls.find((c) => c.url.endsWith("/IG1/media"))!.body);
    expect(container.get("media_type")).toBe("REELS");
    const link = container.get("video_url")!;
    expect(link).toMatch(/^https:\/\/beesness\.ai\/api\/public\/share\/[\w-]+\.mp4$/);
    expect(sharedFile(link.split("/share/")[1].replace(/\.mp4$/, ""))?.mime).toBe("video/mp4");
  });

  it("schedules for later and publishes when due", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 500 })));
    const p = await publish("s", { mediaId: "v1", caption: "x", targets: ["facebook"], at: Date.now() + 3600e3 });
    expect(p?.status).toBe("scheduled");
    db().prepare("UPDATE social_posts SET publish_at = 0 WHERE id = ?").run(p!.id);
    await dueSocial();
    const after = db().prepare("SELECT status FROM social_posts WHERE id = ?").get(p!.id) as { status: string };
    expect(after.status).toBe("failed"); // the stubbed Meta refused; the error is kept for the owner
  });
});
