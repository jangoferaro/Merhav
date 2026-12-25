import { describe, expect, it } from "vitest";

const { openDb, setDb, db } = await import("./db");
const { ENV } = await import("./env");
const seo = await import("./modules/seo");

Object.assign(ENV, { publicUrl: "https://beesness.ai" });
setDb(openDb(":memory:"));
const profile = JSON.stringify({ phone: "050-1234567", address: "הרצל 1, חיפה", hours: "Sun-Thu 9:00-18:00", services: [{ name: "תספורת", price: "₪120" }] });
db()
  .prepare("INSERT INTO workspaces (id, name, locale, plan, created_at, business_description, profile, site_slug, site_enabled, site_content, custom_domain) VALUES ('w','המספרה של דני','he','pro',0,'מספרה שכונתית בחיפה <script>',?, 'dani', 1, ?, NULL), ('o','סטודיו','he','pro',0,'','{}','studio',1,'{}','studio.co.il'), ('off','כבוי','he','pro',0,'','{}','off',0,'{}',NULL)")
  .run(profile, JSON.stringify({ headline: "תספורת שקטה בלי תור", sub: "ספר אחד, כיסא אחד, וזמן בשבילך." }));
db().prepare("INSERT INTO posts (id, workspace_id, slug, title, excerpt, status, created_at, published_at) VALUES ('p1','w','winter','איך לשמור על השיער בחורף','טיפים קצרים','published',0,?), ('p2','w','draft','טיוטה','','draft',0,NULL)").run(Date.UTC(2026, 10, 1));

describe("business pages for WhatsApp previews and search", () => {
  it("finds the business by /p/<slug>, by its blog path, and by its own domain", () => {
    expect(seo.pageFor("beesness.ai", "/p/dani")).toEqual({ ws: "w", post: null });
    expect(seo.pageFor("beesness.ai", "/p/dani/blog/winter")).toEqual({ ws: "w", post: "winter" });
    expect(seo.pageFor("www.studio.co.il", "/")).toEqual({ ws: "o", post: null });
    expect(seo.pageFor("beesness.ai", "/p/off")).toBeNull();
    expect(seo.pageFor("beesness.ai", "/dashboard")).toBeNull();
  });

  it("puts the business's title, description and LocalBusiness data into the HTML, escaped", () => {
    const html = seo.injectMeta("<html><head><title>BEESNESS.ai</title></head><body></body></html>", seo.pageMeta("w"));
    expect(html).toContain("<title>המספרה של דני · תספורת שקטה בלי תור</title>");
    expect(html).toContain('property="og:title"');
    expect(html).toContain('content="ספר אחד, כיסא אחד, וזמן בשבילך."');
    expect(html).toContain('<link rel="canonical" href="https://beesness.ai/p/dani" />');
    const ld = JSON.parse(html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)![1]);
    expect(ld).toMatchObject({ "@type": "LocalBusiness", name: "המספרה של דני", telephone: "050-1234567", openingHours: ["Su-Th 09:00-18:00"] });
    expect(ld.makesOffer[0]).toMatchObject({ price: "120", priceCurrency: "ILS" });
    expect(html).not.toContain("<script>\"");
    expect(html.match(/<script>/g)).toBeNull(); // the "<script" in the description is escaped
  });

  it("a blog post gets its own title and BlogPosting data; a draft doesn't", () => {
    expect(seo.pageMeta("w", "winter")).toMatchObject({ title: "איך לשמור על השיער בחורף · המספרה של דני", url: "https://beesness.ai/p/dani/blog/winter" });
    expect(seo.pageMeta("w", "draft").jsonLd[0]).toMatchObject({ "@type": "LocalBusiness" });
  });

  it("sitemap: platform pages without their own domain and their posts; an own domain lists only itself", () => {
    const all = seo.sitemap("beesness.ai");
    expect(all).toContain("<loc>https://beesness.ai/p/dani</loc>");
    expect(all).toContain("<loc>https://beesness.ai/p/dani/blog/winter</loc>");
    expect(all).not.toContain("draft");
    expect(all).not.toContain("/p/off");
    expect(all).not.toContain("/p/studio");
    expect(seo.sitemap("studio.co.il")).toContain("<loc>https://studio.co.il</loc>");
  });

  it("robots: business pages open, the app and the API closed", () => {
    const r = seo.robots("beesness.ai");
    expect(r).toContain("Allow: /p/");
    expect(r).toContain("Disallow: /api/");
    expect(r).toContain("Sitemap: https://beesness.ai/sitemap.xml");
    expect(seo.robots("studio.co.il")).toContain("Sitemap: https://studio.co.il/sitemap.xml");
  });
});

const T = await import("./modules/textSite");
const P = await import("./plain");
const { plainPages } = await import("./plainPages");

/** Which addresses a robots.txt opens, as Google reads it: the longest rule that fits decides, and an "allow" wins a tie. */
const open = (txt: string) => {
  const rules = [...txt.matchAll(/^(Allow|Disallow): (\S+)$/gm)].map(([, k, p]) => ({ ok: k === "Allow", n: p.length, re: new RegExp(`^${p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\\\$$/, "$")}`) }));
  return (path: string) => rules.filter((r) => r.re.test(path)).sort((a, b) => b.n - a.n || Number(b.ok) - Number(a.ok))[0]?.ok ?? true;
};

describe("our site and the business pages as words alone", () => {
  const pages = plainPages();
  it("the home page's words come from the page itself, in both languages, without its buttons and illustrations", () => {
    for (const l of ["he", "it"] as const) {
      const lines = pages[l], all = lines.map((x) => x.s).join("\n");
      expect(lines.filter((x) => x.t === "h1")).toHaveLength(1);
      expect(P.questions(lines).length).toBeGreaterThan(5);
      expect(all).not.toMatch(/[<>]|undefined|&\w+;/);
      expect(all).not.toMatch(l === "he" ? /המחשה|עצירת תנועה|בואו נתחיל/ : /Kickboxing ·|Ferma le animazioni|Prova gratis/);
      // Nothing is said twice, but for what two plans have in common.
      const from = lines.findIndex((x) => x.t === "h3" && x.s === "Starter"), to = from + lines.slice(from).findIndex((x) => x.t === "h2");
      const once = lines.filter((x, i) => x.t === "li" && (i < from || i >= to)).map((x) => x.s);
      expect(new Set(once).size).toBe(once.length);
      expect(from).toBeGreaterThan(0);
      for (const x of l === "he" ? ["₪169", "₪399", "₪949", "₪1,490"] : ["€39", "€89", "€199", "€390"]) expect(lines.slice(from, to).map((y) => y.s).join("\n")).toContain(x);
    }
    expect(pages.it.some((x) => x.s === "WhatsApp con il team (In arrivo)")).toBe(true);
    expect(pages.it.map((x) => x.s).join()).not.toContain("BEESNESS");
  });

  it("robots: what draws a public page is open, and the app, the private API and other pages stay closed", () => {
    const on = open(seo.robots("beesness.ai")), own = open(seo.robots("studio.co.il"));
    for (const p of ["/", "/?gclid=x", "/text", "/llms.txt", "/assets/index-a.js", "/brand/beesness/bee.svg", "/api/me", "/api/public/site/dani", "/p/dani/text"]) expect([p, on(p)]).toEqual([p, true]);
    for (const p of ["/dashboard", "/login", "/admin", "/api/meters", "/api/agents", "/api/public/site-check", "/brandx", "/textile"]) expect([p, on(p)]).toEqual([p, false]);
    for (const p of ["/", "/api/me", "/api/public/site/studio", "/assets/a.js", "/blog/x"]) expect([p, own(p)]).toEqual([p, true]);
    expect(own("/api/agents")).toBe(false);
  });

  it("a business page and its article carry their words; a draft and a page that is off have none", () => {
    const lines = T.businessText("w"), html = T.withText('<head></head><div id="root"></div>', lines);
    expect(html).toContain("<h1>המספרה של דני</h1>");
    expect(html).toContain("<li>תספורת · ₪120");
    expect(html).toContain("050-1234567");
    expect(html).toContain('<a href="https://beesness.ai/p/dani/blog/winter">');
    expect(html).not.toContain("<script>");
    expect(T.businessText("w", "winter")[0]).toEqual({ t: "h1", s: "איך לשמור על השיער בחורף" });
    expect(T.businessText("w", "draft")).toEqual([]);
    // A business that gave no phone, mail or address has no empty "contact us".
    db().prepare("INSERT INTO workspaces (id, name, locale, created_at, business_description, site_slug, site_enabled) VALUES ('bare','דוכן','he',1,'פרחים','bare',1)").run();
    expect(T.businessText("bare")).toEqual([{ t: "h1", s: "דוכן" }, { t: "p", s: "פרחים" }]);
  });

  it("a business's own words stay words: no markup, no links that run", () => {
    const l = P.linesOfMarkdown("## כותרת\n\nשורה **חזקה**\nהמשך [כאן](javascript:alert(1))\n\n- אחת\n- <img src=x onerror=alert(1)>");
    expect(l).toEqual([{ t: "h2", s: "כותרת" }, { t: "p", s: "שורה חזקה המשך כאן)" }, { t: "li", s: "אחת" }, { t: "li", s: "<img src=x onerror=alert(1)>" }]);
    expect(P.toHtml(l)).not.toContain("<img");
    expect(P.toHtml([{ t: "li", s: "x", href: "javascript:alert(1)" }])).not.toContain("href");
    expect(P.toMarkdown([{ t: "h1", s: "א" }, { t: "li", s: "ב", href: "/register" }], "https://beesness.ai")).toBe("# א\n\n- [ב](https://beesness.ai/register)\n");
  });
});
