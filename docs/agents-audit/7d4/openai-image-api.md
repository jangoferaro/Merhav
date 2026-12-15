# 7D.4: the OpenAI image API, checked against official sources (14/12/2026)

**Sources:**
- Read: the official SDKs on GitHub, at the latest version (openai-node 7.74.1, 2026-12-14): `src/resources/images.ts`, `responses.ts`, `CHANGELOG.md`. Also openai-python `image_model.py` and `image_edit_params.py`, and openai-openapi `openapi.yaml`.
- **Blocked by this session's network:** platform.openai.com and developers.openai.com.
- So **the prices and rate limits were not verified**, and some details of 2.6 weren't either.
- No call was made to the API.

| | gpt-image-2.5-sunburst / -flare | gpt-image-2.6-sunburst / -flare | gpt-image-2 | gpt-image-1.5 / 1-mini |
|---|---|---|---|---|
| Ids | Plus snapshot `-2026-09-08`. ✅ | No snapshot. ✅ | Plus `gpt-image-2-2026-04-21`. ✅ | ✅ |
| Status | Active; the named replacement for gpt-image-1. ✅ | Active; the default of the Responses tool. Retirement not verified | Active per the SDK. The retirement date in the 6C notes was **not found**. | Active per the SDK |
| Generate | ✅ | ✅ | ✅ | ✅ |
| Edit (`/images/edits`) | Up to 16 images, png/webp/jpg, under 50MB each. ✅ | Edits listed; the limits are not stated | As in 2.5. ✅ | ✅ |
| Mask | PNG under 4MB, same size as the first image; alpha=0 marks what to edit. ✅ Also `markup` (not together with a mask). ✅ | Not verified | Mask ✅. `input_fidelity` must not be sent. ✅ | `input_fidelity` high/low (1.5). ✅ |
| Transparency | GA, png/webp. ✅ | Not verified | Preview. ✅ | Not verified |
| Sizes | 1024², 1536x1024, 1024x1536, auto, **custom**: both sides divisible by 16, ratio 1:3–3:1, up to 3840x2160 (above 2560x1440 is experimental). ✅ | Standard only (custom not verified) | As in 2.5. ✅ | Standard only. ✅ |
| 4:5 | **1080x1350 cannot be requested** (not divisible by 16). **1088x1360 = exactly 4:5**, then resize. | 1024x1536 + crop | As in 2.5 | 1024x1536 + crop |
| Quality | low/medium/high/**xhigh/max**/auto. ✅ | low/medium/high/auto | low/medium/high/auto. ✅ | ✅ |
| Price | ❌ not verified (pricing page blocked) | ❌ | ❌ | ❌ |

**Common to all models:**
- `output_format` png/jpeg/webp (gif/svg need access).
- `output_compression`.
- `n` 1–10.
- `moderation` auto/low.
- `stream` + `partial_images`.
- Prompt up to 32,000 characters.
- `/images/variations` was retired (410).
- `403` = no access to the model.
- dall-e-2/3 were retired on 2026-05-12.

**Configuration chosen for the engine:**
- Model: `gpt-image-2.5-sunburst-2026-09-08` (or flare, after a comparison), because it is the newest with fully documented capabilities.
- Custom sizes for each format, then a local resize.
- Product fidelity: an edit with the product as `image` plus a mask.
- The current product default (`gpt-image-2`) stays until the account is checked.

**What is still missing before a real experiment:**
- Prices.
- Access to the model on the account itself, which needs a call with the key, and the key lives only in Railway.
- A live check of size 1088x1360.
