# Local background removal: licenses, sizes and runners (checked 2026-12-15)

**Access limits:** huggingface.co was blocked from this session (proxy 403 for curl, DNS failure for WebFetch). The GitHub API and release pages were also blocked. What did work: raw.githubusercontent.com, HEAD requests on GitHub release-download URLs, and registry.npmjs.org. So every Hugging Face fact below (card license, ONNX file names and sizes) is **UNVERIFIED**: it comes from web-search snippets only. Check those pages by hand before relying on them. I downloaded no weights. I streamed the onnxruntime-node and @imgly/background-removal-node npm tarballs to list their contents (and the onnxruntime-web tarball to count its size), extracting nothing.

## Models

The ONNX sizes marked "rembg mirror" come from HEAD requests on `https://github.com/danielgatis/rembg/releases/download/v0.0.0/<file>` (VERIFIED by Content-Length). Input sizes marked "rembg session" come from `https://raw.githubusercontent.com/danielgatis/rembg/main/rembg/sessions/<name>.py` (VERIFIED).

| Model | Code license | Weights license | Commercial? | ONNX availability / size | Input | Hair / glass / transparency |
|---|---|---|---|---|---|---|
| **BiRefNet** (SwinL) | MIT. VERIFIED: raw.githubusercontent.com/ZhengPeng7/BiRefNet/main/LICENSE | MIT on the HF card: UNVERIFIED (search only) | Yes per license. Dataset caveat below | fp32 972,666,916 B (`BiRefNet-general-epoch_244.onnx`, rembg mirror). The official repo README says ONNX files are in GitHub release v1 (VERIFIED, README line 77; release page unreachable). `onnx-community/BiRefNet-ONNX` exists: UNVERIFIED | 1024² (rembg session) | Best open option for fine detail. README reports .936 maxF on DIS5K (VERIFIED README l.46). Not true alpha matting |
| **BiRefNet_lite** (SwinT) | MIT (same repo) | MIT: UNVERIFIED | Yes per license. Dataset caveat | fp32 224,005,088 B (`BiRefNet-general-bb_swin_v1_tiny-epoch_232.onnx`, rembg mirror). `onnx-community/BiRefNet_lite-ONNX`: fp16 about 115 MB, license mit: UNVERIFIED. One third-party report of `std::bad_alloc` in ORT-Web: UNVERIFIED | 1024² | README: .911 maxF and 2.0 GB GPU memory at 1024² (VERIFIED README l.46) |
| **BiRefNet_lite-2K** | MIT | UNVERIFIED | Likely yes | No ONNX confirmed | 2560×1440 (VERIFIED README l.73) | Higher resolution. Too heavy for a 1–2 GB budget |
| **RMBG-2.0** (BiRefNet architecture) | Model code in Bria's repo | **CC BY-NC 4.0**. VERIFIED: raw.githubusercontent.com/Bria-AI/RMBG-2.0/dev/README.md l.122–124, 269–270 | **No** without a paid Bria license (confirmed) | fp32 1,024,331,469 B (rembg mirror) | 1024² | Good |
| **RMBG-1.4** | n/a | bria-rmbg-1.4, non-commercial: UNVERIFIED (search). Bria's RMBG-1.4 GitHub README returned nothing | **No** (expected; not confirmed from primary source) | ONNX in the HF repo: UNVERIFIED | 1024 | Good |
| **ISNet / isnet-general-use** (DIS) | Apache-2.0. VERIFIED: raw.githubusercontent.com/xuebinqin/DIS/main/LICENSE.md | The README says "code and evaluation metric use Apache 2.0" and is silent on weights. VERIFIED README l.170 | Ambiguous, see dataset caveat | fp32 178,648,008 B (rembg mirror) | 1024² (rembg `dis_general_use.py`) | Decent. README warns the academic model handles humans and animals poorly (l.33) |
| **U2Net / u2netp** | Apache-2.0. VERIFIED: raw.githubusercontent.com/xuebinqin/U-2-Net/master/LICENSE | Not stated separately (assumed Apache with the repo) | Likely yes | u2net 175,997,641 B; u2netp 4,574,861 B (rembg mirror) | 320² | Weak on hair and glass, blocky edges (rembg README l.438) |
| **MODNet** | Apache-2.0 | "code, models … Apache 2.0". VERIFIED: raw.githubusercontent.com/ZHKKKe/MODNet/master/README.md l.102 | Yes | No official ONNX file, only a conversion script (README l.71–72) | Portrait | Portrait matting only. Not suited to products |
| **InSPyReNet / transparent-background** | MIT. VERIFIED: raw…/plemeri/InSPyReNet/main/LICENSE and raw…/transparent-background/main/LICENSE | Not stated separately | Likely yes. Dataset caveat | No official ONNX. The `.pth` checkpoints are 367,520,613 B each (HEAD on releases/1.2.12) | base 1024², fast 384² (VERIFIED config.yaml) | Strong on transparency, but PyTorch-only |
| **BEN2** (base) | MIT. VERIFIED: raw.githubusercontent.com/PramaLLC/BEN2/main/LICENSE | MIT on the HF card: UNVERIFIED. The better "commercial model" is sold separately (VERIFIED README l.22) | Base model: likely yes | `PramaLLC/BEN2/BEN2_Base.onnx` exists (VERIFIED README l.149). About 223 MB: UNVERIFIED | 1024 | Claims good hair matting (vendor). Trained on DIS5K plus its own data |
| **@imgly/background-removal-node** 1.4.5 | **AGPL-3.0**. VERIFIED: registry.npmjs.org (license "SEE LICENSE IN LICENSE.md") and raw…/imgly/background-removal-js/main/packages/node/LICENSE.md | Ships **ISNet** (`isnet`, `isnet_fp16`, `isnet_quint8`). VERIFIED: packages/node/src/schema.ts. Its ThirdPartyLicenses.json lists ISNET as "MIT", but the DIS repo LICENSE is Apache-2.0 | **AGPL is a problem for SaaS** unless you buy a commercial license from img.ly | Weights are bundled in the package (132.7 MB unpacked). README: small (quantized) about 40 MB, medium about 80 MB | 1024 | Same as ISNet |

**Dataset caveat (applies to ISNet, BiRefNet, BEN2 and InSPyReNet-DIS):** the DIS5K Terms of Use say the dataset is for "non-commercial use in research or educational purpose" and that commercial use "is prohibited even after … processing." VERIFIED: raw.githubusercontent.com/xuebinqin/DIS/main/DIS5K-Dataset-Terms-of-Use.pdf. Whether these terms reach weights trained on the dataset is legally unclear. That needs a legal call, not an engineering one. Only Bria says its data is licensed, and Bria's weights are non-commercial.

## Runners

| Runner | License | Size | Notes |
|---|---|---|---|
| onnxruntime-node 1.31.1 | MIT. VERIFIED: registry.npmjs.org/onnxruntime-node/latest | Tarball 115 MB, unpacked 307.6 MB (all platforms). Linux x64 files: `libonnxruntime.so.1` 47.5 MB plus binding 0.5 MB. VERIFIED from the tarball listing | By default on linux/x64 the postinstall step **downloads the CUDA 12 / TensorRT provider libraries from NuGet**. Skip them with `ONNXRUNTIME_NODE_INSTALL=skip`, `npm_config_onnxruntime_node_install=skip` or `--onnxruntime-node-install=skip`. VERIFIED: raw…/microsoft/onnxruntime/v1.31.1/js/node/script/install.js, install-metadata.js, install-utils.js |
| onnxruntime-web 1.31.1 | MIT. VERIFIED: npm | Tarball 34.6 MB, unpacked 150.6 MB. CPU wasm `ort-wasm-simd-threaded.wasm` is 14.8 MB (VERIFIED from tarball) | Slower than the native build on a server |
| @huggingface/transformers 4.3.2 | Apache-2.0. VERIFIED: npm | 10 MB itself | Does **not** bundle a runtime. It depends on `onnxruntime-node` 1.30.0 (pinned), `onnxruntime-web` 1.31.0-dev, and `sharp`. VERIFIED: npm dependencies. Real install is about 450 MB+ and pulls a second ORT version if you also install 1.31.1 |

## Recommendation

1. **Best commercially safe CPU option for product cutouts:** BiRefNet_lite (MIT code, MIT weights on the HF card per search) with `onnxruntime-node`, installed with `ONNXRUNTIME_NODE_INSTALL=skip`, input 1024×1024.
   - **Download:** about 224 MB for the fp32 ONNX (verified via the rembg mirror; the official source is the BiRefNet GitHub release v1). An fp16 build of about 115 MB is reported but unverified, and fp16 is often not faster on CPU (rembg README notes this for full BiRefNet). Add about 48 MB for the Linux x64 runtime.
   - **RAM:** about 1–1.5 GB per job is my estimate only, not measured. The README's 2.0 GB GPU figure means it may exceed a 1 GB budget. Benchmark it, set `intraOpNumThreads`, run one job at a time, and unload the session after use.
   - It handles hair, holes and thin structures well, but it gives a soft mask, not true matting. Glass and transparent objects stay imperfect with every model here.
2. **Lighter fallback:** isnet-general-use (178 MB, 1024²) for mid quality, or u2netp (4.6 MB, 320²) for the smallest footprint at much lower edge quality.
3. **Avoid:**
   - RMBG-1.4 and RMBG-2.0: non-commercial (2.0 confirmed CC BY-NC 4.0).
   - @imgly/background-removal-node: AGPL-3.0, and it pins old onnxruntime-node ~1.17 and sharp ~0.32.
   - MODNet: portraits only.
   - InSPyReNet: no ONNX build.
4. **Before shipping:**
   - Open the HF cards for ZhengPeng7/BiRefNet_lite and onnx-community/BiRefNet_lite-ONNX to confirm the license and file sizes.
   - Get a legal opinion on the DIS5K training-data terms.
   - BEN2 base is a viable MIT alternative to benchmark against BiRefNet_lite.

## Update 2026-12-15: checked on huggingface.co (access allowed)

- **BiRefNet_lite:** card license `mit`. VERIFIED (`ZhengPeng7/BiRefNet_lite` @ aa62cd87ea, `model.safetensors` 177,634,392 B). `onnx-community/BiRefNet_lite-ONNX` @ de15b22ba1: `model.onnx` 224,005,088 B, `model_fp16.onnx` 114,538,221 B. VERIFIED. The DIS5K data terms still apply as a caveat.
- **BEN2:** `onnx-community/BEN2-ONNX` license `mit`, fp16 219,121,675 B. VERIFIED. It carries the same DIS5K caveat.
- **SAM 2.1 tiny (Meta), the lower-risk alternative (not proven clean):**
  - `facebook/sam2.1-hiera-tiny` @ de431c4043: license `apache-2.0`. VERIFIED.
  - The GitHub README, line 198, says: "The SAM 2 model checkpoints ... are licensed under Apache 2.0". VERIFIED.
  - `onnx-community/sam2.1-hiera-tiny-ONNX` @ b9034919d2, sizes VERIFIED:
    - vision encoder int8: 52,573,088 B
    - decoder int8: 8,662,016 B
    - fp32: 134,084,864 B + 20,958,208 B
  - It needs a box or point prompt. The designer already gives boxes for shape cut-outs.

## Correction 2026-12-15: SAM 2 training data

- An earlier draft said "Meta owns all the training data, so there is no gap". **That was my inference, not a fact. It is withdrawn.**
- The weights are released under Apache 2.0 (VERIFIED, README line 198).
- The official SAM 2 paper also mentions **licensed** training material. Its full terms are not published.
- So the risk is lower than BiRefNet (whose data terms forbid commercial use), **but it is not zero**. Get a legal check before commercial use with customers.

## Installed for development and the experiment only (2026-12-15, owner approval)

- `onnxruntime-node@1.31.1` (MIT): installed `--no-save`; `package.json` is unchanged.
- Model `onnx-community/sam2.1-hiera-tiny-ONNX` @ `b9034919d2d898944252ac8984061e0efa48ed21`. The int8 files are pinned by size and sha256 in `server/modules/visual/sam.ts` (`SAM_MODEL`); a file that does not match is not used.
- Loaded only on the first cut-out with a box, never at server start. CPU only, 2 threads. Freed after 60 s idle (`SAM_IDLE_MS`). `SAM_DISABLED=1` returns to the previous path.
- Measured on this machine (`outputs/sam/bench.txt`):
  - load 0.3-0.5 s; encode 1.7-2.7 s per photo; each correction (points) about 0.05 s;
  - CPU about 4-6 s per photo; process peak memory about 1.0 GB on the first photo.
- **The lab service is at 0.5 GB, so SAM cannot run there as it is.** It is not installed on any live service.
