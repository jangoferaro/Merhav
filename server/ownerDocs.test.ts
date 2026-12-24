import { describe, expect, it, vi } from "vitest";

vi.mock("./modules/profileTalk", async (orig) => ({
  ...((await orig()) as object),
  tellBusiness: vi.fn(async () => ({ changed: ["מחירים"], now: ["services: תספורת, 90 ₪"] })),
}));

const { openDb, setDb, db } = await import("./db");
const { docxText, takeOwnerDocument } = await import("./modules/ownerDocs");

const DOCX = Buffer.from(
  "UEsDBBQAAAAIAJVjjV3HHBc8CgAAAAgAAAATAAAAW0NvbnRlbnRfVHlwZXNdLnhtbLMJqSxILda3AwBQSwMEFAAAAAgAlWONXR5UCNB+AAAA/AAAABEAAAB3b3JkL2RvY3VtZW50LnhtbLOxr8jNUShLLSrOzM+zVTLUM1Cyt7Mpt0rJTy7NTc0rAbGT8lMqQXQBiCgCESV21+ddn3595vUV16den2+jDxIBkUVgEqyuJCkHTEHUJ2PoX3V94fUlQN0rrq/Col8fpgdTp4WBglpiboG1wqMmPDr1IVbrQx2iD/OFPpLXAFBLAQIUAxQAAAAIAJVjjV3HHBc8CgAAAAgAAAATAAAAAAAAAAAAAACAAQAAAABbQ29udGVudF9UeXBlc10ueG1sUEsBAhQDFAAAAAgAlWONXR5UCNB+AAAA/AAAABEAAAAAAAAAAAAAAIABOwAAAHdvcmQvZG9jdW1lbnQueG1sUEsFBgAAAAACAAIAgAAAAOgAAAAAAA==",
  "base64"
);

setDb(openDb(":memory:"));
db().prepare("INSERT INTO workspaces (id, name, locale, plan, created_at) VALUES ('w','מספרה','he','business',0)").run();

describe("a file the owner sends on WhatsApp", () => {
  it("a Word file is read: paragraphs and table cells", () => {
    const t = docxText(DOCX);
    expect(t).toContain("מחירון");
    expect(t).toMatch(/תספורת \| 80 & ₪/);
    expect(docxText(Buffer.from("not a zip"))).toBe("");
  });

  it("is kept in the knowledge and fills in the business details; the CEO is told what changed", async () => {
    const note = await takeOwnerDocument("w", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", DOCX, "מחירון 2027.docx");
    expect(note).toContain("מחירון 2027.docx");
    expect(note).toContain("updated from it: מחירים");
    const doc = db().prepare("SELECT title, content FROM docs WHERE workspace_id = 'w'").get() as { title: string; content: string };
    expect(doc.title).toBe("מחירון 2027.docx");
    expect(doc.content).toContain("תספורת");
    expect(await takeOwnerDocument("w", "application/zip", DOCX, "")).toBeNull();
    // The file is kept, and its details did not get in: the owner hears that, and not that nothing needed changing.
    const { tellBusiness } = await import("./modules/profileTalk");
    vi.mocked(tellBusiness).mockRejectedValueOnce(new Error("overloaded"));
    const half = await takeOwnerDocument("w", "application/vnd.openxmlformats-officedocument.wordprocessingml.document", DOCX, "מחירון 2028.docx");
    expect(half).toContain("could NOT be updated");
    expect(half).not.toContain("No business detail needed changing");
  });
});
