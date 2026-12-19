/**
 * V2: seal the opened cases and materials for ONE lab (its own public key, served at /api/cert-v2/pub), on the
 * experimenter's machine. Prints counts only. lab-v2.mts opens it on the lab with the lab's private key.
 *
 *   tsx scripts/tamar/cert/lab-bundle.mts <openedCasesDir> <labPubPem> <outBox>
 */
import fs from "node:fs";
import path from "node:path";
import { sealBox, sha256 } from "./lib";

const [dir, pubFile, outBox] = process.argv.slice(2);
const files: Record<string, string> = {};
for (const id of fs.readdirSync(dir).sort()) {
  for (const f of ["case.json", "business.json", "brief.txt", "followup.txt", "photo.jpg"]) {
    const p = path.join(dir, id, f);
    if (fs.existsSync(p)) files[`${id}/${f}`] = fs.readFileSync(p).toString("base64");
  }
}
const pub = fs.readFileSync(pubFile, "utf8");
fs.writeFileSync(outBox, sealBox(Buffer.from(JSON.stringify(files)), pub));
console.log(JSON.stringify({ files: Object.keys(files).length, cases: new Set(Object.keys(files).map((k) => k.split("/")[0])).size, labPubSha256: sha256(pub).slice(0, 16), boxSha256: sha256(fs.readFileSync(outBox)).slice(0, 16) }));
