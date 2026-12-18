# 7D.15 baseline (before the Prime Brains layer)

- Code: commit 8c83927 (7D.14 integrated: T1A, T1B, T2, T3, T4, T6). Local tag `7d15-baseline` is set on the
  commit that also holds this file and the refreshed studio freeze.
- Agents, instructions, tools, routing: `agent-requests.json` = sha256 of every request the product assembles for
  all agents × channels in he and it (captured with a fake model by server/economy7d14/requests.test.ts; identical
  to the 7D.14 T3 capture, which the test re-checks). Any change with the knowledge layer OFF must keep them identical.
- Studio: the five frozen briefs and the studio fingerprint (scripts/studio-lab/phase7d4ad/freeze.json) are kept.
- Sealed blind cases: `../sealed/blind-cases.ts` (copy of scripts/studio-lab/phase7d14/T4/blind/cases.ts; 12 cases
  per market). Hashes in `SHA256SUMS`. They may be used ONLY by the blind A/B run itself. They must not be read for
  writing, tuning or mapping rules, and no case-specific solution may be written. A test checks the hashes.
- Source package: `../source/prime-brains-v1/` exactly as received (zip sha256 in SHA256SUMS). Its own 133 tests pass
  (`node --test test.mjs`). trace.json is for us only and is never sent to a model.

## Studio regression before the knowledge layer (7D.15 integration of 7D.14)
- 14 dry runs of the five frozen businesses (docs/agents-audit/7d12/studio/dry5/run.sh, scripted model, fake picture
  service, no money): all 14 identical to 7D.12 in status, ready, cost, pictures, path and owner question (only the
  random request ids differ). Log: studio-dry/run.log.
- Refroze the studio fingerprint: 8a85bd9e268a (agent, tools, runtime groups changed by 7D.14 T1B/T3/T4 and the
  7D.15 no-credentials budget fix; designer prompt/tools, visual, knowledge, critic unchanged). check-freeze matches.

## 7D.17 N2 update of `agent-requests.json` (product wording fix, on purpose)
- Only the `list_service_cases` tool description changed (it said "owner_notified false: the notice failed, so nobody
  has it yet", which the system cannot know; 7D.16 pilot FINDINGS §1). 78 of 122 keys changed: every web/routine
  request of the 20 roles that have the tool, he and it. Substituting the old description back restores all 122 hashes
  (docs/agents-audit/7d17/N2/only-description-proof.json). Front desk (whatsapp/widget) and every other key: unchanged.
  docs/agents-audit/7d14/T3/requests-before.json updated identically. Details: docs/agents-audit/7d17/N2/RESULTS.md.
