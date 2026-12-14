# Phase 6c: technology research (raw notes)

Checked: **2026-12-14**. Researcher: Claude Code subagent. Nothing was installed and no paid API was called. Two npm tarballs (`gsap`, `ffmpeg-static`) were downloaded with `npm pack` into a scratch folder so their license and README files could be read. Nothing was installed.

## How to read this file (source quality)

The research network had restrictions that affect how much each claim can be trusted:

- **Fetched directly and read** (strongest): `raw.githubusercontent.com` (LICENSE and README files), the npm registry (`npm view`), and `elevenlabs.io/pricing/api`.
- **Blocked in this session**: `platform.openai.com`, `developers.openai.com`, `openai.com`, `huggingface.co`, `www.remotion.dev` (the Remotion docs source was read from GitHub instead), `gsap.com`, and `chromium.googlesource.com`. For these hosts the facts come from **web-search index snippets of the official URL** and are tagged **[search-snippet]**. Before anyone relies on an exact number, re-check it in a browser. Anything not confirmed by any official source is tagged **UNVERIFIED**.
- **Measured locally** (in this container: 4 vCPU, 15 GB RAM, no GPU, Google Chrome for Testing 158.0.8127.88 headless): tagged **[measured]**.

---

## 1. OpenAI image generation (`/v1/images/generations`)

**What it does for us:** text-to-still generation for backgrounds, products and props.
**Runs where:** external REST API, so it works fine from a CPU container.

**Models that exist today (2026-12-14)** [search-snippet]:
- `gpt-image-2` (snapshot `gpt-image-2-2026-04-21`). Pricing lists it under "earlier" models. Sources: https://developers.openai.com/api/docs/guides/image-generation, https://developers.openai.com/api/reference/python/resources/images/methods/edit
- `gpt-image-2.5-flare` and `gpt-image-2.5-sunburst`, released 2026-09-08 (snapshots such as `gpt-image-2.5-sunburst-2026-09-08`). Flare is the small, fast model with quality comparable to gpt-image-2. Sunburst is the base model, with higher quality and quality levels `low|medium|high|xhigh|max|auto`. Sources: https://developers.openai.com/api/docs/models/gpt-image-2.5-flare, https://developers.openai.com/api/docs/models/gpt-image-2.5-sunburst, https://community.openai.com/t/introducing-gpt-images-2-5-in-the-api-and-chatgpt/1395897
- `gpt-image-2.6-flare` and `gpt-image-2.6-sunburst`, released November 2026. They support generation, editing and transparent backgrounds, plus **SVG output** (billed as image-model tokens for a reference image plus authoring-model tokens) and animated GIF (**UNVERIFIED**). Sources: https://developers.openai.com/api/docs/models/gpt-image-2.6-flare, https://developers.openai.com/api/docs/models/gpt-image-2.6-sunburst, https://openai.com/index/introducing-images-2-6/
- **SHUT DOWN** [search-snippet]:
  - `gpt-image-1` on **2026-10-23**: https://developers.openai.com/api/docs/models/gpt-image-1
  - `gpt-image-1-mini` on **2026-12-01**: https://developers.openai.com/api/docs/models/gpt-image-1-mini
  - `gpt-image-1.5` on **2026-12-01**: https://developers.openai.com/api/docs/models/gpt-image-1.5
  - `chatgpt-image-latest` on 2026-12-01: https://developers.openai.com/api/docs/deprecations
  - dall-e-2/3 shutdown on 2026-05-12 (UNVERIFIED; the only source is a forum post): https://community.openai.com/t/openai-is-making-a-huge-mistake-by-deprecating-dall-e-3/1367228
  - **Impact on our code:** `server/modules/studio/imagegen.ts` (lines 30-31) routes transparent cut-outs to `/^gpt-image-1/`. That model family no longer exists, so any env that sets it will fail.

**Prices** [search-snippet, https://developers.openai.com/api/docs/pricing]:

| Model | Text in | Image in | Cached image in | Image out (per 1M tokens) |
|---|---|---|---|---|
| gpt-image-2.6-sunburst / -flare (Standard) | $5.00 | $8.00 | $2.00 | $30.00 |
| gpt-image-2.6-* (Batch) | n/a | $4.00 | $1.00 | $15.00 |
| gpt-image-2.5-sunburst / -flare | $5 input ("$5 input / $30 output") | n/a | n/a | $30.00 |
| gpt-image-2 | $5.00 | $8.00 | $2.00 | $30.00 |

- One snippet listed gpt-image-2 at "$4 in / $15 out / $1 cached". That matches the **Batch** tab, so the Standard and Batch figures conflict across snippets: **verify on the page**.
- Per-image output-only table for **gpt-image-2** from the official guide [search-snippet, https://developers.openai.com/api/docs/guides/image-generation]:

| Size | low | medium | high |
|---|---|---|---|
| 1024x1024 | $0.006 | $0.053 | $0.211 |
| 1024x1536 / 1536x1024 | $0.005 | $0.041 | $0.165 |

- The table excludes text and image input tokens.
- **No official per-image table for 2.5/2.6 was found.** The guide only has a calculator, and one calculator example shows $0.02472 per image. 2.6 can use different token counts for the same quality name. A community report says 2.6 low/medium bills significantly more output tokens than 2.5 (anecdotal): https://community.openai.com/t/images-upgraded-introducing-chatgpt-images-2-6/1412901. Per-image price for 2.6 at 1024x1536 is **UNVERIFIED**.

**Transparent background:**
- gpt-image-2: transparent backgrounds are "now available in preview" [search-snippet, community announcement https://community.openai.com/t/transparent-backgrounds-are-now-available-in-preview-for-gpt-image-2-in-the-api/1391541]. Use `background:"transparent"` with png (default) or webp; jpeg is not supported.
- gpt-image-2.6 Sunburst/Flare: supported [search-snippet, model pages above].
- So our code comment "gpt-image-2 refuses it" is outdated. That gpt-image-2 transparency is now GA is **UNVERIFIED**.

**Sizes:** gpt-image-2 and several 2.5 snapshots accept arbitrary `WIDTHxHEIGHT` (e.g. `1536x864`) besides 1024x1024/1536x1024/1024x1536/auto [search-snippet, https://developers.openai.com/api/reference/python/resources/images/methods/edit]. A community guide says both edges must be divisible by 16 with at least 655,360 px (**UNVERIFIED**). The maximum size is **UNVERIFIED** (no official number found; the "3840" figure was not confirmed). We could probably request ~1088x1920-ish natively for 9:16, but that is UNVERIFIED.

**input_fidelity:** for gpt-image-2, omit it. The API does not allow changing it because every image input is processed at high fidelity automatically [search-snippet, edit reference above]. This parameter was introduced for gpt-image-1 ("high fidelity editing", https://community.openai.com/t/image-generation-high-fidelity-editing/1317649).

**Limits:** rate limits are per org tier (UNVERIFIED, not checked).

**Alternatives:** Google Imagen/Gemini image, Black Forest Labs FLUX API, Ideogram, Recraft (none researched here, UNVERIFIED).

**Local test:** cannot test offline. Use a single `quality:"low"` call on 1024x1024 (≈$0.006 on gpt-image-2) once keys are allowed.

## 2. OpenAI image editing (`/v1/images/edits`)

- **What:** edits or recomposes using reference images, with optional mask (inpainting). Useful for product-consistent variants and for extending a still to 9:16.
- **Multiple references:** up to **16 images** [search-snippet, https://developers.openai.com/api/reference/python/resources/images/methods/edit].
- **Mask:** a PNG under 4 MB with the same dimensions as the image. With multiple images, the mask applies to the first image [same source]. Community reports gpt-image-2 masks are treated as guidance rather than a hard boundary (https://community.openai.com/t/gpt-image-2-masking-issue/1379510, community, UNVERIFIED).
- **Price:** same token rates as generation, plus **image input tokens** ($8/1M on gpt-image-2 and 2.6; $2/1M cached). A per-reference-image token count is not officially documented for gpt-image-2. A community member measured it at https://community.openai.com/t/openai-must-document-the-input-image-pricing-of-gpt-image-2-so-i-did/1382940 (UNVERIFIED).
- **Runs:** external API.

## 3. OpenAI multimodal vision (gpt-5.4-mini)

- **What:** critique and QA of rendered frames and stills, and layout checks.
- **gpt-5.4-mini price** [search-snippet, https://developers.openai.com/api/docs/models/gpt-5.4-mini]:
  - $0.75 per 1M input tokens, $0.075 cached input, $4.50 output (the snippet's table header said "Batch API price", which is ambiguous, so verify).
  - Context window 400,000; max output 128,000. Text and image in, text out.
  - Regional processing endpoints carry a +10% uplift.
- **Image tokens:** patch-based with multiplier **1.2** for gpt-5.4-mini. Detail levels are `low|high|original|auto`. Image tokens are billed as normal input tokens [search-snippet, https://developers.openai.com/api/docs/guides/images-vision].
- **Siblings:** gpt-5.4 at $2.50/$15; gpt-5.4-nano at $0.20/$1.25 [search-snippet, https://developers.openai.com/api/docs/models/gpt-5.4-nano].
- **Runs:** external API.

## 4. OpenAI speech generation (TTS)

- **Models** [search-snippet, https://developers.openai.com/api/docs/guides/text-to-speech]:
  - `gpt-4o-mini-tts`: steerable with `instructions`, 13 voices including marin and cedar. $0.60 per 1M text input tokens, $12.00 per 1M audio output tokens (https://developers.openai.com/api/docs/models/gpt-4o-mini-tts). There is no official per-minute figure; community estimates are about $0.015/min (UNVERIFIED).
  - `tts-1`: $15.00 per 1M characters. `tts-1-hd`: $30.00 per 1M characters. **Both are labeled "Deprecated"** on their model pages (https://developers.openai.com/api/docs/models/tts-1, https://developers.openai.com/api/docs/models/tts-1-hd). They support only 9 voices.
- **Hebrew:** **listed as supported** in the TTS guide language list (it follows Whisper's language support). The guide warns "voices are currently optimized for English" [search-snippet, guide URL above]. Hebrew quality must be tested by ear.
- **Alternatives:** ElevenLabs TTS ($0.08 per 1K chars for v4/v3/v2 Multilingual; $0.04 per 1K for Turbo/Flash; https://elevenlabs.io/pricing/api, fetched).

## 5. ElevenLabs sound effects and music

Fetched from https://elevenlabs.io/pricing/api on 2026-12-14:

- **Sound Effects:** **$0.12 per minute** of generated audio. Output is MP3 (44.1 kHz) or WAV (48 kHz). "Royalty-free".
- **Music API:** **$0.15 per minute**, plus **$1.50 per finetune**. 5-minute duration limit per track. **"Commercial use licensing on Starter+ plans."**
- **Plans (monthly):**

| Plan | Price |
|---|---|
| Free / PAYG | $0 |
| Starter | $6 (first month $1) |
| Creator | $22 (first month $11) |
| Pro | $99 |
| Scale | $299 |
| Business | $990 |
| Enterprise | custom |

- Dollar prices are the same on every plan, but credits deduct at each plan's own rate. PAYG credits expire after 12 months. Prices exclude tax.
- **Commercial terms** [search-snippet, https://elevenlabs.io/sound-effects/music]:
  - The free plan requires attribution to elevenlabs.io.
  - Paid plans need no attribution and allow commercial use.
  - You may not use the output to build competing products.
  - The full ToS was not read: **UNVERIFIED**.
- **Runs:** external API.

## 6. Segmentation and background removal on CPU in Node

**Runtime path:** `onnxruntime-node` (MIT, v1.31.1, supports linux/darwin/win32; npm registry) directly, or `@huggingface/transformers` (Transformers.js, Apache-2.0, https://raw.githubusercontent.com/huggingface/transformers.js/main/LICENSE). Transformers.js has `background-removal`, `image-segmentation` and `depth-estimation` pipelines and supports SAM, SAM 2 and SAM 3 (README, https://github.com/huggingface/transformers.js). All of these run on CPU; documented CPU/RAM needs: **UNVERIFIED** (none documented).

| Model | License (exact) | Commercial? | ONNX | Source |
|---|---|---|---|---|
| **BiRefNet** (code + weights by ZhengPeng7) | MIT | Yes | Official ONNX files for all weights in GitHub release v1. 1024x1024 default input. SwinT "lite" variant exists. | https://raw.githubusercontent.com/ZhengPeng7/BiRefNet/main/LICENSE, https://github.com/ZhengPeng7/BiRefNet |
| **RMBG-1.4** (BRIA) | `bria-rmbg-1.4`, a custom "License Agreement for Non-Commercial Use". Evaluation only; commercial use needs a BRIA agreement. | **NO** | yes (HF) | https://huggingface.co/briaai/RMBG-1.4 [search-snippet] |
| **RMBG-2.0** (BRIA, BiRefNet architecture) | `bria-rmbg-2.0` / CC BY-NC 4.0. Commercial use only via a paid BRIA self-hosted license or the BRIA API. | **NO** (without a BRIA contract) | yes (third-party) | https://huggingface.co/briaai/RMBG-2.0 [search-snippet]; BiRefNet README also says RMBG-2.0 weights are "for only non-commercial use" (fetched) |
| **U²-Net** | Apache-2.0 | Yes | yes (used by rembg) | https://raw.githubusercontent.com/xuebinqin/U-2-Net/master/LICENSE |
| **IS-Net (DIS)** | Apache-2.0 | Yes | yes (rembg `isnet-general-use`, UNVERIFIED) | https://raw.githubusercontent.com/xuebinqin/DIS/main/LICENSE.md |
| **MODNet** (portrait matting) | Apache-2.0 | Yes | ONNX export in repo (UNVERIFIED) | https://raw.githubusercontent.com/ZHKKKe/MODNet/master/LICENSE |
| **SAM (v1)** | Apache-2.0 | Yes | via Transformers.js | https://raw.githubusercontent.com/facebookresearch/segment-anything/main/LICENSE |
| **SAM 2** | Apache-2.0, covering checkpoints too ("The SAM 2 model checkpoints … are licensed under Apache 2.0") | Yes | via Transformers.js (official onnx-community repo UNVERIFIED) | https://github.com/facebookresearch/sam2 README |
| **SAM 3** | "SAM License" (Meta custom, 2025-11-19). Commercial allowed but with trade-control and military/ITAR use bans. | Yes, with restrictions (needs legal read) | via Transformers.js | https://raw.githubusercontent.com/facebookresearch/sam3/main/LICENSE |
| `@imgly/background-removal-node` (wrapper) | **AGPL-3.0** ("free for use under the AGPL License"; commercial license by contacting IMG.LY) | **AVOID** for a closed server unless a commercial license is bought | n/a | https://raw.githubusercontent.com/imgly/background-removal-js/main/LICENSE.md, README |
| rembg (Python wrapper) | MIT | Yes, but it is Python | n/a | https://raw.githubusercontent.com/danielgatis/rembg/main/LICENSE.txt |

- **Recommendation:** BiRefNet (MIT, official ONNX) through onnxruntime-node, with U²-Net or IS-Net (Apache-2.0) as the lighter fallback. Keep RMBG out unless we sign with BRIA.
- **Cost of BiRefNet:** authors report ~165 ms on an A100 GPU for SwinL ONNX at 1024², so expect seconds per image on CPU (CPU speed UNVERIFIED; must be measured).
- **Local test:** `npm i onnxruntime-node sharp` in a scratch dir. Load `BiRefNet-general-epoch_244.onnx` (or the lite variant) from GitHub release v1, feed 1024x1024 normalized RGB, threshold or soft-matte the output, and composite with sharp.

## 7. Depth estimation

| Model | License | Commercial | ONNX / Node | Source |
|---|---|---|---|---|
| **Depth Anything V2 Small** | **Apache-2.0** | Yes | `onnx-community/depth-anything-v2-small` (model.onnx ≈94 MB, fp16 and quantized variants, input 518x518, Transformers.js depth-estimation pipeline). Repo notes a newer `onnx-community/depth-anything-v2-small-ONNX`. | README: "Depth-Anything-V2-Small model is under the Apache-2.0 license. Depth-Anything-V2-Base/Large/Giant models are under the CC-BY-NC-4.0 license." https://raw.githubusercontent.com/DepthAnything/Depth-Anything-V2/main/README.md ; ONNX: https://huggingface.co/onnx-community/depth-anything-v2-small [search-snippet] |
| **Depth Anything V2 Base / Large / Giant** | **CC-BY-NC-4.0** | **NO** | n/a | same README |
| MiDaS | MIT | Yes | DPT models in Transformers.js | https://raw.githubusercontent.com/isl-org/MiDaS/master/LICENSE |
| Apple Depth Pro | Apple custom license ("Apple Software" license, same terms for code and **model weights**). It permits use/reproduce/modify/redistribute and grants no patent rights. Commercial use is not explicitly barred, but it needs a legal read. | Unclear, so requires approval | Listed in Transformers.js | https://raw.githubusercontent.com/apple/ml-depth-pro/main/LICENSE, README "The model weights are released under the LICENSE terms" |
| MoGe (Microsoft) | Code MIT; **weights CC BY-NC-SA 4.0, "non-commercial use only"** | **NO** | n/a | https://github.com/microsoft/MoGe README |

- **Use for us:** 2.5D parallax/camera moves on stills, depth-of-field blur and fog.
- **Output:** relative inverse depth (per-image scale).
- **Local test:** a Transformers.js `pipeline('depth-estimation','onnx-community/depth-anything-v2-small')` in Node, then time it on a 1024x1536 still.

## 8. Object detection

| Model | License | Commercial | Source |
|---|---|---|---|
| Ultralytics YOLO (v8/11/26) | **AGPL-3.0**, or a paid "Ultralytics Enterprise License" (price not public, "contact us") | **AVOID** without the Enterprise license. AGPL network-use clause; Ultralytics says the Enterprise license is for "internal tools, automated workflows, and production deployments". | https://raw.githubusercontent.com/ultralytics/ultralytics/main/LICENSE, README |
| YOLOv10 (THU-MIG) | **AGPL-3.0** | AVOID | https://raw.githubusercontent.com/THU-MIG/yolov10/main/LICENSE |
| RT-DETR / RT-DETRv2 | Apache-2.0 | Yes (in Transformers.js) | https://raw.githubusercontent.com/lyuwenyu/RT-DETR/main/LICENSE |
| D-FINE | Apache-2.0 | Yes (in Transformers.js) | https://raw.githubusercontent.com/Peterande/D-FINE/master/LICENSE |
| OWL-ViT / OWLv2 (open-vocabulary, text prompt) | Apache-2.0 (google-research/scenic code). Weights license on HF is UNVERIFIED. | Likely yes | https://raw.githubusercontent.com/google-research/scenic/main/LICENSE |
| Grounding DINO | Apache-2.0 | Yes (Python-first) | https://raw.githubusercontent.com/IDEA-Research/GroundingDINO/main/LICENSE |

- **Use for us:** find product and face boxes for auto-framing, safe areas and crop targets.
- **Alternative that needs no new model:** gpt-5.4-mini vision returning boxes (accuracy UNVERIFIED).

## 9. Upscaling

- **Real-ESRGAN:** **BSD-3-Clause** (https://raw.githubusercontent.com/xinntao/Real-ESRGAN/master/LICENSE). Official portable builds are `realesrgan-ncnn-vulkan`, "executable files for Intel/AMD/Nvidia GPU" (README), which need Vulkan. On CPU it is only usable through an ONNX conversion via onnxruntime-node. ONNX conversions exist from third parties, not the authors [search-snippet]. CPU speed for 4x on a 1024x1536 still: UNVERIFIED (likely tens of seconds).
- **Alternatives:**
  - Swin2SR in Transformers.js (`image-to-image`; license UNVERIFIED).
  - Generate at a higher native size with gpt-image-2 arbitrary sizes.
  - sharp Lanczos resize for the ≤1.5x upscales we need (1024→1080 width is only 1.05x).
- **Verdict:** usually unnecessary for 1080x1920 output.

## 10. sharp (libvips)

- **License:** sharp itself is Apache-2.0 (https://raw.githubusercontent.com/lovell/sharp/main/LICENSE, npm `sharp@0.35.6`). The prebuilt libvips binary `@img/sharp-libvips-linux-x64@1.3.5` is **LGPL-3.0-or-later** (npm registry). Fine for server use (dynamically linked, unmodified).
- **Use:** resize, crop, composite, blur, alpha extraction, encode PNG/WebP/JPEG. It is "4x-5x faster than ImageMagick" for resize (README).
- **Runs on:** prebuilt linux-x64 binaries, CPU, no Python.
- **Verdict:** adopt now.

## 11. OpenCV

- OpenCV itself: Apache-2.0 (4.x, https://raw.githubusercontent.com/opencv/opencv/4.x/LICENSE).
- **opencv.js** (WASM): e.g. `@techstark/opencv-js@5.0.0-release.1` (Apache-2.0, npm). Runs in Node or Chromium with no native build.
- **opencv4nodejs:** `opencv4nodejs@5.6.0` / `@u4/opencv4nodejs@7.1.2` (MIT). Native bindings that need OpenCV compiled or installed in the container. Build complexity and size: UNVERIFIED.
- **Use:** optical flow, feature matching, inpainting, contour cleanup of masks.
- **Verdict:** later, only when a concrete need appears. sharp plus our own shaders cover most needs.

## 12. ONNX Runtime (`onnxruntime-node`)

- MIT (https://raw.githubusercontent.com/microsoft/onnxruntime/main/LICENSE). npm `onnxruntime-node@1.31.1`, `os: win32, darwin, linux`.
- The CPU execution provider is the default.
- This is the single native dependency that unlocks sections 6-9 in Node.
- RAM needs depend on the model (e.g. Depth Anything V2 Small is ~94 MB fp32). There is no official sizing doc: UNVERIFIED.
- **Verdict:** adopt after approval (adds roughly 50-100 MB of native binary plus model files to the image; size UNVERIFIED).

## 13. Three.js

- MIT (https://raw.githubusercontent.com/mrdoob/three.js/dev/LICENSE). `three@0.187.0`.
- Runs in our headless Chromium. Needs WebGL, which works there (section 18).
- **Use:** 3D camera moves on textured planes, depth-displaced 2.5D meshes, particles, lighting.

## 14. React Three Fiber

- MIT (https://raw.githubusercontent.com/pmndrs/react-three-fiber/master/LICENSE). `@react-three/fiber@9.8.2`.
- A React renderer for Three.js. It only adds value if our scenes are React. Our templates are HTML strings, so plain Three.js is simpler.
- **Verdict:** avoid / not needed.

## 15. Blender (headless CLI)

- **License:**
  - Source is GPL v2 or later (some modules permissive, e.g. Cycles Apache-2.0); binaries are GPL v3 or later: https://www.blender.org/about/license/ [search-snippet].
  - **Output is not GPL:** "The GPL only applies to the Blender application and not the artwork you create with it" (Blender manual, https://projects.blender.org/blender/blender-manual/src/branch/main/manual/getting_started/about/license.rst [search-snippet]).
  - Running it as a separate process on our server does not affect our code's license.
- **CPU feasibility:**
  - Cycles renders headless on CPU (`blender -b file.blend -f 1 -- --cycles-device CPU`, https://docs.blender.org/manual/en/3.6/advanced/command_line/render.html [search-snippet]).
  - EEVEE needs OpenGL and a display; "headless systems … not supported" per the 2.80 docs (old; current status UNVERIFIED). The workaround is Xvfb, which is "super slow".
  - Cycles CPU at 1080x1920 is seconds to minutes per frame. A 15 s film at 30 fps is 450 frames, which is impractical on a Railway CPU container (frame timing UNVERIFIED).
- **Container size:** UNVERIFIED (official Linux tarball is several hundred MB).
- **Verdict:** later / avoid for per-frame film rendering. It could pre-render a few product turntable stills offline.

## 16. Remotion

- **License** (fetched): https://raw.githubusercontent.com/remotion-dev/remotion/main/LICENSE.md
  - The Free License covers individuals, **for-profit organizations with up to 3 employees**, non-profits, and evaluation.
  - Otherwise a **Company License is required**.
  - The license "will slightly change" in Remotion 5.0.
- **Pricing** (fetched from docs source, https://raw.githubusercontent.com/remotion-dev/remotion/main/packages/docs/docs/license/faq.mdx, rendered at https://www.remotion.dev/docs/license/faq):
  - **Remotion for Creators:** $25 per month per person who makes videos (no automation).
  - **Remotion for Automators:** **$0.01 per render, minimum spend $100/month.** Owning code that calls `renderMedia()`, `renderFrames()`, `npx remotion render` and similar counts as an automation. "Organizations building … automated video pipelines … fall under Remotion for Automators."
  - One render is one successful video, audio, GIF or image sequence. **Still renders don't count (new as of November 2026).**
  - Enterprise: same rates with a **$500/month minimum**.
  - Agencies delivering only MP4s count only their own headcount (threshold is 4+ people).
- **Fit:** runs in Node on CPU with Chromium, like our engine. Our engine already does its job.
- **Verdict:** avoid. It duplicates our renderer, and our studio would be "Automators" at a $100/month minimum if the org has more than 3 employees.

## 17. GSAP

- npm `gsap@3.15.1`, license field: `Standard 'no charge' license: https://gsap.com/standard-license.` (npm registry).
- The README in the package (read from the tarball): "Thanks to Webflow, GSAP is now **100% FREE** including ALL of the bonus plugins like SplitText, MorphSVG … even for commercial use!"
- **Not open source.** It is the proprietary "GreenSock Standard License".
- **Restriction** [search-snippet, https://gsap.com/community/standard-license/]: no use in "Prohibited Uses", meaning tools that let users build visual animations without code and that compete with Webflow's animation builder, without written consent. Webflow can terminate the license. The FAQ says AI-generated code is not a Prohibited Use.
- **Risk:** our internal engine is not a public no-code builder, so it is likely fine. If the studio were ever sold as a no-code animation tool, the restriction would bite. Full license text was not read (gsap.com is blocked): UNVERIFIED in detail.
- **Use:** timelines and eases. The deterministic seek `tl.seek(t)` per frame fits frame-by-frame capture.

## 18. PixiJS

- MIT (https://raw.githubusercontent.com/pixijs/pixijs/dev/LICENSE). `pixi.js@8.23.0`.
- A 2D WebGL/WebGPU renderer with filters (blur, displacement, color matrix). It runs in headless Chromium with WebGL.
- **Verdict:** adopt after approval, as a fast 2D compositor for particles, displacement and filters.

## 19. WebGL and WebGPU in headless Chromium on CPU

**Official status:**
- Chromium deprecated the *automatic* SwiftShader fallback for WebGL starting in Chrome 130. WebGL context creation fails instead of falling back.
- Opt back in with `--enable-unsafe-swiftshader`. The headless use case "will still be supported by opting in".
- Sources [search-snippet]: https://chromium.googlesource.com/chromium/src/+/main/docs/gpu/swiftshader.md, https://issues.chromium.org/issues/40277080, https://groups.google.com/a/chromium.org/g/blink-dev/c/yhFguWS_3pM, https://developer.chrome.com/blog/chrome-138-beta

**[measured]** in this container (CPU-only, 4 vCPU), Chrome for Testing 158.0.8127.88, `--headless=new --no-sandbox`:

| Flags | WebGL1 | **WebGL2** | WebGPU adapter |
|---|---|---|---|
| none | yes | **yes** | no |
| `--enable-unsafe-swiftshader` | yes | **yes** | no |
| `--enable-unsafe-swiftshader --enable-unsafe-webgpu --enable-features=Vulkan --use-vulkan=swiftshader --use-webgpu-adapter=swiftshader --disable-vulkan-surface` | yes | yes | **yes** (vendor google, arch swiftshader) |

- Renderer string: `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)`. MAX_TEXTURE_SIZE is 8192.
- **[measured] performance:** a full-screen WebGL2 fragment shader (8-iteration trig loop) at **1080x1920**, plus `readPixels` of the full frame, took **~34 ms per frame** on 4 vCPU. That is viable for our frame-by-frame capture.
- Our `cinema/film.ts` already passes `--enable-unsafe-swiftshader`. Keep it, because it is the documented opt-in.
- **Caveats:**
  - The Playwright `chromium-headless-shell` build and the Railway image may differ from this test: UNVERIFIED there. Re-run the same probe page on Railway.
  - WebGPU: we got an adapter, but did not test rendering or screenshot capture. Community reports say canvas capture of WebGPU on Linux needs `--disable-vulkan-surface` and Mesa Vulkan packages, and can be flaky (https://github.com/visgl/luma.gl/issues/2874, community).
- **Verdict:** WebGL2 adopt now; WebGPU later.

## 20. Canvas: node-canvas / skia-canvas vs browser canvas

- `canvas` (node-canvas, Cairo-based) `@3.2.5`: MIT. Native prebuilt binaries (exact platforms UNVERIFIED).
- `skia-canvas@4.0.2`: MIT (npm registry). Skia-based, GPU optional, CPU raster supported (UNVERIFIED in docs).
- **Browser canvas** inside our existing Chromium needs no new dependency and matches what we screenshot.
- **Verdict:** browser canvas now. node-canvas and skia-canvas only if we need canvas outside Chromium (e.g. fast thumbnails).

## 21. SVG

- A native browser feature, so no license issue.
- Use for vector titles, masks, `feTurbulence`/`feDisplacementMap` filters, and morphs (GSAP MorphSVG is now free).
- CPU cost of heavy SVG filters at 1080x1920 per frame: UNVERIFIED (measure).
- gpt-image-2.6 can emit SVG [search-snippet] and could produce vector assets.

## 22. FFmpeg (`ffmpeg-static`)

- npm `ffmpeg-static@5.3.0`, license field **GPL-3.0-or-later**. It bundles FFmpeg 6.1.1 (release tag `b6.1.1`). The Linux binaries come from John Van Sickle's static builds (README read from the tarball, https://github.com/eugeneware/ffmpeg-static).
- FFmpeg is LGPL 2.1+ by default. GPL parts such as libx264 require `--enable-gpl` (https://www.ffmpeg.org/legal.html [search-snippet]). A GPL static build means **distributing** the binary triggers GPL obligations.
- **Our use (running it on our own server and shipping only MP4s) is not distribution.** GPL does not attach to output files. This interpretation is not legal advice; flag it for legal review only if we ever ship the binary to customers (e.g. desktop app).
- H.264 patent licensing (MPEG LA) is separate from copyright, as noted in the FFmpeg mailing list; legal status for our use is UNVERIFIED.
- **Filters** (standard FFmpeg filters; per-filter docs at https://ffmpeg.org/ffmpeg-filters.html could not be fetched here, so UNVERIFIED for the 6.1.1 build specifics):
  - `zoompan` (Ken Burns; known to jitter without upscaling first)
  - `gblur`
  - `lut3d` (.cube LUT grading)
  - `chromakey` / `colorkey`
  - `overlay`, `xfade`, `loudnorm`, `sidechaincompress`
- **Verdict:** keep. Prefer doing motion in Chromium and use FFmpeg for encode, LUT and audio mix.

## 23. Motion Canvas

- MIT (https://raw.githubusercontent.com/motion-canvas/motion-canvas/main/LICENSE). `@motion-canvas/core@3.17.2`.
- A TypeScript generator-based animation library with an editor (Vite). Rendering is driven from the browser editor (README).
- An official headless/server render CLI is UNVERIFIED.
- It overlaps our engine.
- **Verdict:** avoid / later. We could borrow ideas rather than adopt it.

## 24. Lottie (lottie-web)

- MIT (https://raw.githubusercontent.com/airbnb/lottie-web/master/LICENSE.md). `lottie-web@5.13.0`.
- Renderers are `svg`, `canvas` and `html`. **`goToAndStop(value, isFrame)`** allows deterministic per-frame seeking (README), which is ideal for headless frame capture in our Chromium.
- **Use:** drop in After Effects/LottieFiles motion assets (stickers, icons, transitions).
- Asset licenses from LottieFiles vary per asset: UNVERIFIED.
- **Verdict:** adopt after approval.

## 25. Rive

- Runtime `rive-wasm`: MIT (https://raw.githubusercontent.com/rive-app/rive-wasm/master/LICENSE). `@rive-app/canvas@2.59.0`, MIT.
- Packages: canvas, webgl2, webgl2-threads and **webgpu** builds. It has a low-level API to "drive your own render loop", which allows manual advance per frame (README).
- **Headless feasibility:** canvas build in Chromium should work. The WebGL2 build works given our measured WebGL2. Not tested: UNVERIFIED.
- Authoring requires the Rive editor (pricing not checked, UNVERIFIED).
- **Verdict:** later.

## 26. Web Audio API (OfflineAudioContext)

- **[measured]:** in headless Chrome 158 on CPU, `new OfflineAudioContext(2, 96000, 48000)` with an oscillator rendered 2 s of stereo 48 kHz.
  - With no flags it took ~2 ms.
  - With `--enable-unsafe-swiftshader` it took ~974 ms. That was wall time inside a `--virtual-time-budget` run, so the timing is not meaningful.
- It works in headless.
- **Use:** procedural risers, whooshes, clicks, ducking envelopes and beat-synced hits, without paid SFX calls. Export as WAV via the AudioBuffer and post to Node.
- License: web standard, no license.
- **Verdict:** adopt now (for simple synthesized SFX and ducking).

---

## Summary table

| Tech | Fits our server? | License for commercial use | Cost | Verdict |
|---|---|---|---|---|
| OpenAI image gen (gpt-image-2 / 2.5 / 2.6) | Yes (API) | Commercial OK per OpenAI terms (ToS not re-read: UNVERIFIED) | gpt-image-2: $0.005-0.006 low, $0.041-0.053 medium, $0.165-0.211 high per image (output only). 2.6: $30/1M output tokens, per-image UNVERIFIED | **Adopt now**. Migrate off gpt-image-1 references (shut down 2026-10-23). |
| OpenAI image edits | Yes (API) | same | token-based, plus $8/1M image input | Adopt now |
| OpenAI vision gpt-5.4-mini | Yes | same | $0.75 / $4.50 per 1M | Adopt now (already used) |
| OpenAI TTS gpt-4o-mini-tts | Yes | same | $0.60/1M text in, $12/1M audio out | Adopt now. tts-1/-hd deprecated. Hebrew listed. |
| ElevenLabs SFX / Music | Yes (API) | Paid plan (Starter+) needed for commercial; free plan needs attribution | SFX $0.12/min; Music $0.15/min (+$1.50/finetune) | Adopt now (on a paid plan) |
| onnxruntime-node | Yes, CPU | MIT | free | Adopt after approval |
| BiRefNet (ONNX) | Yes, CPU (slow-ish) | MIT | free | Adopt after approval |
| U²-Net / IS-Net / MODNet | Yes, CPU | Apache-2.0 | free | Adopt after approval (fallback) |
| **RMBG-1.4 / RMBG-2.0** | Yes technically | **Non-commercial (BRIA custom / CC BY-NC 4.0). BLOCKS commercial use without a BRIA contract** | BRIA license or API | **Avoid** |
| **@imgly/background-removal-node** | Yes | **AGPL-3.0** | commercial license via IMG.LY | **Avoid** |
| SAM / SAM 2 | Yes (Transformers.js) | Apache-2.0 | free | Later |
| SAM 3 | Yes | Meta "SAM License" (restrictions) | free | Later (legal read) |
| Depth Anything V2 **Small** | Yes, CPU | **Apache-2.0** | free | Adopt after approval |
| **Depth Anything V2 Base/Large/Giant** | Yes | **CC-BY-NC-4.0, BLOCKS** | n/a | **Avoid** |
| MiDaS | Yes | MIT | free | Later (fallback) |
| Depth Pro | Yes (Transformers.js) | Apple custom license (weights too) | free | Later (legal read) |
| **MoGe weights** | n/a | **CC BY-NC-SA 4.0, BLOCKS** | n/a | **Avoid** |
| **Ultralytics YOLO / YOLOv10** | Yes | **AGPL-3.0** (or paid Enterprise) | Enterprise price not public | **Avoid** |
| RT-DETR / D-FINE / OWL-ViT | Yes (Transformers.js) | Apache-2.0 | free | Later |
| Real-ESRGAN | Only via third-party ONNX on CPU | BSD-3-Clause | free | Later / probably unnecessary |
| sharp (libvips) | Yes | Apache-2.0 (+ libvips LGPL-3.0+) | free | Adopt now |
| OpenCV (opencv.js / opencv4nodejs) | Yes (WASM) / native build | Apache-2.0 / MIT | free | Later |
| Three.js | Yes (in Chromium, WebGL2 works) | MIT | free | Adopt after approval |
| React Three Fiber | Yes | MIT | free | Avoid (not needed) |
| Blender | CPU Cycles only; EEVEE needs a display | GPL app, output is yours | free, but CPU time is heavy | Later / avoid |
| **Remotion** | Yes | Source-available. **Company License needed if >3 employees; automation = $0.01/render, min $100/mo** | ≥$100/mo | **Avoid** (duplicates our engine) |
| GSAP | Yes (in Chromium) | Free incl. commercial (GreenSock Standard "no charge" license; no Webflow-competing no-code builder) | free | Adopt after approval |
| PixiJS | Yes (in Chromium) | MIT | free | Adopt after approval |
| WebGL2 in headless Chromium | **Yes [measured]**, SwiftShader, ~34 ms/frame at 1080x1920 for a simple shader | n/a | free | Adopt now (keep `--enable-unsafe-swiftshader`) |
| WebGPU headless | Adapter only with Vulkan/SwiftShader flags; capture untested | n/a | free | Later |
| Browser Canvas / SVG | Yes | n/a | free | Adopt now |
| node-canvas / skia-canvas | Yes (native) | MIT | free | Later |
| FFmpeg (ffmpeg-static 6.1.1) | Yes | GPL-3.0-or-later binary. Fine for server-side use; output not affected | free | Keep (adopt now) |
| Motion Canvas | Editor-centric | MIT | free | Avoid / later |
| lottie-web | Yes (in Chromium, `goToAndStop`) | MIT | free | Adopt after approval |
| Rive runtime | Probably (canvas/WebGL2 build) | MIT runtime | editor pricing UNVERIFIED | Later |
| Web Audio OfflineAudioContext | **Yes [measured]** | n/a | free | Adopt now |
