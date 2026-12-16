/**
 * 7D.13 E: prints the monthly forecast (markdown). No network, no key, no money.
 *   npx tsx scripts/studio-lab/phase7d13/E/print-forecast.mts [--json=out.json]
 */
import fs from "node:fs";
import { ACTIONS, PROFILES, MIX, FX, SERVICE_USD, AGENT_CACHE, businessMonth, fleet, perReply, planRevenueUsd, savingsByRoute, unitUsd } from "./forecast";

const $ = (x: number, d = 2) => `$${x.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const L: string[] = [];
const p = (s = "") => L.push(s);

p("## Unit cost per action (list prices, no cache)");
p("| action | route | tokens in/out | Opus 5.5 today | Sonnet 5.5 | Haiku 5.5 | basis |");
p("|---|---|---|---|---|---|---|");
for (const a of ACTIONS) p(`| ${a.what} | ${a.route} | ${a.usd !== undefined ? "measured $" : `${a.in.toLocaleString()} / ${a.out.toLocaleString()}`} | ${$(unitUsd(a, "opus"), 4)} | ${$(unitUsd(a, "sonnet"), 4)} | ${a.usd !== undefined ? "-" : $(unitUsd(a, "haiku"), 4)} | ${a.basis} |`);
p();
p("## Per business per month (model cost; plan revenue before VAT, both markets averaged)");
p("| business | plan | revenue | today | margin today | today, cache* | proven | margin proven | aggressive | services (unverified) |");
p("|---|---|---|---|---|---|---|---|---|---|");
for (const pr of PROFILES) {
  const t = businessMonth(pr, "today");
  const tc = businessMonth(pr, "today", true);
  const pv = businessMonth(pr, "proven");
  const ag = businessMonth(pr, "aggressive");
  p(`| ${pr.id} | ${pr.plan} | ${$(t.revenueUsd)} | ${$(t.modelUsd)} | ${pct(t.marginModel)} | ${$(tc.modelUsd)} | ${$(pv.modelUsd)} | ${pct(pv.marginModel)} | ${$(ag.modelUsd)} | ${$(t.servicesUsd)} |`);
}
p();
p(`*cache: the agent loop's own cache_control, assumed ${AGENT_CACHE.read * 100}% of an agent turn's input read from cache and ${AGENT_CACHE.write * 100}% written (to be replaced by the metering report).`);
p();
p("### Where a business's month goes (today)");
for (const pr of PROFILES) {
  const t = businessMonth(pr, "today");
  const top = [...t.lines].sort((a, b) => b.usd - a.usd).filter((l) => l.usd > 0).slice(0, 5);
  p(`- **${pr.id}**: ${top.map((l) => `${l.id} ${$(l.usd)} (${pct(l.usd / t.modelUsd)})`).join(", ")}`);
}
p();
p(`## Fleet per month (mix: ${Object.entries(MIX).map(([k, v]) => `${k} ${v * 100}%`).join(", ")})`);
p("| businesses | revenue | model today | margin today | model proven | margin proven | saving proven | model aggressive | services (unverified) |");
p("|---|---|---|---|---|---|---|---|---|");
for (const n of [100, 1000, 10000]) {
  const t = fleet(n, "today");
  const pv = fleet(n, "proven");
  const ag = fleet(n, "aggressive");
  p(`| ${n.toLocaleString()} | ${$(t.revenueUsd, 0)} | ${$(t.modelUsd, 0)} | ${pct(t.marginModel)} | ${$(pv.modelUsd, 0)} | ${pct(pv.marginModel)} | ${$(t.modelUsd - pv.modelUsd, 0)} (${pct(1 - pv.modelUsd / t.modelUsd)}) | ${$(ag.modelUsd, 0)} | ${$(t.servicesUsd, 0)} |`);
}
p();
p("## Break-even per AI reply (a plan's allowance used in full)");
p("| plan | AI replies included | revenue per reply | customer turn: Opus | Opus, cache* | Sonnet | Haiku |");
p("|---|---|---|---|---|---|---|");
for (const r of perReply()) p(`| ${r.plan} | ${r.aiReplies.toLocaleString()} | ${$(r.revenuePerReply, 4)} | ${$(r.opus, 4)} | ${$(r.opusCached, 4)} | ${$(r.sonnet, 4)} | ${$(r.haiku, 4)} |`);
p();
p("## Savings by route if proven (1,000 businesses, per month, no cache): the experiments' order");
p("| route | saving / month |");
p("|---|---|");
for (const r of savingsByRoute()) p(`| ${r.route} | ${$(r.usdPerMonth, 0)} |`);
p();
p("## Assumptions");
for (const pr of PROFILES) p(`- **${pr.id}** (${pr.plan}): ${pr.who}. Units/month: ${Object.entries(pr.units).filter(([, v]) => v).map(([k, v]) => `${k} ${Math.round(v)}`).join(", ")}.`);
const rv = (k: "starter" | "pro" | "business") => planRevenueUsd(k);
p(`- Revenue: Israel price shown with ${FX.ilVat * 100}% VAT, removed; ₪${FX.ilsPerUsd}/$; Italy before IVA, $${FX.usdPerEur}/€. Starter ${$(rv("starter").he)} he / ${$(rv("starter").it)} it; Pro ${$(rv("pro").he)} / ${$(rv("pro").it)}; Business ${$(rv("business").he)} / ${$(rv("business").it)}. Add-ons not counted (upside). Free and trial businesses not in the mix: a trial month costs at most a medium month.`);
p(`- Services (not read at the source here, "unverified"): AI picture ${$(SERVICE_USD.aiImage)}, speech ${$(SERVICE_USD.voicePerMinute)}/min, transcription ${$(SERVICE_USD.transcribePerMinute, 3)}/min, live phone voice ${$(SERVICE_USD.phonePerMinute)}/min. Compute (Railway) not included.`);
p("- Every unit size marked assumed must be replaced by the metering report's real averages (cost per task type) after the first month.");
const text = L.join("\n");
console.log(text);
const j = process.argv.find((a) => a.startsWith("--json="))?.slice(7);
if (j) fs.writeFileSync(j, JSON.stringify({ profiles: PROFILES.map((pr) => ({ today: businessMonth(pr, "today"), proven: businessMonth(pr, "proven"), aggressive: businessMonth(pr, "aggressive") })), fleet: [100, 1000, 10000].map((n) => ({ today: fleet(n, "today"), proven: fleet(n, "proven"), aggressive: fleet(n, "aggressive") })), savings: savingsByRoute() }, null, 2));
