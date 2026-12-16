import { describe, expect, it } from "vitest";
import { passwordProblem } from "../shared/password";

describe("password check", () => {
  it.each(["1234567", "abc"])("is too short: %s", (pw) => expect(passwordProblem(pw)).toBe("err.passwordShort"));
  it.each([
    "12345678", "1234567890", "0987654321", "aaaaaaaaaa", "abababababab", "qwertyuiop", "abcdefghijk", "password123", "Password1234",
    "ciao123456", "shalom2024!", "שלום123456", "1q2w3e4r5t", "QWERTY12345", "2345678901", "iloveyou12", "zzzzzzzzzz1",
  ])("is too easy: %s", (pw) => expect(passwordProblem(pw)).toBe("err.passwordWeak"));
  it("does not take the person's own name, email or business", () => {
    const ctx = { email: "noa.levi@example.com", name: "Noa Levi", business: "Studio Bellezza" };
    expect(passwordProblem("noa.levi2024", ctx)).toBe("err.passwordPersonal");
    expect(passwordProblem("Bellezza!!99", ctx)).toBe("err.passwordPersonal");
    expect(passwordProblem("bellezza-tramonto-7", { name: "x" })).toBeNull();
  });
  it.each(["tramonto-verde-42", "כוס קפה של בוקר", "Gatto e luna 7", "olive-tree-mango", "x7#Lm2!pQz", "gatto-blu"])("is fine: %s", (pw) =>
    expect(passwordProblem(pw)).toBeNull()
  );
});

describe("password routes", async () => {
  const { openDb, setDb, db } = await import("./db");
  const { createApp } = await import("./index");
  const { createUserWithWorkspace } = await import("./auth");
  setDb(openDb(":memory:"));
  const server = createApp().listen(0);
  const base = `http://127.0.0.1:${(server.address() as import("node:net").AddressInfo).port}`;
  let cookie = "";
  const call = async (path: string, body?: unknown) => {
    const res = await fetch(base + path, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, json: (await res.json()) as any };
  };

  it("refuses an easy password at sign-up and says why", async () => {
    const weak = await call("/api/auth/register", { name: "Dana", email: "dana@x.co", password: "1234567890", workspaceName: "Studio" });
    expect(weak.status).toBe(400);
    expect(weak.json.error).toContain("קלה מדי");
    const personal = await call("/api/auth/register", { name: "Dana", email: "dana@x.co", password: "studio-dana-77", workspaceName: "Studio" });
    expect(personal.json.error).toContain("שם העסק");
  });

  it("asks an old account with a weak password to change it, and stops asking once changed", async () => {
    createUserWithWorkspace("old@x.co", "Old", "12345678", "Bakery"); // made before the check
    expect((await call("/api/auth/login", { email: "old@x.co", password: "12345678" })).status).toBe(200);
    expect((await call("/api/me")).json.user.weakPassword).toBe(true);
    expect((await call("/api/auth/password", { current: "wrong-one", password: "river-stone-lantern" })).status).toBe(400);
    expect((await call("/api/auth/password", { current: "12345678", password: "1111111111" })).status).toBe(400);
    expect((await call("/api/auth/password", { current: "12345678", password: "river-stone-lantern" })).status).toBe(200);
    expect((await call("/api/me")).json.user.weakPassword).toBe(false);
    cookie = "";
    expect((await call("/api/auth/login", { email: "old@x.co", password: "river-stone-lantern" })).status).toBe(200);
    expect((db().prepare("SELECT weak_password FROM users WHERE email = 'old@x.co'").get() as { weak_password: number }).weak_password).toBe(0);
    server.close();
  });
});
