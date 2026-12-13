import { describe, expect, it, vi } from "vitest";

const seen: string[] = [];
vi.mock("./llm", async (orig) => ({
  ...((await orig()) as object),
  generateStructured: vi.fn(async (o: { prompt: string }) => {
    seen.push(o.prompt);
    return {
      businessName: "מאפיית שירה",
      about: "מאפייה שכונתית בחיפה.",
      phone: "04-1234567",
      email: "",
      address: "הנביאים 3, חיפה",
      hours: "א-ה 7-19",
      serviceArea: "",
      paymentMethods: "מזומן, אשראי",
      bookingLink: "",
      cancellationPolicy: "",
      depositPolicy: "",
      otherPolicies: "משלוחים בחיפה בלבד",
      faq: [{ q: "יש ללא גלוטן?", a: "כן, בימי שישי." }],
      services: [{ name: "עוגות יום הולדת", price: "מ-180 ₪", duration: "", notes: "" }],
      catalog: {
        kind: "products",
        title: "מוצרים",
        categories: ["לחמים", "עוגות"],
        items: [
          { name: "חלה", category: "לחמים", price: 22, description: "", url: "https://bakery.example/products/challah" },
          { name: "לחם שאור", category: "לחמים", price: 28, description: "", url: "" },
          { name: "עוגת גבינה", category: "עוגות", price: 120, description: "", url: "javascript:alert(1)" },
        ],
      },
      keepPages: ["https://bakery.example/about", "https://bakery.example/products"],
    };
  }),
}));

const { openDb, setDb, db } = await import("./db");
const { allowedUrl, isPublicAddress } = await import("./safeFetch");
const { applyImport, importDone, importStatus, readPage, robotsRules, setSiteFetcher, startImport } = await import("./modules/siteImport");
const { getProfile } = await import("./modules/profile");
const { listDocuments } = await import("./modules/brain");
const { listApps, listRecords } = await import("./modules/apps");
const { getBrandKit } = await import("./modules/brandkit");

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','מאפייה','he','business',0)").run();

const page = (title: string, body: string, head = "") => `<html><head><title>${title}</title>${head}</head><body><nav><a href="/private/x">x</a></nav>${body}<footer>הנביאים 3 חיפה · 04-1234567</footer></body></html>`;
const SITE: Record<string, string> = {
  "https://bakery.example/robots.txt": "User-agent: *\nDisallow: /private\n",
  "https://bakery.example": page("מאפיית שירה", `<h1>מאפיית שירה</h1><p>לחם טרי כל בוקר &amp; עוגות.</p><a href="/about">אודות</a><a href="/products?utm_source=x">מוצרים</a><a href="https://other.example/">שכן</a><a href="/private/secret">סוד</a><img src="/img/logo.png" class="site-logo">`, `<meta name="theme-color" content="#8A3B2E"><link rel="stylesheet" href="/css/theme.css"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Heebo:wght@400;700&family=Frank+Ruhl+Libre"><style>.a{color:#8A3B2E}.b{color:#E9C46A}</style><script type="application/ld+json">{"@type":"Bakery","telephone":"04-1234567"}</script>`),
  "https://bakery.example/css/theme.css": 'h1,.title{font-family:"Frank Ruhl Libre",serif}body{font-family:Heebo,sans-serif;color:#222}.btn{background:#2A9D8F}',
  "https://bakery.example/about": page("אודות", "<h2>הסיפור שלנו</h2><p>" + "אופים מאז 1990 בשכונה. ".repeat(20) + "</p>"),
  "https://bakery.example/products": page("מוצרים", "<h2>לחמים</h2><ul><li>חלה 22 ₪</li><li>לחם שאור 28 ₪</li></ul><h2>עוגות</h2><ul><li>עוגת גבינה 120 ₪</li></ul>" + "<p>" + "הכל נאפה במקום. ".repeat(20) + "</p>"),
};
const PNG = Buffer.from("89504E470D0A1A0A0000000D49484452000000010000000108060000001F15C4890000000D4944415478DA63F8CFC0F01F0005000201E2B8D5C80000000049454E44AE426082".repeat(4), "hex");
const asked: string[] = [];
setSiteFetcher(async (url) => {
  asked.push(url);
  const k = url.replace(/\/$/, "");
  if (k === "https://bakery.example/img/logo.png") return { url, status: 200, type: "image/png", body: PNG };
  const body = SITE[k] ?? SITE[url];
  if (body === undefined) return { url, status: 404, type: "text/html", body: Buffer.from("") };
  return { url, status: 200, type: url.endsWith(".txt") ? "text/plain" : "text/html; charset=utf-8", body: Buffer.from(body) };
});

describe("never reaching inside", () => {
  it("opens only public http(s) addresses", () => {
    for (const bad of ["http://localhost/", "http://127.0.0.1/", "http://10.0.0.5/", "http://169.254.169.254/latest/meta-data", "http://[::1]/", "http://[::ffff:10.0.0.1]/", "file:///etc/passwd", "ftp://x.example/", "http://user:pw@x.example/", "http://x.example:8080/", "http://router.local/", "http://intranet/"])
      expect(allowedUrl(bad), bad).toBeNull();
    expect(allowedUrl("https://bakery.example/about")).not.toBeNull();
    expect(isPublicAddress("8.8.8.8")).toBe(true);
    expect(isPublicAddress("192.168.1.1")).toBe(false);
    expect(isPublicAddress("100.64.0.1")).toBe(false);
  });
  it("follows robots.txt, the most specific rule winning", () => {
    const ok = robotsRules("User-agent: *\nDisallow: /shop\nAllow: /shop/public\n\nUser-agent: other\nDisallow: /");
    expect(ok("/shop/cart")).toBe(false);
    expect(ok("/shop/public/a")).toBe(true);
    expect(ok("/about")).toBe(true);
  });
  it("keeps headings and lists, drops scripts and navigation", () => {
    const p = readPage(SITE["https://bakery.example"], "https://bakery.example/");
    expect(p.text).toContain("# מאפיית שירה");
    expect(p.text).toContain("לחם טרי כל בוקר & עוגות.");
    expect(p.text).not.toContain("Bakery");
    expect(p.colors[0]).toBe("#8A3B2E");
    expect(p.logos[0]).toBe("https://bakery.example/img/logo.png");
  });
});

describe("reading the owner's website", () => {
  it("refuses our own site: it is not the owner's business", () => {
    for (const u of ["www.beesness.ai", "https://beesness.ai/p/biz-1", "aigenti.it"])
      expect(() => startImport("w", u, { notify: false })).toThrow(/האתר של העסק שלכם/);
  });

  it("reads the same site only, prepares everything, and applies what the owner approves", async () => {
    startImport("w", "bakery.example", { notify: false });
    expect(importStatus("w").status).toBe("running");
    await importDone("w");
    const s = importStatus("w");
    expect(s.status).toBe("ready");
    expect(asked.some((u) => u.includes("/private"))).toBe(false);
    expect(asked.some((u) => u.includes("other.example"))).toBe(false);
    expect(seen[0]).toContain("אופים מאז 1990");
    // The footer repeats on every page: it is sent once.
    expect(seen[0].split("הנביאים 3 חיפה").length - 1).toBe(1);
    // The look is on the brand page at once: colours, the site's fonts and its logo.
    const look = getBrandKit("w");
    expect(look).toMatchObject({ font: "frank-ruhl-libre", bodyFont: "heebo" });
    expect(look.palette?.primary).toBe("#8A3B2E");
    expect(look.logoMediaId).not.toBe("");

    const done = await applyImport("w", { profile: true, knowledge: true, catalog: true, brand: true });
    expect(done).toMatchObject({ profile: true, docs: 2, items: 3, catalog: "מוצרים", brand: true });
    const p = getProfile("w");
    expect(p.profile.phone).toBe("04-1234567");
    expect(p.profile.website).toBe("https://bakery.example/");
    expect(p.profile.faq[0].q).toBe("יש ללא גלוטן?");
    expect(p.about).toContain("מאפייה שכונתית");
    expect(listDocuments("w").map((d) => String(d.title))).toContain("מהאתר: אודות");
    const app = listApps("w")[0];
    const rows = listRecords(app.id, "items");
    expect(rows.map((r) => r.data.category).sort()).toEqual(["לחמים", "לחמים", "עוגות"]);
    expect(rows.find((r) => r.data.name === "עוגת גבינה")!.data.url ?? "").toBe("");
    const k = getBrandKit("w");
    expect(k.palette?.primary).toBe("#8A3B2E");
    expect(k.logoMediaId).not.toBe("");
    expect(importStatus("w").status).toBe("applied");
  });

  it("reads a brand's colours and fonts from CSS, buttons and brand variables first", async () => {
    const { cssColors, cssFonts } = await import("./modules/siteImport");
    const css = "body{color:#333;background:#fff}.x{color:#AABB00}.btn-primary{background:#1D4ED8}:root{--brand:#1D4ED8}p{color:rgb(200, 30, 60)}";
    expect(cssColors(css)[0]).toBe("#1D4ED8");
    expect(cssColors(css)).toContain("#C81E3C");
    expect(cssColors(css)).not.toContain("#333333");
    expect(cssFonts("h2{font-family:'Rubik'}p{font-family:Assistant}", "")).toEqual({ display: "rubik", body: "assistant" });
    expect(cssFonts("", "https://fonts.googleapis.com/css2?family=Open+Sans:wght@400")).toEqual({ display: "open-sans", body: "open-sans" });
  });

  it("an old reading of our own site is dropped: its details are our landing page's examples", async () => {
    const { tidyOwnSite } = await import("./modules/siteImport");
    db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('own','x','he','business',0)").run();
    db().prepare("INSERT INTO site_imports (workspace_id, url, status, error, result, started_at, finished_at) VALUES ('own','https://www.beesness.ai/','ready','','{}',0,0)").run();
    await tidyOwnSite();
    expect(db().prepare("SELECT status FROM site_imports WHERE workspace_id = 'own'").get()).toMatchObject({ status: "dismissed" });
  });

  it("a reading that a restart cut off starts again by itself, instead of 'reading' forever", async () => {
    db().prepare("UPDATE site_imports SET status = 'running', result = '', started_at = ? WHERE workspace_id = 'w'").run(Date.now() - 10 * 60e3);
    expect(importStatus("w").status).toBe("running");
    await importDone("w");
    expect(importStatus("w").status).toBe("ready");
    db().prepare("UPDATE site_imports SET status = 'running', started_at = ? WHERE workspace_id = 'w'").run(Date.now() - 20 * 60e3);
    expect(importStatus("w").status).toBe("failed");
  });

  it("never overwrites what the owner already wrote", async () => {
    db().prepare("UPDATE workspaces SET profile = json_set(profile, '$.phone', '050-0000000') WHERE id = 'w'").run();
    startImport("w", "https://bakery.example/", { notify: false });
    await importDone("w");
    const done = await applyImport("w", { profile: true, knowledge: true, catalog: false, brand: false });
    expect(getProfile("w").profile.phone).toBe("050-0000000");
    expect(done.docs).toBe(0); // the same pages are not added twice
  });
});

describe("a name that points inside", () => {
  it("is refused when it resolves to a private address, even among public ones", async () => {
    const dns = await import("node:dns");
    const { guardedLookup } = await import("./safeFetch");
    const answers: Record<string, { address: string; family: number }[]> = {
      "evil.example": [{ address: "127.0.0.1", family: 4 }],
      "mixed.example": [{ address: "93.184.216.34", family: 4 }, { address: "10.0.0.7", family: 4 }],
      "good.example": [{ address: "93.184.216.34", family: 4 }],
    };
    const spy = vi.spyOn(dns.default, "lookup").mockImplementation(((host: string, _o: unknown, cb: (e: null, a: unknown) => void) => cb(null, answers[host])) as never);
    const ask = (h: string) => new Promise<string>((ok) => guardedLookup(h, {}, (err, addr) => ok(err ? "blocked" : String(addr))));
    expect(await ask("evil.example")).toBe("blocked");
    expect(await ask("mixed.example")).toBe("blocked");
    expect(await ask("good.example")).toBe("93.184.216.34");
    spy.mockRestore();
  });
});
