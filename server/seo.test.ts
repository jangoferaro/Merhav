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
