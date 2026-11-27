# Starter 07: UGC Consented GIF & Meme Face Swaps (TypeScript + `@usemo.com/sdk@0.1.1`)

Create consented reaction GIF swaps (`POST /api/v1/video/gif-face-swap`) or brand-voiced meme swaps (`POST /api/v1/image/meme-face-swap`) using `@usemo.com/sdk@0.1.1`.

## Credit Cost & Fail-Closed Consent Policy (HTTP `422`)

- **Meme face swap (`--mode meme`):** `1.5 cr` (~$0.04); `$0` on quality-gate failure.
- **GIF face swap (`--mode gif`):** `25 cr` (~$0.63); `$0` on quality-gate failure.
- **Mandatory adult likeness authorization:** Every face-swap request MUST include `consent_confirmed: true`, confirming explicit permission from the depicted adult.
- **Why HTTP `422` happens:** If `consent_confirmed` is missing or `false` (or if media depicts minors, unconsented third parties, or NSFW content), UseMo rejects the request fail-closed with HTTP `422` (`Request validation failed`) and spends `0` credits. In `@usemo.com/sdk@0.1.1`, the local schema validator also enforces `consent_confirmed: true` before sending the request.

## Setup & Run

```bash
cd examples/07-ugc-consented-swap-ts
npm install
export USEMO_API_KEY="usemo_..."

# 1. Safe dry-run: checks whoami and previews a consented GIF swap request ($0 spent)
npm run start -- --mode gif --consent-confirmed --dry-run

# 2. Live consented GIF face swap (25 cr; requires real HTTPS URLs + --consent-confirmed)
npm run start -- \
  --mode gif \
  --consent-confirmed \
  --source-face-url "https://your-host.example/consented-adult-face.jpg" \
  --target-url "https://your-host.example/reaction.gif"

# 3. Live consented meme face swap (1.5 cr)
npm run start -- \
  --mode meme \
  --consent-confirmed \
  --source-face-url "https://your-host.example/consented-adult-face.jpg" \
  --target-url "https://your-host.example/meme-template.jpg" \
  --meme-name "shipping-on-friday"
```

Omitting `--consent-confirmed` exits fail-closed before calling the API and explains the HTTP `422` consent requirement.

## Reliability Patterns Shown

- Calls `client.run('account whoami')` first to check workspace and remaining credits.
- Requires explicit operator opt-in (`--consent-confirmed`) for `consent_confirmed: true`.
- Sends `idempotency_key: randomUUID()` on every swap submission.
- Polls `GET /api/v1/jobs/{job_id}` until terminal status and refreshes download URLs via `GET /api/v1/assets/{asset_id}`.

## Reference

- Canonical Agent Job Router: [https://usemo.com/agents/start.md](https://usemo.com/agents/start.md)
