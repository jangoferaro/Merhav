# 7D.5 part 4: where the money of the 7D.4 acceptance run went

Source: `docs/agents-audit/7d4/accept/run/{01,02,03}/ledger.jsonl` (one line per real model call, billed usage).
The ledger did not record cache tokens; the cache share below is derived: billed $ minus (input × $4 + output × $20) per million.
Measured from the ledger; nothing here is estimated unless it says so.

| business | calls | agent steps | critic calls | total | output | cache (read + write) | first step (cache write) | final step | largest output |
|---|---|---|---|---|---|---|---|---|---|
| 01 | 14 | 12 | 2 | $0.5912 | $0.2794 | $0.2829 | $0.0940 | $0.0315 | 2,000 tok |
| 02 | 8 | 8 | 0 | $0.6729 | $0.3899 | $0.2828 | $0.0946 | $0.1205 | 5,406 tok |
| 03 | 16 | 14 | 2 | $0.5990 | $0.2964 | $0.2734 | $0.0929 | $0.0294 | 1,998 tok |

What this answers:
- **Fixed reservation.** Every agent step reserved 12,000 output tokens ($0.24) in the runner, 32,000 ($0.64) in the product.
  The largest real output was 5,406 tokens; most steps wrote 250-2,000. Fixed now: the allowance is the task's cap
  (planning 6,000 · choosing 5,000 · creative 12,000 · fix 6,000 · critique 6,000 · final 3,000 · chat 16,000), lowered to what
  the remaining budget pays, with the worst case of the critique and the final answer kept aside (`server/modules/economy/outputBudget.ts`).
  The worst case of each call is still reserved before it runs.
- **Context sent again and again / images sent repeatedly.** Uncached input was 2-4 tokens a step: the whole conversation,
  pictures included, was read from the prompt cache. Re-sending costs cache reads ($0.20 a million), not full input.
  Dropping old pictures from the conversation would change the cached prefix and force a new cache write ($5 a million) of
  everything after it: more expensive than keeping them. Not changed.
- **Cache tokens.** About 47% of the money ($0.27-0.28 a business). The first step of each turn writes the system prompt and
  tools to the cache ($0.093-0.095). The ledger now records cacheRead and cacheWrite per call, and the allowance each call had.
- **Final answer.** $0.03 in 01 and 03. In 02 the last step was $0.12 (3,822 output tokens) and the turn stopped there.
- **Error retries.** No failed or refused call in any ledger (no `:failed` / `:refused` lines).
- **Cost data on error.** The 02 transcript was lost because the turn threw. Now the error carries the messages so far
  (`server/llm.ts`), and the runner saves them in turn.json with the cost.
