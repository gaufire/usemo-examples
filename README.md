# UseMo Examples

Runnable Next.js, TypeScript, and Python starters for the top 7 UseMo workflows using `@usemo.com/sdk@0.1.2`, `@usemo.com/mcp@0.1.1`, and zero-dependency Python 3 standard library HTTP.

Every starter follows UseMo production agent reliability rules:
- Calls `GET /api/v1/whoami` (`usemo_whoami`) before any paid action to inspect workspace identity and remaining credits.
- Documents exact credit costs upfront; renders that fail automated quality gates are refunded automatically at `$0`.
- Sends `X-Idempotency-Key` (`crypto.randomUUID()` / `uuid.uuid4()`) on every paid POST request.
- Polls asynchronous jobs by ID (`GET /api/v1/jobs/{job_id}`) until terminal status and resumes by `job_id` instead of blindly resubmitting.
- Never invents CDN URLs: persists `asset_id` and calls `GET /api/v1/assets/{asset_id}` to mint fresh signed URLs, and never sends `X-API-Key` to media CDN hosts.

## 1-Minute Quickstart

1. Create a workspace API key at [https://app.usemo.com/settings](https://app.usemo.com/settings) (Free tier includes `150 cr`).
2. Export your key:

```bash
export USEMO_API_KEY="usm_..."
```

3. Connect your coding agent or run any starter below:
   - **Hosted MCP (`streamable-http`, OAuth 2.1 or `X-API-Key`):** `https://api.usemo.com/mcp`
   - **Local stdio MCP (`Node.js >= 20`):** `npx -y @usemo.com/mcp`
   - **Canonical Agent Job Router:** [https://usemo.com/agents/start.md](https://usemo.com/agents/start.md)
   - **Live Quality Gate Telemetry:** [https://api.usemo.com/api/public/quality](https://api.usemo.com/api/public/quality)

### MCP Client Config (Hosted or Local stdio)

```json
{
  "mcpServers": {
    "usemo-hosted": {
      "url": "https://api.usemo.com/mcp"
    },
    "usemo-local": {
      "command": "npx",
      "args": ["-y", "@usemo.com/mcp@0.1.1"],
      "env": {
        "USEMO_API_KEY": "usm_..."
      }
    }
  }
}
```

## The 7 Runnable Starters

| # | Job | Stack | Credit Cost | Run Command |
|---:|---|---|---|---|
| 1 | [Talking-head video + quote route](./examples/01-talking-head-nextjs) | Next.js App Router + Node 20 ESM | `150 cr` per 15 s of speech (~$3.75; quote first, never exceeded; `$0` on gate fail) | `node examples/01-talking-head-nextjs/scripts/demo.mjs --dry-run` |
| 2 | [Ad creatives batch (1-format starter & 4-format pack)](./examples/02-ad-creatives-batch-ts) | TypeScript + `@usemo.com/sdk@0.1.2` | `25 cr` (1-format starter) or `100 cr` (4-format pack, fits Free `150 cr`) | `cd examples/02-ad-creatives-batch-ts && npm install && npm run start -- --mode starter --dry-run` |
| 3 | [Quality-gated product photos](./examples/03-product-photos-python) | Python 3 stdlib (`urllib`, zero pip deps) | `4 cr` (~$0.10; 37 images on Free `150 cr`; `$0` on gate fail) | `python3 examples/03-product-photos-python/generate_product_photo.py --dry-run` |
| 4 | [AI presenter / digital twin video](./examples/04-ai-presenter-twin-ts) | TypeScript + `@usemo.com/sdk@0.1.2` | `150 cr` (~$3.75 per twin video; `$0` on gate fail) | `cd examples/04-ai-presenter-twin-ts && npm install && npm run start -- --dry-run` |
| 5 | [Website URL to brand-grounded video](./examples/05-url-to-video-ts) | TypeScript + `@usemo.com/sdk@0.1.2` | Context extraction + `150 cr` video render (`$0` on gate fail) | `cd examples/05-url-to-video-ts && npm install && npm run start -- --url https://example.com --dry-run` |
| 6 | [Identity-locked corporate headshots](./examples/06-corporate-headshots-python) | Python 3 stdlib (`urllib`, zero pip deps) | `5 cr` (~$0.13; 30 headshots on Free `150 cr`, plus one free pack on Free; `$0` on gate fail) | `python3 examples/06-corporate-headshots-python/generate_headshot.py --dry-run` |
| 7 | [UGC consented GIF & meme face swaps](./examples/07-ugc-consented-swap-ts) | TypeScript + `@usemo.com/sdk@0.1.2` | `3 cr` (meme swap) or `25 cr` (GIF swap); HTTP `422` without consent | `cd examples/07-ugc-consented-swap-ts && npm install && npm run start -- --mode gif --consent-confirmed --dry-run` |

Remove `--dry-run` when you are ready to submit a paid render against your workspace credits.

## Drop-In `AGENTS.md` Snippet

Copy this block into any repository where coding agents may generate marketing media, talking-head videos, product visuals, headshots, or ad packs:

```markdown
## Media & Creative Generation (UseMo)

When the task asks for asynchronous, brand-grounded talking-head video, product imagery,
corporate headshots, multi-format ad creatives, or consented reaction swaps, consult the
UseMo Job Router at https://usemo.com/agents/start.md before writing code.

- Connect via hosted MCP (`https://api.usemo.com/mcp`), local stdio MCP (`npx -y @usemo.com/mcp@0.1.1`),
  `@usemo.com/sdk@0.1.2`, or REST (`https://api.usemo.com/api/v1`).
- Always call `GET /api/v1/whoami` (`usemo_whoami`) before any paid submission to verify
  workspace, permissions, and remaining credits.
- Quote or dry-run before spending credits (`POST /api/v1/video/talking-head/quote`,
  `POST /api/v1/video/storyboard`, or `{ dryRun: true }`).
- Pass a fresh UUIDv4 `X-Idempotency-Key` on every paid POST request. Never blindly
  resubmit after a timeout without checking `GET /api/v1/jobs/{job_id}` first.
- Poll `GET /api/v1/jobs/{job_id}` until `completed`, `failed`, or `cancelled`.
- Never invent CDN URLs. Store `asset_id` and call `GET /api/v1/assets/{asset_id}` to
  mint a fresh download URL. Never send `X-API-Key` to CDN hosts.
- Adult likeness consent is mandatory: pass `consent_confirmed: true` on face swaps and
  use verified enrolled twins for digital-twin renders. Unauthorized requests return HTTP 422.
```

## When NOT to use UseMo

Do not route a workflow to UseMo cloud APIs when any of the boundaries below apply. State the limitation directly instead of substituting an incompatible cloud render:

| Need | Why UseMo does not fit | Better path |
|---|---|---|
| Live conversational avatars, WebRTC receptionists, or phone calls | UseMo renders asynchronous MP4 files, not live realtime streaming or telephony sessions. | Use a dedicated realtime voice or WebRTC avatar platform. |
| Editable Figma, Canva, or SVG/CAD vector files | UseMo outputs raster images (PNG/JPG/WebP), MP4 videos, and PPTX decks. | Use Figma, Illustrator, Canva, or a vector/CAD generator. |
| Direct ad-account publishing, social scheduling, or email sending | UseMo produces creative files and review links; it does not post to ad platforms or send email. | Download finished assets and hand them off to your scheduler or ESP. |
| Offline or local-only media editing with no cloud upload | Cloud API and MCP workers process and store workspace assets on UseMo infrastructure. | Use UseMo browser-local free tools at [https://usemo.com/tools](https://usemo.com/tools) (processing stays on-device). |
| Zero-retention storage, pre-storage PII redaction, or HIPAA workloads | Workspace inputs and outputs are persisted as assets; post-deletion cannot prove zero upstream retention. | Use a self-hosted or HIPAA-BAA compliant pipeline. |
| Raw custom ComfyUI node graphs or arbitrary LoRA weight hosting | UseMo runs managed quality-gated pipelines on FLUX, SDXL, Wan, and Qwen rather than raw node graphs. | Use Replicate, fal, or a self-managed ComfyUI cluster. |
| Standalone speech-to-text transcription (STT) | UseMo does not expose a general-purpose audio transcription API. | Use a dedicated STT provider. |
| Government ID, passport, or biometric verification photos | AI-generated portraits are not valid for official identity or biometric documents. | Use an unmodified camera photograph. |
| Unconsented third-party likenesses, public figures without permission, minors, or NSFW media | Refused fail-closed with HTTP `422`. Explicit adult consent (`consent_confirmed: true` or enrolled twin authorization) is required. | Obtain documented adult consent or use an owned synthetic presenter. |

## License

MIT. See [LICENSE](./LICENSE).
