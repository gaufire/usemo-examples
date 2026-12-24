# Starter 02: Ad Creatives Batch (TypeScript + `@usemo.com/sdk@0.1.2`)

Generate on-brand ad creatives using `POST /api/v1/collateral/ads-campaign` via `@usemo.com/sdk@0.1.2`. Supports both a Free-tier 1-format starter (`25 cr`) and the full 4-format campaign pack (`100 cr`, both fit Free `150 cr`).

## Credit Cost & Quality Gate

- **`--mode starter` (default):** 1 format (`instagram_square`, 1:1) = `25 cr` (~$0.62 on Pro). Fits inside the Free tier (`150 cr`).
- **`--mode pack`:** 4 formats (`instagram_square`, `stories`, `youtube`, `linkedin`) = `100 cr` (~$2.48 on Pro). Also fits inside the Free tier (`150 cr`). Dispatches 4 parallel jobs, one `job_id` per format.
- **Failed renders:** `$0` charged automatically when quality gates fail.

## Setup & Run

```bash
cd examples/02-ad-creatives-batch-ts
npm install
export USEMO_API_KEY="usm_..."

# Safe dry-run (checks whoami + prints validated request with X-Idempotency-Key; $0 spent)
npm run start -- --mode starter --dry-run

# Free-tier 1-format starter (25 cr)
npm run start -- --mode starter --hook "Cut invoice review time in half" --cta "Start free"

# Full 4-format campaign pack (100 cr)
npm run start -- --mode pack --hook "Cut invoice review time in half" --cta "Start free"
```

## Reliability Patterns Shown

- `client.run('account whoami')` verifies workspace identity and remaining credits before submitting.
- Explicit `idempotency_key: randomUUID()` prevents duplicate charges on retries.
- Polls every format's `job_id` via `client.run('jobs get', { job_id })` until terminal status.
- Persists `asset_id` and calls `client.run('assets get', { asset_id })` instead of inventing CDN URLs.

## Reference

- Canonical Agent Job Router: [https://usemo.com/agents/start.md](https://usemo.com/agents/start.md)
