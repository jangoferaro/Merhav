# 7D.5 part 5: SAM 2.1 tiny, a real local cut-out of the חרסית pot

Run: `SAM_MODEL_DIR=<dir> npx tsx scripts/studio-lab/phase7d5/sam-pot.mts <the 7D.4 חרסית photo>`.
Local only: no network, no money. The pinned files were checked by size and sha256 before the run.

| | cold (model loaded) | warm (the photo's embedding reused) |
|---|---|---|
| total time | 5.18 s | 2.86 s |
| model load | 0.48 s | 0 |
| image encoder | 2.05 s | 0 (cached) |
| mask decoder | 0.05 s | 0.05 s |
| CPU time | 5.4 s | 1.0 s |
| peak memory (RSS) | 1,026 MB | 1,256 MB |
| result | ok · edges "acceptable" · score 0.985 · 28.6% of the frame | same |

- Photo: 3320×5652 (18.8 MP). Box and points in % of the picture: keep the body and the neck; remove the potter's hand and the wheel.
- Files: `pot-photo.jpg` (the input), `pot-cutout.png` (the cut-out on a checkerboard), `pot-mask.png`, `result.json` (all numbers, the machine).
- What I see in the cut-out: the pot is whole from lip to foot. The hand and the wheel are out. The edge is clean on the left and on the neck.
  **One fault:** a few small specks of the red cloth stay at the lower right, by the body. A remove point there, or `grow: -2`, would clear them.
- The warm run's time, past the decoder, goes to the full-size mask work (18.8 MP): upscaling, hole filling and the edge grade.
- Memory: about 1.0-1.3 GB. The lab service needs at least 2 GB. The product refuses a cut-out when free memory is below ~0.9 GB.
- Machine: see `result.json`. This is the dev container, not Railway.

Future lab configuration (prepared, not built or deployed; Railway not changed):
`scripts/studio-lab/lab/Dockerfile.lab` installs onnxruntime-node 1.31.1 and fetches the four pinned files with
`scripts/studio-lab/lab/fetch-sam.mjs`, which refuses any file that is not the pinned one. The production `Dockerfile` is unchanged.
A test checks that the fetch script and the product pin the same files.
