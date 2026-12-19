# T1 / Item 10: Tamar's interactions with peers (observed only; no peer was changed)

Sources: code (server/modules/agents.ts, design/concepts.ts, studio/productionTools.ts, shared/team/he.ts) and the scripted capture (requests/chat-ceo-delegated.json and its tools-*.json files).

## How work reaches Tamar

| From | Path | What Tamar gets (measured in the capture) |
|---|---|---|
| Owner, direct chat | runAgentTurn on the designer | The owner's text and the attached photo (16,776 B) in the first request. |
| CEO → CMO → Tamar | delegate_task twice | Text task only. The photo id sits in the text, and **no image** reaches her until she calls `use_photo`. The CMO gets only text (10 tools). |
| Pipeline (scripts only) | runPipeline | Structured brief, photo at 768 px. |

## Peers Tamar can consult

- **`ask_teammate` rules** (agents.ts lines 308-340):
  - Only kinds in PEER_KINDS = designer, creative, copywriter, brand, social.
  - Only siblings: same manager **and** same department.
  - Each colleague once per turn, PEER_MAX = 2 asks per turn.
  - Every ask counts in MAX_DELEGATIONS = 6.
  - The colleague answers with no delegate_task or ask_teammate of their own.
- **Alon (creative, "קריאייטיב וסטודיו") via ask_teammate.**
  - Measured: a full agent turn with 4,945-char system and 7,065-char tools (9 tools, including create_social_content).
  - He gets **text only (0 images)**, even when Tamar has the photo.
- **Concept team (Alon + Adi) via `ask_concept_team`.**
  - One structured call (concepts.ts), not two agent turns. Alon's and Adi's methods and instructions are capped at 1,500 chars.
  - Gets library refs as text, the photo at 768 px, learnings, VL and delivery. With guidance on, it also gets K1, K2 and the nine questions, which Tamar does not get in chat.
  - Returns concepts to Tamar **without the reference field**, so she cannot see which reference a concept drew on.
  - The "full" mode (two real agent turns) is used only when the owner asks for their work by name.
- **Critic (blind and judge).** Code-run after compose/revise (autoCritique). It sees the render and the photo. Tamar sees its verdict in the job card and the full text one round later (see REQUESTS.md).

## Blockers and frictions (code + capture)

1. **The CMO routes ready posts to Alon, not Tamar.**
   - The CMO instructions (he.ts line 79) say ready posts, stories and videos "must be created in the content studio: **רק קריאייטיב וסטודיו יוצר אותם**".
   - The social role (line 99) says the same.
   - So in a normal CEO → CMO flow, design work goes to Alon. Tamar is reached only if the CMO deviates (the scripted CMO was made to delegate to her).
2. **Role overlap.** Alon's description covers posts, stories and carousels, the same as Tamar's.
3. **CEO tools point to a tool the CEO lacks.**
   - studio/productionTools.ts tells the CEO: "Now pass the change to the designer (ask_teammate)" (decide_piece, line 137) and "Tell the designer she may make it (ask_teammate)" (picture_spend, line 155).
   - The CEO's 49 tools (measured) include delegate_task, decide_piece and picture_spend, but **not ask_teammate**. PEER_KINDS has no ceo, and the CEO has no parent.
   - The owner's fix decision or picture approval therefore depends on the CEO improvising with delegate_task (via the CMO).
4. **Owner-facing tools bypass Tamar.** make_instagram_carousel, make_video_ad, make_chat_video, make_word_video and create_social_content produce visuals without her.
5. **Paid-picture approval lives only in the CEO chat** (picture_spend). In a direct owner↔Tamar chat she cannot get a paid picture approved.
6. **Existing teams.** DESIGNER_RELEASE (upgrades/releases.ts) makes the studio permission wait for the owner's yes, so an upgraded team's Tamar may be unable to render until then.
7. **Peer reach depends on the org chart.** If Tamar and Alon do not share the same manager and department, ask_teammate to him is refused.

## Not done (by rule)

No change to Alon, Adi, the CMO or the CEO definitions. Their separate training is not started. Items 1-3 above are for the owner to decide (routing), not fixes inside Tamar's scope.
