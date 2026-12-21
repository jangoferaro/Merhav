/**
 * 7D.13-R2: while the owner's Payments page loads it shows a loading indicator that screen readers
 * announce (in he / it), not an empty page. Rendered on the server: effects don't run, so this is the
 * first paint, before the request answers.
 */
import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Payments from "./Payments";
import { Spinner } from "../components/ui";

describe("Payments page while loading", () => {
  it("first paint is a spinner with role=status and a label, not an empty box", () => {
    const html = renderToStaticMarkup(createElement(Payments));
    expect(html).toContain("animate-spin");
    expect(html).toMatch(/role="status"/);
    expect(html).toMatch(/aria-label="[^"]+"/);
  });

  it("the shared spinner (every page) is announced too", () => {
    const html = renderToStaticMarkup(createElement(Spinner));
    expect(html).toMatch(/role="status"/);
    expect(html).toMatch(/aria-label="[^"]+"/);
  });
});

describe("Payments history: no English server explanations in the he/it screen", () => {
  it("drops the server's reasons, keeps amounts, contacts, links and people's own words", async () => {
    const { historyDetail } = await import("./Payments");
    expect(historyDetail({ action: "reminder", state: "blocked", detail: "nothing left to pay" })).toBe("");
    expect(historyDetail({ action: "reminder", state: "withdrawn", detail: "#4: the request was cancelled" })).toBe("");
    expect(historyDetail({ action: "reminder", state: "sent", detail: "handed to the provider (delivery not confirmed)" })).toBe("");
    expect(historyDetail({ action: "reminder", state: "waiting for approval", detail: "₪300.00 → +972521239999 (needs approval)" })).toBe("₪300.00 → +972521239999");
    expect(historyDetail({ action: "reminder", state: "sent", detail: "₪300.00 → +972521239999" })).toBe("₪300.00 → +972521239999");
    expect(historyDetail({ action: "reminder", state: "rewritten", detail: "#4: €200,00" })).toBe("#4: €200,00");
    expect(historyDetail({ action: "link", state: "failed", detail: "provider timeout" })).toBe("");
    expect(historyDetail({ action: "link", state: "created", detail: "https://pay.example/x" })).toBe("https://pay.example/x");
    expect(historyDetail({ action: "payment", state: "refused", detail: "currency mismatch" })).toBe("");
    expect(historyDetail({ action: "customer_claim", state: "unverified", detail: "ho pagato ieri" })).toBe("ho pagato ieri");
    expect(historyDetail({ action: "payment", state: "recorded", detail: "€100,00 (contanti)" })).toBe("€100,00 (contanti)");
  });
});
