import fs from "node:fs";
import { CHOICE_SYSTEM, choicePrompt } from "/home/user/Merhav/server/modules/studio/sceneChoice";
const briefs = JSON.parse(fs.readFileSync(process.argv[2], "utf8")) as { id: string; text: string }[];
fs.mkdirSync(process.argv[3], { recursive: true });
for (const b of briefs) fs.writeFileSync(`${process.argv[3]}/${b.id}.txt`, `SYSTEM:\n${CHOICE_SYSTEM}\n\nUSER:\n${choicePrompt(b.text)}\n`);
console.log(fs.readFileSync(`${process.argv[3]}/a1.txt`, "utf8"));
