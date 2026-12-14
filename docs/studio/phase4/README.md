# Studio phase 4: vector films, frame checks, the optional vision critic

Local run only, on made-up briefs. Nothing was pushed or deployed. No key was read, and no request was sent.

## Where the code is (server/modules/studio)
- `motionKit.ts`:
  - The vector kit, ported from the Studio-04 package.
  - The three reference scenes match the package exactly. A test compares hashes.
  - It adds the studio's own `notebook` scene.
- `vectorFilm.ts`:
  - Renders a scene frame by frame in the existing browser and queue (`render.ts`).
  - Adds sound through `sfx.ts`, on the same frame numbers, ending on the business's signature.
  - Holds the asset list for the agents.
  - Stays off unless `STUDIO_VECTOR=on`.
- `frameCheck.ts`: the checks for each format.
  - Frame-numbered films: margins, words compared with the brief, Hebrew font, button, cover, and when the offer can be read.
  - Motion sheet for any MP4.
  - Single post.
  - Carousel order.
- `visionCritic.ts`: the OpenAI review.
  - Every gate is closed by default.
  - The sender is injected, and tests use a fake.
  - It gives advice only.
- `render.ts`: adds `renderFrameFilm`, `renderFrameStills` and `measureText`, all in the same queue.
- `sfx.ts`: adds a `press` sound.

## Runs
- `produce.mts`: the full run.
- `fixpack.mts`: before and after for the real faults, plus the mocked critic.
- `stills.mts`: quick contact sheets.
- `reports/`: the JSON results of the final run (out-03).

The scripts take an output folder. Set `STUDIO04_REEL` to the package's example reel to compare against it.
