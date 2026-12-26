/**
 * Fetches the small model that takes a person out of their photograph with every hair (MODNet, ONNX, Apache-2.0), at a
 * pinned revision, while the image is built. A file whose size or sha256 differs from the pin in
 * server/modules/styles/pictures.ts is refused (server/styles.test.ts holds the two together). No key is needed. The
 * server itself never downloads a model: without this file the photograph of a person simply stays whole.
 *
 *   node scripts/fetch-person.mjs /models/person
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const REPO = "Xenova/modnet";
const REVISION = "fa2fa546052fba4c08921230a26cc69a333fca12";
const FILES = {
  "modnet.onnx": { from: "onnx/model.onnx", bytes: 25_888_640, sha256: "07c308cf0fc7e6e8b2065a12ed7fc07e1de8febb7dc7839d7b7f15dd66584df9" },
};
const dir = path.resolve(process.argv[2] ?? "");
if (!process.argv[2]) throw new Error("usage: fetch-person.mjs <dir>");
fs.mkdirSync(dir, { recursive: true });
for (const [name, pin] of Object.entries(FILES)) {
  const file = path.join(dir, name);
  const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
  if (fs.existsSync(file) && sha(fs.readFileSync(file)) === pin.sha256) {
    console.log(`${name}: already there, verified`);
    continue;
  }
  const url = `https://huggingface.co/${REPO}/resolve/${REVISION}/${pin.from}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length !== pin.bytes || sha(buf) !== pin.sha256) throw new Error(`${name}: not the pinned file (size ${buf.length}, sha256 ${sha(buf)})`);
  fs.writeFileSync(file, buf);
  console.log(`${name}: ${buf.length} bytes, sha256 verified`);
}
