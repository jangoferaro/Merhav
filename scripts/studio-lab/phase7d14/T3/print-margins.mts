/**
 * 7D.14 T3: prints the margin scenarios (docs/agents-audit/7d14/T3/MARGINS.md). No paid call; every number calculated
 * from measured request sizes, list prices and stated assumptions (server/economy7d14/margins.ts).
 * Run: npx tsx scripts/studio-lab/phase7d14/T3/print-margins.mts > docs/agents-audit/7d14/T3/MARGINS.md
 */
import * as M from "../../../../server/economy7d14/margins";
import { PROFILES } from "../../phase7d13/E/forecast";

const plans = ["starter", "pro", "business"] as const;
const markets = ["he", "it"] as const;
const margins = [0.6, 0.7, 0.75, 0.8];
const usd = (x: number) => `$${x.toFixed(2)}`;
const loc = (x: number, c: string) => `${c}${x.toFixed(0)}`;
const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const out: string[] = [];
const p = (s = "") => out.push(s);

p("# 7D.14 T3: gross-margin scenarios per plan and market");
p();
p(
  "Printed by `npx tsx scripts/studio-lab/phase7d14/T3/print-margins.mts`. **Nothing here is measured spend.** Request sizes are measured (characters of the real assembled request, fake model); token conversion, traffic, reply length, services, fees and FX are assumptions; every cost is calculated. Prices and allowances are unchanged (no approval)."
);
p();
p(
  `FX (assumed, as 7D.13 E): ₪${M.FX.ilsPerUsd} per $, $${M.FX.usdPerEur} per €; Israeli prices include ${M.FX.ilVat * 100}% VAT, removed; Italian prices are before IVA. Gross margin = 1 − (model + services + WhatsApp fees + card fees + compute) / revenue before VAT. Other costs (assumed, unverified): WhatsApp $${M.OTHER.whatsappPerMessage} per message each way, card fees ${M.OTHER.paymentFeeShare * 100}% of revenue, compute $${M.OTHER.computePerBusiness} per business.`
);
p();
p("## 1. What a business may cost at each margin (calculated from plan prices; per month, before VAT)");
p();
p("| plan | market | price shown | revenue before VAT | cost at 60% | 70% | 75% | 80% |");
p("|---|---|---|---|---|---|---|---|");
for (const plan of plans)
  for (const m of markets) {
    const r = M.revenue(plan, m);
    const cells = margins.map((x) => {
      const a = M.allowedCost(plan, m, x);
      return `${loc(a.local, a.currency)} (${usd(a.usd)})`;
    });
    p(`| ${plan} | ${m} | ${r.shown} | ${loc(r.local, r.currency)} (${usd(r.usd)}) | ${cells.join(" | ")} |`);
  }
p();
p("## 2. The unit that matters: one customer turn (calculated)");
p();
p(
  `Measured request (fresh demo business, he): ${M.MEASURED_CHARS.customer.what}: tools ${M.MEASURED_CHARS.customer.tools} + system ${M.MEASURED_CHARS.customer.system} characters → ${M.prefixTokens("customer") - M.REAL_BUSINESS_EXTRA} tokens (assumed ${M.CHARS_PER_TOKEN.tools} / ${M.CHARS_PER_TOKEN.system} characters per token) + ${M.REAL_BUSINESS_EXTRA} assumed for a real business = ${M.prefixTokens("customer")} tokens. Turn shape (assumed): ${M.SHAPES.customer.calls} calls, history ${M.SHAPES.customer.history} tokens, ${M.SHAPES.customer.out} output tokens incl. thinking (7D.13 E's figure). Conversation warm (next message within 5 minutes): ${pct(M.WARM_CONV.customer)} (assumed).`
);
p();
p("| model | cache | customer turn | output share | vs 7D.13 E's $0.0900 |");
p("|---|---|---|---|---|");
const outPrice = { opus: 20, sonnet: 10, haiku: 0.5 } as const;
for (const m of ["opus", "sonnet", "haiku"] as const)
  for (const [mode, warm] of [
    ["auto", 0],
    ["split5m", M.warmChance(120, 5)],
    ["split1h", M.warmChance(120, 60)],
  ] as const) {
    const u = M.turnUsd(M.SHAPES.customer, m, mode, M.WARM_CONV.customer, warm);
    const o = (M.SHAPES.customer.out * outPrice[m]) / 1e6;
    p(`| ${m} | ${mode}${mode === "auto" ? "" : ` (busy business, prefix warm ${pct(warm)})`} | $${u.toFixed(4)} | ${pct(o / u)} | ${pct(u / 0.09)} |`);
  }
p();
p(
  "Reading: on Opus the output (reply + thinking at effort medium) is most of a customer turn; caching only touches the rest. With the loop's own cache, the input side is already well below 7D.13 E's uncached 15K-token assumption (to be confirmed by the metering report: cache reads are never measured locally)."
);
p();
p("## 3. Margin per plan, market and configuration (calculated)");
p();
const real = (plan: (typeof plans)[number]) => PROFILES.find((x) => x.plan === plan)!;
for (const [label, prof] of [
  ["Realistic (7D.13 E profiles: small on Starter, medium on Pro, busy on Business)", real],
  ["Heavy (every allowance of the plan used)", M.heavyProfile],
] as const) {
  p(`### ${label}`);
  p();
  p("| plan | market | config | model | services | fees + compute | total | margin | ≥ 70% |");
  p("|---|---|---|---|---|---|---|---|---|");
  for (const plan of plans)
    for (const m of markets)
      for (const c of M.CONFIGS) {
        const s = M.scenario(prof(plan), c, m);
        p(`| ${plan} | ${m} | ${c.id}${c.proofNeeded ? " (proof needed)" : ""} | ${usd(s.modelUsd)} | ${usd(s.servicesUsd)} | ${usd(s.otherUsd)} | ${usd(s.totalUsd)} | ${pct(s.margin)} | ${s.margin >= 0.7 ? "calculated yes" : "no"} |`);
      }
  p();
}
p("Configurations:");
for (const c of M.CONFIGS) p(`- **${c.id}**: ${c.what}`);
p();
p("### Where a realistic month goes today (model, calculated)");
p();
p("| profile | model total | largest lines |");
p("|---|---|---|");
for (const plan of plans) {
  const m = M.month(real(plan), M.CONFIGS[0]);
  const top = [...m.lines].sort((a, b) => b.usd - a.usd).slice(0, 5);
  p(`| ${real(plan).id} (${plan}) | ${usd(m.model)} | ${top.map((l) => `${l.id} ${usd(l.usd)} (${l.units} × ${usd(l.unitUsd)})`).join("; ")} |`);
}
p();
p("### Path to 70% in the realistic scenario (calculated): the model money left once services and fees are paid");
p();
p("| plan | market | model budget at 70% | today | split | sonnet (proof) | haiku (proof) | customer turn needed if the rest stays as 'haiku' |");
p("|---|---|---|---|---|---|---|---|");
for (const plan of plans)
  for (const m of markets) {
    const prof = real(plan);
    const base = M.scenario(prof, M.CONFIGS[0], m);
    const budget = M.allowedCost(plan, m, 0.7).usd - base.servicesUsd - base.otherUsd;
    const by = (id: string) => M.scenario(prof, M.CONFIGS.find((c) => c.id === id)!, m).modelUsd;
    const h = M.month(prof, M.CONFIGS.find((c) => c.id === "haiku")!);
    const rest = h.model - h.lines.find((l) => l.id === "customer_turn")!.usd;
    const turns = prof.units.customer_turn ?? 0;
    const need = (budget - rest) / turns;
    p(`| ${plan} | ${m} | ${usd(budget)} | ${usd(by("now"))} | ${usd(by("split"))} | ${usd(by("sonnet"))} | ${usd(by("haiku"))} | ${need > 0 ? `$${need.toFixed(4)}` : "not reachable: the rest alone is over budget"} |`);
  }
p();
p(
  "Reading: no configuration that needs no proof reaches 70% on any plan. Even with customer turns on Haiku the other work (owner requests on Opus, routines, ads, the morning brief) and the assumed WhatsApp and card fees keep Starter and Business below 70%. Reaching it needs, together: a cheaper model proven for customer turns (E1), the routines and the other candidate routes proven (E2-E4), fewer output tokens per turn (effort / reply length, proof needed), and the fee assumptions checked at the source."
);
p();
p("## 4. Loss protection: monthly model cap per plan (calculated, for the owner to decide; nothing is set)");
p();
p(
  "The budget engine already enforces a `business_month` cap when one is set (7D.4). 7D.14 T3 made a customer turn refused by that cap hand the conversation to the team with the holding reply (as when the plan's AI replies run out), instead of 'temporary issue'. The cap below keeps a heavy business from costing more than revenue × (1 − floor), after its services and fees (heavy profile, today's configuration)."
);
p();
p("| plan | market | cap for floor 0% (never a loss) | floor 30% | floor 50% | heavy model cost, today |");
p("|---|---|---|---|---|---|");
for (const plan of plans)
  for (const m of markets) {
    const s = M.scenario(M.heavyProfile(plan), M.CONFIGS[0], m);
    const nonModel = s.servicesUsd + s.otherUsd;
    p(`| ${plan} | ${m} | ${usd(M.capFor(plan, m, 0, nonModel))} | ${usd(M.capFor(plan, m, 0.3, nonModel))} | ${usd(M.capFor(plan, m, 0.5, nonModel))} | ${usd(s.modelUsd)} |`);
  }
p();
console.log(out.join("\n"));
