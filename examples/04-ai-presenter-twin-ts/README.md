# Starter 04: AI Presenter / Digital Twin Video (TypeScript + `@usemo.com/sdk@0.1.1`)

Render a lip-synced digital twin spokesperson video using `GET /api/v1/twins` and `POST /api/v1/video/script-to-video` via `@usemo.com/sdk@0.1.1`.

## Credit Cost & Authorization Policy

- **Cost:** `100 cr` (~$2.50) per talking-head twin render; `$0` charged automatically if quality gates reject the render.
- **Documented authorization required:** Digital twins can only render enrolled adult likenesses and voices with verified consent records in your workspace ledger (`status: "ready"`). Submitting an unverified, unauthorized, or missing twin returns HTTP `422` fail-closed.

## Setup & Run

```bash
cd examples/04-ai-presenter-twin-ts
npm install
export USEMO_API_KEY="usemo_..."

# 1. Safe dry-run: runs whoami, lists ready twins in your workspace, and previews payload ($0 spent)
npm run start -- --dry-run

# 2. Live render using a ready twin_id (or auto-select the first ready twin)
npm run start -- \
  --twin-id "<YOUR_READY_TWIN_ID>" \
  --aspect-ratio 16:9 \
  --script "Hello team. Here is our monthly customer milestone recap and what ships next quarter."
```

## Reliability Patterns Shown

- Calls `client.run('account whoami')` first to check workspace and remaining credits.
- Calls `client.run('twins list', { status: 'ready' })` to verify twin readiness and authorization before rendering.
- Sends a unique `idempotency_key` (`randomUUID()`) on `POST /api/v1/video/script-to-video`.
- Polls `GET /api/v1/jobs/{job_id}` until terminal status and refreshes download URLs via `GET /api/v1/assets/{asset_id}`.

## Reference

- Canonical Agent Job Router: [https://usemo.com/agents/start.md](https://usemo.com/agents/start.md)
