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
