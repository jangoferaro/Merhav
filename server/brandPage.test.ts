/**
 * The brand page saves one thing at a time. Each such save used to put everything that was not sent back to nothing:
 * another letter for the name, and the business's colours, name, tagline and uploaded logo were gone.
 */
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDb, setDb } from "./db";

setDb(openDb(":memory:"));
const { createApp } = await import("./index");
const { createUserWithWorkspace, startSession } = await import("./auth");

let server: Server, base = "", cookie = "";
beforeAll(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const o = createUserWithWorkspace("o@visit.test", "Noa", "blue-kettle-river-7", "קרמיקה עם נועה", "he", { verified: true });
  startSession({ cookie: (name: string, token: string) => void (cookie = `${name}=${token}`) } as never, o.userId, o.workspaceId);
});
afterAll(() => void server.close());
const mac = async (path: string, o: { method?: string; body?: unknown } = {}) => {
  const r = await fetch(base + path, { method: o.method ?? (o.body ? "POST" : "GET"), headers: { cookie, "content-type": "application/json" }, body: o.body ? JSON.stringify(o.body) : undefined });
  return { status: r.status, json: (await r.json()) as { kit: Record<string, unknown> } };
};

describe("the brand page", () => {
  it("changes only what was changed: the name, the colours, the letters and an uploaded logo stay", async () => {
    const kit = async () => (await mac("/api/brand")).json.kit;
    const palette = { primary: "#7A3B1E", secondary: "#C9A27A", accent: "#1F6F6B", ink: "#231A14", paper: "#FFFFFF" };
    expect((await mac("/api/brand", { method: "PUT", body: { name: "נועה", tagline: "ידיים בחומר", palette, font: "heebo", voice: "tech", motion: "snap" } })).status).toBe(200);
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const logo = (await mac("/api/brand/logo", { body: { filename: "logo.png", base64: png } })).json.kit.logoMediaId;
    expect(logo).toBeTruthy();
    // One press in the page sends one thing.
    expect((await mac("/api/brand", { method: "PUT", body: { layout: "dot" } })).json.kit).toMatchObject({ layout: "dot", name: "נועה", tagline: "ידיים בחומר", palette, font: "heebo", voice: "tech", motion: "snap", logoMediaId: logo });
    await mac("/api/brand", { method: "PUT", body: { tagline: "" } });
    expect(await kit()).toMatchObject({ tagline: "", layout: "dot", name: "נועה", palette, logoMediaId: logo });
    // And back to our colours, when that is what was asked.
    await mac("/api/brand", { method: "PUT", body: { palette: null } });
    expect(await kit()).toMatchObject({ palette: null, name: "נועה", layout: "dot" });
  });
});
