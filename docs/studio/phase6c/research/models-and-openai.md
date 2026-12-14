# Phase 6c research: CPU vision models and OpenAI image models

Researched 2026-12-14. Read-only, nothing installed.

**Network limits in this session:** `huggingface.co`, `developers.openai.com`, `platform.openai.com` and `dev.to` were all blocked (DNS/proxy refusal). The npm registry, GitHub web pages and `raw.githubusercontent.com` were reachable.
- Every Hugging Face fact below (revisions, file sizes, model-card licenses) comes from search-engine snippets. Those facts are **UNVERIFIED** and need re-checking on the HF "Files" tab.
- For OpenAI, the official SDK sources (openai-python and openai-node, generated from OpenAI's OpenAPI spec) are counted as **VERIFIED**. Facts that only appeared in search snippets of developers.openai.com are **UNVERIFIED**.

## Part A: Local models

### A1. onnxruntime-node (npm)

| Item | Value | Status / source |
|---|---|---|
| Version | `1.31.1` (latest) | VERIFIED: https://registry.npmjs.org/onnxruntime-node/latest |
| License | MIT (commercial use OK) | VERIFIED, same URL |
| Unpacked size | 307,626,018 B (~308 MB; includes prebuilt binaries for win/mac/linux) | VERIFIED, same URL |
| Postinstall | `"postinstall": "node ./script/install"` | VERIFIED, same URL |
| What it downloads | On `linux/x64` the requirement list is `['cuda12']`. It pulls `libonnxruntime_providers_cuda.so`, `_shared.so` and `_tensorrt.so` from the NuGet package `Microsoft.ML.OnnxRuntime.Gpu.Linux` (api.nuget.org). Other platforms download nothing. | VERIFIED: https://raw.githubusercontent.com/microsoft/onnxruntime/main/js/node/script/install-metadata.js |
| How to skip | `npm install onnxruntime-node --onnxruntime-node-install=skip`. The README says "By default, the CUDA EP binaries are installed automatically". The install script names an `ONNXRUNTIME_NODE_INSTALL` env var, but its parsing is in a file I did not read (UNVERIFIED). | VERIFIED: https://raw.githubusercontent.com/microsoft/onnxruntime/main/js/node/README.md, https://raw.githubusercontent.com/microsoft/onnxruntime/main/js/node/script/install.js |
| Platforms | CPU on linux x64/arm64, win, mac. CUDA 12 only on linux x64. Node 16+ (20+ recommended). glibc requirement not stated (UNVERIFIED; musl/Alpine is assumed unsupported). | VERIFIED: README above |
| GPU required | No (CPU execution provider) | VERIFIED: README |
| WASM alternative | `onnxruntime-web@1.31.1`, MIT, ~151 MB unpacked. It has a Node export (`"node": {"import": "./dist/ort.node.min.mjs"}`), so WASM works in plain Node without Chromium. | VERIFIED: https://registry.npmjs.org/onnxruntime-web/latest |

### A2. Depth Anything V2 Small

| Item | Value | Status / source |
|---|---|---|
| Original weights | `depth-anything/Depth-Anything-V2-Small`, 24.8M params | Params VERIFIED: https://github.com/DepthAnything/Depth-Anything-V2. HF commit UNVERIFIED (HF blocked). |
| License | "Depth-Anything-V2-Small model is under the Apache-2.0 license." Base/Large/Giant: "under the CC-BY-NC-4.0 license" (non-commercial). **Only Small is usable commercially.** | VERIFIED: GitHub README above |
| ONNX export | `onnx-community/depth-anything-v2-small` (a snippet shows a `...-small-ONNX` URL at commit `e02eaf48…`, so the repo may have been renamed) | UNVERIFIED: https://huggingface.co/onnx-community/depth-anything-v2-small-ONNX/blob/e02eaf4839d28c9a79dd0419988d0263df2406c3/onnx/model_fp16.onnx |
| File sizes | `model_fp16.onnx` 49,642,442 B (~50 MB); `model_quantized.onnx` 27,258,801 B (~27 MB). fp32 `model.onnx` would be ~99 MB by estimate (24.8M × 4 B). q4 size UNVERIFIED. | UNVERIFIED (search snippets) |
| Disk | ~30–100 MB depending on variant | estimate |
| RAM / CPU, one image (518 px input) | ~300–600 MB RSS; uses all cores given to it | estimate; no benchmark found |
| Time per image on CPU | ~0.5–2 s on 2–4 vCPU (fp32/q8) | estimate |
| GPU | Not required | — |
| What it gives | A relative (inverse) depth map per frame, for parallax / 2.5D camera moves and depth-of-field | — |

### A3. BiRefNet (background removal / matting)

| Item | Full (`onnx-community/BiRefNet-ONNX`, Swin-L) | Lite (`onnx-community/BiRefNet_lite-ONNX`, Swin-T) |
|---|---|---|
| Sizes | `model.onnx` 973 MB, `model_fp16.onnx` 490 MB (UNVERIFIED snippet: https://huggingface.co/onnx-community/BiRefNet-ONNX/tree/main/onnx) | `model.onnx` 224,005,088 B (~224 MB) at older commit `d34a6bc5…`; repo total ~339 MB (UNVERIFIED: https://huggingface.co/onnx-community/BiRefNet_lite-ONNX/tree/main) |
| Input | 1024×1024 (VERIFIED: https://github.com/ZhengPeng7/BiRefNet) | 1024×1024 (UNVERIFIED); a `BiRefNet_512x512-ONNX` variant also exists (UNVERIFIED) |
| GPU speed (for reference) | 15.3 FPS on RTX 5090; FP32 inference memory 4.8 GB | 34.1 FPS (V2 lite); 2.0 GB GPU memory |
| CPU RAM, one image | ~2.5–4 GB | ~0.8–1.5 GB |
| CPU time, one image | ~8–25 s on 2–4 vCPU | ~2–6 s (third-party: ~4.7 s Swin-T ONNX on M1 Max, UNVERIFIED) |

- GPU speed figures are VERIFIED from the GitHub README. All CPU RAM and CPU time figures are estimates.
- **License:** the GitHub repo is MIT (VERIFIED: https://github.com/ZhengPeng7/BiRefNet), so commercial use is OK. The HF model card license tag is UNVERIFIED because HF was blocked.
- **Official ONNX files:** the GitHub release `v1` has `BiRefNet-general-epoch_244.onnx` (928 MB) and `BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx` (214 MB). VERIFIED: https://github.com/ZhengPeng7/BiRefNet/releases
- **What it gives:** a foreground alpha mask, used for cut-outs and layer separation.
- **GPU:** not required.
- **Recommendation:** use **lite** on CPU.

### Transformers.js

- `@huggingface/transformers@4.3.2`, Apache-2.0, ~10 MB unpacked. VERIFIED: https://registry.npmjs.org/@huggingface/transformers/latest
- Its hard dependencies are `onnxruntime-node: 1.30.0` (pinned exactly, not the latest 1.31.1), `onnxruntime-web: 1.31.0-dev…` and `sharp: ^0.35.4`.
- It ships a Node build (`dist/transformers.node.mjs`) and a web build.
- In the browser, the default is CPU via WASM with dtype `q8`; `fp32` is the default for WebGPU. VERIFIED: https://raw.githubusercontent.com/huggingface/transformers.js/main/README.md
- The README lists "Depth Anything". Depth Anything V2 and BiRefNet were not found in the part of the README I read. The BiRefNet_lite-ONNX model card shows `pipeline('image-segmentation', 'onnx-community/BiRefNet_lite-ONNX')` (UNVERIFIED snippet). The `depth-estimation` pipeline for V2 Small is UNVERIFIED.
- **Answer:** Transformers.js brings in onnxruntime-node itself, so you would not add it separately. It does not reduce install weight (~308 MB, plus the CUDA download unless skipped).

### Loading on demand

- **Both models:** yes. Download weights on first use into a cache directory on a Railway volume, create the `InferenceSession` or pipeline per job, then drop it (`session.release()` / dispose) to free RAM.
- **Cold-start cost:** download time plus a session load of ~1–5 s (estimate).

### Do we need all three?

No. There are two equivalent options:
- **Option (a):** `@huggingface/transformers` alone (it bundles ORT) plus the two models.
- **Option (b):** raw `onnxruntime-node` plus our own pre/post-processing (resize, normalize).

The models themselves are not packages. The required minimum is one runtime plus the model files. `onnxruntime-web` (WASM in Node) avoids native binaries and the CUDA postinstall, but expect it to be slower than native (UNVERIFIED).

## Part B: OpenAI image models (as of 2026-12-14)

**Sources:**
- **SDK:** https://raw.githubusercontent.com/openai/openai-python/main/src/openai/types/image_generate_params.py, https://raw.githubusercontent.com/openai/openai-python/main/src/openai/types/image_model.py and https://raw.githubusercontent.com/openai/openai-node/master/src/resources/images.ts
- **Docs** (could not fetch, search snippets only): https://developers.openai.com/api/docs/deprecations, https://developers.openai.com/api/docs/pricing and https://developers.openai.com/api/docs/guides/image-generation

| Model | Status | Evidence |
|---|---|---|
| gpt-image-1 | **Shut down 2026-10-23**. Replace with gpt-image-2.5-sunburst / -flare. | VERIFIED (SDK) |
| dall-e-2 / dall-e-3 | Retired 2026-05-12 | VERIFIED (SDK) |
| gpt-image-1-mini, gpt-image-1.5, chatgpt-image-latest | Still in the SDK's supported list, but the deprecations page reportedly shows **shutdown 2026-12-01** (already passed), replaced by gpt-image-2.6-* | UNVERIFIED (snippet) |
| gpt-image-2 (+ `-2026-04-21`) | Deprecated 2026-11-10, **shutdown 2027-02-10**, replaced by gpt-image-2.6-sunburst / -flare. The SDK does not mark it deprecated yet. | UNVERIFIED (snippet + third parties) |
| gpt-image-2.5-sunburst / -flare (+ `-2026-09-08`) | Active; no deprecation found | VERIFIED as supported (SDK); deprecation status UNVERIFIED |
| gpt-image-2.6-sunburst / -flare | Active, newest. The SDK's example uses `gpt-image-2.6-flare`. | VERIFIED (SDK) |

**Parameters (VERIFIED, SDK docstrings):**
- **background:** `transparent|opaque|auto`. Transparent is GA on **gpt-image-2.5-sunburst/flare** and **preview** on gpt-image-2. Transparent requires `png` or `webp`. Transparency on **2.6** is not stated (UNVERIFIED).
- **output_format:** `png|webp|jpeg|gif|svg`. `output_compression` (0–100) applies to webp/jpeg only.
- **size:** `1024x1024`, `1536x1024`, `1024x1536` (portrait) on all GPT image models. Custom `WIDTHxHEIGHT` is allowed on gpt-image-2 and 2.5-*. Rules: both sides divisible by 16, aspect ratio between 1:3 and 3:1, above 2560x1440 is experimental, maximum 3840x2160. Custom sizes on 2.6 are not stated (UNVERIFIED).
- **quality:** `low|medium|high|auto`. 2.5-* also support `xhigh` and `max`. `standard`/`hd` were DALL·E only.
- **n:** 1–10.

**Prices (all UNVERIFIED, from snippets):**
- **gpt-image-2 at 1024x1536:** $0.005 low, $0.041 medium, $0.165 high. The snippet sat under "Earlier GPT Image models", so this may be an older table. The snippets also conflict on the output token price ($15 vs $30 per 1M).
- **gpt-image-2.6 sunburst/flare:** image input $8 / output $30 / cached input $2 per 1M tokens (Batch $4/$15). The 1024x1536 per-image price for 2.6 was not found (UNVERIFIED).

**Shut-down model error:** not documented on any page I could read. A third party reports HTTP 404 with "The model `gpt-image-2` has been deprecated…" (UNVERIFIED: https://github.com/guinacio/claude-image-gen/issues/38). The `model_not_found` code is UNVERIFIED.

**Recommendation:**
- Target gpt-image-2.6-flare/sunburst, or 2.5-* where transparent + xhigh are documented.
- Treat gpt-image-2 as ending 2027-02-10.
- Re-verify on developers.openai.com once it is allowed.
