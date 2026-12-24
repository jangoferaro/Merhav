/**
 * Fetches the small model that tells how far everything in a photograph is (Depth Anything V2 Small, fp16 ONNX,
 * Apache-2.0), at a pinned revision, while the image is built. A file whose size or sha256 differs from the pin in
 * server/modules/reel/depth.ts is refused (server/reel.test.ts holds the two together). No key is needed. The server
 * itself never downloads a model: without this file a photograph in a film is simply flat.
 *
 *   node scripts/fetch-depth.mjs /models/depth
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const REPO = "onnx-community/depth-anything-v2-small";
const REVISION = "4472b7362082ad9968fee890ca0f1e5aca36b93d";
const FILES = {
  "depth-anything-v2-small-fp16.onnx": { from: "onnx/model_fp16.onnx", bytes: 49_642_442, sha256: "2df6223f206b5164e21f664ace61dabeb9bb6a49b8b5a3e00510b4807d0f5b04" },
};
const dir = path.resolve(process.argv[2] ?? "");
if (!process.argv[2]) throw new Error("usage: fetch-depth.mjs <dir>");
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
