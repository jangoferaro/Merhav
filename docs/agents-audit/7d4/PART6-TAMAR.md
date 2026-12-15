# 7D.4 part 6: Tamar, from an owner's photo to an ad

Local work and free tests only. No money spent, nothing pushed, no production change, no AI video.

## What Tamar now does on her own (in the product, through her tools)

| Step | Tool | Kept in the record |
|---|---|---|
| 1. Understand the task | `start_ad_job` | what is sold, to whom, the goal, what stops the viewer, what makes them want it, what is unique. Unknowns stay "unknown" (never invented). Gets back this owner's earlier decisions and the business's learnings. |
| 2. Read the photo | `use_photo` (she sees it), `assess_photo` | her reading in 8 fields (composition/angle, light, colour/texture, product, distractions, commercial potential, improvements, brand fit) next to the free measurement |
| 3. Ideas | `propose_directions`, `choose_direction` | three directions that differ in substance (checked in code), one chosen with its reason; nothing rendered |
| 4. Production method | `choose_method` | her choice among 9 methods (or a combination), for this photo and idea. A paid method is refused without an artistic reason and why the free ones are not enough. Must come after the photo reading and the direction. |
| 5. Art direction + production | `compose_layers`, `process_image`, `cut_out` (local SAM), `plan_ai_image`, `plan_ai_edit` (new), `make_ai_image`, `edit_ai_image` | every round's picture, the protected-product check, the technical check |
| 6. Critique | `critique_design` | blind look, 10 dimensions, and now the ad questions: idea, reaction, desirable, professional, brand fit, too close to earlier work (with a measured similarity to the business's earlier pieces), publishable as is, the one change. At most one fix per piece. |
| 7. Hand over | `finish_ad_job` | the piece, the method, and the cost by phase |

## The owner's decisions (step 7 of the brief)

`decide_piece` (in the owner's chat): approve / reject / fix, with the reason and what it is about:
- taste → this owner's preference
- brand → this brand's preference
- quality fault → a hypothesis "to verify across businesses before it is a rule" (one business never writes a general rule)
- unsure → a hypothesis with low confidence

The next job starts with these decisions and learnings (`start_ad_job` returns them).

## Gaps found and fixed (they blocked a real customer)

1. **The owner's photo was never saved.** It reached the agent's eyes but had no id, so Tamar could not work on it. It is now saved from WhatsApp and the web chat, and the turn gets its id.
2. **The owner could not attach a photo in the web chat.** That works now in the CEO's chat and in each agent's chat.
3. **A paid AI edit could not be approved for its real cost.** Only a new picture could be planned, so the edit route (route B in the pizza test) was out of Tamar's reach. Added `plan_ai_edit`.
4. **The owner had no way to approve a paid picture.** The request waited forever. Added `picture_spend` in the owner's chat (list / approve / decline); the designer does not have it.
5. Tamar's step limit per turn went from 16 to 20: the job is about 15 steps.

## Cost by phase (measured in code)

The job records when each phase starts. Real spend from the budget ledger is split into planning, creative, critique (the critic's own calls, always), fixes and images (by kind). Total per approved ad = the job's total; per owner-approved ad = the sum of all jobs / approved ones.

## Acceptance run (ready, not run)

`scripts/studio-lab/phase7d4ad/accept.mts <in> <out>`:
- Refuses unless the system matches `freeze.json` (frozen now, sha256 `842b9cc2…`). Any change means a new freeze.
- Input: 3 folders, each with exactly `business.json`, `brief.txt` and one photo. You supply them after the freeze; nothing was prepared for them.
- Path: the owner's words and photo go to Tamar's chat through the product's own agent turn. No direction, colour, copy, method or file is given or fixed by hand. Nothing is retried by the harness.
- Money: model calls under a crash-safe ledger with a hard cap per business. Pictures use the product's own monthly allowance per business: inside it she needs no approval; beyond it her request waits and is reported.
- Kept: the turn, every tool call, the job record, directions, critiques, versions, every picture and AI picture, cost by phase, time.
- Proven with `--dry --scripted`: a fake model walked all 9 tools inside the real turn, for 3 businesses, at no cost. Its placeholder render is not Tamar's work and is not shown as such.

### Estimate and proposed cap

- Model (claude-opus-5-5, as frozen): E1 measured $0.57–0.65 per piece on Opus; the job adds about 4 steps → **about $0.70–1.00 per business**.
- Pictures: 0–2 at medium quality, $0.04–0.06 each (pizza measurement).
- **Proposed hard cap: $3.30 total** = 3 × ($1.00 model + $0.10 pictures). Expected spend: about $2.2–3.0.
- The image model is not chosen here. The run uses the product's default unless an image model is set for the run (gpt-image-2.6-sunburst worked in the pizza test).

## What still depends on me

- Pushing the code to staging and deploying the lab (each with your approval).
- Running the acceptance run (with your approval of the cap).
- Nothing inside the run: no choice, file or copy is mine.

## What is not yet connected to the end user

- No screen shows the ad job, its decisions or its cost by phase to the owner. It is in the chat and in the records.
- The picture allowance has no setting on a screen. The owner approves each paid picture in the chat.
- None of this is in production: it is local, on the development branch.

## What is still missing

- A tested real run (the acceptance run).
- Alon takes part only if Tamar asks him (`ask_teammate`). There is no fixed joint step.
- Similarity to earlier work is a measure of layout and colour only, not of the idea.
