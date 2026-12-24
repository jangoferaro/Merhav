/**
 * Fetches the small model that finds the outline of a thing in a photograph (SAM 2.1 tiny, int8 ONNX, Apache-2.0), at a
 * pinned revision, while the image is built. Any file whose size or sha256 differs from the pins in
 * server/modules/visual/sam.ts is refused (server/sam.test.ts holds the two lists together). No key is needed.
 * The server itself never downloads a model: without these files it only does not offer the tool.
 *
 *   node scripts/fetch-sam.mjs /models/sam2.1-tiny-int8
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const REPO = "onnx-community/sam2.1-hiera-tiny-ONNX";
const REVISION = "b9034919d2d898944252ac8984061e0efa48ed21";
const FILES = {
  "vision_encoder_int8.onnx": { bytes: 440_423, sha256: "d848e08b747ba44ee59b31246988528d5ecc67d1e1c0a2f5c08395c86d92176f" },
  "vision_encoder_int8.onnx_data": { bytes: 52_573_088, sha256: "4359d45f8aafcbc69f945e714af7fb06b74b24c753b5af86b6a230ecd0e737bc" },
  "prompt_encoder_mask_decoder_int8.onnx": { bytes: 289_885, sha256: "e53727dc441a3c8716dd4a606d5bbf920e33e7545d1a6ff843c9fb804c7d19b6" },
  "prompt_encoder_mask_decoder_int8.onnx_data": { bytes: 8_662_016, sha256: "fdb3179a32388267a944a416c0f992c77a138b69a4bfd94f0bbf7089430d7489" },
};
const dir = path.resolve(process.argv[2] ?? "");
if (!process.argv[2]) throw new Error("usage: fetch-sam.mjs <dir>");
fs.mkdirSync(dir, { recursive: true });
for (const [name, pin] of Object.entries(FILES)) {
  const file = path.join(dir, name);
  const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
  if (fs.existsSync(file) && sha(fs.readFileSync(file)) === pin.sha256) {
    console.log(`${name}: already there, verified`);
    continue;
  }
  const url = `https://huggingface.co/${REPO}/resolve/${REVISION}/onnx/${name}`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length !== pin.bytes || sha(buf) !== pin.sha256) throw new Error(`${name}: not the pinned file (size ${buf.length}, sha256 ${sha(buf)})`);
  fs.writeFileSync(file, buf);
  console.log(`${name}: ${buf.length} bytes, sha256 verified`);
}
