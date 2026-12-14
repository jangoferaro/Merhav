// Kept for the record: the local stand-in used for the free wiring run (wire-05). Not agent results.
// WIRING TEST ONLY: a local stand-in for the two AI services. It answers every request with a value
// built mechanically from the request's own JSON schema. Its answers are not agent results.
import http from "node:http";

const he = ["מילה", "טובה", "בית", "עסק", "שירות", "קפה", "יום", "חדש"];
let n = 0;
function word() { return he[n++ % he.length]; }
function str(s) {
  if (s.enum) return s.enum[0];
  if (s.const !== undefined) return s.const;
  if (s.format === "uri") return "https://example.com";
  if (s.pattern && /#/.test(s.pattern)) return "#336699";
  const min = s.minLength ?? 1, max = s.maxLength ?? 40;
  let t = word();
  while ([...t].length < Math.min(min, max)) t += " " + word();
  return [...t].slice(0, max).join("");
}
// Scene choice in the wiring test: a keyword rule, only so that the scene path is exercised too.
let SCENE = { scene: "coffee", evidence: "" };
function pickScene(prompt) {
  const rules = [["לאטה", "coffee"], ["קופסאות", "box"], ["מחברות", "notebook"]];
  const m = prompt.match(/<<<([\s\S]*?)>>>/);
  if (!m) return { scene: "original", evidence: "" };
  const sentences = m[1].split(/[.\n]/).map((x) => x.trim()).filter(Boolean);
  for (const [w, scene] of rules) {
    const hit = sentences.find((x) => x.includes(w));
    if (hit) return { scene, evidence: hit };
  }
  return { scene: "original", evidence: "" };
}
const HEX = ['#1d5c4a', '#f6eedd', '#d9824b', '#13211c', '#2f7a61'];
let hx = 0;
function val(s, root, depth = 0, key = '') {
  if (!s || depth > 20) return null;
  if (s.$ref) return val(resolve(s.$ref, root), root, depth + 1, key);
  if (s.anyOf) return val(s.anyOf.find((x) => x.type !== "null") ?? s.anyOf[0], root, depth + 1, key);
  if (s.oneOf) return val(s.oneOf[0], root, depth + 1);
  if (s.allOf) return Object.assign({}, ...s.allOf.map((x) => val(x, root, depth + 1)));
  if (key === "scene" && s.enum) return SCENE.scene;
  if (s.enum) return s.enum[0];
  if (s.const !== undefined) return s.const;
  const t = Array.isArray(s.type) ? s.type.find((x) => x !== "null") : s.type;
  if (t === "object" || s.properties) {
    const o = {};
    for (const [k, v] of Object.entries(s.properties ?? {})) o[k] = val(v, root, depth + 1, k);
    return o;
  }
  if (t === "array") {
    const k = Math.max(s.minItems ?? 0, Math.min(s.maxItems ?? 3, 3));
    return Array.from({ length: k }, () => val(s.items, root, depth + 1));
  }
  if (t === "integer" || t === "number") {
    const lo = s.minimum ?? (s.exclusiveMinimum !== undefined ? s.exclusiveMinimum + 1 : 1);
    const hi = s.maximum ?? lo;
    return Math.min(hi, Math.max(lo, t === "integer" ? Math.ceil((lo + hi) / 2) : (lo + hi) / 2));
  }
  if (t === "boolean") return false;
  if (t === "string" && !s.enum && /colou?r|primary|secondary|accent|ink|paper|^bg$|background|hex/i.test(key)) return HEX[hx++ % HEX.length];
  if (t === "string" && key === "font") return "frank-ruhl-libre";
  if (t === "string" && key === "bodyFont") return "assistant";
  if (key === "scene" && s.enum) return SCENE.scene;
  if (t === "string" && key === "evidence") return SCENE.evidence;
  if (t === "string") return str(s);
  return null;
}
function resolve(ref, root) {
  return ref.replace(/^#\//, "").split("/").reduce((o, k) => o?.[k], root);
}

http.createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const j = JSON.parse(body || "{}");
    let out;
    if (req.url.endsWith("/v1/messages")) {
      const schema = j.output_config?.format?.schema;
      SCENE = pickScene(JSON.stringify(j.messages ?? "").replace(/\\n/g, "\n"));
      const text = JSON.stringify(schema ? val(schema, schema) : {});
      out = { id: "msg_fake", type: "message", role: "assistant", model: j.model, content: [{ type: "text", text }], stop_reason: "end_turn", stop_sequence: null, usage: { input_tokens: Math.ceil(body.length / 4), output_tokens: Math.ceil(text.length / 3) } };
    } else if (req.url.endsWith("/v1/responses")) {
      // One finding at the first sampled frame, so the correction round is exercised.
      const frames = (j.instructions.match(/frame numbers in that order: ([\d, ]+)/)?.[1] ?? "0").split(",").map((x) => Number(x.trim()));
      const text = JSON.stringify({ findings: [{ frame: frames[0], problem: "legibility", evidence: "בדיקת חיווט: ממצא מלאכותי", change: "בדיקת חיווט: שינוי מלאכותי" }] });
      out = { status: "completed", output: [{ content: [{ type: "output_text", text }] }], usage: { input_tokens: 1500, output_tokens: 600, output_tokens_details: { reasoning_tokens: 300 } } };
    } else {
      res.writeHead(404).end("{}");
      return;
    }
    console.log(req.url, j.model, JSON.stringify(out).slice(0, 160));
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(out));
  });
}).listen(18999, "127.0.0.1", () => console.log("fake on 18999"));
