import { describe, expect, it, vi } from "vitest";
process.env.ADDONS_ON = "videoAgent,twin"; // "coming soon" in the catalog; switched on here to test them
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

vi.mock("./modules/ownerline", async (orig) => ({ ...((await orig()) as object), notifyOwner: vi.fn(async () => true) }));

const { openDb, setDb, db } = await import("./db");
const { ENV } = await import("./env");
const tw = await import("./modules/twin");

Object.assign(ENV, { publicUrl: "https://app.example", dataDir: fs.mkdtempSync(path.join(os.tmpdir(), "twin-")) });
process.env.TAVUS_API_KEY = "k";
setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','סטודיו נועה','he','business',0), ('f','חינם','he','free',0)").run();

let replicaStatus = "started";
const sent: { url: string; method: string; body: Record<string, unknown> }[] = [];
tw.setTwinFetch((async (url: string, init: { method?: string; body?: string }) => {
  sent.push({ url, method: init.method ?? "GET", body: init.body ? JSON.parse(init.body) : {} });
  if (url.endsWith("/replicas") && init.method === "POST") return new Response(JSON.stringify({ replica_id: "r1" }));
  if (url.includes("/replicas/r1")) return new Response(JSON.stringify({ status: replicaStatus }));
  if (url.endsWith("/videos")) return new Response(JSON.stringify({ video_id: "v1" }));
  if (url.includes("/videos/v1")) return new Response(JSON.stringify({ status: "ready", download_url: "https://cdn.example/v1.mp4" }));
  return new Response("{}");
}) as unknown as typeof fetch);

const video = Buffer.alloc(3 * 1024 * 1024, 7);

describe("digital twin", () => {
  it("needs the add-on and the owner's consent", async () => {
    await expect(tw.startTraining("f", video, true)).rejects.toThrow();
    await expect(tw.startTraining("w", video, false)).rejects.toThrow();
    await expect(tw.startTraining("w", Buffer.alloc(1000), true)).rejects.toThrow();
  });

  it("trains from the owner's video, served to Tavus only until training ends", async () => {
    const s = await tw.startTraining("w", video, true);
    expect(s.replica?.status).toBe("training");
    const url = sent.find((x) => x.url.endsWith("/replicas"))!.body.train_video_url as string;
    const token = url.split("/").pop()!;
    expect(url).toMatch(/^https:\/\/app\.example\/api\/public\/twin-training\/[a-f0-9]{48}$/);
    expect(tw.trainingFile(token)).toBeTruthy();
    expect(tw.trainingFile("../../etc/passwd")).toBeNull();
    await expect(tw.makeTwinVideo("w", "שלום לכולם, היום אני רוצה לספר לכם")).rejects.toThrow(); // not ready yet
    replicaStatus = "completed";
    await tw.dueTwin(Date.now() + 11 * 60e3);
    expect(tw.twinStatus("w").replica?.status).toBe("ready");
    expect(tw.trainingFile(token)).toBeNull();
    expect(tw.ownReplica("w")).toBe("r1");
  });

  it("makes videos of the owner saying the script, within the month's allowance", async () => {
    const s = await tw.makeTwinVideo("w", "שלום לכולם, היום אני רוצה לספר לכם על הטיפול החדש שלנו");
    expect(s.videos[0].status).toBe("generating");
    expect(sent.find((x) => x.url.endsWith("/videos"))!.body).toMatchObject({ replica_id: "r1" });
    await tw.dueTwin();
    expect(tw.twinStatus("w").videos[0]).toMatchObject({ status: "ready", url: "https://cdn.example/v1.mp4" });
    expect(tw.twinStatus("w").left).toBe(tw.twinStatus("w").quota - 1);
  });
});
