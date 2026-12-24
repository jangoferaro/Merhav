import { describe, expect, it } from "vitest";
import { withHandoff } from "../../modules/agents";

describe("delegation handoff", () => {
  it("puts the handoff before the task", () => {
    expect(withHandoff("כתבי פוסט", "בעלת העסק אהבה את הכותרת הקודמת", "מאיה")).toBe("Handoff from מאיה:\nבעלת העסק אהבה את הכותרת הקודמת\n\nTask:\nכתבי פוסט");
  });
  it("no handoff: the task as before", () => {
    expect(withHandoff("כתבי פוסט", undefined, "מאיה")).toBe("כתבי פוסט");
    expect(withHandoff("כתבי פוסט", "  ", "מאיה")).toBe("כתבי פוסט");
  });
});
