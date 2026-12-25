import { describe, expect, it } from "vitest";
import { cameFrom, readCameFrom } from "../shared/cameFrom";

const { openDb, setDb, db } = await import("./db");
const { createUserWithWorkspace } = await import("./auth");
const { adminStats } = await import("./modules/adminStats");
setDb(openDb(":memory:"));
const at = (search: string, ref = "") => cameFrom(search, ref, "beesness.ai", "/").channel;

describe("where a person who signed up had come from", () => {
  it("tells advertisements, search, AI assistants, social networks and other sites apart", () => {
    expect(at("?gclid=abc")).toBe("google_ads");
    expect(at("?utm_source=google&utm_medium=cpc")).toBe("google_ads");
    expect(at("?utm_source=ig&utm_medium=paid_social&fbclid=1")).toBe("meta_ads");
    expect(at("?utm_source=taboola&utm_medium=cpc")).toBe("ads");
    expect(at("", "https://www.google.co.il/")).toBe("search");
    expect(at("", "https://gemini.google.com/app")).toBe("ai");
    expect(at("?utm_source=chatgpt.com")).toBe("ai");
    expect(at("?fbclid=1", "https://l.facebook.com/")).toBe("social");
    expect(at("", "https://blog.example.org/x")).toBe("site");
    expect(at("?utm_source=newsletter")).toBe("link");
    expect(at("", "https://www.beesness.ai/p/x")).toBe("direct");
    expect(at("")).toBe("direct");
  });
  it("keeps no number of a person, no private address and no markup", () => {
    const x = cameFrom("?gclid=SECRET&utm_campaign=<b>חורף</b> 1", "https://a.example/mail?token=9", "beesness.ai", "/reset/abc123");
    expect(x).toEqual({ channel: "google_ads", source: "a.example", campaign: "bחורף/b 1", page: "/reset" });
    expect(readCameFrom(JSON.stringify(x))).toEqual(x);
    for (const bad of [null, "", "{", 5, { channel: "x" }, []]) expect(readCameFrom(bad)).toBeNull();
  });
  it("is kept with the new business and counted for the platform's owner, with the ones who pay", () => {
    const ads = cameFrom("?gclid=1&utm_campaign=test", "", "beesness.ai", "/");
    const a = createUserWithWorkspace("a@one.test", "A", "Vq8#tz!Lm29xRw", "A", "he", { cameFrom: ads });
    createUserWithWorkspace("b@one.test", "B", "Vq8#tz!Lm29xRw", "B", "he", { cameFrom: ads });
    createUserWithWorkspace("c@one.test", "C", "Vq8#tz!Lm29xRw", "C", "he");
    db().prepare("UPDATE workspaces SET plan = 'starter' WHERE id = ?").run(a.workspaceId);
    expect(adminStats().from).toEqual([{ channel: "google_ads", campaign: "test", n: 2, paying: 1 }]);
  });
});
