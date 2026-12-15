/** 7D.12: dumps the agent catalog (both markets, team + industry templates) with source lines, for docs/agents-audit/7d12/agents. */
import fs from "node:fs";
import { TEAM_HE } from "../shared/team/he";
import { TEAM_IT } from "../shared/team/it";
import { TEMPLATES } from "../shared/templates";
import { RELEASES } from "../server/upgrades/releases";

const lineOf = (file: string, needle: string) => {
  const lines = fs.readFileSync(file, "utf8").split("\n");
  const i = lines.findIndex((l) => l.includes(needle));
  return i < 0 ? null : `${file}:${i + 1}`;
};
const team = [TEAM_HE, TEAM_IT].flatMap((T) =>
  T.members.map((m) => {
    const file = `shared/team/${T.locale}.ts`;
    const rel = RELEASES.find((r) => r.key === m.key);
    const patched = rel ? rel.version.patch({ ...m, tools: m.tools } as never, T.locale) as { description: string; instructions: string } : null;
    return {
      market: T.locale, key: m.key, person: m.person, roleShort: m.roleShort, department: m.department, reportsTo: m.reportsTo, frontDesk: !!m.frontDesk,
      description: patched?.description ?? m.description, instructions: patched?.instructions ?? m.instructions, tools: m.tools,
      source: lineOf(file, `key: "${m.key}"`), release: rel ? `server/upgrades/releases.ts (${m.key} v2)` : null,
      routines: T.routines.filter((r) => r.member === m.key).map((r) => ({ name: r.name, every_minutes: r.every_minutes })),
    };
  })
);
const templates = TEMPLATES.map((t) => ({ key: t.key, locale: t.locale, agents: t.agents.map((a) => ({ name: a.name, role: a.role, description: a.description, tools: a.tools, widget: !!a.widget_enabled })) }));
fs.writeFileSync(process.argv[2], JSON.stringify({ team, templates }, null, 1));
console.log(team.length, templates.length);
