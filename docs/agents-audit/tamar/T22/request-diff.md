# T22: what changes in the model requests

Switch **off** (`TAMAR_GUIDANCE` unset): no request changes in the captured scenarios (measured, `evidence/capture-cmp.txt`):
- T14 hand-off captures, 8 scenarios × he/it: 0 / 160 requests differ, outcomes identical; the new scenario 9 under the
  same conditions: 0 / 24;
- T11 full-request captures (seed 7): he 0 / 169, it 0 / 169; tool definitions of designer, CEO, CMO and creative identical;
- `server/economy7d14/requests.test.ts` (the request baselines, he and it): passes.

Two changes are product behaviour (no switch), as T5's readability gate is. They reach a model only when a piece really
has the fault, so no captured scenario shows them:
1. The gate's findings in the designer's render result (`compose_layers`, `revise_layers`, `render_still`):
   - `[block] safe_zone: "<text>" is the price|the terms|the brand|the call to action|a number, price or percentage, under the app's interface (the top 250px|the bottom 340px of a 1080x1920 story, covered by the platform's buttons and captions): it cannot be read there; move it into the safe area`
     (was `[warn] safe_zone: "<run>" where the app's interface covers it`, which still stands for other text);
   - `[block] price_split: "<price>" is split over two lines on screen (reads "<line> / <line>"): a price and its currency stay on one line`;
   - in "Fixed in code before measuring": `<layer>: moved <n>px up|down out of the story's interface (safe area 250-1580px)` and, for raw HTML, `kept on one line "<price>"`.
2. The owner's closing message (`jobStatusMessage`) names the text (see RESULTS.md section 4). It is the owner's text; it reaches
   a model only where it already did (the budget closer's final answer).

Switch **on** (`TAMAR_GUIDANCE=apply`), measured on the T14 hand-off captures (`evidence/capture-cmp.txt`, `evidence/diffkind.cjs`):

| Who | What changes |
|---|---|
| CEO and CMO (the agents above the designer), every request | tool list + `view_piece` (after `delegate_task`) |
| CMO, the request after the designer's answer | the `delegate_task` result gains the block below and one picture (image block) |
| CEO, the request after the CMO's answer | the same block, passed up, and the same picture |
| Designer | an `offer` block finding when the design shows a quantity offer the business details do not have (only then) |
| Designer, job card | `offer:` facts also hold a quantity offer from the business details ("1+1", "prendi 2 paghi 1"...) |

The block (he, captured; Italian identical apart from her text):

```
[Delivered piece, recorded by the server from the records (not the specialist's words; do not change the state when you report it)]
- piece pr_<id> (portrait), the selected version of job aj_<id> (round 2 of 2); state: draft (not ready: the owner sees it as a draft, not offered for approval to publish); picture <media id>, shown with this answer.
To look at it again: view_piece. Viewing changes nothing: approving, sending and publishing stay the owner's decision.
```
followed by the picture as an image block (`⟦see:media:<id>⟧`, resolved by the agent loop; at most two pictures).

The states it can say: `draft (...)`, `ready for the owner's approval (not approved yet)`, `approved by the owner for publishing`,
`rejected by the owner`, `the owner asked for a change`.

The new tool:

```
view_piece: Look at a piece the designer delivered (the picture, its state: draft, ready for the owner's approval or
approved, and the owner's latest decision). Without piece_id: the latest delivered piece (the version its job
selected). This business's pieces only. It only shows: approving, sending and publishing stay the owner's decision. Free.
input: { piece_id?: string }
```

The designer's offer finding (apply):

```
[block] offer: the offer "take 2, pay 1" is not among the business's offers (business details): until the owner adds it there, the piece stays a draft
```
